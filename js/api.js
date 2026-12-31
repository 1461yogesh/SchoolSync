import { getSupabase } from './supabase.js';

// ---- STUDENTS ----
export async function listStudents() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('students')
    .select('*, fee_records(total_fee, paid_amount, due_date, academic_year)')
    .order('student_class', { ascending: true })
    .order('roll_number', { ascending: true });
  if (error) throw error;
  return (data || []).map((s) => ({
    ...s,
    fee: Array.isArray(s.fee_records) ? s.fee_records[0] || null : s.fee_records || null,
  }));
}

export async function createStudent(payload) {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('students')
    .insert([{
      full_name: payload.full_name.trim(),
      roll_number: payload.roll_number.trim(),
      student_class: payload.student_class,
      section: payload.section || 'A',
      email: payload.email.trim().toLowerCase(),
      guardian_name: payload.guardian_name?.trim() || null,
      parent_phone: payload.parent_phone?.trim() || null,
      date_of_birth: payload.date_of_birth || null,
      blood_group: payload.blood_group?.trim() || null,
      address: payload.address?.trim() || null,
    }])
    .select()
    .single();
  if (error) throw error;

  if (Number(payload.total_fee) > 0) {
    await upsertFeeRecord({
      student_id: data.id,
      total_fee: Number(payload.total_fee),
      due_date: payload.due_date || null,
      academic_year: payload.academic_year || '2026-27',
    });
  }
  return data;
}

