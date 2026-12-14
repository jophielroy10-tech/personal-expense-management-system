import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Power,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import Button from '../common/Button';
import ConfirmDialog from '../common/ConfirmDialog';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import {
  ROLE_BADGE_CLASSES,
  AUDIT_STATUS_CLASSES,
  formatActionType,
  formatAdminDateTime,
  formatRoleLabel,
  hasAdminPermission,
} from './adminHelpers';

const CONTROL_STATUS_STYLES = {
  ACTIVE:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  WARNING:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300',
  INACTIVE:
    'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  NOT_CONFIGURED:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300',
};

export default function AdminSecurityTab({
  currentUser,
  securityData,
  loading,
  error,
  onRetry,
  onRevokeSessions,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revoking, setRevoking] = useState(false);

  if (loading) {
    return <Loader fullHeight label="Loading security center..." />;
  }

  if (error) {
    return <ErrorMessage title="Unable to load security center" message={error} onRetry={onRetry} />;
  }

  if (!securityData) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Security center unavailable"
        description="Security telemetry will appear once authentication activity is recorded."
      />
    );
  }

  const {
    controls = [],
    stats = {},
    recentSecurityEvents = [],
    pendingRequests = [],
    resetEvents = [],
    forcedUsers = [],
    activeSessionUsers = [],
    totalActiveSessions = 0,
  } = securityData;

  const canRevoke = hasAdminPermission(currentUser, 'admin:sessions:revoke');

  const handleCopyCode = async (id, code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await onRevokeSessions(revokeTarget);
      setRevokeTarget(null);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            Active User Sessions
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {totalActiveSessions}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            Pending Reset Requests
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
            {pendingRequests.filter((r) => r.status === 'pending').length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            Forced Password Change
          </p>
          <p className="mt-1 text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {forcedUsers.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            Failed Logins (24h / Total)
          </p>
          <p className="mt-1 text-2xl font-bold text-rose-600 dark:text-rose-400">
            {stats.failedLogins24h ?? 0} / {stats.failedLoginsTotal ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            Suspended / Deactivated
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {stats.suspendedAccountsCount ?? 0} / {stats.deactivatedAccountsCount ?? 0}
          </p>
        </div>
      </div>

      {controls.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
            Security Controls Posture
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Verified runtime configuration and security enforcement statuses across authentication, sessions, CSRF, and rate limiting.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {controls.map((ctrl) => (
              <div
                key={ctrl.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ctrl.name}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                      CONTROL_STATUS_STYLES[ctrl.status] || CONTROL_STATUS_STYLES.INACTIVE
                    }`}
                  >
                    {ctrl.status}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {ctrl.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {recentSecurityEvents.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent Security Audit Events
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="pb-2 pr-3">Event</th>
                  <th className="pb-2 pr-3">Description</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentSecurityEvents.slice(0, 10).map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                      {formatActionType(evt.actionType)}
                    </td>
                    <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                      {evt.description || evt.actionType}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                          AUDIT_STATUS_CLASSES[evt.status] || AUDIT_STATUS_CLASSES.success
                        }`}
                      >
                        {evt.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2 text-slate-500 dark:text-slate-400">
                      {formatAdminDateTime(evt.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <KeyRound className="h-4.5 w-4.5 text-amber-500" />
            Reset Code Requests
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Time-limited verification codes generated for password recovery. Passwords are never stored or displayed.
          </p>

          <div className="mt-4 overflow-x-auto">
            {pendingRequests.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                No password reset code requests found.
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2 pr-3">Account</th>
                    <th className="pb-2 pr-3">Code</th>
                    <th className="pb-2 pr-3">Status</th>
                    <th className="pb-2">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingRequests.map((req) => (
                    <tr key={req.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {req.userName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {req.userEmail}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5">
                          <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                            {req.resetCode}
                          </code>
                          {req.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() => handleCopyCode(req.id, req.resetCode)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              title="Copy reset code"
                            >
                              {copiedId === req.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs capitalize">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            req.status === 'pending'
                              ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300'
                              : req.status === 'completed'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {req.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(req.expiresAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Lock className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
            Active Authenticated Sessions
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Sessions stored in SQLiteSessionStore. Revoking sessions immediately invalidates cookies for that user.
          </p>

          <div className="mt-4 space-y-2.5">
            {activeSessionUsers.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                No active user sessions detected.
              </p>
            ) : (
              activeSessionUsers.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          ROLE_BADGE_CLASSES[item.role] || ROLE_BADGE_CLASSES.user
                        }`}
                      >
                        {formatRoleLabel(item.role)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      @{item.username} &middot; {item.activeSessionCount} active session(s) &middot; Last login:{' '}
                      {formatAdminDateTime(item.lastLoginAt)}
                    </p>
                  </div>

                  {canRevoke && item.id !== currentUser?.id ? (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={Power}
                      onClick={() => setRevokeTarget(item)}
                    >
                      Revoke
                    </Button>
                  ) : item.id === currentUser?.id ? (
                    <span className="text-xs font-medium text-teal-600 dark:text-teal-400">
                      Current Session
                    </span>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <ShieldAlert className="h-4.5 w-4.5 text-indigo-500" />
            Accounts Requiring Next-Login Password Change
          </h3>
          <div className="mt-4">
            {forcedUsers.length === 0 ? (
              <p className="py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                No accounts currently have pending forced password changes.
              </p>
            ) : (
              <div className="space-y-2">
                {forcedUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5 text-sm dark:border-indigo-900/50 dark:bg-indigo-950/20"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {u.name}
                      </span>{' '}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        (@{u.username})
                      </span>
                    </div>
                    <span className="text-xs text-indigo-700 dark:text-indigo-300">
                      Flagged {formatAdminDateTime(u.updatedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Password Reset Audit History
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Records reset method and administrator attribution without exposing credential values
          </p>
          <div className="mt-4 overflow-x-auto">
            {resetEvents.length === 0 ? (
              <p className="py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                No password reset events recorded yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2 pr-3">Account</th>
                    <th className="pb-2 pr-3">Method</th>
                    <th className="pb-2 pr-3">Admin</th>
                    <th className="pb-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {resetEvents.map((evt) => (
                    <tr key={evt.id}>
                      <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                        @{evt.userUsername || evt.userEmail}
                      </td>
                      <td className="py-2 pr-3">
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                          {evt.method}
                        </code>
                      </td>
                      <td className="py-2 pr-3 text-slate-500 dark:text-slate-400">
                        {evt.adminEmail || 'Self-service'}
                      </td>
                      <td className="py-2 text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(evt.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
        title="Revoke User Sessions"
        description={
          revokeTarget
            ? `Immediately terminate all active sessions for ${revokeTarget.name} (@${revokeTarget.username})? They will need to sign in again.`
            : ''
        }
        confirmLabel="Revoke Sessions"
        variant="danger"
        loading={revoking}
      />
    </div>
  );
}
