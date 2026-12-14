import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Loader from './components/common/Loader';
import MainLayout from './components/layout/MainLayout';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Income from './pages/Income';
import Budgets from './pages/Budgets';
import SavingsGoals from './pages/SavingsGoals';
import Analytics from './pages/Analytics';
import Suggestions from './pages/Suggestions';
import AiAdvisor from './pages/AiAdvisor';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import SuperAdmin from './pages/SuperAdmin';
import Login from './pages/Login';
import ForcePasswordChange from './pages/ForcePasswordChange';

function getInitialTheme() {
  try {
    const saved = localStorage.getItem('pfm_theme');
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function AppRoutes({ theme, toggleTheme }) {
  const { user, isAuthenticated, setupRequired, loading } = useAuth();
  const canAccessControlPanel = Boolean(
    user?.isSuperAdmin ||
      (user?.isAdmin &&
        Array.isArray(user?.permissions) &&
        user.permissions.some((permission) => permission.startsWith('admin:')))
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader size="lg" label="Checking local session..." />
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/setup"
        element={
          setupRequired ? (
            <Login mode="setup" />
          ) : isAuthenticated ? (
            <Navigate to="/" replace />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <Login mode="login" />}
      />
      <Route
        path="/register"
        element={
          isAuthenticated ? (
            <Navigate to="/" replace />
          ) : (
            <Login mode={setupRequired ? 'setup' : 'register'} />
          )
        }
      />
      <Route
        path="/forgot-password"
        element={isAuthenticated ? <Navigate to="/" replace /> : <Login mode="forgot" />}
      />
      <Route
        path="/change-password"
        element={
          isAuthenticated ? (
            user?.mustChangePassword ? (
              <ForcePasswordChange />
            ) : (
              <Navigate to="/" replace />
            )
          ) : (
            <Login mode="change" />
          )
        }
      />
      <Route
        path="/superadmin/*"
        element={
          setupRequired ? (
            <Navigate to="/setup" replace />
          ) : !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.mustChangePassword ? (
            <ForcePasswordChange />
          ) : canAccessControlPanel ? (
            <SuperAdmin theme={theme} onToggleTheme={toggleTheme} />
          ) : (
            <Navigate to="/" replace />
          )
        }
      />
      <Route
        element={
          setupRequired ? (
            <Navigate to="/setup" replace />
          ) : isAuthenticated ? (
            user?.mustChangePassword ? (
              <ForcePasswordChange />
            ) : (
              <MainLayout theme={theme} onToggleTheme={toggleTheme} />
            )
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/income" element={<Income />} />
        <Route path="/budgets" element={<Budgets />} />
        <Route path="/goals" element={<SavingsGoals />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/suggestions" element={<Suggestions />} />
        <Route path="/ai-advisor" element={<AiAdvisor />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route
        path="*"
        element={
          <Navigate to={setupRequired ? '/setup' : isAuthenticated ? '/' : '/login'} replace />
        }
      />
    </Routes>
  );
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('pfm_theme', theme);
    } catch {
      // Ignore storage restrictions
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes theme={theme} toggleTheme={toggleTheme} />
      </BrowserRouter>
    </AuthProvider>
  );
}
