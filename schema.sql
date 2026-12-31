-- ============================================================
-- SchoolSync v2.2 — Hardened Supabase PostgreSQL Schema
-- 4-Role School ERP (Single Admin, Teacher, Student, Parent)
-- Security Hardening:
--   * Partial unique index + advisory lock enforcing 1 Admin only
--   * DB-level RPC rate limiting (5 fails / 15 min) on Invite & Parent codes
--   * Immutable append-only fee_payments & activity_logs
--   * Non-recursive RLS on profiles (via get_my_role())
--   * marks_obtained <= max_marks CHECK constraint
--   * Explicit REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon
--   * Pinned SET search_path = public on every function
-- ============================================================
-- Run this entire script in: Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. PROFILES TABLE
CREATE TABLE IF NOT EXISTS public.profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       TEXT UNIQUE NOT NULL,
  full_name   TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 160),
  role        TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'teacher', 'student', 'parent')),
  phone       TEXT CHECK (char_length(phone) <= 30),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- STRICT SINGLE-ADMIN ENFORCEMENT: Only ONE admin row can ever exist
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_single_admin
  ON public.profiles ((role))
  WHERE role = 'admin';

-- 2. RPC RATE LIMITS TABLE (Protects Invite Code & Parent Link Code against brute-force)
CREATE TABLE IF NOT EXISTS public.rpc_rate_limits (
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action_name  TEXT NOT NULL CHECK (char_length(action_name) <= 60),
  attempts     INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, action_name)
);

-- 3. TEACHER ONBOARDING TABLES (Pre-Approved Email + Secret Invite Codes)
CREATE TABLE IF NOT EXISTS public.approved_teachers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT UNIQUE NOT NULL,
  full_name     TEXT CHECK (char_length(full_name) <= 160),
  subject       TEXT CHECK (char_length(subject) <= 120),
  added_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  claimed       BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.teacher_invite_codes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code          TEXT UNIQUE NOT NULL CHECK (char_length(code) BETWEEN 6 AND 40),
  label         TEXT CHECK (char_length(label) <= 120),
  created_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_at       TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- 4. STUDENTS TABLE (School-specific: Class + Section, Guardian, Parent Link Code)
CREATE TABLE IF NOT EXISTS public.students (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name         TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 160),
  roll_number       TEXT UNIQUE NOT NULL CHECK (char_length(roll_number) BETWEEN 1 AND 40),
  student_class     TEXT NOT NULL CHECK (char_length(student_class) BETWEEN 1 AND 30),
  section           TEXT NOT NULL DEFAULT 'A' CHECK (char_length(section) BETWEEN 1 AND 10),
  email             TEXT UNIQUE NOT NULL,
  guardian_name     TEXT CHECK (char_length(guardian_name) <= 160),
  parent_phone      TEXT CHECK (char_length(parent_phone) <= 30),
  date_of_birth     DATE,
  blood_group       TEXT CHECK (char_length(blood_group) <= 10),
  address           TEXT CHECK (char_length(address) <= 400),
  parent_link_code  TEXT UNIQUE NOT NULL DEFAULT ('PAR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_class_sec ON public.students(student_class, section);
CREATE INDEX IF NOT EXISTS idx_students_user_id ON public.students(user_id);

-- 5. PARENT-STUDENT LINKING TABLE
CREATE TABLE IF NOT EXISTS public.parent_student_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (parent_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_parent_links_parent ON public.parent_student_links(parent_id);
CREATE INDEX IF NOT EXISTS idx_parent_links_student ON public.parent_student_links(student_id);

-- 6. FEE RECORDS & IMMUTABLE PAYMENT RECEIPTS (Admin & Teacher)
CREATE TABLE IF NOT EXISTS public.fee_records (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID UNIQUE NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year TEXT NOT NULL DEFAULT '2026-27' CHECK (char_length(academic_year) <= 20),
  total_fee     NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_fee >= 0 AND total_fee <= 10000000),
  paid_amount   NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= 10000000),
  due_date      DATE,
  updated_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fee_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  amount        NUMERIC(10, 2) NOT NULL CHECK (amount > 0 AND amount <= 10000000),
  payment_mode  TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque')),
  receipt_no    TEXT UNIQUE NOT NULL DEFAULT ('RCP-' || to_char(NOW(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5))),
  remarks       TEXT CHECK (char_length(remarks) <= 250),
  recorded_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_payments_student ON public.fee_payments(student_id);

-- 7. ATTENDANCE TABLE
CREATE TABLE IF NOT EXISTS public.attendance (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  att_date    DATE NOT NULL DEFAULT CURRENT_DATE,
  status      TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late')),
  marked_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (student_id, att_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_student ON public.attendance(student_id, att_date DESC);

-- 8. EXAM MARKS TABLE (Enforces marks_obtained <= max_marks)
CREATE TABLE IF NOT EXISTS public.exam_marks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  exam_name       TEXT NOT NULL CHECK (char_length(exam_name) BETWEEN 1 AND 80),
  subject         TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 80),
  marks_obtained  NUMERIC(6, 2) NOT NULL CHECK (marks_obtained >= 0),
  max_marks       NUMERIC(6, 2) NOT NULL DEFAULT 100 CHECK (max_marks > 0 AND max_marks <= 1000),
  remarks         TEXT CHECK (char_length(remarks) <= 200),
  entered_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT chk_marks_within_max CHECK (marks_obtained <= max_marks)
);

-- Safe migration if upgrading from v1.0
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_marks_within_max'
  ) THEN
    ALTER TABLE public.exam_marks ADD CONSTRAINT chk_marks_within_max CHECK (marks_obtained <= max_marks);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_exam_marks_student ON public.exam_marks(student_id);

