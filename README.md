# QuizMap AI — Capstone Project

Adaptive quiz system for DepEd Grade 8 Mathematics (Systems of Linear Equations).

## Project Structure

```
Capstone/
├── backend/     Pure Node.js REST API (no npm dependencies)
└── frontend/    React + Vite SPA
```

## Quick Start

Open **two terminals**:

**Terminal 1 — Backend:**
```bash
cd backend
node server.js
# Runs on http://localhost:3000
```

**Terminal 2 — Frontend (dev):**
```bash
cd frontend
npm run dev
# Runs on http://localhost:5173
# /api/* requests are proxied to http://localhost:3000
```

Then open **http://localhost:5173** in your browser.

---

## Demo Accounts

| Role    | Username  | Password  |
|---------|-----------|-----------|
| Admin   | admin     | admin123  |
| Teacher | teacher   | teach123  |
| Student | student1  | stud123   |

---

## Production (Single Port)

```bash
cd frontend
npm run build
# Copy dist/ output into backend/public/
xcopy /E /Y dist\* ..\backend\public\

cd ..\backend
node server.js
# Serves everything on http://localhost:3000
```

---

## Tech Stack

| Layer    | Technology               |
|----------|--------------------------|
| Frontend | React 18, Vite 6         |
| Backend  | Node.js (built-ins only) |
| Auth     | JWT (HTTP-only cookie)   |
| Storage  | JSON flat-file (db.json) |
| AI       | Gemini API (simulated)   |
