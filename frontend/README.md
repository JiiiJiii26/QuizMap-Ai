# QuizMap AI — Frontend

React 18 + Vite SPA. Plain JavaScript (no TypeScript, no extra UI libraries).

## Setup

```bash
npm install
```

## Dev Server

```bash
npm run dev
```

Opens on **http://localhost:5173**. All `/api/*` requests are proxied to the backend at `http://localhost:3000`.  
Make sure the backend is running first (`cd ../backend && node server.js`).

## Production Build

```bash
npm run build
```

Output is in `dist/`. Copy to `../backend/public/` for single-port serving.

## Preview Production Build

```bash
npm run preview
```

Serves the production build locally (no proxy — backend must be on same origin or CORS must be set).

---

## Source Structure

```
src/
├── api.js              Fetch helpers (api, get, post, patch, put)
├── App.jsx             Root component — tab-based navigation (useState only, no React Router)
├── index.css           All styles (CSS custom properties, dark mode via prefers-color-scheme)
├── main.jsx            Entry point — wraps App in AuthProvider
│
├── context/
│   └── AuthContext.jsx  Global auth state, toast notifications, competency/taxonomy reference data
│
├── components/
│   ├── CompetencyBar.jsx  Reusable mastery progress bar with 75% threshold marker
│   ├── MathDisplay.jsx    MathText (inline math) + SystemDisplay (SVG brace for equation systems)
│   ├── Modal.jsx          Modal (centered dialog) + Drawer (slide-over panel)
│   └── Navbar.jsx         Role-aware top navigation bar
│
└── views/
    ├── LoginView.jsx      Login form with forgot-password flow + demo quick-fill buttons
    ├── StudentView.jsx    Assessment list → AssessmentPlayer → AssessmentResult
    ├── TeacherView.jsx    Class heatmap, student review drawer, pre/post analytics, CSV export
    ├── ItemBankView.jsx   Item listing + filter + full CRUD editor modal
    └── AdminView.jsx      User management, audit log, system panel (AI mode, reset-demo)
```

## Key Design Decisions

- **No React Router** — navigation is `useState`-based tab switching in `App.jsx`
- **No Redux / Zustand** — global state lives in `AuthContext` (user, loading, toast, competencies)
- **No Tailwind / UI libraries** — plain CSS with custom properties in `index.css`
- **Vite proxy** — dev fetch calls use relative paths (`/api/...`); proxy forwards to `localhost:3000`
