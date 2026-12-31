import { SCHOOL_CLASSES, SCHOOL_SECTIONS, SCHOOL_DAYS, PAYMENT_MODES, ROLE_LABELS } from './config.js';
import {
  escapeHtml, formatCurrency, formatDate, formatDateTime, computeFeeStatus, computeGrade,
  generateInviteCode, createRateLimiter, copyToClipboard, validateStrongPassword, toSafeCsv, parseCsv, downloadFile, setupIdleTimeout,
  setButtonLoading, showToast, initTheme, toggleTheme,
} from './utils.js';
import { requireAuth, signOutUser, updateUserPassword, claimTeacherWithCode, claimInitialAdmin } from './auth.js';
import {
  listStudents, createStudent, updateStudent, deleteStudent, bulkImportStudents,
  upsertFeeRecord, recordFeePayment, listFeePayments,
  listAttendance, markAttendanceBatch,
  listMarks, addExamMark, deleteExamMark,
  listNotices, createNotice, deleteNotice,
  linkParentToStudent,
  listApprovedTeachers, addApprovedTeacher, deleteApprovedTeacher,
  listTeacherInviteCodes, createTeacherInviteCode, deleteTeacherInviteCode,
  listStaffProfiles, listActivityLogs, revokeTeacherRole,
  listTimetable, createTimetableSlot, deleteTimetableSlot,
  listHomework, createHomework, deleteHomework,
} from './api.js';

initTheme();

let refreshSeq = 0;
const codeLimiter = createRateLimiter(5, 5000);
const parentLinkLimiter = createRateLimiter(5, 5000);

const state = {
  profile: null,
  students: [],
  payments: [],
  attendance: [],
  marks: [],
  notices: [],
  timetable: [],
  homework: [],
  approvedTeachers: [],
  inviteCodes: [],
  users: [],
  logs: [],
};

const isStaff = () => state.profile?.role === 'admin' || state.profile?.role === 'teacher';
const isAdmin = () => state.profile?.role === 'admin';

function fillSelect(el, items, includeAllLabel = null) {
  if (!el) return;
  el.innerHTML = '';
  if (includeAllLabel) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = includeAllLabel;
    el.appendChild(opt);
  }
  items.forEach((item) => {
    const opt = document.createElement('option');
    if (typeof item === 'string') {
      opt.value = item;
      opt.textContent = item;
    } else {
      opt.value = item.value;
      opt.textContent = item.label;
    }
    el.appendChild(opt);
  });
}

