# SchoolSync v1.0 — Role-Based School Management System

A zero-build, production-ready **School Management System (School ERP)** built with pure **HTML5, CSS3, Vanilla JavaScript (ES Modules)**, and **Supabase (Auth + PostgreSQL RLS)**.

## Roles & Security Model

- **Single Admin (`admin`)** — Enforced by a PostgreSQL partial unique index (`idx_profiles_single_admin`) so **only one Admin** can ever exist. Manages Pre-Approved Teacher Emails, Secret One-Time Teacher Invite Codes (`TCH-XXXX-XXXX`), Students, Fees, Notices, and Audit Logs.
- **Teacher (`teacher`)** — No open public signup. Onboarded securely via **either** an Admin-issued **Secret Invite Code** **or** a **Pre-Approved Email**. Manages Students (Class & Section), **Fees & Receipts**, Daily Attendance, Exam Marks, and Notices.
- **Student (`student`)** — Self-registers via `/signup/` (role strictly locked to `student` in PostgreSQL). Views personal profile, Class & Section, Attendance %, Exam Marks, Printable Report Card, Fee Status (Paid / Pending), Notices, and Parent Link Code.
- **Parent (`parent`)** — Registers via `/signup/` and links securely to one or more children using **Roll Number + Parent Link Code** (`PAR-XXXXXXXX`). Read-only access to child's Attendance, Marks, Report Card, Pending Fees, and Printable Fee Receipts.

## Quick Setup (Local & Vercel)

### 1. Run Database Schema in Supabase
1. Create a free Supabase project at [supabase.com](https://supabase.com/).
2. Open **SQL Editor**, paste the entire `schema.sql`, and click **Run**.
3. Under **Authentication → URL Configuration**, add your Vercel Site URL and Redirect URLs (`/**`, `/dashboard/`, `/update-password/`, `/login/`).

### 2. Local `.env` Setup
```bash
cp .env.example .env
# Add SCHOOLSYNC_SUPABASE_URL and SCHOOLSYNC_SUPABASE_ANON_KEY inside .env
node build-env.mjs
python -m http.server 8000
```

### 3. Deploy on Vercel
1. Push this folder to GitHub and import into Vercel.
2. Add Environment Variables in **Project Settings → Environment Variables**:
   - `SCHOOLSYNC_SUPABASE_URL`
   - `SCHOOLSYNC_SUPABASE_ANON_KEY`
3. Deploy — `vercel.json` automatically runs `node build-env.mjs` and attaches strict CSP & security headers.

### 4. Claim Your Single School Admin Account
1. Create your first account on `/signup/` and sign in.
2. Go to **Account & Settings → Claim Single Admin Role**.
3. Once claimed, the database permanently blocks any second Admin account. From **Admin Control**, you can now add Pre-Approved Teacher Emails and generate Secret Teacher Invite Codes.