-- 9. NOTICES & TEACHER REMARKS TABLE
CREATE TABLE IF NOT EXISTS public.notices (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body          TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  target_class  TEXT NOT NULL DEFAULT 'ALL' CHECK (char_length(target_class) <= 30),
  student_id    UUID REFERENCES public.students(id) ON DELETE CASCADE,
  created_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  author_role   TEXT NOT NULL DEFAULT 'teacher' CHECK (author_role IN ('admin', 'teacher')),
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- 10. ACTIVITY LOGS (Append-only audit trail)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role  TEXT,
  action      TEXT NOT NULL CHECK (char_length(action) <= 100),
  details     TEXT CHECK (char_length(details) <= 400),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs(created_at DESC);

-- 11. TIMETABLE TABLE (Class-wise weekly schedule)
CREATE TABLE IF NOT EXISTS public.timetable (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_class TEXT NOT NULL CHECK (char_length(student_class) BETWEEN 1 AND 30),
  section       TEXT NOT NULL DEFAULT 'A' CHECK (char_length(section) BETWEEN 1 AND 10),
  day_of_week   TEXT NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')),
  period_time   TEXT NOT NULL CHECK (char_length(period_time) BETWEEN 1 AND 40),
  subject       TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 80),
  teacher_name  TEXT CHECK (char_length(teacher_name) <= 120),
  created_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_timetable_class_day ON public.timetable(student_class, section, day_of_week);

-- 12. HOMEWORK & ASSIGNMENTS TABLE
CREATE TABLE IF NOT EXISTS public.homework (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_class TEXT NOT NULL CHECK (char_length(student_class) BETWEEN 1 AND 30),
  section       TEXT NOT NULL DEFAULT 'A' CHECK (char_length(section) BETWEEN 1 AND 10),
  subject       TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 80),
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description   TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 1500),
  due_date      DATE NOT NULL,
  created_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_homework_class_due ON public.homework(student_class, section, due_date DESC);

-- ============================================================
-- HELPER FUNCTIONS (All SECURITY DEFINER + pinned search_path)
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'teacher')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_student(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = p_student_id AND s.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.parent_student_links l
      WHERE l.student_id = p_student_id AND l.parent_id = auth.uid()
    );
