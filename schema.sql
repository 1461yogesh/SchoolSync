-- ============================================================
-- SchoolSync v1.0 — Hardened Supabase PostgreSQL Schema
-- 4-Role School Management System (Single Admin, Teacher, Student, Parent)
-- ============================================================
-- Run this entire script in: Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. PROFILES TABLE (All authenticated users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       TEXT UNIQUE NOT NULL,
  full_name   TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 160),
  role        TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'teacher', 'student', 'parent')),
  phone       TEXT CHECK (char_length(phone) <= 30),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- STRICT SINGLE-ADMIN ENFORCEMENT: Only ONE admin row can ever exist in the database
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_single_admin
  ON public.profiles ((role))
  WHERE role = 'admin';

-- 2. TEACHER ONBOARDING TABLES (Both Pre-Approved Email & Secret Invite Codes)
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

-- 3. STUDENTS TABLE (School-specific fields: Class + Section, Guardian, Parent Link Code)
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

-- 4. PARENT-STUDENT LINKING TABLE (Supports 1 parent viewing 1 or more children)
CREATE TABLE IF NOT EXISTS public.parent_student_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (parent_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_parent_links_parent ON public.parent_student_links(parent_id);
CREATE INDEX IF NOT EXISTS idx_parent_links_student ON public.parent_student_links(student_id);

-- 5. FEE RECORDS & PAYMENT HISTORY (Managed by Admin & Teacher)
CREATE TABLE IF NOT EXISTS public.fee_records (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID UNIQUE NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year TEXT NOT NULL DEFAULT '2026-27' CHECK (char_length(academic_year) <= 20),
  total_fee     NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_fee >= 0),
  paid_amount   NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date      DATE,
  updated_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fee_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  amount        NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  payment_mode  TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque')),
  receipt_no    TEXT UNIQUE NOT NULL DEFAULT ('RCP-' || to_char(NOW(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5))),
  remarks       TEXT CHECK (char_length(remarks) <= 250),
  recorded_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_payments_student ON public.fee_payments(student_id);

-- 6. ATTENDANCE TABLE (Date-wise Present / Absent / Late)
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

-- 7. EXAM MARKS TABLE (Subject-wise scores & terms)
CREATE TABLE IF NOT EXISTS public.exam_marks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  exam_name       TEXT NOT NULL CHECK (char_length(exam_name) BETWEEN 1 AND 80),
  subject         TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 80),
  marks_obtained  NUMERIC(6, 2) NOT NULL CHECK (marks_obtained >= 0),
  max_marks       NUMERIC(6, 2) NOT NULL DEFAULT 100 CHECK (max_marks > 0),
  remarks         TEXT CHECK (char_length(remarks) <= 200),
  entered_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exam_marks_student ON public.exam_marks(student_id);

-- 8. NOTICES & TEACHER REMARKS TABLE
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

-- 9. ACTIVITY LOGS (Append-only audit trail)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role  TEXT,
  action      TEXT NOT NULL CHECK (char_length(action) <= 100),
  details     TEXT CHECK (char_length(details) <= 400),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- HELPER FUNCTIONS (Hardened search_path)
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
-- SIGNUP TRIGGER: Strictly enforces role rules on new auth.users
-- - Never trusts client-supplied 'admin' or 'teacher' role directly!
-- - Auto-promotes to 'teacher' ONLY if email is in approved_teachers.
-- - Allows 'parent' if requested during parent signup; else defaults to 'student'.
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

  -- Check Pre-Approved Teacher Email list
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

  -- If Student signed up with roll_number & student_class, auto-create or link student record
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
-- SECURE RPCs (SECURITY DEFINER + pinned search_path)
-- ============================================================

-- A. Claim Teacher Role via One-Time Secret Invite Code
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

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role = 'admin' THEN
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

-- C. Claim Single Admin (Works ONLY if ZERO admins exist in the entire system!)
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

  IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
    RAISE EXCEPTION 'An Admin account already exists. Only one Admin is allowed.';
  END IF;

  UPDATE public.profiles SET role = 'admin' WHERE id = v_uid;

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'admin', 'INITIAL_ADMIN_CLAIMED', 'Single school Admin initialized');

  RETURN jsonb_build_object('ok', true, 'role', 'admin');
END;
$$;

