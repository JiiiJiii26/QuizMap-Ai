import React, { useState } from 'react';
import { AccountModal } from './AccountModal';
import { useAuth } from '../context/AuthContext';

const ROLE_LABEL = {
  student: 'Student',
  teacher: 'Mathematics Teacher',
  admin: 'Administrator',
};

export function Navbar({ currentTab, setTab }) {
  const { user, logout } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  if (!user) return null;

  const getTabs = () => {
    switch (user.role) {
      case 'student':
        return [
          { id: 'assessments', label: 'My Assessments' },
          { id: 'graph', label: 'Graphing Calculator' },
          { id: 'profile', label: 'My Profile' },
        ];
      case 'teacher':
        return [
          { id: 'class-results', label: 'Class Results' },
          { id: 'compare', label: 'Pre/Post Analytics' },
          { id: 'items', label: 'Item Bank' },
          { id: 'graph', label: 'Graphing Calculator' },
        ];
      case 'admin':
        return [
          { id: 'users', label: 'Users' },
          { id: 'items', label: 'Item Bank' },
          { id: 'audit', label: 'Audit Log' },
          { id: 'system', label: 'System' },
        ];
      default:
        return [];
    }
  };

  const tabs = getTabs();

  return (
    <header className="topbar">
      <div className="in">
        <a className="brand" href="#" onClick={(e) => { e.preventDefault(); setTab(tabs[0]?.id); }}>
          <span className="logo">
            <svg width="18" height="18" viewBox="0 0 32 32" fill="none">
              <path d="M5 23 L13 11 L19 18 L27 7" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          QuizMap AI
        </a>

        <nav className="nav" aria-label="Main Navigation">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={currentTab === t.id ? 'on' : ''}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="who" role="button" tabIndex={0} title="My account" style={{ cursor: 'pointer' }}
          onClick={() => setAccountOpen(true)} onKeyDown={(e) => e.key === 'Enter' && setAccountOpen(true)}>
          <b>{user.full_name}</b>
          <span className="muted small">
            {ROLE_LABEL[user.role]}
            {user.class_name ? ` • ${user.class_name}` : ''}
          </span>
        </div>

        <button className="btn sm" onClick={logout}>
          Log out
        </button>
      </div>
      {accountOpen && <AccountModal isOpen onClose={() => setAccountOpen(false)} />}
    </header>
  );
}
