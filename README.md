![SchoolSync project banner](assets/project-banner.svg)

<div align="center">
  <h1>🏫 SchoolSync</h1>
  <p><strong>A role-based School Management System (School ERP) with fee tracking, attendance, marks, and printable reports.</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Frontend-HTML%20%7C%20CSS%20%7C%20JavaScript-E34F26?style=for-the-badge" alt="HTML CSS JavaScript" />
    <img src="https://img.shields.io/badge/Backend-Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
    <img src="https://img.shields.io/badge/Version-1.0-8B5CF6?style=for-the-badge" alt="Version 1.0" />
  </p>
</div>

---

## About the project

**SchoolSync** is a zero-build School Management System (School ERP) built with HTML5, CSS3, Vanilla JavaScript (ES Modules), and Supabase (Auth + PostgreSQL RLS). Designed for schools (Nursery–Class 12, Sections A–D), it enforces strict 4-role access control across **Single Admin**, **Teacher**, **Student**, and **Parent** portals.

## Features and modules

| Module | Purpose |
|---|---|
| Single Admin portal | Database-enforced single admin (`idx_profiles_single_admin`) managing pre-approved teachers, one-time invite codes (`TCH-XXXX-XXXX`), users, fees, notices, and audit logs |
| Teacher portal | Invite-only onboarding; manage student records, record fee payments, mark daily attendance, enter exam marks, and publish class notices |
| Student portal | Self-registration locked to `student`; view profile, attendance %, exam marks, printable report card, fee status, notices, and Parent Link Code |
| Parent portal | Link to children using Roll Number + Parent Link Code (`PAR-XXXXXXXX`) for read-only access to attendance, grades, fees, and receipts |
| Fee management | Track total annual fee, paid amount, pending balance, due dates, payment modes, and printable receipts (`RCP-YYYYMMDD-XXXXX`) |
| Daily attendance | Class-wise batch marking (`Present`, `Absent`, `Late`) with live Attendance % |
| Exam marks and report cards | Subject-wise scoring, auto percentage/grade (`A+` to `F`), and 1-click printable report cards |
| Auth suite | 4-role login tabs, Email/Password, Google OAuth, password recovery, and Light/Dark theme |

## Role permissions matrix

| Module / Capability | Single Admin | Teacher | Student | Parent |
|---|:---:|:---:|:---:|:---:|
| Pre-approve teacher emails & invite codes | Full | — | — | — |
| Manage students (Add / Edit / Delete) | Full | Full | Own Profile (Read) | Linked Child (Read) |
| Fee structure & record fee payments | Full | Full | Own Fees (Read) | Linked Child (Read) |
| Print fee receipts & report cards | Full | Full | Own Only | Linked Child Only |
| Mark daily attendance & enter marks | Full | Full | Own Only (Read) | Linked Child (Read) |
| Publish school / class notices | Full | Class Notices | Read Relevant | Read Relevant |
| Audit activity logs & user directory | Full | — | — | — |

## Technology stack

| Technology | Role |
|---|---|
| HTML5, CSS3 (`@media print`), Vanilla JS (ES Modules) | Responsive 4-role dashboard and printable layouts |
| Supabase Auth | Email/Password, Google OAuth, and password recovery |
| Supabase PostgreSQL + RLS | Role-enforced data access and `SECURITY DEFINER` RPCs |
| `build-env.mjs` | Zero-dependency `.env` to `js/env.js` config injector |
| Git and GitHub | Version control |

## Project structure

```text
schoolsync/
├── .env.example              # Environment variable template
├── .gitignore                # Excludes real .env files from Git
├── build-env.mjs             # Zero-dependency .env -> js/env.js builder
├── vercel.json               # Build command, trailingSlash & CSP headers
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
    ├── env.js                # Generated runtime config
    ├── config.js             # Classes, sections, payment modes & route helpers
    ├── supabase.js           # Supabase client singleton
    ├── utils.js              # HTML escaping, INR formatting, grades & toasts
    ├── auth.js               # Role guards, signup/login & password flows
    ├── api.js                # Supabase data layer
    └── dashboard.js          # Full 4-role dashboard & print controller
```

## Run locally

### 1. Set up Supabase

1. Create a free project at [Supabase](https://supabase.com/).
2. Open **SQL Editor**, paste `schema.sql`, and click **Run**.
3. Configure your Site URL and Redirect URLs (`/dashboard/`, `/update-password/`, `/login/`) under **Authentication → URL Configuration**.

### 2. Clone and configure

```bash
git clone https://github.com/1461yogesh/SchoolSync.git
cd SchoolSync
cp .env.example .env
# Add SCHOOLSYNC_SUPABASE_URL and SCHOOLSYNC_SUPABASE_ANON_KEY inside .env
node build-env.mjs
python -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000).

### 3. Claim the Single Admin account

1. Create your first account on `/signup/` and sign in.
2. Navigate to **Account & Settings → Claim Single Admin Role**.
3. Once claimed, the database permanently prevents any second Admin from being created.

## Security notes

- Database-enforced Single Admin via partial unique index (`idx_profiles_single_admin`).
- `handle_new_user()` ignores client-supplied `admin`/`teacher` roles to prevent escalation.
- All triggers and RPCs pin `SET search_path = public`, revoke `anon` table grants, and keep `activity_logs` append-only.
- Strict HTTP security headers configured in `vercel.json`.

## Developer and license

**Developer:** [Yogesh Kumar](https://github.com/1461yogesh)  
**Repository:** [1461yogesh/SchoolSync](https://github.com/1461yogesh/SchoolSync)  
**License:** Add a `LICENSE` file if you want to define permissions for reuse and redistribution.

---

<div align="center">
  <strong>SchoolSync — Streamlined School Operations, Role by Role.</strong>
  <p><sub>Built with strict database-level security and zero npm runtime dependencies.</sub></p>
</div>