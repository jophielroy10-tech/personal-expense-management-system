import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import Button from '../components/common/Button';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import { useAuth } from '../context/AuthContext';
import {
  changeAccountPassword,
  requestForgotPassword,
  resetPasswordWithCode,
} from '../services/api';

export default function Login({ mode = 'login' }) {
  const { login, setup, register, setupRequired, allowRegistration, maintenanceInfo } =
    useAuth();
  const navigate = useNavigate();

  const isSetup = mode === 'setup';
  const isRegister = mode === 'register';
  const isForgot = mode === 'forgot';
  const isChange = mode === 'change';
  const isAccountCreation = isSetup || isRegister;

  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [forgotStep, setForgotStep] = useState('request');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    setError('');
    setSuccessMessage('');
    setPassword('');
    setCurrentPassword('');
    setConfirmPassword('');
    setResetCode('');
    setForgotStep('request');
  }, [mode]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccessMessage('');

    if (isAccountCreation) {
      if (name.trim().length < 2) {
        setError('Name must be at least 2 characters long.');
        return;
      }
      if (username.trim() && !/^[a-zA-Z0-9._-]{3,32}$/.test(username.trim())) {
        setError('Username must be 3-32 characters (letters, numbers, ., _, or -).');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    if (isForgot && forgotStep === 'reset') {
      if (resetCode.trim().length < 6) {
        setError('Please enter the reset code provided by an administrator.');
        return;
      }
      if (password.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    if (isChange) {
      if (!currentPassword) {
        setError('Please enter your current password.');
        return;
      }
      if (password.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    if (mode === 'login') {
      const trimmedIdentifier = identifier.trim();
      if (!trimmedIdentifier) {
        setError('Email or username is required.');
        return;
      }
      if (trimmedIdentifier.includes('@')) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedIdentifier)) {
          setError('Please provide a valid email address.');
          return;
        }
      } else if (!/^[a-zA-Z0-9._-]{3,32}$/.test(trimmedIdentifier)) {
        setError('Please enter a valid email address or username (3-32 characters).');
        return;
      }
      if (!password) {
        setError('Password is required.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isSetup) {
        await setup({
          ...(username.trim() ? { username: username.trim().toLowerCase() } : {}),
          name: name.trim(),
          email: email.trim(),
          password,
        });
      } else if (isRegister) {
        await register({
          ...(username.trim() ? { username: username.trim().toLowerCase() } : {}),
          name: name.trim(),
          email: email.trim(),
          password,
        });
      } else if (isForgot) {
        if (forgotStep === 'request') {
          const res = await requestForgotPassword(email.trim());
          setSuccessMessage(
            res.message ||
              'Reset request submitted. Enter the one-time reset code below once shared by your Superadmin.'
          );
          setForgotStep('reset');
        } else {
          const res = await resetPasswordWithCode({
            email: email.trim(),
            resetCode: resetCode.trim(),
            newPassword: password,
          });
          setSuccessMessage(res.message || 'Password updated! Redirecting to sign in...');
          setPassword('');
          setConfirmPassword('');
          setResetCode('');
          setTimeout(() => navigate('/login'), 1200);
        }
      } else if (isChange) {
        const res = await changeAccountPassword({
          email: email.trim(),
          currentPassword,
          newPassword: password,
        });
        setSuccessMessage(res.message || 'Password changed! You can now sign in.');
        setCurrentPassword('');
        setPassword('');
        setConfirmPassword('');
        setTimeout(() => navigate('/login'), 1200);
      } else {
        const trimmedIdentifier = identifier.trim();
        await login({
          email: trimmedIdentifier,
          identifier: trimmedIdentifier,
          password,
        });
      }
    } catch (err) {
      setError(err.message || 'Request failed. Please check your details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const titleText = isSetup
    ? 'Initial Account Setup'
    : isRegister
      ? 'Create New Account'
      : isForgot
        ? 'Forgot Password'
        : isChange
          ? 'Change Account Password'
          : 'Sign In to Expenser';

  const subtitleText = isAccountCreation
    ? 'Create your private personal finance workspace (INR)'
    : isForgot
      ? 'Request a reset code or set a new password using an admin reset code'
      : isChange
        ? 'Verify your current password to set a new password'
        : 'Personal Expense & Savings Management (INR)';

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="Expenser logo" className="h-10 w-10" />
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {titleText}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitleText}</p>
          </div>
        </div>

        {maintenanceInfo?.maintenanceMode ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Maintenance Mode Active</p>
              <p className="mt-0.5 leading-relaxed">
                {maintenanceInfo.maintenanceMessage ||
                  'Only Superadmin sign-ins are permitted during system maintenance.'}
              </p>
            </div>
          </div>
        ) : null}

        {isAccountCreation ? (
          <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300">
            <div className="flex items-center gap-2 font-semibold">
              {isSetup ? (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              ) : (
                <UserPlus className="h-4 w-4 shrink-0" />
              )}
              {isSetup ? 'Primary Workspace Setup' : 'Private Multi-User Workspace'}
            </div>
            <p className="mt-1 leading-relaxed">
              Your financial data (transactions, budgets, goals, AI insights, and reports) stays
              strictly private to your account.
            </p>
          </div>
        ) : null}

        {isForgot ? (
          <div className="mt-5 flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-medium dark:border-slate-800 dark:bg-slate-800/50">
            <button
              type="button"
              onClick={() => {
                setForgotStep('request');
                setError('');
              }}
              className={`flex-1 rounded-lg px-3 py-1.5 transition-colors ${
                forgotStep === 'request'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              1. Request Reset
            </button>
            <button
              type="button"
              onClick={() => {
                setForgotStep('reset');
                setError('');
              }}
              className={`flex-1 rounded-lg px-3 py-1.5 transition-colors ${
                forgotStep === 'reset'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              2. Have Reset Code
            </button>
          </div>
        ) : null}

        {error ? (
          <ErrorMessage
            title={
              isAccountCreation
                ? 'Registration Error'
                : isForgot || isChange
                  ? 'Password Update Error'
                  : 'Authentication Failed'
            }
            message={error}
            className="mt-5"
          />
        ) : null}

        {successMessage ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="leading-relaxed">{successMessage}</p>
          </div>
        ) : null}

        {isRegister && !allowRegistration ? (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
            Public self-registration is currently disabled by the Superadmin. Contact an
            administrator to create an account for you.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {isAccountCreation ? (
              <>
                <Input
                  label="Full Name"
                  type="text"
                  placeholder="Aarav Sharma"
                  leftIcon={User}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                <Input
                  label="Username (optional)"
                  type="text"
                  placeholder="aarav_sharma"
                  leftIcon={AtSign}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </>
            ) : null}

            {mode === 'login' ? (
              <Input
                label="Email or Username"
                name="email"
                type="text"
                autoComplete="username"
                placeholder="you@example.com or superadmin"
                leftIcon={Mail}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
            ) : (
              <Input
                label="Email Address"
                type="email"
                placeholder="you@example.com"
                leftIcon={Mail}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            )}

            {isForgot && forgotStep === 'reset' ? (
              <Input
                label="One-Time Reset Code (from Administrator)"
                type="text"
                placeholder="e.g. A1B2C3D4"
                leftIcon={KeyRound}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                required
              />
            ) : null}

            {isChange ? (
              <Input
                label="Current Password"
                type="password"
                placeholder="Enter current password"
                leftIcon={Lock}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            ) : null}

            {!isForgot || forgotStep === 'reset' ? (
              <Input
                label={isForgot || isChange ? 'New Password' : 'Password'}
                type="password"
                placeholder={
                  isAccountCreation || isForgot || isChange
                    ? 'Minimum 8 characters'
                    : 'Enter your password'
                }
                leftIcon={Lock}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            ) : null}

            {isAccountCreation || (isForgot && forgotStep === 'reset') || isChange ? (
              <Input
                label={isForgot || isChange ? 'Confirm New Password' : 'Confirm Password'}
                type="password"
                placeholder="Re-enter your password"
                leftIcon={Lock}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            ) : null}

            {mode === 'login' ? (
              <div className="flex items-center justify-between text-xs">
                <Link
                  to="/forgot-password"
                  className="font-medium text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
                >
                  Forgot password?
                </Link>
                <Link
                  to="/change-password"
                  className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Change password
                </Link>
              </div>
            ) : null}

            <Button type="submit" loading={submitting} className="w-full">
              {isAccountCreation
                ? 'Create Account & Initialize Categories'
                : isForgot
                  ? forgotStep === 'request'
                    ? 'Request Reset Code'
                    : 'Reset Password'
                  : isChange
                    ? 'Update Password'
                    : 'Sign In'}
            </Button>
          </form>
        )}

        <div className="mt-6 space-y-2 border-t border-slate-100 pt-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {mode === 'login' ? (
            <>
              {allowRegistration ? (
                <p>
                  New here or joining via a shared link?{' '}
                  <Link
                    to="/register"
                    className="font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
                  >
                    Create a new account
                  </Link>
                </p>
              ) : null}
              {setupRequired ? (
                <p>
                  Setting up your primary vault?{' '}
                  <Link
                    to="/setup"
                    className="font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
                  >
                    Go to Initial Setup
                  </Link>
                </p>
              ) : null}
            </>
          ) : isSetup ? (
            <p>
              Already have an account or Superadmin access?{' '}
              <Link
                to="/login"
                className="font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
              >
                Sign in here
              </Link>
            </p>
          ) : (
            <p>
              Back to{' '}
              <Link
                to="/login"
                className="font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300"
              >
                Sign in
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
