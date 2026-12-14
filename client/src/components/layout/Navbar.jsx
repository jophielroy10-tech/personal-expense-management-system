import { LogOut, Menu, Moon, Plus, Sun, Wifi, WifiOff } from 'lucide-react';
import SmartAlertsBell from '../ai/SmartAlertsBell';
import Button from '../common/Button';
import { useAuth } from '../../context/AuthContext';

export default function Navbar({
  pageTitle,
  pageSubtitle,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onQuickAction,
  apiStatus,
  refreshTick = 0,
}) {
  const { logout } = useAuth();
  const isDark = theme === 'dark';

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/85">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg dark:text-slate-100">
            {pageTitle}
          </h1>
          {pageSubtitle ? (
            <p className="hidden truncate text-xs text-slate-500 sm:block dark:text-slate-400">
              {pageSubtitle}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div
          className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${
            apiStatus === 'connected'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
              : apiStatus === 'offline'
              ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
          title="Backend API status on 127.0.0.1:3000"
        >
          {apiStatus === 'offline' ? (
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>
            {apiStatus === 'connected'
              ? 'SQLite Connected'
              : apiStatus === 'offline'
              ? 'Server Offline'
              : 'Connecting...'}
          </span>
        </div>

        <SmartAlertsBell refreshTick={refreshTick} />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
        >
          {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
        </button>

        {onQuickAction ? (
          <Button
            size="sm"
            leftIcon={Plus}
            onClick={onQuickAction}
          >
            <span className="hidden sm:inline">Quick Entry</span>
            <span className="sm:hidden">Add</span>
          </Button>
        ) : null}

        <button
          type="button"
          onClick={logout}
          aria-label="Sign out"
          title="Sign out"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
        >
          <LogOut className="h-4.5 w-4.5" />
        </button>
      </div>
    </header>
  );
}
