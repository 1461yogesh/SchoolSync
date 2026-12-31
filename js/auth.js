import { getSupabase } from './supabase.js';
import { routeUrl, absoluteRouteUrl, ROLE_LABELS } from './config.js';

export async function getSession() {
  const sb = getSupabase();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getMyProfile() {
  const sb = getSupabase();
  const session = await getSession();
  if (!session?.user) return null;

  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function requireAuth() {
  const session = await getSession();
  if (!session?.user) {
    window.location.replace(routeUrl('login/'));
    return null;
  }
  // Auto-promote if email was pre-approved or if a pending teacher invite code was saved during signup
  const sb = getSupabase();
  try {
    await sb.rpc('claim_teacher_if_preapproved');
  } catch {
    // Non-fatal
  }
  const pendingCode = sessionStorage.getItem('schoolsync_pending_teacher_code');
  if (pendingCode) {
    sessionStorage.removeItem('schoolsync_pending_teacher_code');
    try {
      await sb.rpc('claim_teacher_with_code', { p_code: pendingCode });
    } catch {
      // Non-fatal; user can re-enter code in Settings
    }
  }
  const profile = await getMyProfile();
  if (!profile) {
    await sb.auth.signOut();
    window.location.replace(routeUrl('login/'));
    return null;
  }
  return { session, user: session.user, profile };
}

export async function redirectIfAuthenticated() {
  try {
    const session = await getSession();
    if (session?.user) {
      window.location.replace(routeUrl('dashboard/'));
    }
  } catch {
    // Supabase not configured yet; let page render warning cleanly
  }
}

export async function signInWithRole(email, password, expectedRole) {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;

  // Check if pre-approved teacher email should auto-upgrade
  if (expectedRole === 'teacher') {
    try {
      await sb.rpc('claim_teacher_if_preapproved');
    } catch {
      // Ignore if not pre-approved
    }
  }

  const { data: profile, error: profErr } = await sb
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profErr) throw profErr;
  if (!profile) {
    await sb.auth.signOut();
    throw new Error('User profile not found. Please contact school administrator.');
  }

  if (expectedRole && profile.role !== expectedRole) {
    await sb.auth.signOut();
    const actualLabel = ROLE_LABELS[profile.role] || profile.role;
    const expectedLabel = ROLE_LABELS[expectedRole] || expectedRole;
    throw new Error(`Access denied: This account is registered as ${actualLabel}, not ${expectedLabel}. Please switch to the "${actualLabel}" login tab.`);
  }

  return { user: data.user, profile };
}

export async function signUpStudent({ fullName, email, password, rollNumber, studentClass, section, guardianName, parentPhone }) {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: absoluteRouteUrl('dashboard/'),
      data: {
        full_name: fullName.trim(),
        requested_role: 'student',
        roll_number: rollNumber.trim(),
        student_class: studentClass,
        section: section || 'A',
        guardian_name: guardianName?.trim() || '',
        parent_phone: parentPhone?.trim() || '',
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signUpParent({ fullName, email, password, phone }) {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: absoluteRouteUrl('dashboard/'),
      data: {
        full_name: fullName.trim(),
        requested_role: 'parent',
        phone: phone?.trim() || '',
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signUpTeacher({ fullName, email, password, inviteCode }) {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: absoluteRouteUrl('dashboard/'),
      data: {
        full_name: fullName.trim(),
        requested_role: 'student', // Database trigger promotes to teacher ONLY if pre-approved or code is claimed
      },
    },
  });
  if (error) throw error;

  // If session is active immediately (email confirmation disabled) and invite code was given, claim teacher role now
  if (data.session && inviteCode && inviteCode.trim()) {
    const { error: claimErr } = await sb.rpc('claim_teacher_with_code', { p_code: inviteCode.trim() });
    if (claimErr) throw claimErr;
  } else if (inviteCode && inviteCode.trim()) {
    // Save temporarily in sessionStorage so after email confirmation / login it can be claimed
    sessionStorage.setItem('schoolsync_pending_teacher_code', inviteCode.trim());
  }

  return data;
}

export async function claimTeacherWithCode(code) {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('claim_teacher_with_code', { p_code: code.trim() });
  if (error) throw error;
  return data;
}

export async function claimInitialAdmin() {
  const sb = getSupabase();
  const { data, error } = await sb.rpc('claim_initial_admin');
  if (error) throw error;
  return data;
}

export async function signInWithGoogle() {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: absoluteRouteUrl('dashboard/'),
    },
  });
  if (error) throw error;
  return data;
}

export async function sendPasswordReset(email) {
  const sb = getSupabase();
  const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: absoluteRouteUrl('update-password/'),
  });
  if (error) throw error;
}

export async function updateUserPassword(newPassword) {
  const sb = getSupabase();
  const { data, error } = await sb.auth.updateUser({ password: newPassword });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  try {
    const sb = getSupabase();
    await sb.auth.signOut();
  } catch {
    // Always clear session redirect even if network drops
  } finally {
    sessionStorage.removeItem('schoolsync_pending_teacher_code');
    window.location.replace(routeUrl('login/'));
  }
}
