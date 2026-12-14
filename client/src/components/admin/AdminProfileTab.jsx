import { useState } from 'react';
import { KeyRound, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { changeAccountPassword, updateThemeSetting } from '../../services/api';
import Button from '../common/Button';
import Input from '../common/Input';
import {
  ROLE_BADGE_CLASSES,
  STATUS_BADGE_CLASSES,
  formatAdminDateTime,
  formatRoleLabel,
} from './adminHelpers';

export default function AdminProfileTab({ user, theme, onToggleTheme, onNotify, onRefreshAuth }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!currentPassword) {
      onNotify?.({ type: 'error', message: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 8) {
      onNotify?.({ type: 'error', message: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify?.({ type: 'error', message: 'New passwords do not match.' });
      return;
    }

    setSaving(true);
    try {
      const res = await changeAccountPassword({
        email: user?.email,
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await onRefreshAuth?.();
      onNotify?.({ type: 'success', message: res.message || 'Password updated successfully.' });
    } catch (err) {
      onNotify?.({ type: 'error', message: err.message || 'Could not update password.' });
    } finally {
      setSaving(false);
    }
  };

  const handleThemeSwitch = async () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    onToggleTheme?.();
    try {
      await updateThemeSetting(nextTheme);
    } catch {
      // Local theme toggle remains applied
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600/10 text-teal-700 dark:bg-teal-400/10 dark:text-teal-300">
                <User className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {user?.name}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  @{user?.username} &middot; {user?.email}
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  ROLE_BADGE_CLASSES[user?.role] || ROLE_BADGE_CLASSES.user
                }`}
              >
                {formatRoleLabel(user?.role)}
              </span>
              <span
                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                  STATUS_BADGE_CLASSES[user?.status] || STATUS_BADGE_CLASSES.active
                }`}
              >
                {user?.status || 'active'}
              </span>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 text-xs sm:grid-cols-2 dark:border-slate-800">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Account Created</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {formatAdminDateTime(user?.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Last Login</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                {formatAdminDateTime(user?.lastLoginAt)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              Active Backend Permissions
            </h4>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(user?.permissions || []).map((perm) => (
                <code
                  key={perm}
                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {perm}
                </code>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Interface Theme
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Currently using {theme === 'dark' ? 'Dark' : 'Light'} mode
            </p>
          </div>
          <Button
            variant="outline"
            leftIcon={theme === 'dark' ? Sun : Moon}
            onClick={handleThemeSwitch}
          >
            Switch to {theme === 'dark' ? 'Light' : 'Dark'}
          </Button>
        </div>
      </div>

      <form
        onSubmit={handlePasswordSubmit}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <KeyRound className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
            Change Own Password
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Passwords are always hashed with bcrypt and never stored or displayed in plain text.
          </p>
        </div>

        <Input
          label="Current Password"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <Input
          label="New Password"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          helperText="Minimum 8 characters."
          required
        />
        <Input
          label="Confirm New Password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          required
        />

        <div className="pt-2">
          <Button type="submit" loading={saving}>
            Update Password
          </Button>
        </div>
      </form>
    </div>
  );
}