$$;

-- DB-level sliding-window rate limiter for sensitive code-verification RPCs
CREATE OR REPLACE FUNCTION public.check_rpc_rate_limit(
  p_action TEXT,
  p_max_attempts INTEGER DEFAULT 5,
  p_window_seconds INTEGER DEFAULT 900
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_row     public.rpc_rate_limits%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO public.rpc_rate_limits (user_id, action_name, attempts, window_start)
  VALUES (v_uid, p_action, 0, NOW())
  ON CONFLICT (user_id, action_name) DO NOTHING;

  SELECT * INTO v_row
  FROM public.rpc_rate_limits
  WHERE user_id = v_uid AND action_name = p_action
  FOR UPDATE;

  IF EXTRACT(EPOCH FROM (NOW() - v_row.window_start)) > p_window_seconds THEN
    UPDATE public.rpc_rate_limits
    SET attempts = 1, window_start = NOW()
    WHERE user_id = v_uid AND action_name = p_action;
    RETURN;
  END IF;

  IF v_row.attempts >= p_max_attempts THEN
    RAISE EXCEPTION 'Too many attempts. Please wait 15 minutes before trying again.';
  END IF;

  UPDATE public.rpc_rate_limits
  SET attempts = attempts + 1
  WHERE user_id = v_uid AND action_name = p_action;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_rpc_rate_limit(p_action TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.rpc_rate_limits
  WHERE user_id = auth.uid() AND action_name = p_action;
END;
$$;

-- Auto-update timestamps
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_updated_at ON public.profiles;
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

DROP TRIGGER IF EXISTS students_updated_at ON public.students;
CREATE TRIGGER students_updated_at BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- SIGNUP TRIGGER: Never trusts client-supplied admin/teacher role
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name          TEXT;
  v_req_role      TEXT;
  v_final_role    TEXT := 'student';
  v_is_pre_teach  BOOLEAN := FALSE;
  v_roll          TEXT;
  v_class         TEXT;
  v_section       TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
    split_part(NEW.email, '@', 1)
  );
  v_req_role := lower(COALESCE(NEW.raw_user_meta_data->>'requested_role', 'student'));

  SELECT EXISTS (
    SELECT 1 FROM public.approved_teachers
    WHERE lower(email) = lower(NEW.email)
  ) INTO v_is_pre_teach;

  IF v_is_pre_teach THEN
    v_final_role := 'teacher';
    UPDATE public.approved_teachers SET claimed = TRUE WHERE lower(email) = lower(NEW.email);
  ELSIF v_req_role = 'parent' THEN
    v_final_role := 'parent';
  ELSE
    v_final_role := 'student';
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role, phone)
  VALUES (
    NEW.id,
    lower(NEW.email),
    v_name,
    v_final_role,
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), '')
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_final_role = 'student' THEN
    v_roll := NULLIF(TRIM(NEW.raw_user_meta_data->>'roll_number'), '');
    v_class := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'student_class'), ''), 'Class 1');
    v_section := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'section'), ''), 'A');

    IF EXISTS (SELECT 1 FROM public.students WHERE lower(email) = lower(NEW.email)) THEN
      UPDATE public.students SET user_id = NEW.id WHERE lower(email) = lower(NEW.email) AND user_id IS NULL;
    ELSIF v_roll IS NOT NULL THEN
      INSERT INTO public.students (user_id, full_name, roll_number, student_class, section, email, guardian_name, parent_phone)
      VALUES (
        NEW.id,
        v_name,
        v_roll,
        v_class,
        v_section,
        lower(NEW.email),
        NULLIF(TRIM(NEW.raw_user_meta_data->>'guardian_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data->>'parent_phone'), '')
      )
      ON CONFLICT (roll_number) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- SECURE RPCs (Rate-Limited + Advisory-Locked + Pinned search_path)
-- ============================================================

-- A. Claim Teacher Role via One-Time Secret Invite Code (Rate-Limited)
CREATE OR REPLACE FUNCTION public.claim_teacher_with_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_inv_id  UUID;
  v_role    TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM public.check_rpc_rate_limit('claim_teacher_code', 5, 900);

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role = 'admin' THEN
    PERFORM public.reset_rpc_rate_limit('claim_teacher_code');
    RETURN jsonb_build_object('ok', true, 'role', 'admin', 'message', 'Already admin');
  END IF;

  SELECT id INTO v_inv_id
  FROM public.teacher_invite_codes
  WHERE upper(trim(code)) = upper(trim(p_code))
    AND used_by IS NULL
    AND (expires_at IS NULL OR expires_at > NOW())
  FOR UPDATE;

  IF v_inv_id IS NULL THEN
    RAISE EXCEPTION 'Invalid, expired, or already used Teacher Invite Code';
  END IF;

  UPDATE public.teacher_invite_codes
  SET used_by = v_uid, used_at = NOW()
  WHERE id = v_inv_id;

  UPDATE public.profiles
  SET role = 'teacher'
  WHERE id = v_uid;

  PERFORM public.reset_rpc_rate_limit('claim_teacher_code');

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'teacher', 'TEACHER_ACTIVATED_CODE', 'Activated teacher role via secret invite code');

  RETURN jsonb_build_object('ok', true, 'role', 'teacher');
END;
$$;

-- B. Claim Teacher Role if Email was Pre-Approved AFTER signup
CREATE OR REPLACE FUNCTION public.claim_teacher_if_preapproved()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_email TEXT;
  v_role  TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT email, role INTO v_email, v_role FROM public.profiles WHERE id = v_uid;
  IF v_role IN ('admin', 'teacher') THEN
    RETURN jsonb_build_object('ok', true, 'role', v_role);
  END IF;

  IF EXISTS (SELECT 1 FROM public.approved_teachers WHERE lower(email) = lower(v_email)) THEN
    UPDATE public.profiles SET role = 'teacher' WHERE id = v_uid;
    UPDATE public.approved_teachers SET claimed = TRUE WHERE lower(email) = lower(v_email);
    INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
    VALUES (v_uid, 'teacher', 'TEACHER_ACTIVATED_EMAIL', 'Activated teacher role via pre-approved email');
    RETURN jsonb_build_object('ok', true, 'role', 'teacher');
  END IF;

  RETURN jsonb_build_object('ok', false, 'role', v_role);
END;
$$;

-- C. Claim Single Admin (Advisory-Locked + Unique Index: ZERO race condition possible)
CREATE OR REPLACE FUNCTION public.claim_initial_admin()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('schoolsync_single_admin'));

  IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
    RAISE EXCEPTION 'An Admin account already exists. Only one Admin is allowed.';
  END IF;

  UPDATE public.profiles SET role = 'admin' WHERE id = v_uid;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'admin', 'INITIAL_ADMIN_CLAIMED', 'Single school Admin initialized');

  RETURN jsonb_build_object('ok', true, 'role', 'admin');
