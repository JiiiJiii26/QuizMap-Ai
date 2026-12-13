# QuizMap AI

**Team Code:** `2627-sem1-it332-10` · **Version:** `1.0` · **Date:** December 10, 2026  
**Team Members:** Christian Jay Pena, Gerad Macopia, John Kirby Campo, John Carlo Escalante, Gia Quijano

## Project Overview

QuizMap AI is a competency-based diagnostic assessment system for **DepEd Grade 8 Mathematics** (Systems of Linear Equations in Two Variables). It combines deterministic, instant scoring (`multiple_choice`, `true_false`, `fill_blank`), rule-based misconception pattern detection, bounded AI feedback (`gemini-1.5-flash` with circuit-breaker fallback), human-in-the-loop teacher review, class mastery heatmaps, and Pre-Test vs. Post-Test normalized gain (`Hake's <g>`) analytics.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8 (`oxlint` for linting) |
| Backend | Node.js 18+ REST API (zero external npm dependencies) |
| Auth & Security | Stateless JWT (`HttpOnly`, `SameSite=Lax` cookie), `crypto.scrypt` password hashing, token versioning, account lockout |
| Database | Supabase PostgreSQL (REST API) with automatic `backend/data/db.json` local fallback |
| AI Integration | Google Gemini 1.5 Flash (`gemini-1.5-flash`) with circuit breaker & rule-based fallback |
| Testing | Node.js Native Test Runner (`node --test`, 24 integration & unit tests) |

## Project Structure

```text
Capstone/
├── backend/
│   ├── server.js                      # HTTP API server (port 3000)
│   ├── src/                           # Config, DB adapter, router, seed, services
│   ├── supabase/migrations/           # PostgreSQL schema & migration SQL files
│   └── test/api.test.js               # 24 automated backend tests
└── frontend/
    ├── src/                           # React 19 views, components, context
    └── vite.config.js                 # Vite dev server (port 5173) & /api proxy
```

## Setup Instructions

### 1. Configure Environment (Optional for Shared Supabase)

Copy `backend/.env.example` to `backend/.env` and provide your Supabase secret key:

```env
SUPABASE_URL=https://gygjaseivqpokkzweyak.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-secret-or-service-role-key
# GEMINI_API_KEY=your-gemini-api-key
```

> If `backend/.env` is omitted or `SUPABASE_SERVICE_ROLE_KEY` is blank, the backend automatically seeds and runs using `backend/data/db.json`.

### 2. Start the Backend

No `npm install` is needed in `backend/`:

```bash
cd backend
node server.js
# Runs on http://localhost:3000
```

### 3. Start the Frontend

```bash
cd frontend
npm install
npm run dev
# Runs on http://localhost:5173 (/api/* proxies to http://localhost:3000)
```

Open **http://localhost:5173** in your browser. Students can sign in using demo credentials or create a new student account via **Register**.

## Demo Accounts

| Role | Username | Password |
|------|----------|----------|
| Administrator | `admin` | `admin123` |
| Teacher | `teacher1`, `teacher2` | `teacher123` |
| Student | `student1`, `student2`, `student3` | `student123` |

## Running the 24 Backend Tests

The test suite uses the built-in Node.js test runner against an isolated temporary database (`DB_FILE`):

```bash
cd backend
node --test
```

All **24/24** tests in `backend/test/api.test.js` should pass.

## Frontend Verification

```bash
cd frontend
npm run lint
npm run build
```
