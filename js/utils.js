/**
 * SchoolSync v1.0 — Safe DOM, Formatting, Grade, Fee & Toast Utilities
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function computeFeeStatus(feeRecord) {
  const total = Number(feeRecord?.total_fee || 0);
  const paid = Number(feeRecord?.paid_amount || 0);
  const pending = Math.max(0, total - paid);
  if (total <= 0) return { total, paid, pending: 0, status: 'Not Set', badge: 'neutral' };
  if (pending <= 0) return { total, paid, pending: 0, status: 'Paid', badge: 'success' };
  const due = feeRecord?.due_date ? new Date(feeRecord.due_date) : null;
  const isOverdue = due && !Number.isNaN(due.getTime()) && due < new Date() && pending > 0;
  if (isOverdue) return { total, paid, pending, status: 'Overdue', badge: 'danger' };
  if (paid > 0) return { total, paid, pending, status: 'Partial', badge: 'warning' };
  return { total, paid, pending, status: 'Pending', badge: 'danger' };
}

export function computeGrade(pct) {
  const p = Number(pct || 0);
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B+';
  if (p >= 60) return 'B';
  if (p >= 50) return 'C';
  if (p >= 35) return 'D';
  return 'F';
}

export function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = 'TCH-';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function setButtonLoading(btn, loading, loadingText = 'Please wait...') {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.origText) btn.dataset.origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = loadingText;
  } else {
    btn.disabled = false;
    if (btn.dataset.origText) {
      btn.textContent = btn.dataset.origText;
      delete btn.dataset.origText;
    }
  }
}

export function showAlert(el, message, type = 'error') {
  if (!el) return;
  el.textContent = message;
  el.className = `alert alert-${type}`;
  el.hidden = false;
}

export function hideAlert(el) {
  if (!el) return;
  el.hidden = true;
  el.textContent = '';
}

export function showToast(message, type = 'info') {
  let stack = document.getElementById('toastStack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toastStack';
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 260);
  }, 3400);
}

export function initTheme() {
  const saved = localStorage.getItem('schoolsync_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  return saved;
}

export function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('schoolsync_theme', next);
  return next;
}