END;
$$;

-- D. Link Parent to Child via Roll Number + Parent Link Code (Rate-Limited)
CREATE OR REPLACE FUNCTION public.link_parent_to_student(p_roll_number TEXT, p_link_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_role       TEXT;
  v_student_id UUID;
  v_sname      TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  PERFORM public.check_rpc_rate_limit('link_parent_student', 5, 900);

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role <> 'parent' THEN
    RAISE EXCEPTION 'Only Parent accounts can link to a student';
  END IF;

  SELECT id, full_name INTO v_student_id, v_sname
  FROM public.students
  WHERE upper(trim(roll_number)) = upper(trim(p_roll_number))
    AND upper(trim(parent_link_code)) = upper(trim(p_link_code));

  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Invalid Roll Number or Parent Link Code';
  END IF;

  INSERT INTO public.parent_student_links (parent_id, student_id)
  VALUES (v_uid, v_student_id)
  ON CONFLICT (parent_id, student_id) DO NOTHING;

  PERFORM public.reset_rpc_rate_limit('link_parent_student');

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'parent', 'PARENT_LINKED_STUDENT', 'Linked to roll ' || upper(trim(p_roll_number)));

  RETURN jsonb_build_object('ok', true, 'student_id', v_student_id, 'student_name', v_sname);
