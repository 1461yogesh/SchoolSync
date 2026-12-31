# SchoolSync v1.0 — Role-Based School Management System

A zero-build, production-ready **School Management System (School ERP)** built with **HTML5, CSS3, Vanilla JavaScript (ES Modules)**, and **Supabase (Auth + PostgreSQL RLS)**. Designed for schools (Nursery–Class 12, Sections A–D) with strict 4-role access control, automated fee tracking & printable receipts, daily attendance, exam marks & report cards, notices, and one-click Vercel deployment.

## Key Features

* **4 Strict Role-Based Portals**

  * **Single Admin (`admin`)**: Enforced at the PostgreSQL level via a unique partial index (`idx_profiles_single_admin`) so only **one Admin** can ever exist. Controls Pre-Approved Teacher Emails, one-time Secret Teacher Invite Codes (`TCH-XXXX-XXXX`), users, fees, notices, and append-only audit logs.

  * **Teacher (`teacher`)**: Protected against unauthorized public signups. Teachers onboard exclusively via an Admin-issued **Secret Invite Code** or a **Pre-Approved Email**. Manage Class & Section student records, record fee payments & structures, mark daily attendance, upload exam marks, and publish class notices.

  * **Student (`student`)**: Self-registers on `/signup/` with role strictly locked to `student` in the database trigger. Views personal profile, Class & Section, Attendance %, Exam Marks, Printable Report Card, Paid/Pending Fee Status, Notices, and auto-generated **Parent Link Code**.

  * **Parent (`parent`)**: Self-registers and links securely to one or more children using **Roll Number + Parent Link Code** (`PAR-XXXXXXXX`). Read-only portal for monitoring child attendance, exam grades, pending fee balances, printable fee receipts, and teacher remarks.

* **Fee Management & Printable Receipts**: Tracks Total Annual Fee, Paid Amount, auto-calculated Pending Balance, Due Date, and Status (`Paid`, `Partial`, `Pending`, `Overdue`). Both **Admin** and **Teachers** can update fee structures and record payments (`Cash`, `UPI`, `Bank Transfer`, `Card`, `Cheque`) with automatic receipt numbers (`RCP-YYYYMMDD-XXXXX`) and 1-click printable receipts.

* **Daily Attendance Tracker**: Class-wise batch marking (`Present`, `Absent`, `Late`) by date with live Attendance % on Student and Parent dashboards.

* **Exam Marks & Printable Report Cards**: Subject-wise exam scoring, automatic percentage and grade calculation (`A+` to `F`), and 1-click printable academic report cards.

* **Notices & Teacher Remarks**: School-wide announcements (Admin) and class-specific notices/remarks (Teacher).

* **Complete Auth Suite**: Role-verified Login tabs (`Student | Teacher | Parent | Admin`), Email/Password, Google OAuth, Forgot Password, Update Password, and Light/Dark theme toggle.

* **Zero-Dependency `.env` & Vercel Ready**: Clean extensionless routes (`/`, `/login/`, `/signup/`, `/forgot-password/`, `/update-password/`, `/dashboard/`), zero npm runtime packages, `build-env.mjs` environment injector, and `vercel.json` with strict CSP and HTTP security headers.

## Role Permissions Matrix

| Module / Capability | Single Admin | Teacher | Student | Parent | 
| ----- | ----- | ----- | ----- | ----- | 
| Pre-Approve Teacher Emails & Invite Codes | Full | — | — | — | 
| Manage Students (Add / Edit / Delete) | Full | Full | Own Profile (Read) | Linked Child (Read) | 
| Fee Structure & Record Fee Payments | Full | Full | Own Fees (Read) | Linked Child (Read) | 
| Print Fee Receipts & Report Cards | Full | Full | Own Only | Linked Child Only | 
| Mark Daily Attendance & Enter Marks | Full | Full | Own Only (Read) | Linked Child (Read) | 
| Publish School / Class Notices | Full | Class Notices | Read Relevant | Read Relevant | 
| Audit Activity Logs & User Directory | Full | — | — | — | 

## Tech Stack

