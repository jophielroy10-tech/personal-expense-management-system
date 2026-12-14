import { useState } from 'react';
import { KeyRound, Lock, LogOut } from 'lucide-react';
import Button from '../components/common/Button';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import { useAuth } from '../context/AuthContext';
import { changeAccountPassword } from '../services/api';

export default function ForcePasswordChange() {
  const { user, logout, setUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!currentPassword) {
      setError('Please enter your temporary or current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changeAccountPassword({
        email: user?.email,
        currentPassword,
        newPassword,
      });
      if (res?.user) {
        setUser(res.user);
      } else {
        setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
      }
    } catch (err) {
      setError(err.message || 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Password Change Required
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as {user?.email}
            </p>
          </div>
        </div>

        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          An administrator requires you to update your password before accessing your account.
        </p>

        {error ? <ErrorMessage message={error} className="mt-4" /> : null}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <Input
            label="Current / Temporary Password"
            type="password"
            placeholder="Enter temporary or current password"
            leftIcon={Lock}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            label="New Password"
            type="password"
            placeholder="Minimum 8 characters"
            leftIcon={Lock}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Input
            label="Confirm New Password"
            type="password"
            placeholder="Re-enter new password"
            leftIcon={Lock}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button type="button" variant="outline" leftIcon={LogOut} onClick={logout}>
              Sign Out
            </Button>
            <Button type="submit" loading={submitting} className="flex-1">
              Save New Password
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