END;
$$;

-- E. Record Fee Payment Atomically (Admin OR Teacher; validates mode, bounds & student existence)
CREATE OR REPLACE FUNCTION public.record_fee_payment(
  p_student_id UUID,
  p_amount NUMERIC,
  p_payment_mode TEXT,
  p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_role     TEXT;
  v_receipt  TEXT;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Only Admin or Teacher can record fee payments';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000 THEN
    RAISE EXCEPTION 'Payment amount must be between 1 and 10,000,000';
  END IF;

  IF p_payment_mode NOT IN ('Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque') THEN
    RAISE EXCEPTION 'Invalid payment mode';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id) THEN
    RAISE EXCEPTION 'Student record not found';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  PERFORM set_config('schoolsync.allow_paid_update', 'true', true);

  INSERT INTO public.fee_records (student_id, total_fee, paid_amount, updated_by)
  VALUES (p_student_id, p_amount, 0, v_uid)
  ON CONFLICT (student_id) DO NOTHING;

  INSERT INTO public.fee_payments (student_id, amount, payment_mode, remarks, recorded_by)
  VALUES (p_student_id, p_amount, p_payment_mode, NULLIF(TRIM(p_remarks), ''), v_uid)
  RETURNING receipt_no INTO v_receipt;

  UPDATE public.fee_records
  SET paid_amount = paid_amount + p_amount,
      updated_by = v_uid,
      updated_at = NOW()
  WHERE student_id = p_student_id;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, v_role, 'FEE_PAYMENT_RECORDED', 'Receipt ' || v_receipt || ' | Amount ' || p_amount);

  RETURN jsonb_build_object('ok', true, 'receipt_no', v_receipt);
END;
$$;

-- F. Revoke Teacher Role (Single Admin only; blocks self-demotion; logs audit trail)
CREATE OR REPLACE FUNCTION public.revoke_teacher_role(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_target  RECORD;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the School Admin can revoke Teacher access';
  END IF;

  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'Admin cannot revoke their own role';
  END IF;

  SELECT id, email, full_name, role INTO v_target
  FROM public.profiles
  WHERE id = p_user_id;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'User profile not found';
  END IF;

  IF v_target.role <> 'teacher' THEN
    RAISE EXCEPTION 'Target user is not a Teacher';
  END IF;

  UPDATE public.profiles SET role = 'student' WHERE id = p_user_id;
  DELETE FROM public.approved_teachers WHERE lower(email) = lower(v_target.email);

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'admin', 'TEACHER_ROLE_REVOKED', 'Revoked teacher access for ' || v_target.email);

  RETURN jsonb_build_object('ok', true, 'email', v_target.email);
END;
$$;