| Layer | Technology | 
| ----- | ----- | 
| Frontend | HTML5, CSS3 (Light/Dark + `@media print`), Vanilla JavaScript (ES Modules) | 
| Authentication | Supabase Auth (Email/Password, Google OAuth, Password Recovery) | 
| Database & Security | Supabase PostgreSQL, Row-Level Security (RLS), `SECURITY DEFINER` RPCs | 
| Build & Hosting | Zero-dependency `build-env.mjs` (`.env` injector) + Vercel (`vercel.json`) | 

## Project Structure

```
schoolsync/
├── .env.example              # Environment variable template
├── .gitignore                # Excludes real .env files from Git
├── build-env.mjs             # Zero-dependency .env -> js/env.js builder
├── vercel.json               # Vercel buildCommand, trailingSlash & CSP headers
├── schema.sql                # Hardened PostgreSQL schema, RLS & RPCs
├── index.html                # Landing page
├── login/index.html          # 4-role verified login portal
├── signup/index.html         # Student/Parent signup & Teacher activation
├── forgot-password/index.html
├── update-password/index.html
├── dashboard/index.html      # Unified role-adaptive SchoolSync dashboard
├── assets/icon.svg           # Brand icon
├── css/style.css             # Responsive Light/Dark UI & print styles
└── js/
    ├── env.js                # Generated runtime config (placeholders in Git)
    ├── config.js             # Classes, sections, payment modes & route helpers
    ├── supabase.js           # Supabase client singleton
    ├── utils.js              # Safe HTML escaping, INR formatting, grades & toasts
    ├── auth.js               # Role guards, signup/login & password flows
    ├── api.js                # Supabase data layer (students, fees, marks, admin)
    └── dashboard.js          # Full 4-role dashboard & print controller

```

## Getting Started

### 1. Set Up Supabase Database

1. Create a free project at [supabase.com](https://www.google.com/search?q=https%3A%2F%2Fsupabase.com%2F).

2. Open **SQL Editor**, paste the entire `schema.sql`, and click **Run**.

3. Go to **Authentication → URL Configuration** and add your Site URL and Redirect URLs:

   * `https://your-app.vercel.app/**`

   * `https://your-app.vercel.app/dashboard/`

   * `https://your-app.vercel.app/update-password/`

   * `https://your-app.vercel.app/login/`

### 2. Run Locally

```
git clone https://github.com/1461yogesh/SchoolSync.git
cd SchoolSync
cp .env.example .env
# Add SCHOOLSYNC_SUPABASE_URL and SCHOOLSYNC_SUPABASE_ANON_KEY inside .env
node build-env.mjs
python -m http.server 8000

```

Open `http://localhost:8000` in your browser.

### 3. Deploy on Vercel

1. Push your repository to GitHub and import it in [Vercel](https://www.google.com/search?q=https%3A%2F%2Fvercel.com%2F).

2. In **Project Settings → Environment Variables**, add:

   * `SCHOOLSYNC_SUPABASE_URL`

   * `SCHOOLSYNC_SUPABASE_ANON_KEY`

3. Deploy — `vercel.json` automatically runs `node build-env.mjs` and attaches security headers.

### 4. Claim Your Single School Admin Account

1. Create your first account on `/signup/` and sign in.

2. Navigate to **Account & Settings → Claim Single Admin Role**.

3. Once claimed, the database permanently prevents any second Admin from being created. Use **Admin Control** to pre-approve Teacher emails and generate one-time Secret Teacher Invite Codes.

## Security Highlights

* **Database-Enforced Single Admin**: Partial unique index blocks duplicate `admin` rows even against direct API calls.

* **Zero Client-Side Role Escalation**: `handle_new_user()` ignores client-supplied `admin`/`teacher` roles; teacher promotion happens exclusively via `claim_teacher_with_code()` or `approved_teachers`.

* **Hardened PostgreSQL Functions**: All triggers and RPCs pin `SET search_path = public`, revoke all `anon` table grants, and keep `activity_logs` append-only.

* **Strict HTTP Headers**: `vercel.json` enforces `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

## Author

**Yogesh Kumar** — [GitHub (@1461yogesh)](https://www.google.com/search?q=https%3A%2F%2Fgithub.com%2F1461yogesh)