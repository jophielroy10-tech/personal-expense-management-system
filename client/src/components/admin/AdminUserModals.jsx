import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Lock, ShieldCheck, User, UserPlus } from 'lucide-react';
import Button from '../common/Button';
import Input from '../common/Input';
import Loader from '../common/Loader';
import Modal from '../common/Modal';
import {
  AUDIT_STATUS_CLASSES,
  ROLE_BADGE_CLASSES,
  STATUS_BADGE_CLASSES,
  formatActionType,
  formatAdminDateTime,
  formatRoleLabel,
} from './adminHelpers';

export function CreateUserModal({ isOpen, onClose, isSuperAdmin, onSubmit }) {
  const [form, setForm] = useState({
    username: '',
    name: '',
    email: '',
    password: '',
    role: 'user',
    status: 'active',
    mustChangePassword: true,
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        username: form.username.trim() || undefined,
      };
      await onSubmit(payload);
      setForm({
        username: '',
        name: '',
        email: '',
        password: '',
        role: 'user',
        status: 'active',
        mustChangePassword: true,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Provision New User Account"
      description="Passwords are stored using bcrypt hashing. Optionally require password update on first login."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Full Name"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            placeholder="Alex Sharma"
            required
          />
          <Input
            label="Username (Optional)"
            value={form.username}
            onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
            placeholder="alex.sharma"
            helperText="Auto-generated if left blank"
          />
        </div>

        <Input
          label="Email Address"
          type="email"
          value={form.email}
          onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          placeholder="alex@example.com"
          required
        />

        <Input
          label="Initial Password"
          type="password"
          value={form.password}
          onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
          minLength={8}
          placeholder="Minimum 8 characters"
          required
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Assigned Role
            </label>
            <select
              value={form.role}
              onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="user">USER</option>
              {isSuperAdmin ? <option value="admin">ADMIN</option> : null}
              {isSuperAdmin ? <option value="superadmin">SUPERADMIN</option> : null}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Account Status
            </label>
            <select
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={form.mustChangePassword}
            onChange={(e) => setForm((p) => ({ ...p, mustChangePassword: e.target.checked }))}
            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
          />
          Require user to change password on first login
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" leftIcon={UserPlus} loading={submitting}>
            Create Account
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function EditProfileModal({ userTarget, onClose, onSubmit }) {
  const [form, setForm] = useState({ username: '', name: '', email: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (userTarget) {
      setForm({
        username: userTarget.username || '',
        name: userTarget.name || '',
        email: userTarget.email || '',
      });
    }
  }, [userTarget]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!userTarget) return;
    setSaving(true);
    try {
      await onSubmit(userTarget.id, form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(userTarget)}
      onClose={onClose}
      title="Edit User Profile"
      description="Update username, full name, or email address. All updates are recorded in the audit log."
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Username"
          value={form.username}
          onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
          required
        />
        <Input
          label="Full Name"
          value={form.name}
          onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
          required
        />
        <Input
          label="Email Address"
          type="email"
          value={form.email}
          onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          required
        />

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Save Profile
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ResetPasswordModal({
  userTarget,
  onClose,
  onResetPassword,
  onIssueCode,
}) {
  const [mode, setMode] = useState('temporary');
  const [newPassword, setNewPassword] = useState('');
  const [forceChangeNextLogin, setForceChangeNextLogin] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [generatedCredential, setGeneratedCredential] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (userTarget) {
      setMode('temporary');
      setNewPassword('');
      setForceChangeNextLogin(true);
      setGeneratedCredential(null);
      setCopied(false);
    }
  }, [userTarget]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!userTarget) return;
    setSubmitting(true);
    try {
      const result = await onResetPassword(userTarget.id, {
        mode,
        newPassword: mode === 'custom' ? newPassword : undefined,
        forceChangeNextLogin: mode === 'temporary' ? true : forceChangeNextLogin,
      });
      if (result?.temporaryPassword) {
        setGeneratedCredential({
          type: 'Temporary Password (One-Time Display)',
          value: result.temporaryPassword,
        });
      } else {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueCodeClick = async () => {
    if (!userTarget) return;
    setSubmitting(true);
    try {
      const res = await onIssueCode(userTarget.id);
      if (res?.resetCode) {
        setGeneratedCredential({
          type: '30-Minute Self-Service Reset Code',
          value: res.resetCode,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const copyCredential = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <Modal
      isOpen={Boolean(userTarget)}
      onClose={onClose}
      title="Administrator Password Reset"
      description={
        userTarget
          ? `Reset authentication credentials for ${userTarget.name} (@${userTarget.username}). Existing passwords are never visible and active sessions will be revoked.`
          : ''
      }
      size="md"
    >
      {generatedCredential ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              {generatedCredential.type}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 dark:bg-slate-900 dark:text-slate-100">
              <span className="select-all">{generatedCredential.value}</span>
              <button
                type="button"
                onClick={() => copyCredential(generatedCredential.value)}
                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
              Share this securely with the user now. For security, this value is not stored in plain text and cannot be retrieved again after closing.
            </p>
          </div>

          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('temporary')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'temporary'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Generate Temp Password
            </button>
            <button
              type="button"
              onClick={() => setMode('custom')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'custom'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Set Custom Password
            </button>
          </div>

          {mode === 'temporary' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
              Generates a high-entropy temporary password, hashes it with bcrypt, revokes existing sessions, and forces the user to pick their own password upon next sign-in.
            </div>
          ) : (
            <>
              <Input
                label="New Password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                placeholder="Minimum 8 characters"
                required
              />
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={forceChangeNextLogin}
                  onChange={(e) => setForceChangeNextLogin(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                Force password update on next login
              </label>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {userTarget?.role !== 'superadmin' ? (
              <Button
                variant="outline"
                size="sm"
                leftIcon={KeyRound}
                onClick={handleIssueCodeClick}
                disabled={submitting}
              >
                Issue Reset Code Instead
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" loading={submitting}>
                Reset Password
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function RoleChangeModal({ userTarget, currentUserId, onClose, onSubmit }) {
  const [role, setRole] = useState('user');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (userTarget) {
      setRole(userTarget.role || 'user');
    }
  }, [userTarget]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!userTarget) return;
    setSaving(true);
    try {
      await onSubmit(userTarget.id, role);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(userTarget)}
      onClose={onClose}
      title="Change User Role"
      description={
        userTarget
          ? `Assign RBAC role for ${userTarget.name} (@${userTarget.username}). Note: downgrading yourself or the last active Superadmin is blocked by backend safeguards.`
          : ''
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          {[
            {
              value: 'user',
              title: 'USER',
              desc: 'Personal financial tracker access only.',
            },
            {
              value: 'admin',
              title: 'ADMIN',
              desc: 'Accesses only permissions explicitly granted in Role Management.',
            },
            {
              value: 'superadmin',
              title: 'SUPERADMIN',
              desc: 'Full system administration and role governance.',
            },
          ].map((opt) => (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                role === opt.value
                  ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <input
                type="radio"
                name="roleChoice"
                value={opt.value}
                checked={role === opt.value}
                onChange={() => setRole(opt.value)}
                disabled={userTarget?.id === currentUserId && opt.value !== 'superadmin'}
                className="mt-0.5 text-teal-600 focus:ring-teal-500"
              />
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {opt.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{opt.desc}</div>
              </div>
            </label>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" leftIcon={ShieldCheck} loading={saving}>
            Confirm Role Change
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function UserProfileModal({ isOpen, loading, profileData, onClose }) {
  const profileUser = profileData?.user;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="User Profile & Security Summary"
      description="Account metadata, login history, and audit trail (private financial records remain isolated)."
      size="lg"
    >
      {loading ? (
        <Loader label="Loading user security profile..." className="py-10" />
      ) : !profileUser ? (
        <p className="py-6 text-center text-sm text-slate-500">Profile unavailable.</p>
      ) : (
        <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600/10 text-teal-700 dark:text-teal-300">
                <User className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {profileUser.name}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  @{profileUser.username} &middot; {profileUser.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                  ROLE_BADGE_CLASSES[profileUser.role] || ROLE_BADGE_CLASSES.user
                }`}
              >
                {formatRoleLabel(profileUser.role)}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                  STATUS_BADGE_CLASSES[profileUser.status] || STATUS_BADGE_CLASSES.active
                }`}
              >
                {profileUser.status}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Created</span>
              <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {formatAdminDateTime(profileUser.createdAt)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Last Login</span>
              <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {formatAdminDateTime(profileUser.lastLoginAt)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Active Sessions</span>
              <p className="mt-1 font-semibold text-teal-600 dark:text-teal-400">
                {profileUser.activeSessionCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Password State</span>
              <p className="mt-1 flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                <Lock className="h-3.5 w-3.5 text-emerald-500" />
                {profileUser.mustChangePassword ? 'Must change' : 'Protected'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Login History
              </h5>
              <div className="mt-2.5 space-y-2">
                {(profileData?.recentLogins || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No login attempts recorded.</p>
                ) : (
                  profileData.recentLogins.slice(0, 6).map((l) => (
                    <div key={l.id} className="flex items-center justify-between text-xs">
                      <span
                        className={
                          l.success
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : 'font-medium text-rose-600 dark:text-rose-400'
                        }
                      >
                        {l.success ? 'Success' : `Failed (${l.failureReason || 'Invalid'})`}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(l.createdAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Audit Events
              </h5>
              <div className="mt-2.5 space-y-2">
                {(profileData?.auditEvents || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No audit events recorded.</p>
                ) : (
                  profileData.auditEvents.slice(0, 6).map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {formatActionType(a.actionType)}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                          AUDIT_STATUS_CLASSES[a.status] || AUDIT_STATUS_CLASSES.success
                        }`}
                      >
                        {a.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