-- G. Automatic Tamper-Proof Database Audit Trigger (Logs all sensitive mutations)
CREATE OR REPLACE FUNCTION public.log_audit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_role    TEXT := 'system';
  v_action  TEXT;
  v_details TEXT;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(role, 'unknown') INTO v_role FROM public.profiles WHERE id = v_uid;
  END IF;

  v_action := upper(TG_TABLE_NAME) || '_' || TG_OP;

  IF TG_TABLE_NAME = 'students' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Student ' || COALESCE(OLD.full_name, '') || ' (Roll ' || COALESCE(OLD.roll_number, '') || ')';
    ELSE
      v_details := 'Student ' || COALESCE(NEW.full_name, '') || ' (Roll ' || COALESCE(NEW.roll_number, '') || ', ' || COALESCE(NEW.student_class, '') || '-' || COALESCE(NEW.section, '') || ')';
    END IF;
  ELSIF TG_TABLE_NAME = 'fee_records' THEN
    v_details := 'Total Fee ' || NEW.total_fee || ' | Paid ' || NEW.paid_amount;
  ELSIF TG_TABLE_NAME = 'exam_marks' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := COALESCE(OLD.exam_name, '') || ' - ' || COALESCE(OLD.subject, '') || ' (' || OLD.marks_obtained || '/' || OLD.max_marks || ')';
    ELSE
      v_details := COALESCE(NEW.exam_name, '') || ' - ' || COALESCE(NEW.subject, '') || ' (' || NEW.marks_obtained || '/' || NEW.max_marks || ')';
    END IF;
  ELSIF TG_TABLE_NAME = 'notices' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Notice: ' || left(COALESCE(OLD.title, ''), 120);
    ELSE
      v_details := 'Notice (' || COALESCE(NEW.target_class, 'ALL') || '): ' || left(COALESCE(NEW.title, ''), 120);
    END IF;
  ELSIF TG_TABLE_NAME = 'approved_teachers' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Removed pre-approved email: ' || COALESCE(OLD.email, '');
    ELSE
      v_details := 'Pre-approved email: ' || COALESCE(NEW.email, '');
    END IF;
  ELSIF TG_TABLE_NAME = 'teacher_invite_codes' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Deleted invite code: ' || COALESCE(OLD.code, '');
    ELSE
      v_details := 'Created invite code: ' || COALESCE(NEW.code, '');
    END IF;
  ELSIF TG_TABLE_NAME = 'timetable' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Timetable removed: ' || COALESCE(OLD.student_class, '') || ' ' || COALESCE(OLD.day_of_week, '') || ' ' || COALESCE(OLD.subject, '');
    ELSE
      v_details := 'Timetable: ' || COALESCE(NEW.student_class, '') || '-' || COALESCE(NEW.section, '') || ' ' || COALESCE(NEW.day_of_week, '') || ' ' || COALESCE(NEW.subject, '');
    END IF;
  ELSIF TG_TABLE_NAME = 'homework' THEN
    IF TG_OP = 'DELETE' THEN
      v_details := 'Homework removed: ' || left(COALESCE(OLD.title, ''), 120);
    ELSE
      v_details := 'Homework (' || COALESCE(NEW.student_class, '') || '-' || COALESCE(NEW.section, '') || '): ' || left(COALESCE(NEW.title, ''), 120);
    END IF;
  ELSE
    v_details := TG_OP || ' on ' || TG_TABLE_NAME;
  END IF;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, v_role, v_action, left(v_details, 380));

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_students ON public.students;
CREATE TRIGGER audit_students AFTER INSERT OR UPDATE OR DELETE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_fee_records ON public.fee_records;
CREATE TRIGGER audit_fee_records AFTER INSERT OR UPDATE ON public.fee_records
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_exam_marks ON public.exam_marks;
CREATE TRIGGER audit_exam_marks AFTER INSERT OR DELETE ON public.exam_marks
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_notices ON public.notices;
CREATE TRIGGER audit_notices AFTER INSERT OR DELETE ON public.notices
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_approved_teachers ON public.approved_teachers;
CREATE TRIGGER audit_approved_teachers AFTER INSERT OR DELETE ON public.approved_teachers
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_teacher_invite_codes ON public.teacher_invite_codes;
CREATE TRIGGER audit_teacher_invite_codes AFTER INSERT OR DELETE ON public.teacher_invite_codes
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_timetable ON public.timetable;
CREATE TRIGGER audit_timetable AFTER INSERT OR DELETE ON public.timetable
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS audit_homework ON public.homework;
CREATE TRIGGER audit_homework AFTER INSERT OR DELETE ON public.homework
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