export async function updateStudent(id, payload) {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('students')
    .update({
      full_name: payload.full_name.trim(),
      roll_number: payload.roll_number.trim(),
      student_class: payload.student_class,
      section: payload.section || 'A',
      email: payload.email.trim().toLowerCase(),
      guardian_name: payload.guardian_name?.trim() || null,
      parent_phone: payload.parent_phone?.trim() || null,
      date_of_birth: payload.date_of_birth || null,
      blood_group: payload.blood_group?.trim() || null,
      address: payload.address?.trim() || null,
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteStudent(id) {
  const sb = getSupabase();
  const { error } = await sb.from('students').delete().eq('id', id);
  if (error) throw error;
}

// ---- FEES & PAYMENTS (Admin + Teacher write; Student + Parent read own) ----
export async function upsertFeeRecord({ student_id, total_fee, paid_amount, due_date, academic_year }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const row = {
    student_id,
    total_fee: Number(total_fee || 0),
    due_date: due_date || null,
    academic_year: academic_year || '2026-27',
    updated_by: userRes?.user?.id || null,
  };
  if (paid_amount !== undefined && paid_amount !== null) {
    row.paid_amount = Number(paid_amount);
  }
  const { data, error } = await sb
    .from('fee_records')
    .upsert([row], { onConflict: 'student_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function recordFeePayment({ student_id, amount, payment_mode, remarks }) {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('record_fee_payment', {
    p_student_id: student_id,
    p_amount: Number(amount),
    p_payment_mode: payment_mode,
    p_remarks: remarks || null,
  });
  if (error) throw error;
  return data;
}

export async function listFeePayments(studentId = null) {
  const sb = getSupabase();
  let q = sb
    .from('fee_payments')
    .select('*, students(full_name, roll_number, student_class, section)')
    .order('paid_at', { ascending: false })
    .limit(100);
  if (studentId) q = q.eq('student_id', studentId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// ---- ATTENDANCE ----
export async function listAttendance(studentId = null) {
  const sb = getSupabase();
  let q = sb
    .from('attendance')
    .select('*, students(full_name, roll_number, student_class, section)')
    .order('att_date', { ascending: false })
    .limit(250);
  if (studentId) q = q.eq('student_id', studentId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function markAttendanceBatch(records) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const uid = userRes?.user?.id || null;
  const rows = records.map((r) => ({
    student_id: r.student_id,
    att_date: r.att_date,
    status: r.status,
    marked_by: uid,
  }));
  const { error } = await sb
    .from('attendance')
    .upsert(rows, { onConflict: 'student_id,att_date' });
  if (error) throw error;
}

// ---- EXAM MARKS ----
export async function listMarks(studentId = null) {
  const sb = getSupabase();
  let q = sb
    .from('exam_marks')
    .select('*, students(full_name, roll_number, student_class, section)')
    .order('created_at', { ascending: false })
    .limit(250);
  if (studentId) q = q.eq('student_id', studentId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function addExamMark({ student_id, exam_name, subject, marks_obtained, max_marks, remarks }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('exam_marks')
    .insert([{
      student_id,
      exam_name: exam_name.trim(),
      subject: subject.trim(),
      marks_obtained: Number(marks_obtained),
      max_marks: Number(max_marks || 100),
      remarks: remarks?.trim() || null,
      entered_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteExamMark(id) {
  const sb = getSupabase();
  const { error } = await sb.from('exam_marks').delete().eq('id', id);
  if (error) throw error;
}

// ---- NOTICES & REMARKS ----
export async function listNotices() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('notices')
    .select('*, students(full_name, roll_number)')
    .order('created_at', { ascending: false })
    .limit(150);
  if (error) throw error;
  return data || [];
}

export async function createNotice({ title, body, target_class, student_id, author_role }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('notices')
    .insert([{
      title: title.trim(),
      body: body.trim(),
      target_class: target_class || 'ALL',
      student_id: student_id || null,
      author_role: author_role === 'admin' ? 'admin' : 'teacher',
      created_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteNotice(id) {
  const sb = getSupabase();
  const { error } = await sb.from('notices').delete().eq('id', id);
  if (error) throw error;
}

// ---- PARENT LINKING ----
export async function linkParentToStudent(rollNumber, linkCode) {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('link_parent_to_student', {
    p_roll_number: rollNumber.trim(),
    p_link_code: linkCode.trim(),
  });
  if (error) throw error;
  return data;
}

// ---- ADMIN CONTROLS (Single Admin only) ----
export async function listApprovedTeachers() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('approved_teachers')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function addApprovedTeacher({ email, full_name, subject }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('approved_teachers')
    .insert([{
      email: email.trim().toLowerCase(),
      full_name: full_name?.trim() || null,
      subject: subject?.trim() || null,
      added_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteApprovedTeacher(id) {
  const sb = getSupabase();
  const { error } = await sb.from('approved_teachers').delete().eq('id', id);
  if (error) throw error;
}

export async function listTeacherInviteCodes() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('teacher_invite_codes')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createTeacherInviteCode({ code, label, expires_at }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('teacher_invite_codes')
    .insert([{
      code: code.trim().toUpperCase(),
      label: label?.trim() || null,
      expires_at: expires_at || null,
      created_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTeacherInviteCode(id) {
  const sb = getSupabase();
  const { error } = await sb.from('teacher_invite_codes').delete().eq('id', id);
  if (error) throw error;
}

export async function listStaffProfiles() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('profiles')
    .select('id, email, full_name, role, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listActivityLogs() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(150);
  if (error) throw error;
  return data || [];
}

export async function revokeTeacherRole(userId) {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('revoke_teacher_role', { p_user_id: userId });
  if (error) throw error;
  return data;
}
// ---- BULK CSV STUDENT IMPORT (Admin & Teacher, max 200 rows per batch) ----
export async function bulkImportStudents(rows) {
  const sb = getSupabase();
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('No valid student rows found.');
  if (rows.length > 200) throw new Error('Maximum 200 students can be imported at once.');

  // Deduplicate by roll_number & email within the same CSV batch to prevent PostgreSQL ON CONFLICT collision
  const seenRolls = new Set();
  const seenEmails = new Set();
  const cleanRows = [];
  for (const r of rows) {
    const roll = String(r.roll_number || '').trim();
    const email = String(r.email || '').trim().toLowerCase();
    const rollKey = roll.toUpperCase();
    if (!roll || !email || !email.includes('@') || seenRolls.has(rollKey) || seenEmails.has(email)) continue;
    seenRolls.add(rollKey);
    seenEmails.add(email);
    cleanRows.push({
      full_name: String(r.full_name || '').trim(),
      roll_number: roll,
      student_class: String(r.student_class || '').trim(),
      section: (String(r.section || 'A')).trim().toUpperCase().slice(0, 10),
      email,
      guardian_name: r.guardian_name?.trim() || null,
      parent_phone: r.parent_phone?.trim() || null,
    });
  }
  if (cleanRows.length === 0) throw new Error('No unique valid student rows found.');

  const { data, error } = await sb
    .from('students')
    .upsert(cleanRows, { onConflict: 'roll_number' })
    .select();
  if (error) throw error;

  // Optionally set initial total_fee for imported rows that included a fee amount
  const feeByRoll = new Map(rows.filter((r) => Number(r.total_fee) > 0).map((r) => [r.roll_number.trim(), Number(r.total_fee)]));
  if (feeByRoll.size > 0 && Array.isArray(data)) {
    const { data: userRes } = await sb.auth.getUser();
    const uid = userRes?.user?.id || null;
    const feeRows = data
      .filter((s) => feeByRoll.has(s.roll_number))
      .map((s) => ({
        student_id: s.id,
        total_fee: feeByRoll.get(s.roll_number),
        academic_year: '2026-27',
        updated_by: uid,
      }));
    if (feeRows.length > 0) {
      await sb.from('fee_records').upsert(feeRows, { onConflict: 'student_id' });
    }
  }
  return data || [];
}

// ---- TIMETABLE ----
export async function listTimetable() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('timetable')
    .select('*')
    .order('student_class', { ascending: true })
    .order('period_time', { ascending: true })
    .limit(300);
  if (error) throw error;
  return data || [];
}

export async function createTimetableSlot({ student_class, section, day_of_week, period_time, subject, teacher_name }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('timetable')
    .insert([{
      student_class,
      section: section || 'A',
      day_of_week,
      period_time: period_time.trim(),
      subject: subject.trim(),
      teacher_name: teacher_name?.trim() || null,
      created_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTimetableSlot(id) {
  const sb = getSupabase();
  const { error } = await sb.from('timetable').delete().eq('id', id);
  if (error) throw error;
}

// ---- HOMEWORK & ASSIGNMENTS ----
export async function listHomework() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('homework')
    .select('*')
    .order('due_date', { ascending: true })
    .limit(150);
  if (error) throw error;
  return data || [];
}

export async function createHomework({ student_class, section, subject, title, description, due_date }) {
  const sb = getSupabase();
  const { data: userRes } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('homework')
    .insert([{
      student_class,
      section: section || 'A',
      subject: subject.trim(),
      title: title.trim(),
      description: description.trim(),
      due_date,
      created_by: userRes?.user?.id || null,
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteHomework(id) {
  const sb = getSupabase();
  const { error } = await sb.from('homework').delete().eq('id', id);
  if (error) throw error;
}
