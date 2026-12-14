import { NavLink } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function Sidebar({ navItems, apiStatus }) {
  const { user, logout } = useAuth();
  const primaryItems = navItems.filter((item) => item.group === 'primary');
  const insightItems = navItems.filter((item) => item.group === 'insights');
  const systemItems = navItems.filter((item) => item.group === 'system');

  const renderLink = (item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        className={({ isActive }) =>
          `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
            isActive
              ? 'bg-teal-50 text-teal-700 shadow-2xs dark:bg-teal-950/60 dark:text-teal-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
          }`
        }
      >
        <Icon className="h-4.5 w-4.5 shrink-0 transition-transform group-hover:scale-105" />
        <span className="truncate">{item.label}</span>
      </NavLink>
    );
  };

  return (
    <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white dark:lg:border-slate-800 dark:lg:bg-slate-900">
      <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
        <img src="/logo.svg" alt="Personal Finance Manager logo" className="h-9 w-9 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Expenser
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            Personal Finance (INR)
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Sidebar Navigation">
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Overview
          </p>
          {primaryItems.map(renderLink)}
        </div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Planning & Insights
          </p>
          {insightItems.map(renderLink)}
        </div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Preferences
          </p>
          {systemItems.map(renderLink)}
        </div>
      </nav>

      <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="truncate">{user?.name || 'Local Vault'}</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {user?.email || '127.0.0.1 • SQLite'}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            {apiStatus === 'connected' ? 'API Connected • SQLite' : 'Checking API...'}
          </p>
        </div>

        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