-- H. Protect fee_records.paid_amount from direct tampering (must go through record_fee_payment() RPC)
CREATE OR REPLACE FUNCTION public.protect_fee_paid_amount()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('schoolsync.allow_paid_update', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' AND COALESCE(NEW.paid_amount, 0) <> 0 THEN
    RAISE EXCEPTION 'Direct paid_amount insertion is forbidden. Use record_fee_payment().';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.paid_amount IS DISTINCT FROM OLD.paid_amount THEN
    RAISE EXCEPTION 'Direct paid_amount modification is forbidden. Use record_fee_payment().';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_fee_paid_amount ON public.fee_records;
CREATE TRIGGER trg_protect_fee_paid_amount
  BEFORE INSERT OR UPDATE ON public.fee_records
  FOR EACH ROW EXECUTE FUNCTION public.protect_fee_paid_amount();

-- ============================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================

-- 1. profiles (Non-recursive role lock via get_my_role())
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_staff());
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id AND role = public.get_my_role());

-- 2. rpc_rate_limits (No direct client access; managed exclusively by SECURITY DEFINER RPCs)
ALTER TABLE public.rpc_rate_limits ENABLE ROW LEVEL SECURITY;

-- 3. approved_teachers (Admin only)
ALTER TABLE public.approved_teachers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "approved_teachers_admin" ON public.approved_teachers;
CREATE POLICY "approved_teachers_admin" ON public.approved_teachers FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 4. teacher_invite_codes (Admin only)
ALTER TABLE public.teacher_invite_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "teacher_codes_admin" ON public.teacher_invite_codes;
CREATE POLICY "teacher_codes_admin" ON public.teacher_invite_codes FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 5. students (Admin + Teacher Add/Edit; ONLY Admin can DELETE)
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "students_select" ON public.students;
CREATE POLICY "students_select" ON public.students FOR SELECT
  USING (public.can_view_student(id));
DROP POLICY IF EXISTS "students_staff_write" ON public.students;
CREATE POLICY "students_staff_write" ON public.students FOR INSERT
  WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "students_staff_update" ON public.students;
CREATE POLICY "students_staff_update" ON public.students FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "students_admin_delete" ON public.students;
CREATE POLICY "students_admin_delete" ON public.students FOR DELETE
  USING (public.is_admin());

-- 6. parent_student_links
ALTER TABLE public.parent_student_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "parent_links_select" ON public.parent_student_links;
CREATE POLICY "parent_links_select" ON public.parent_student_links FOR SELECT
  USING (parent_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS "parent_links_delete" ON public.parent_student_links;
CREATE POLICY "parent_links_delete" ON public.parent_student_links FOR DELETE
  USING (parent_id = auth.uid() OR public.is_admin());

-- 7. fee_records (Admin & Teacher write; Student & Parent read own)
ALTER TABLE public.fee_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fee_records_select" ON public.fee_records;
CREATE POLICY "fee_records_select" ON public.fee_records FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "fee_records_staff_all" ON public.fee_records;
DROP POLICY IF EXISTS "fee_records_staff_insert" ON public.fee_records;
CREATE POLICY "fee_records_staff_insert" ON public.fee_records FOR INSERT
  WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "fee_records_staff_update" ON public.fee_records;
CREATE POLICY "fee_records_staff_update" ON public.fee_records FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "fee_records_admin_delete" ON public.fee_records;
CREATE POLICY "fee_records_admin_delete" ON public.fee_records FOR DELETE
  USING (public.is_admin());

-- 8. fee_payments (IMMUTABLE append-only: INSERT & SELECT only, no UPDATE/DELETE)
ALTER TABLE public.fee_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fee_payments_select" ON public.fee_payments;
CREATE POLICY "fee_payments_select" ON public.fee_payments FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "fee_payments_staff_insert" ON public.fee_payments;
-- Strict ledger integrity: direct INSERT/UPDATE/DELETE blocked; all payments must go through record_fee_payment() RPC.

-- 9. attendance
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
CREATE POLICY "attendance_select" ON public.attendance FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "attendance_staff_all" ON public.attendance;
CREATE POLICY "attendance_staff_all" ON public.attendance FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 10. exam_marks
ALTER TABLE public.exam_marks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_marks_select" ON public.exam_marks;
CREATE POLICY "exam_marks_select" ON public.exam_marks FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "exam_marks_staff_all" ON public.exam_marks;
CREATE POLICY "exam_marks_staff_all" ON public.exam_marks FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 11. notices
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notices_select" ON public.notices;
CREATE POLICY "notices_select" ON public.notices FOR SELECT
  USING (
    public.is_staff()
    OR (student_id IS NULL AND target_class = 'ALL')
    OR (student_id IS NOT NULL AND public.can_view_student(student_id))
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.student_class = notices.target_class AND public.can_view_student(s.id)
    )
  );
