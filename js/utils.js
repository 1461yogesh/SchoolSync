/**
 * SchoolSync v2.0 — Hardened DOM, Formatting, Grade, Fee, CSPRNG & Rate-Limit Utilities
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
  if (!Number.isFinite(num)) return '₹0';
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return escapeHtml(String(dateStr));
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function computeFeeStatus(feeRecord) {
  const total = Math.max(0, Number(feeRecord?.total_fee || 0));
  const paid = Math.max(0, Number(feeRecord?.paid_amount || 0));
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
  if (!Number.isFinite(p)) return 'F';
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B+';
  if (p >= 60) return 'B';
  if (p >= 50) return 'C';
  if (p >= 35) return 'D';
  return 'F';
}

/**
 * Unbiased CSPRNG integer in [0, max) using rejection sampling (eliminates modulo bias).
 */
export function secureRandomInt(max) {
  if (!Number.isInteger(max) || max <= 0 || max > 256) {
    throw new RangeError('max must be an integer between 1 and 256');
  }
  const limit = 256 - (256 % max);
  const buf = new Uint8Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'TCH-';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += chars[secureRandomInt(chars.length)];
  }
  return out;
}

/**
 * Client-side progressive exponential backoff rate limiter (defense-in-depth with DB limits).
 */
export function createRateLimiter(maxFreeAttempts = 5, baseCooldownMs = 4000) {
  let failures = 0;
  let blockedUntil = 0;
  return {
    check() {
      const now = Date.now();
      if (now < blockedUntil) {
        const secs = Math.ceil((blockedUntil - now) / 1000);
        return { allowed: false, waitSeconds: secs };
      }
      return { allowed: true, waitSeconds: 0 };
    },
    recordFailure() {
      failures += 1;
      if (failures >= maxFreeAttempts) {
        const exponent = Math.min(failures - maxFreeAttempts, 5);
        blockedUntil = Date.now() + baseCooldownMs * Math.pow(2, exponent);
      }
    },
    reset() {
      failures = 0;
      blockedUntil = 0;
    },
  };
}

export async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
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
  const saved = localStorage.getItem('schoolsync_theme') === 'dark' ? 'dark' : 'light';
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
export function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return escapeHtml(String(dateStr));
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}

/**
 * Enforces strong passwords: min 8 chars, at least 1 uppercase, 1 lowercase, and 1 digit.
 */
export function validateStrongPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) return { ok: false, message: 'Password must be at least 8 characters long.' };
  if (!/[A-Z]/.test(s)) return { ok: false, message: 'Password must include at least one uppercase letter (A-Z).' };
  if (!/[a-z]/.test(s)) return { ok: false, message: 'Password must include at least one lowercase letter (a-z).' };
  if (!/[0-9]/.test(s)) return { ok: false, message: 'Password must include at least one number (0-9).' };
  return { ok: true, message: '' };
}

/**
 * Neutralizes Excel/Sheets CSV Formula Injection (=, +, -, @, tab, CR) and quotes RFC-4180 cells.
 */
export function sanitizeCsvCell(val) {
  let s = String(val ?? '').replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(s)) {
    s = "'" + s;
  }
  if (/[",]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

export function toSafeCsv(headers, rows) {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function downloadFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Auto-logout after inactivity (protects shared school computers).
 */
export function setupIdleTimeout(timeoutMs, onTimeout) {
  let timer = null;
  const reset = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onTimeout();
    }, timeoutMs);
  };
  const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
  events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
  reset();
  return () => {
    if (timer) clearTimeout(timer);
    events.forEach((ev) => window.removeEventListener(ev, reset));
  };
}
/**
 * RFC-4180 CSV parser supporting quoted fields, escaped quotes, BOM, and CRLF/LF.
 */
export function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && clean[i + 1] === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}