-- D. Link Parent to Child via Roll Number + Parent Link Code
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

  INSERT INTO public.activity_logs (actor_id, actor_role, action, details)
  VALUES (v_uid, 'parent', 'PARENT_LINKED_STUDENT', 'Linked to roll ' || upper(trim(p_roll_number)));

  RETURN jsonb_build_object('ok', true, 'student_id', v_student_id, 'student_name', v_sname);
END;
$$;

-- E. Record Fee Payment Atomically (Admin OR Teacher)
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

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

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

-- ============================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================

-- 1. profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_staff());
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()));

-- 2. approved_teachers (Admin only)
ALTER TABLE public.approved_teachers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "approved_teachers_admin" ON public.approved_teachers;
CREATE POLICY "approved_teachers_admin" ON public.approved_teachers FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 3. teacher_invite_codes (Admin only)
ALTER TABLE public.teacher_invite_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "teacher_codes_admin" ON public.teacher_invite_codes;
CREATE POLICY "teacher_codes_admin" ON public.teacher_invite_codes FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 4. students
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
  USING (public.is_staff());

-- 5. parent_student_links
ALTER TABLE public.parent_student_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "parent_links_select" ON public.parent_student_links;
CREATE POLICY "parent_links_select" ON public.parent_student_links FOR SELECT
  USING (parent_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS "parent_links_delete" ON public.parent_student_links;
CREATE POLICY "parent_links_delete" ON public.parent_student_links FOR DELETE
  USING (parent_id = auth.uid() OR public.is_admin());

-- 6. fee_records (Admin & Teacher write; Student & Parent read own)
ALTER TABLE public.fee_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fee_records_select" ON public.fee_records;
CREATE POLICY "fee_records_select" ON public.fee_records FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "fee_records_staff_all" ON public.fee_records;
CREATE POLICY "fee_records_staff_all" ON public.fee_records FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 7. fee_payments (Admin & Teacher write; Student & Parent read own)
ALTER TABLE public.fee_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fee_payments_select" ON public.fee_payments;
CREATE POLICY "fee_payments_select" ON public.fee_payments FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "fee_payments_staff_insert" ON public.fee_payments;
CREATE POLICY "fee_payments_staff_insert" ON public.fee_payments FOR INSERT
  WITH CHECK (public.is_staff());

-- 8. attendance
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
CREATE POLICY "attendance_select" ON public.attendance FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "attendance_staff_all" ON public.attendance;
CREATE POLICY "attendance_staff_all" ON public.attendance FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 9. exam_marks
ALTER TABLE public.exam_marks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_marks_select" ON public.exam_marks;
CREATE POLICY "exam_marks_select" ON public.exam_marks FOR SELECT
  USING (public.can_view_student(student_id));
DROP POLICY IF EXISTS "exam_marks_staff_all" ON public.exam_marks;
CREATE POLICY "exam_marks_staff_all" ON public.exam_marks FOR ALL
  USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 10. notices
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
  WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "notices_staff_delete" ON public.notices;
CREATE POLICY "notices_staff_delete" ON public.notices FOR DELETE
  USING (public.is_admin() OR created_by = auth.uid());

-- 11. activity_logs (Append-only)
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "activity_logs_admin_select" ON public.activity_logs;
CREATE POLICY "activity_logs_admin_select" ON public.activity_logs FOR SELECT
  USING (public.is_admin() OR actor_id = auth.uid());
DROP POLICY IF EXISTS "activity_logs_insert" ON public.activity_logs;
CREATE POLICY "activity_logs_insert" ON public.activity_logs FOR INSERT
  WITH CHECK (actor_id = auth.uid());

-- ============================================================
-- LEAST-PRIVILEGE GRANTS (Revoke anon access to all tables)
-- ============================================================
REVOKE ALL ON public.profiles, public.approved_teachers, public.teacher_invite_codes,
  public.students, public.parent_student_links, public.fee_records, public.fee_payments,
  public.attendance, public.exam_marks, public.notices, public.activity_logs FROM anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.approved_teachers,
  public.teacher_invite_codes, public.students, public.parent_student_links,
  public.fee_records, public.fee_payments, public.attendance, public.exam_marks,
  public.notices TO authenticated;
GRANT SELECT, INSERT ON public.activity_logs TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_teacher_with_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_teacher_if_preapproved() TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_initial_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_parent_to_student(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_fee_payment(UUID, NUMERIC, TEXT, TEXT) TO authenticated;