DROP POLICY IF EXISTS "notices_staff_write" ON public.notices;
CREATE POLICY "notices_staff_write" ON public.notices FOR INSERT
  WITH CHECK (
    public.is_staff()
    AND author_role = public.get_my_role()
    AND (created_by IS NULL OR created_by = auth.uid())
  );
DROP POLICY IF EXISTS "notices_staff_delete" ON public.notices;
CREATE POLICY "notices_staff_delete" ON public.notices FOR DELETE
  USING (public.is_admin() OR created_by = auth.uid());

-- 12. activity_logs (IMMUTABLE append-only)
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "activity_logs_admin_select" ON public.activity_logs;
CREATE POLICY "activity_logs_admin_select" ON public.activity_logs FOR SELECT
  USING (public.is_admin() OR actor_id = auth.uid());
DROP POLICY IF EXISTS "activity_logs_insert" ON public.activity_logs;
-- Tamper-proof: No client INSERT/UPDATE/DELETE policy; written exclusively by DB triggers & SECURITY DEFINER RPCs.

-- 13. timetable (Staff write; Students & Parents read their own class/section)
ALTER TABLE public.timetable ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "timetable_select" ON public.timetable;
CREATE POLICY "timetable_select" ON public.timetable FOR SELECT
  USING (
    public.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.student_class = timetable.student_class
        AND s.section = timetable.section
        AND public.can_view_student(s.id)
    )
  );
DROP POLICY IF EXISTS "timetable_staff_all" ON public.timetable;
CREATE POLICY "timetable_staff_all" ON public.timetable FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 14. homework (Staff write; Students & Parents read their own class/section)
ALTER TABLE public.homework ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "homework_select" ON public.homework;
CREATE POLICY "homework_select" ON public.homework FOR SELECT
  USING (
    public.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.student_class = homework.student_class
        AND s.section = homework.section
        AND public.can_view_student(s.id)
    )
  );
DROP POLICY IF EXISTS "homework_staff_all" ON public.homework;
CREATE POLICY "homework_staff_all" ON public.homework FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- ============================================================
-- LEAST-PRIVILEGE GRANTS (Revoke anon & PUBLIC from all tables & RPCs)
-- ============================================================
REVOKE ALL ON public.profiles, public.rpc_rate_limits, public.approved_teachers,
  public.teacher_invite_codes, public.students, public.parent_student_links,
  public.fee_records, public.fee_payments, public.attendance, public.exam_marks,
  public.notices, public.activity_logs, public.timetable, public.homework FROM anon, PUBLIC;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.approved_teachers,
  public.teacher_invite_codes, public.students, public.parent_student_links,
  public.fee_records, public.attendance, public.exam_marks,
  public.notices, public.timetable, public.homework TO authenticated;
-- Immutable append-only tables: SELECT & INSERT only
GRANT SELECT ON public.fee_payments TO authenticated;
GRANT SELECT ON public.activity_logs TO authenticated;

-- Revoke PUBLIC/anon execute on ALL SECURITY DEFINER functions before granting to authenticated
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_student(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_rpc_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reset_rpc_rate_limit(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_teacher_with_code(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_teacher_if_preapproved() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_initial_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.link_parent_to_student(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_fee_payment(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_teacher_role(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_audit_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_fee_paid_amount() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_student(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_teacher_with_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_teacher_if_preapproved() TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_initial_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_parent_to_student(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_fee_payment(UUID, NUMERIC, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_teacher_role(UUID) TO authenticated;
