import React, { useState, useEffect } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { LoginView } from './views/LoginView';
import { StudentView } from './views/StudentView';
import { TeacherView } from './views/TeacherView';
import { AdminView } from './views/AdminView';
import { ItemBankView } from './views/ItemBankView';
import { GraphingCalculator } from './components/GraphingCalculator';
import { ForcePasswordChange } from './components/AccountModal';

export function App() {
  const { user, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState('');

  // Default tab when user logs in or role switches
  useEffect(() => {
    if (user) {
      if (user.role === 'student') setCurrentTab('assessments');
      else if (user.role === 'teacher') setCurrentTab('class-results');
      else if (user.role === 'admin') setCurrentTab('users');
    } else {
      setCurrentTab('');
    }
  }, [user?.id, user?.role]); // not [user]: editing the profile must not bounce you back to the first tab

  if (loading) {
    return (
      <div className="empty" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  if (user.must_change_password) return <ForcePasswordChange />;

  const renderContent = () => {
    if (currentTab === 'graph') {
      return <GraphingCalculator />;
    }

    if (user.role === 'student') {
      return <StudentView activeSubTab={currentTab} />;
    }

    if (user.role === 'teacher') {
      if (currentTab === 'items') return <ItemBankView />;
      return <TeacherView activeSubTab={currentTab} />;
    }

    if (user.role === 'admin') {
      if (currentTab === 'items') return <ItemBankView />;
      return <AdminView activeSubTab={currentTab} />;
    }

    return null;
  };

  return (
    <>
      <Navbar currentTab={currentTab} setTab={setCurrentTab} />
      <main id="main">{renderContent()}</main>
    </>
  );
}

export default App;
