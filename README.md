# QuizMap AI — Capstone Project

Adaptive diagnostic assessment system for DepEd Grade 8 Mathematics (Systems of Linear Equations in Two Variables).

## Project Structure

```
Capstone/
├── backend/     Pure Node.js REST API (no npm dependencies)
└── frontend/    React 19 + Vite 8 SPA
```

## Quick Start

### 1. Connect to Shared Supabase Database (Recommended for Teams)

Copy [backend/.env.example](backend/.env.example) to `backend/.env` and ask your teammate for the project's `SUPABASE_SERVICE_ROLE_KEY`:

```env
SUPABASE_URL=https://gygjaseivqpokkzweyak.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-secret-or-service-role-key
```

> Without `backend/.env`, the backend falls back to a local `backend/data/db.json` file instead of the shared Supabase database.

### 2. Run Backend & Frontend

Open **two terminals**:

**Terminal 1 — Backend (no `npm install` needed):**
```bash
cd backend
node server.js
# Runs on http://localhost:3000
```

**Terminal 2 — Frontend (dev):**
```bash
cd frontend
npm install
npm run dev
# Runs on http://localhost:5173 (/api/* proxies to http://localhost:3000)
```

Then open **http://localhost:5173** in your browser. Students can also self-register from the login page (**Register**).

---

## Demo Accounts

| Role    | Username                           | Password     |
|---------|------------------------------------|--------------|
| Admin   | `admin`                            | `admin123`   |
| Teacher | `teacher1`, `teacher2`             | `teacher123` |
| Student | `student1`, `student2`, `student3` | `student123` |

---

## Production (Single Port)

```bash
cd frontend
npm install
npm run build
# Copy dist/ output into backend/public/
xcopy /E /Y dist\* ..\backend\public\

cd ..\backend
node server.js
# Serves everything on http://localhost:3000
```

---

## Tech Stack

| Layer    | Technology                                            |
|----------|-------------------------------------------------------|
| Frontend | React 19, Vite 8                                      |
| Backend  | Node.js 18+ (built-ins only, zero external packages)  |
| Auth     | JWT (`HttpOnly`, `SameSite=Lax` cookie)               |
| Storage  | Supabase PostgreSQL (REST) with `db.json` fallback    |
| AI       | Gemini API (with rule-based/mock diagnostic fallback) |