function populateStaticDropdowns() {
  fillSelect(document.getElementById('studentClassFilter'), SCHOOL_CLASSES, 'All Classes');
  fillSelect(document.getElementById('attClassSelect'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('smClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('smSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('payModeSelect'), PAYMENT_MODES);
  const noticeCls = document.getElementById('noticeTargetClass');
  SCHOOL_CLASSES.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    noticeCls.appendChild(opt);
  });
  document.getElementById('attDateInput').value = new Date().toISOString().slice(0, 10);
  document.getElementById('invCodeInput').value = generateInviteCode();
  fillSelect(document.getElementById('ttClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('ttSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('ttDay'), SCHOOL_DAYS);
  fillSelect(document.getElementById('hwClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('hwSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('acadClassFilter'), SCHOOL_CLASSES, 'All Classes');
  document.getElementById('hwDue').value = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
}

function openDrawer() {
  const sb = document.getElementById('appSidebar');
  const bd = document.getElementById('sidebarBackdrop');
  const btn = document.getElementById('menuToggleBtn');
  sb?.classList.add('open');
  bd?.classList.add('show');
  document.body.classList.add('drawer-open');
  btn?.setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
  const sb = document.getElementById('appSidebar');
  const bd = document.getElementById('sidebarBackdrop');
  const btn = document.getElementById('menuToggleBtn');
  sb?.classList.remove('open');
  bd?.classList.remove('show');
  document.body.classList.remove('drawer-open');
  btn?.setAttribute('aria-expanded', 'false');
}

function switchView(viewName) {
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));
  document.querySelectorAll('main .panel[id^="view-"]').forEach((sec) => {
    sec.hidden = sec.id !== `view-${viewName}`;
  });
  const titles = {
    overview: 'Overview',
    students: 'Student Directory',
    fees: 'Fees & Receipts',
    attendance: 'Attendance Tracker',
    marks: 'Exam Marks & Report Cards',
    academics: 'Timetable & Homework',
    notices: 'Notices & Teacher Remarks',
    admin: 'Admin Control Center',
    settings: 'Account & Settings',
  };
  const label = titles[viewName] || 'Dashboard';
  document.getElementById('viewTitle').textContent = label;
  const mobileTitle = document.getElementById('mobileViewTitle');
  if (mobileTitle) mobileTitle.textContent = label;
  closeDrawer();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function applyRoleVisibility() {
  const role = state.profile.role;
  document.getElementById('userName').textContent = state.profile.full_name;
  document.getElementById('userEmail').textContent = state.profile.email;
  const badge = document.getElementById('userRoleBadge');
  badge.textContent = ROLE_LABELS[role] || role;
  badge.className = `badge badge-${role}`;
  document.getElementById('viewSubtitle').textContent = `Signed in as ${ROLE_LABELS[role] || role}`;

  document.getElementById('navStudents').hidden = !isStaff();
  document.getElementById('openQuickSearchBtn').hidden = !isStaff();
  document.getElementById('mobileQuickSearchBtn').hidden = !isStaff();
  document.getElementById('navAdmin').hidden = !isAdmin();
  document.getElementById('feeStaffControls').hidden = !isStaff();
  document.getElementById('attStaffCard').hidden = !isStaff();
  document.getElementById('marksStaffCard').hidden = !isStaff();
  document.getElementById('acadStaffControls').hidden = !isStaff();
  document.getElementById('noticeStaffCard').hidden = !isStaff();
  document.getElementById('parentLinkCard').hidden = role !== 'parent';
  document.getElementById('claimTeacherCard').hidden = isStaff();
  document.getElementById('initialAdminCard').hidden = isAdmin();
}

async function refreshAllData() {
  const reqId = ++refreshSeq;
  try {
    const [students, payments, attendance, marks, notices, timetable, homework] = await Promise.all([
      listStudents(),
      listFeePayments(),
      listAttendance(),
      listMarks(),
      listNotices(),
      listTimetable(),
      listHomework(),
    ]);
    if (reqId !== refreshSeq) return;
    state.students = students;
    state.payments = payments;
    state.attendance = attendance;
    state.marks = marks;
    state.notices = notices;
    state.timetable = timetable;
    state.homework = homework;

    if (isAdmin()) {
      const [approved, codes, users, logs] = await Promise.all([
        listApprovedTeachers(),
        listTeacherInviteCodes(),
        listStaffProfiles(),
        listActivityLogs(),
      ]);
      state.approvedTeachers = approved;
      state.inviteCodes = codes;
      state.users = users;
      state.logs = logs;
    }

    populateStudentSelectors();
    renderOverview();
    renderStudentsTable();
    renderFees();
    renderAttendance();
    renderMarks();
    renderAcademics();
    renderNotices();
    if (isAdmin()) renderAdminPanel();
  } catch (err) {
    showToast(err.message || 'Failed to load data.', 'error');
  }
}

function populateStudentSelectors() {
  const opts = state.students.map((s) => ({
    value: s.id,
    label: `${s.roll_number} — ${s.full_name} (${s.student_class} ${s.section})`,
  }));
  fillSelect(document.getElementById('feeStudentSelect'), opts);
  fillSelect(document.getElementById('payStudentSelect'), opts);
  fillSelect(document.getElementById('markStudentSelect'), opts);
  fillSelect(document.getElementById('reportCardStudentSelect'), opts);
}

function renderOverview() {
  const kpiRow = document.getElementById('kpiRow');
  const detail = document.getElementById('overviewDetailCard');

  const totalFees = state.students.reduce((sum, s) => sum + Number(s.fee?.total_fee || 0), 0);
  const paidFees = state.students.reduce((sum, s) => sum + Number(s.fee?.paid_amount || 0), 0);
  const pendingFees = Math.max(0, totalFees - paidFees);

  if (isStaff()) {
    kpiRow.innerHTML = `
      <div class="kpi"><div class="kpi-label">Total Students</div><div class="kpi-value">${state.students.length}</div></div>
      <div class="kpi"><div class="kpi-label">Fees Collected</div><div class="kpi-value">${formatCurrency(paidFees)}</div></div>
      <div class="kpi"><div class="kpi-label">Fees Pending</div><div class="kpi-value">${formatCurrency(pendingFees)}</div></div>
      <div class="kpi"><div class="kpi-label">Active Notices</div><div class="kpi-value">${state.notices.length}</div></div>
    `;
    detail.innerHTML = `
      <h3>Quick Staff Summary</h3>
      <p class="muted">You have <strong>${state.students.length}</strong> students across active classes, <strong>${state.payments.length}</strong> recorded fee receipts, and <strong>${state.marks.length}</strong> exam mark entries.</p>
      <p class="small muted">Both <strong>Admin</strong> and <strong>Teachers</strong> can update student profiles, fee structures, fee payments, daily attendance, exam marks, and class notices.</p>
    `;
  } else {
    const presentCount = state.attendance.filter((a) => a.status === 'Present').length;
    const attPct = state.attendance.length ? Math.round((presentCount / state.attendance.length) * 100) : 0;
    const totalObt = state.marks.reduce((a, m) => a + Number(m.marks_obtained || 0), 0);
    const totalMax = state.marks.reduce((a, m) => a + Number(m.max_marks || 0), 0);
    const avgPct = totalMax > 0 ? Math.round((totalObt / totalMax) * 100) : 0;

    kpiRow.innerHTML = `
      <div class="kpi"><div class="kpi-label">Linked Students</div><div class="kpi-value">${state.students.length}</div></div>
      <div class="kpi"><div class="kpi-label">Attendance</div><div class="kpi-value">${attPct}%</div></div>
      <div class="kpi"><div class="kpi-label">Exam Average</div><div class="kpi-value">${avgPct}% (${computeGrade(avgPct)})</div></div>
      <div class="kpi"><div class="kpi-label">Pending Fees</div><div class="kpi-value">${formatCurrency(pendingFees)}</div></div>
    `;

    if (state.students.length === 0) {
      detail.innerHTML = state.profile.role === 'parent'
        ? '<h3>No Child Linked Yet</h3><p class="muted">Use the form above with your child\'s Roll Number and Parent Link Code to connect their profile.</p>'
        : '<h3>Student Profile Pending</h3><p class="muted">Ask your Teacher or School Admin to verify your student record under your email address.</p>';
    } else {
      detail.innerHTML = `
        <h3>Student Profile Details</h3>
        ${state.students.map((s) => {
          const fs = computeFeeStatus(s.fee);
          return `
            <div style="padding:12px 0;border-bottom:1px solid var(--border);">
              <div class="row-between">
                <strong>${escapeHtml(s.full_name)} (${escapeHtml(s.roll_number)})</strong>
                <span class="badge badge-${fs.badge}">Fee: ${fs.status} (${formatCurrency(fs.pending)} due)</span>
              </div>
              <p class="small muted" style="margin:6px 0 0;">
                Class: <strong>${escapeHtml(s.student_class)} - ${escapeHtml(s.section)}</strong> &bull;
                Guardian: ${escapeHtml(s.guardian_name || '—')} &bull;
                Parent Link Code: <code>${escapeHtml(s.parent_link_code)}</code>
              </p>
            </div>
          `;
        }).join('')}
      `;
    }
  }
  renderOverviewCharts();
}

function renderOverviewCharts() {
  const feeBox = document.getElementById('feeChartBox');
  const attBox = document.getElementById('attChartBox');

  // 1. Class-Wise Fee Collection SVG Bar Chart
  const byClass = new Map();
  for (const s of state.students) {
    const cls = s.student_class || 'Other';
    const cur = byClass.get(cls) || { paid: 0, pending: 0 };
    const fs = computeFeeStatus(s.fee);
    cur.paid += fs.paid;
    cur.pending += fs.pending;
    byClass.set(cls, cur);
  }
  const entries = Array.from(byClass.entries()).filter(([, v]) => v.paid + v.pending > 0).slice(0, 7);
  if (entries.length === 0) {
    feeBox.innerHTML = '<p class="muted small">No fee records yet to visualize.</p>';
  } else {
    const maxVal = Math.max(...entries.map(([, v]) => v.paid + v.pending), 1);
    const barH = 22;
    const gap = 12;
    const svgH = entries.length * (barH + gap) + 28;
    const rowsSvg = entries.map(([cls, v], idx) => {
      const y = idx * (barH + gap) + 6;
      const paidW = Math.round((v.paid / maxVal) * 200);
      const pendW = Math.round((v.pending / maxVal) * 200);
      return `
        <text x="0" y="${y + 15}" font-size="11" fill="currentColor">${escapeHtml(cls)}</text>
        <rect x="78" y="${y}" width="${paidW}" height="${barH}" rx="4" fill="#16a34a"></rect>
        <rect x="${78 + paidW}" y="${y}" width="${pendW}" height="${barH}" rx="4" fill="#f59e0b"></rect>
        <text x="${84 + paidW + pendW}" y="${y + 15}" font-size="10" fill="currentColor">${formatCurrency(v.paid)} / ${formatCurrency(v.paid + v.pending)}</text>
      `;
    }).join('');
    feeBox.innerHTML = `
      <svg viewBox="0 0 390 ${svgH}" style="width:100%;height:auto;display:block;">
        ${rowsSvg}
      </svg>
      <div class="small muted" style="display:flex;gap:14px;margin-top:6px;">
        <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#16a34a;margin-right:4px;"></span>Collected</span>
        <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#f59e0b;margin-right:4px;"></span>Pending</span>
      </div>
    `;
  }

  // 2. Attendance Breakdown SVG Donut Chart
  const totalAtt = state.attendance.length;
  if (totalAtt === 0) {
    attBox.innerHTML = '<p class="muted small">No attendance marked yet to visualize.</p>';
  } else {
    const pres = state.attendance.filter((a) => a.status === 'Present').length;
    const late = state.attendance.filter((a) => a.status === 'Late').length;
    const abs = state.attendance.filter((a) => a.status === 'Absent').length;
    const pPct = Math.round((pres / totalAtt) * 100);
    const lPct = Math.round((late / totalAtt) * 100);
    const aPct = Math.max(0, 100 - pPct - lPct);
    const r = 42;
    const C = 2 * Math.PI * r;
    const d1 = (pres / totalAtt) * C;
    const d2 = (late / totalAtt) * C;
    const d3 = (abs / totalAtt) * C;
    attBox.innerHTML = `
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
        <svg width="116" height="116" viewBox="0 0 116 116">
          <g transform="rotate(-90 58 58)">
            <circle cx="58" cy="58" r="${r}" fill="none" stroke="#16a34a" stroke-width="14" stroke-dasharray="${d1} ${C}" stroke-dashoffset="0"></circle>
            <circle cx="58" cy="58" r="${r}" fill="none" stroke="#f59e0b" stroke-width="14" stroke-dasharray="${d2} ${C}" stroke-dashoffset="${-d1}"></circle>
            <circle cx="58" cy="58" r="${r}" fill="none" stroke="#dc2626" stroke-width="14" stroke-dasharray="${d3} ${C}" stroke-dashoffset="${-(d1 + d2)}"></circle>
          </g>
          <text x="58" y="62" text-anchor="middle" font-size="16" font-weight="700" fill="currentColor">${pPct}%</text>
        </svg>
        <div class="small" style="display:flex;flex-direction:column;gap:6px;">
          <div><strong style="color:#16a34a;">Present:</strong> ${pres} (${pPct}%)</div>
          <div><strong style="color:#d97706;">Late:</strong> ${late} (${lPct}%)</div>
          <div><strong style="color:#dc2626;">Absent:</strong> ${abs} (${aPct}%)</div>
          <div class="muted">Total Records: ${totalAtt}</div>
        </div>
      </div>
    `;
  }
}

function renderAcademics() {
  const clsFilter = document.getElementById('acadClassFilter')?.value || '';
  const dayOrder = new Map(SCHOOL_DAYS.map((d, i) => [d, i]));
  const ttList = state.timetable
    .filter((t) => !clsFilter || t.student_class === clsFilter)
    .sort((a, b) => (dayOrder.get(a.day_of_week) ?? 9) - (dayOrder.get(b.day_of_week) ?? 9) || String(a.period_time).localeCompare(String(b.period_time)));

  document.getElementById('timetableBody').innerHTML = ttList.length === 0
    ? '<tr><td colspan="6" class="muted" style="text-align:center;">No timetable periods added yet.</td></tr>'
    : ttList.map((t) => `
        <tr>
          <td><strong>${escapeHtml(t.student_class)}-${escapeHtml(t.section)}</strong></td>
          <td>${escapeHtml(t.day_of_week)}</td>
          <td><code>${escapeHtml(t.period_time)}</code></td>
          <td>${escapeHtml(t.subject)}</td>
          <td>${escapeHtml(t.teacher_name || '—')}</td>
          <td>${isStaff() ? `<button type="button" class="btn btn-ghost btn-sm" data-del-tt="${escapeHtml(t.id)}">Delete</button>` : '—'}</td>
        </tr>
      `).join('');

  const hwList = state.homework.filter((h) => !clsFilter || h.student_class === clsFilter);
  document.getElementById('homeworkList').innerHTML = hwList.length === 0
    ? '<p class="muted small">No homework assigned yet.</p>'
    : hwList.map((h) => `
        <article class="card" style="margin-bottom:10px;">
          <div class="row-between">
            <div>
              <span class="badge badge-teacher">${escapeHtml(h.student_class)}-${escapeHtml(h.section)}</span>
              <span class="badge badge-neutral">${escapeHtml(h.subject)}</span>
            </div>
            <span class="small muted">Due: <strong>${formatDate(h.due_date)}</strong></span>
          </div>
          <h4 style="margin:8px 0 4px;">${escapeHtml(h.title)}</h4>
          <p class="small" style="margin:0 0 8px;">${escapeHtml(h.description)}</p>
          ${isStaff() ? `<button type="button" class="btn btn-ghost btn-sm" data-del-hw="${escapeHtml(h.id)}">Delete</button>` : ''}
        </article>
      `).join('');
}

function renderStudentsTable() {
  const tbody = document.getElementById('studentsTableBody');
  const term = (document.getElementById('studentSearch').value || '').toLowerCase();
  const cls = document.getElementById('studentClassFilter').value;

  const list = state.students.filter((s) => {
    const matchCls = !cls || s.student_class === cls;
    const matchTerm = !term ||
      s.full_name.toLowerCase().includes(term) ||
      s.roll_number.toLowerCase().includes(term) ||
      (s.guardian_name || '').toLowerCase().includes(term);
    return matchCls && matchTerm;
  });

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="muted" style="text-align:center;">No students found.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map((s) => {
    const fs = computeFeeStatus(s.fee);
    return `
      <tr>
        <td><strong>${escapeHtml(s.roll_number)}</strong></td>
        <td>${escapeHtml(s.full_name)}<div class="small muted">${escapeHtml(s.email)}</div></td>
        <td>${escapeHtml(s.student_class)} (${escapeHtml(s.section)})</td>
        <td>${escapeHtml(s.guardian_name || '—')}<div class="small muted">${escapeHtml(s.parent_phone || '')}</div></td>
        <td><code>${escapeHtml(s.parent_link_code)}</code> <button type="button" class="btn btn-ghost btn-sm" data-copy-text="${escapeHtml(s.parent_link_code)}">Copy</button></td>
        <td><span class="badge badge-${fs.badge}">${fs.status}</span><div class="small muted">Due: ${formatCurrency(fs.pending)}</div></td>
        <td>
          <div class="row-gap">
            <button type="button" class="btn btn-outline btn-sm" data-edit-student="${escapeHtml(s.id)}">Edit</button>
            ${isAdmin() ? `<button type="button" class="btn btn-ghost btn-sm" data-del-student="${escapeHtml(s.id)}">Delete</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderFees() {
  const sumBody = document.getElementById('feeSummaryBody');
  sumBody.innerHTML = state.students.length === 0
    ? '<tr><td colspan="7" class="muted" style="text-align:center;">No fee records available.</td></tr>'
    : state.students.map((s) => {
        const fs = computeFeeStatus(s.fee);
        return `
          <tr>
            <td><strong>${escapeHtml(s.full_name)}</strong> (${escapeHtml(s.roll_number)})</td>
            <td>${escapeHtml(s.student_class)}-${escapeHtml(s.section)}</td>
            <td>${formatCurrency(fs.total)}</td>
            <td>${formatCurrency(fs.paid)}</td>
            <td><strong>${formatCurrency(fs.pending)}</strong></td>
            <td>${formatDate(s.fee?.due_date)}</td>
            <td><span class="badge badge-${fs.badge}">${fs.status}</span></td>
          </tr>
        `;
      }).join('');

  const payBody = document.getElementById('feePaymentsBody');
  payBody.innerHTML = state.payments.length === 0
    ? '<tr><td colspan="7" class="muted" style="text-align:center;">No payments recorded yet.</td></tr>'
    : state.payments.map((p) => `
        <tr>
          <td><code>${escapeHtml(p.receipt_no)}</code></td>
          <td>${formatDate(p.paid_at)}</td>
          <td>${escapeHtml(p.students?.full_name || '—')} (${escapeHtml(p.students?.roll_number || '')})</td>
          <td><strong>${formatCurrency(p.amount)}</strong></td>
          <td>${escapeHtml(p.payment_mode)}</td>
          <td>${escapeHtml(p.remarks || '—')}</td>
          <td><button type="button" class="btn btn-outline btn-sm" data-print-receipt="${escapeHtml(p.id)}">Print Receipt</button></td>
        </tr>
      `).join('');
}

function renderAttendance() {
  if (isStaff()) {
    const cls = document.getElementById('attClassSelect').value;
    const dateVal = document.getElementById('attDateInput').value;
    const classStudents = state.students.filter((s) => s.student_class === cls);
    const markBody = document.getElementById('attMarkBody');
    markBody.innerHTML = classStudents.length === 0
      ? '<tr><td colspan="3" class="muted" style="text-align:center;">No students in this class.</td></tr>'
      : classStudents.map((s) => {
          const existing = state.attendance.find((a) => a.student_id === s.id && a.att_date === dateVal);
          const st = existing?.status || 'Present';
          return `
            <tr>
              <td>${escapeHtml(s.roll_number)}</td>
              <td>${escapeHtml(s.full_name)} (${escapeHtml(s.section)})</td>
              <td>
                <select class="att-status-select" data-student-id="${escapeHtml(s.id)}" style="padding:6px 10px;border:1px solid var(--border);border-radius:7px;background:var(--bg);color:var(--text);">
                  <option value="Present" ${st === 'Present' ? 'selected' : ''}>Present</option>
                  <option value="Absent" ${st === 'Absent' ? 'selected' : ''}>Absent</option>
                  <option value="Late" ${st === 'Late' ? 'selected' : ''}>Late</option>
                </select>
              </td>
            </tr>
          `;
        }).join('');
  }

  const histBody = document.getElementById('attHistoryBody');
  histBody.innerHTML = state.attendance.length === 0
    ? '<tr><td colspan="4" class="muted" style="text-align:center;">No attendance records yet.</td></tr>'
    : state.attendance.map((a) => {
        const badge = a.status === 'Present' ? 'success' : a.status === 'Late' ? 'warning' : 'danger';
        return `
          <tr>
            <td>${formatDate(a.att_date)}</td>
            <td>${escapeHtml(a.students?.full_name || '—')} (${escapeHtml(a.students?.roll_number || '')})</td>
            <td>${escapeHtml(a.students?.student_class || '')}-${escapeHtml(a.students?.section || '')}</td>
            <td><span class="badge badge-${badge}">${escapeHtml(a.status)}</span></td>
          </tr>
        `;
      }).join('');
}

function renderMarks() {
  const tbody = document.getElementById('marksTableBody');
  tbody.innerHTML = state.marks.length === 0
    ? '<tr><td colspan="7" class="muted" style="text-align:center;">No exam marks uploaded yet.</td></tr>'
    : state.marks.map((m) => {
        const pct = m.max_marks > 0 ? Math.round((m.marks_obtained / m.max_marks) * 100) : 0;
        return `
          <tr>
            <td>${escapeHtml(m.students?.full_name || '—')} (${escapeHtml(m.students?.roll_number || '')})</td>
            <td>${escapeHtml(m.exam_name)}</td>
            <td>${escapeHtml(m.subject)}</td>
            <td><strong>${m.marks_obtained}</strong> / ${m.max_marks}</td>
            <td>${pct}% (<strong>${computeGrade(pct)}</strong>)</td>
            <td>${escapeHtml(m.remarks || '—')}</td>
            <td>${isStaff() ? `<button type="button" class="btn btn-ghost btn-sm" data-del-mark="${escapeHtml(m.id)}">Delete</button>` : '—'}</td>
          </tr>
        `;
      }).join('');
}

function renderNotices() {
  const container = document.getElementById('noticesList');
  container.innerHTML = state.notices.length === 0
    ? '<div class="card muted">No notices published yet.</div>'
    : state.notices.map((n) => `
        <article class="card">
          <div class="row-between">
            <div>
              <span class="badge badge-${escapeHtml(n.author_role)}">${escapeHtml(n.author_role)}</span>
              <span class="badge badge-neutral">${escapeHtml(n.target_class === 'ALL' ? 'All Classes' : n.target_class)}</span>
            </div>
            <span class="small muted">${formatDate(n.created_at)}</span>
          </div>
          <h3>${escapeHtml(n.title)}</h3>
          <p style="margin:0 0 8px;">${escapeHtml(n.body)}</p>
          ${isStaff() ? `<button type="button" class="btn btn-ghost btn-sm" data-del-notice="${escapeHtml(n.id)}">Delete</button>` : ''}
        </article>
      `).join('');
}

function renderAdminPanel() {
  document.getElementById('approvedTeachersBody').innerHTML = state.approvedTeachers.length === 0
    ? '<tr><td colspan="4" class="muted">No pre-approved emails yet.</td></tr>'
    : state.approvedTeachers.map((t) => `
        <tr>
          <td>${escapeHtml(t.email)}<div class="small muted">${escapeHtml(t.full_name || '')}</div></td>
          <td>${escapeHtml(t.subject || '—')}</td>
          <td><span class="badge badge-${t.claimed ? 'success' : 'warning'}">${t.claimed ? 'Claimed' : 'Pending'}</span></td>
          <td><button type="button" class="btn btn-ghost btn-sm" data-del-approved="${escapeHtml(t.id)}">Remove</button></td>
        </tr>
      `).join('');

  document.getElementById('inviteCodesBody').innerHTML = state.inviteCodes.length === 0
    ? '<tr><td colspan="4" class="muted">No invite codes yet.</td></tr>'
    : state.inviteCodes.map((c) => {
        const expired = c.expires_at && new Date(c.expires_at) < new Date();
        const statusLabel = c.used_by ? 'Used' : expired ? 'Expired' : 'Active';
        const statusCls = c.used_by ? 'neutral' : expired ? 'danger' : 'success';
        const expText = c.expires_at ? `Exp: ${formatDate(c.expires_at)}` : 'No expiry';
        return `
        <tr>
          <td><code>${escapeHtml(c.code)}</code> <button type="button" class="btn btn-ghost btn-sm" data-copy-text="${escapeHtml(c.code)}">Copy</button></td>
          <td>${escapeHtml(c.label || '—')}<div class="small muted">${expText}</div></td>
          <td><span class="badge badge-${statusCls}">${statusLabel}</span></td>
          <td><button type="button" class="btn btn-ghost btn-sm" data-del-code="${escapeHtml(c.id)}">Remove</button></td>
        </tr>`;
      }).join('');

  document.getElementById('usersTableBody').innerHTML = state.users.map((u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td><span class="badge badge-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
      <td>${formatDate(u.created_at)}</td>
      <td>${u.role === 'teacher' ? `<button type="button" class="btn btn-ghost btn-sm" data-revoke-teacher="${escapeHtml(u.id)}">Revoke</button>` : '—'}</td>
    </tr>
  `).join('');

  renderAuditLogs();
}

function renderAuditLogs() {
  const q = (document.getElementById('auditSearchInput')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('auditActionFilter')?.value || '';
  const filtered = state.logs.filter((l) => {
    const matchCat = !cat || String(l.action || '').toUpperCase().includes(cat);
    const matchQ = !q || `${l.action} ${l.details || ''} ${l.actor_role || ''}`.toLowerCase().includes(q);
    return matchCat && matchQ;
  });
  document.getElementById('logsTableBody').innerHTML = filtered.length === 0
    ? '<tr><td colspan="4" class="muted">No matching audit logs.</td></tr>'
    : filtered.map((l) => `
        <tr>
          <td class="small">${formatDateTime(l.created_at)}</td>
          <td><span class="badge badge-neutral">${escapeHtml(l.actor_role || 'system')}</span></td>
          <td><code>${escapeHtml(l.action)}</code></td>
          <td>${escapeHtml(l.details || '')}</td>
        </tr>
      `).join('');
}

function openPrintModal(title, html) {
  document.getElementById('printModalTitle').textContent = title;
  document.getElementById('printSheetBody').innerHTML = html;
  document.getElementById('printModalBackdrop').hidden = false;
}

function openReceiptPrint(paymentId) {
  const p = state.payments.find((x) => x.id === paymentId);
  if (!p) return;
  const student = state.students.find((s) => s.id === p.student_id);
  const fs = computeFeeStatus(student?.fee);
  openPrintModal('Fee Payment Receipt', `
    <div style="border-bottom:2px solid #1d4ed8;padding-bottom:10px;margin-bottom:14px;display:flex;justify-content:space-between;">
      <div><h2 style="margin:0;color:#1d4ed8;">SchoolSync — Official Fee Receipt</h2><div style="font-size:0.86rem;color:#475569;">Academic Session ${escapeHtml(student?.fee?.academic_year || '2026-27')}</div></div>
      <div style="text-align:right;"><strong>Receipt: ${escapeHtml(p.receipt_no)}</strong><div style="font-size:0.86rem;">Date: ${formatDate(p.paid_at)}</div></div>
    </div>
    <p><strong>Student Name:</strong> ${escapeHtml(p.students?.full_name || student?.full_name || '—')}</p>
    <p><strong>Roll Number:</strong> ${escapeHtml(p.students?.roll_number || student?.roll_number || '—')} &nbsp;|&nbsp; <strong>Class:</strong> ${escapeHtml(p.students?.student_class || student?.student_class || '')}-${escapeHtml(p.students?.section || student?.section || '')}</p>
    <p><strong>Amount Received:</strong> <span style="font-size:1.15rem;font-weight:800;color:#15803d;">${formatCurrency(p.amount)}</span> (${escapeHtml(p.payment_mode)})</p>
    <p><strong>Remarks:</strong> ${escapeHtml(p.remarks || 'School Fee Payment')}</p>
    <hr style="border:none;border-top:1px solid #cbd5e1;margin:14px 0;">
    <p style="font-size:0.9rem;"><strong>Total Fee:</strong> ${formatCurrency(fs.total)} &nbsp;|&nbsp; <strong>Total Paid:</strong> ${formatCurrency(fs.paid)} &nbsp;|&nbsp; <strong>Pending Balance:</strong> ${formatCurrency(fs.pending)}</p>
  `);
}

function openReportCardPrint(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return showToast('Select a student first.', 'error');
  const myMarks = state.marks.filter((m) => m.student_id === s.id);
  const totObt = myMarks.reduce((a, m) => a + Number(m.marks_obtained), 0);
  const totMax = myMarks.reduce((a, m) => a + Number(m.max_marks), 0);
  const pct = totMax > 0 ? Math.round((totObt / totMax) * 100) : 0;
  const myAtt = state.attendance.filter((a) => a.student_id === s.id);
  const attPct = myAtt.length ? Math.round((myAtt.filter((a) => a.status === 'Present').length / myAtt.length) * 100) : 0;

  openPrintModal('Student Report Card', `
    <div style="border-bottom:2px solid #1d4ed8;padding-bottom:10px;margin-bottom:14px;">
      <h2 style="margin:0;color:#1d4ed8;">SchoolSync — Academic Report Card</h2>
      <p style="margin:4px 0 0;color:#475569;">${escapeHtml(s.full_name)} | Roll: ${escapeHtml(s.roll_number)} | Class: ${escapeHtml(s.student_class)}-${escapeHtml(s.section)}</p>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
      <thead><tr><th style="border:1px solid #cbd5e1;padding:8px;">Exam</th><th style="border:1px solid #cbd5e1;padding:8px;">Subject</th><th style="border:1px solid #cbd5e1;padding:8px;">Marks</th><th style="border:1px solid #cbd5e1;padding:8px;">Grade</th></tr></thead>
      <tbody>
        ${myMarks.length === 0 ? '<tr><td colspan="4" style="border:1px solid #cbd5e1;padding:8px;text-align:center;">No exam marks recorded.</td></tr>'
          : myMarks.map((m) => {
              const p = m.max_marks > 0 ? Math.round((m.marks_obtained / m.max_marks) * 100) : 0;
              return `<tr><td style="border:1px solid #cbd5e1;padding:8px;">${escapeHtml(m.exam_name)}</td><td style="border:1px solid #cbd5e1;padding:8px;">${escapeHtml(m.subject)}</td><td style="border:1px solid #cbd5e1;padding:8px;">${m.marks_obtained} / ${m.max_marks}</td><td style="border:1px solid #cbd5e1;padding:8px;">${computeGrade(p)}</td></tr>`;
            }).join('')}
      </tbody>
    </table>
    <p><strong>Overall Score:</strong> ${totObt} / ${totMax} (${pct}% — Grade ${computeGrade(pct)}) &nbsp;|&nbsp; <strong>Attendance:</strong> ${attPct}%</p>
  `);
}

function renderQuickSearch(query = '') {
  const box = document.getElementById('quickSearchResults');
  const q = query.trim().toLowerCase();
  const hits = state.students.filter((s) =>
    !q || `${s.full_name} ${s.roll_number} ${s.student_class} ${s.guardian_name || ''}`.toLowerCase().includes(q)
  ).slice(0, 12);

  box.innerHTML = hits.length === 0
    ? '<p class="muted small">No matching students found.</p>'
    : hits.map((s) => {
        const fs = computeFeeStatus(s.fee);
        return `
          <div class="quick-search-item">
            <div>
              <strong>${escapeHtml(s.full_name)}</strong> <span class="small muted">(${escapeHtml(s.roll_number)})</span>
              <div class="small muted">${escapeHtml(s.student_class)}-${escapeHtml(s.section)} &bull; Fee: ${fs.status} (${formatCurrency(fs.pending)} due)</div>
            </div>
            <div class="row-gap">
              <button type="button" class="btn btn-outline btn-sm" data-qs-report="${escapeHtml(s.id)}">Report Card</button>
              <button type="button" class="btn btn-primary btn-sm" data-edit-student="${escapeHtml(s.id)}">Edit</button>
            </div>
          </div>
        `;
      }).join('');
}

function bindEvents() {
  // Mobile Slide-Out Left Drawer
  document.getElementById('menuToggleBtn').addEventListener('click', openDrawer);
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('sidebarBackdrop').addEventListener('click', closeDrawer);

  // Touch swipe-left to close drawer cleanly on mobile
  let touchStartX = 0;
  const sidebarEl = document.getElementById('appSidebar');
  sidebarEl.addEventListener('touchstart', (e) => { touchStartX = e.touches[0].clientX; }, { passive: true });
  sidebarEl.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (dx < -55) closeDrawer();
  }, { passive: true });

  // Quick Search Modal (Button + Ctrl/Cmd+K)
  const openQuickSearch = () => {
    if (!isStaff()) return;
    document.getElementById('quickSearchBackdrop').hidden = false;
    const inp = document.getElementById('quickSearchInput');
    inp.value = '';
    renderQuickSearch('');
    setTimeout(() => inp.focus(), 40);
  };
  document.getElementById('openQuickSearchBtn').addEventListener('click', openQuickSearch);
  document.getElementById('mobileQuickSearchBtn').addEventListener('click', openQuickSearch);
  document.getElementById('closeQuickSearchBtn').addEventListener('click', () => {
    document.getElementById('quickSearchBackdrop').hidden = true;
  });
  document.getElementById('quickSearchInput').addEventListener('input', (e) => renderQuickSearch(e.target.value));

  // Global Keyboard Shortcuts (Escape closes drawer/modals; Ctrl+K opens Quick Search)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDrawer();
      document.getElementById('studentModalBackdrop').hidden = true;
      document.getElementById('printModalBackdrop').hidden = true;
      document.getElementById('quickSearchBackdrop').hidden = true;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && isStaff()) {
      e.preventDefault();
      openQuickSearch();
    }
  });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  document.getElementById('logoutBtn').addEventListener('click', signOutUser);
  document.getElementById('refreshBtn').addEventListener('click', refreshAllData);
  document.getElementById('studentSearch').addEventListener('input', renderStudentsTable);
  document.getElementById('studentClassFilter').addEventListener('change', renderStudentsTable);
  document.getElementById('attClassSelect').addEventListener('change', renderAttendance);
  document.getElementById('attDateInput').addEventListener('change', renderAttendance);

  // Student Modal
  const openModal = (student = null) => {
    document.getElementById('studentModalTitle').textContent = student ? 'Edit Student' : 'Add Student';
    document.getElementById('smId').value = student?.id || '';
    document.getElementById('smName').value = student?.full_name || '';
    document.getElementById('smRoll').value = student?.roll_number || '';
    document.getElementById('smClass').value = student?.student_class || SCHOOL_CLASSES[3];
    document.getElementById('smSection').value = student?.section || 'A';
    document.getElementById('smEmail').value = student?.email || '';
    document.getElementById('smTotalFee').value = student?.fee?.total_fee || 0;
    document.getElementById('smGuardian').value = student?.guardian_name || '';
    document.getElementById('smPhone').value = student?.parent_phone || '';
    document.getElementById('smDob').value = student?.date_of_birth || '';
    document.getElementById('smBlood').value = student?.blood_group || '';
    document.getElementById('smAddress').value = student?.address || '';
    document.getElementById('studentModalBackdrop').hidden = false;
  };
  document.getElementById('openAddStudentBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeStudentModal').addEventListener('click', () => { document.getElementById('studentModalBackdrop').hidden = true; });

  document.getElementById('studentModalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('smSaveBtn');
    setButtonLoading(btn, true, 'Saving...');
    try {
      const id = document.getElementById('smId').value;
      const payload = {
        full_name: document.getElementById('smName').value,
        roll_number: document.getElementById('smRoll').value,
        student_class: document.getElementById('smClass').value,
        section: document.getElementById('smSection').value,
        email: document.getElementById('smEmail').value,
        total_fee: document.getElementById('smTotalFee').value,
        guardian_name: document.getElementById('smGuardian').value,
        parent_phone: document.getElementById('smPhone').value,
        date_of_birth: document.getElementById('smDob').value,
        blood_group: document.getElementById('smBlood').value,
        address: document.getElementById('smAddress').value,
      };
      if (id) {
        await updateStudent(id, payload);
        if (Number(payload.total_fee) > 0) await upsertFeeRecord({ student_id: id, total_fee: payload.total_fee });
        showToast('Student updated!', 'success');
      } else {
        await createStudent(payload);
        showToast('Student added!', 'success');
      }
      document.getElementById('studentModalBackdrop').hidden = true;
      await refreshAllData();
    } catch (err) {
      showToast(err.message || 'Save failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Delegated table clicks (uses closest() so nested icons/spans never miss a tap)
  document.addEventListener('click', async (e) => {
    const targetBtn = e.target.closest('button[data-copy-text], button[data-qs-report], button[data-edit-student], button[data-del-student], button[data-print-receipt], button[data-del-mark], button[data-del-notice], button[data-del-tt], button[data-del-hw], button[data-del-approved], button[data-del-code], button[data-revoke-teacher]');
    if (!targetBtn) return;
    const ds = targetBtn.dataset;

    if (ds.copyText) {
      try { await copyToClipboard(ds.copyText); showToast('Copied to clipboard!', 'success'); }
      catch { showToast('Copy failed.', 'error'); }
      return;
    }
    if (ds.qsReport) {
      document.getElementById('quickSearchBackdrop').hidden = true;
      openReportCardPrint(ds.qsReport);
      return;
    }
    if (ds.editStudent) {
      document.getElementById('quickSearchBackdrop').hidden = true;
      const s = state.students.find((x) => x.id === ds.editStudent);
      if (s) openModal(s);
      return;
    }
    if (ds.delStudent && confirm('Delete this student record permanently?')) {
      try { await deleteStudent(ds.delStudent); showToast('Student deleted.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.printReceipt) { openReceiptPrint(ds.printReceipt); return; }
    if (ds.delMark) {
      try { await deleteExamMark(ds.delMark); showToast('Mark deleted.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.delNotice) {
      try { await deleteNotice(ds.delNotice); showToast('Notice deleted.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.delTt) {
      try { await deleteTimetableSlot(ds.delTt); showToast('Period removed.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.delHw) {
      try { await deleteHomework(ds.delHw); showToast('Homework deleted.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.delApproved) {
      try { await deleteApprovedTeacher(ds.delApproved); showToast('Removed.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.delCode) {
      try { await deleteTeacherInviteCode(ds.delCode); showToast('Invite code removed.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
      return;
    }
    if (ds.revokeTeacher && confirm('Revoke Teacher access for this user? They will lose all staff privileges immediately.')) {
      try { await revokeTeacherRole(ds.revokeTeacher); showToast('Teacher access revoked.', 'success'); await refreshAllData(); }
      catch (err) { showToast(err.message, 'error'); }
    }
  });

  // Network resilience: notify cleanly on offline/online transitions
  window.addEventListener('offline', () => showToast('You are offline. Live changes require an internet connection.', 'error'));
  window.addEventListener('online', () => { showToast('Back online! Syncing data...', 'success'); refreshAllData(); });

  // Fees
  document.getElementById('setFeeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('setFeeBtn');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await upsertFeeRecord({
        student_id: document.getElementById('feeStudentSelect').value,
        total_fee: document.getElementById('feeTotalInput').value,
        due_date: document.getElementById('feeDueInput').value,
      });
      showToast('Fee structure saved!', 'success');
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('recordPaymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('recordPayBtn');
    setButtonLoading(btn, true, 'Recording...');
    try {
      const res = await recordFeePayment({
        student_id: document.getElementById('payStudentSelect').value,
        amount: document.getElementById('payAmountInput').value,
        payment_mode: document.getElementById('payModeSelect').value,
        remarks: document.getElementById('payRemarksInput').value,
      });
      showToast(`Payment recorded! Receipt: ${res.receipt_no}`, 'success');
      document.getElementById('recordPaymentForm').reset();
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // Attendance
  document.getElementById('saveAttBtn').addEventListener('click', async () => {
    const btn = document.getElementById('saveAttBtn');
    const attDate = document.getElementById('attDateInput').value;
    const rows = Array.from(document.querySelectorAll('.att-status-select')).map((sel) => ({
      student_id: sel.dataset.studentId,
      att_date: attDate,
      status: sel.value,
    }));
    if (rows.length === 0) return showToast('No students to mark.', 'error');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await markAttendanceBatch(rows);
      showToast(`Attendance saved for ${rows.length} student(s)!`, 'success');
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // Marks & Report Card
  document.getElementById('addMarkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const obt = Number(document.getElementById('markObtainedInput').value);
    const mx = Number(document.getElementById('markMaxInput').value);
    if (!Number.isFinite(obt) || !Number.isFinite(mx) || obt < 0 || mx <= 0 || obt > mx) {
      showToast('Marks obtained must be between 0 and Max Marks.', 'error');
      return;
    }
    const btn = document.getElementById('addMarkBtn');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await addExamMark({
        student_id: document.getElementById('markStudentSelect').value,
        exam_name: document.getElementById('markExamInput').value,
        subject: document.getElementById('markSubjectInput').value,
        marks_obtained: document.getElementById('markObtainedInput').value,
        max_marks: document.getElementById('markMaxInput').value,
        remarks: document.getElementById('markRemarksInput').value,
      });
      showToast('Marks saved!', 'success');
      document.getElementById('addMarkForm').reset();
      document.getElementById('markMaxInput').value = 100;
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('printReportCardBtn').addEventListener('click', () => {
    openReportCardPrint(document.getElementById('reportCardStudentSelect').value);
  });
  document.getElementById('doPrintBtn').addEventListener('click', () => window.print());
  document.getElementById('closePrintModal').addEventListener('click', () => { document.getElementById('printModalBackdrop').hidden = true; });

  // Bulk Student CSV Template & Import
  document.getElementById('downloadCsvTemplateBtn').addEventListener('click', () => {
    const sample = toSafeCsv(
      ['roll_number', 'full_name', 'student_class', 'section', 'email', 'guardian_name', 'parent_phone', 'total_fee'],
      [
        ['SCH-2026-201', 'Aarav Sharma', 'Class 10', 'A', 'aarav.201@school.edu', 'Rajesh Sharma', '9876543210', '24000'],
        ['SCH-2026-202', 'Ananya Verma', 'Class 10', 'A', 'ananya.202@school.edu', 'Sunil Verma', '9876501234', '24000'],
      ]
    );
    downloadFile('schoolsync-students-template.csv', sample, 'text/csv;charset=utf-8');
    showToast('Sample CSV template downloaded!', 'success');
  });

  const csvInput = document.getElementById('bulkCsvInput');
  document.getElementById('bulkImportCsvBtn').addEventListener('click', () => csvInput.click());
  csvInput.addEventListener('change', async () => {
    const file = csvInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.length < 2) throw new Error('CSV must include a header row and at least 1 student row.');
      const header = parsed[0].map((h) => h.toLowerCase().replace(/\s+/g, '_'));
      const idx = (name) => header.indexOf(name);
      const reqCols = ['roll_number', 'full_name', 'student_class', 'email'];
      const missingCols = reqCols.filter((c) => idx(c) === -1);
      if (missingCols.length > 0) throw new Error(`Missing CSV columns: ${missingCols.join(', ')}`);

      const rows = [];
      for (let i = 1; i < parsed.length; i++) {
        const r = parsed[i];
        const roll = r[idx('roll_number')] || '';
        const name = r[idx('full_name')] || '';
        const cls = r[idx('student_class')] || '';
        const email = r[idx('email')] || '';
        if (!roll || !name || !cls || !email.includes('@')) continue;
        rows.push({
          roll_number: roll,
          full_name: name,
          student_class: cls,
          section: idx('section') !== -1 ? (r[idx('section')] || 'A') : 'A',
          email,
          guardian_name: idx('guardian_name') !== -1 ? r[idx('guardian_name')] : '',
          parent_phone: idx('parent_phone') !== -1 ? r[idx('parent_phone')] : '',
          total_fee: idx('total_fee') !== -1 ? Number(r[idx('total_fee')] || 0) : 0,
        });
      }
      if (rows.length === 0) throw new Error('No valid student rows found in CSV.');
      const imported = await bulkImportStudents(rows);
      showToast(`Imported ${imported.length} student(s) successfully!`, 'success');
      await refreshAllData();
    } catch (err) {
      showToast(err.message || 'CSV import failed.', 'error');
    } finally {
      csvInput.value = '';
    }
  });

  // Timetable & Homework
  document.getElementById('acadClassFilter').addEventListener('change', renderAcademics);

  document.getElementById('timetableForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('addTtBtn');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await createTimetableSlot({
        student_class: document.getElementById('ttClass').value,
        section: document.getElementById('ttSection').value,
        day_of_week: document.getElementById('ttDay').value,
        period_time: document.getElementById('ttTime').value,
        subject: document.getElementById('ttSubject').value,
        teacher_name: document.getElementById('ttTeacher').value,
      });
      showToast('Timetable period saved!', 'success');
      document.getElementById('ttTime').value = '';
      document.getElementById('ttSubject').value = '';
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('homeworkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('addHwBtn');
    setButtonLoading(btn, true, 'Publishing...');
    try {
      await createHomework({
        student_class: document.getElementById('hwClass').value,
        section: document.getElementById('hwSection').value,
        due_date: document.getElementById('hwDue').value,
        subject: document.getElementById('hwSubject').value,
        title: document.getElementById('hwTitle').value,
        description: document.getElementById('hwDesc').value,
      });
      showToast('Homework published!', 'success');
      document.getElementById('homeworkForm').reset();
      document.getElementById('hwDue').value = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // PWA Service Worker & Install App Prompt
  let deferredPrompt = null;
  const installBtn = document.getElementById('installAppBtn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.hidden = true;
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Notices
  document.getElementById('noticeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('postNoticeBtn');
    setButtonLoading(btn, true, 'Publishing...');
    try {
      await createNotice({
        title: document.getElementById('noticeTitle').value,
        body: document.getElementById('noticeBody').value,
        target_class: document.getElementById('noticeTargetClass').value,
        author_role: state.profile.role,
      });
      showToast('Notice published!', 'success');
      document.getElementById('noticeForm').reset();
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // Parent Link
  document.getElementById('parentLinkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const gate = parentLinkLimiter.check();
    if (!gate.allowed) { showToast(`Too many attempts. Wait ${gate.waitSeconds}s.`, 'error'); return; }
    const btn = document.getElementById('linkBtn');
    setButtonLoading(btn, true, 'Linking...');
    try {
      const res = await linkParentToStudent(
        document.getElementById('linkRoll').value,
        document.getElementById('linkCode').value
      );
      parentLinkLimiter.reset();
      showToast(`Linked to ${res.student_name}!`, 'success');
      document.getElementById('parentLinkForm').reset();
      await refreshAllData();
    } catch (err) { parentLinkLimiter.recordFailure(); showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // Admin: Pre-Approved Teachers & Invite Codes
  document.getElementById('approveTeacherForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('approveTeacherBtn');
    setButtonLoading(btn, true, 'Adding...');
    try {
      await addApprovedTeacher({
        email: document.getElementById('appTeachEmail').value,
        full_name: document.getElementById('appTeachName').value,
        subject: document.getElementById('appTeachSubject').value,
      });
      showToast('Pre-approved teacher email added!', 'success');
      document.getElementById('approveTeacherForm').reset();
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('genCodeBtn').addEventListener('click', () => {
    document.getElementById('invCodeInput').value = generateInviteCode();
  fillSelect(document.getElementById('ttClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('ttSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('ttDay'), SCHOOL_DAYS);
  fillSelect(document.getElementById('hwClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('hwSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('acadClassFilter'), SCHOOL_CLASSES, 'All Classes');
  document.getElementById('hwDue').value = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
  });

  document.getElementById('inviteCodeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('createCodeBtn');
    setButtonLoading(btn, true, 'Saving...');
    try {
      const hrs = Number(document.getElementById('invExpirySelect').value || 0);
      const expires_at = hrs > 0 ? new Date(Date.now() + hrs * 3600 * 1000).toISOString() : null;
      await createTeacherInviteCode({
        code: document.getElementById('invCodeInput').value,
        label: document.getElementById('invLabelInput').value,
        expires_at,
      });
      showToast('Secret Teacher Invite Code created!', 'success');
      document.getElementById('invLabelInput').value = '';
      document.getElementById('invCodeInput').value = generateInviteCode();
  fillSelect(document.getElementById('ttClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('ttSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('ttDay'), SCHOOL_DAYS);
  fillSelect(document.getElementById('hwClass'), SCHOOL_CLASSES);
  fillSelect(document.getElementById('hwSection'), SCHOOL_SECTIONS);
  fillSelect(document.getElementById('acadClassFilter'), SCHOOL_CLASSES, 'All Classes');
  document.getElementById('hwDue').value = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
      await refreshAllData();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  // Admin Audit Filters & Safe CSV/JSON Backups
  document.getElementById('auditSearchInput').addEventListener('input', renderAuditLogs);
  document.getElementById('auditActionFilter').addEventListener('change', renderAuditLogs);

  const stamp = () => new Date().toISOString().slice(0, 10);
  document.getElementById('exportStudentsCsvBtn').addEventListener('click', () => {
    const csv = toSafeCsv(
      ['Roll Number', 'Full Name', 'Class', 'Section', 'Email', 'Guardian', 'Phone', 'Total Fee', 'Paid', 'Pending', 'Fee Status'],
      state.students.map((s) => {
        const fs = computeFeeStatus(s.fee);
        return [s.roll_number, s.full_name, s.student_class, s.section, s.email, s.guardian_name || '', s.parent_phone || '', fs.total, fs.paid, fs.pending, fs.status];
      })
    );
    downloadFile(`schoolsync-students-${stamp()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Students CSV exported!', 'success');
  });

  document.getElementById('exportPaymentsCsvBtn').addEventListener('click', () => {
    const csv = toSafeCsv(
      ['Receipt No', 'Date', 'Student', 'Roll Number', 'Amount', 'Mode', 'Remarks'],
      state.payments.map((p) => [p.receipt_no, formatDateTime(p.paid_at), p.students?.full_name || '', p.students?.roll_number || '', p.amount, p.payment_mode, p.remarks || ''])
    );
    downloadFile(`schoolsync-fee-ledger-${stamp()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Fee Ledger CSV exported!', 'success');
  });

  document.getElementById('exportMarksCsvBtn').addEventListener('click', () => {
    const csv = toSafeCsv(
      ['Student', 'Roll Number', 'Exam', 'Subject', 'Marks Obtained', 'Max Marks', 'Remarks'],
      state.marks.map((m) => [m.students?.full_name || '', m.students?.roll_number || '', m.exam_name, m.subject, m.marks_obtained, m.max_marks, m.remarks || ''])
    );
    downloadFile(`schoolsync-marks-${stamp()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Exam Marks CSV exported!', 'success');
  });

  document.getElementById('exportLogsCsvBtn').addEventListener('click', () => {
    const csv = toSafeCsv(
      ['Timestamp', 'Role', 'Action', 'Details'],
      state.logs.map((l) => [l.created_at, l.actor_role || 'system', l.action, l.details || ''])
    );
    downloadFile(`schoolsync-audit-logs-${stamp()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Audit Logs CSV exported!', 'success');
  });

  document.getElementById('exportFullBackupBtn').addEventListener('click', () => {
    const snapshot = {
      exported_at: new Date().toISOString(),
      version: '1.2.0',
      students: state.students,
      fee_payments: state.payments,
      attendance: state.attendance,
      exam_marks: state.marks,
      notices: state.notices,
      users: state.users,
      audit_logs: state.logs,
    };
    downloadFile(`schoolsync-full-backup-${stamp()}.json`, JSON.stringify(snapshot, null, 2), 'application/json;charset=utf-8');
    showToast('Full school backup downloaded!', 'success');
  });

  // Settings
  document.getElementById('changePassForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPw = document.getElementById('newPassInput').value;
    const pwCheck = validateStrongPassword(newPw);
    if (!pwCheck.ok) { showToast(pwCheck.message, 'error'); return; }
    const btn = document.getElementById('changePassBtn');
    setButtonLoading(btn, true, 'Updating...');
    try {
      await updateUserPassword(newPw);
      showToast('Password updated!', 'success');
      document.getElementById('changePassForm').reset();
    } catch (err) { showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('claimTeacherForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const gate = codeLimiter.check();
    if (!gate.allowed) { showToast(`Too many attempts. Wait ${gate.waitSeconds}s.`, 'error'); return; }
    const btn = document.getElementById('claimCodeBtn');
    setButtonLoading(btn, true, 'Verifying...');
    try {
      await claimTeacherWithCode(document.getElementById('claimCodeInput').value);
      codeLimiter.reset();
      showToast('Teacher role activated! Reloading...', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (err) { codeLimiter.recordFailure(); showToast(err.message, 'error'); }
    finally { setButtonLoading(btn, false); }
  });

  document.getElementById('claimAdminBtn').addEventListener('click', async () => {
    if (!confirm('Claim the single School Admin role for this account? Only ONE admin can exist.')) return;
    try {
      await claimInitialAdmin();
      showToast('Single Admin role claimed! Reloading...', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (err) { showToast(err.message, 'error'); }
  });
}

async function boot() {
  populateStaticDropdowns();
  bindEvents();
  const auth = await requireAuth();
  if (!auth) return;

  // Claim any pending teacher invite code saved before email confirmation
  const pendingCode = sessionStorage.getItem('schoolsync_pending_teacher_code');
  if (pendingCode) {
    sessionStorage.removeItem('schoolsync_pending_teacher_code');
    try {
      await claimTeacherWithCode(pendingCode);
      window.location.reload();
      return;
    } catch {
      // Ignore if invalid or already claimed
    }
  }

  state.profile = auth.profile;
  applyRoleVisibility();
  await refreshAllData();
}

boot();
