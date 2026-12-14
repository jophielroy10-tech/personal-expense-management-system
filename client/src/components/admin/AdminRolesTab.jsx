import { useEffect, useState } from 'react';
import { Lock, Save, ShieldCheck } from 'lucide-react';
import Button from '../common/Button';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import { ROLE_BADGE_CLASSES } from './adminHelpers';

export default function AdminRolesTab({ matrix, loading, error, onRetry, onSavePermissions }) {
  const [adminPerms, setAdminPerms] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    const adminRole = matrix?.roles?.find((r) => r.role === 'admin');
    if (adminRole && Array.isArray(adminRole.permissions)) {
      const nextMap = {};
      for (const item of adminRole.permissions) {
        nextMap[item.key] = Boolean(item.enabled);
      }
      setAdminPerms(nextMap);
    }
  }, [matrix]);

  if (loading) {
    return <Loader fullHeight label="Loading role permission matrix..." />;
  }

  if (error) {
    return <ErrorMessage title="Unable to load role matrix" message={error} onRetry={onRetry} />;
  }

  if (!matrix?.roles) {
    return null;
  }

  const adminRole = matrix.roles.find((r) => r.role === 'admin');
  const superadminOnly = matrix.superadminOnlyPermissions || [];

  const handleToggle = (key) => {
    setAdminPerms((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    try {
      await onSavePermissions(adminPerms);
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {matrix.roles.map((roleItem) => (
          <div
            key={roleItem.role}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide ${
                  ROLE_BADGE_CLASSES[roleItem.role] || ROLE_BADGE_CLASSES.user
                }`}
              >
                {roleItem.label}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {roleItem.editable ? 'Configurable' : 'System Defined'}
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {roleItem.description}
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {roleItem.role === 'admin' ? (
                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  {Object.values(adminPerms).filter(Boolean).length} delegated admin permissions active
                </span>
              ) : (
                (roleItem.permissions || []).slice(0, 6).map((perm) => (
                  <code
                    key={perm}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {perm}
                  </code>
                ))
              )}
              {roleItem.role === 'superadmin' && (roleItem.permissions || []).length > 6 ? (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  +{roleItem.permissions.length - 6} more
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Delegated ADMIN Permissions
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Configure which administrative actions accounts with the ADMIN role are permitted to perform. Changes are enforced immediately by backend middleware.
            </p>
          </div>
          <Button leftIcon={Save} onClick={() => setConfirmOpen(true)} loading={saving}>
            Save Role Permissions
          </Button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(adminRole?.permissions || []).map((perm) => {
            const checked = Boolean(adminPerms[perm.key]);
            return (
              <label
                key={perm.key}
                className={`flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-4 transition-colors ${
                  checked
                    ? 'border-teal-300 bg-teal-50/50 dark:border-teal-800 dark:bg-teal-950/20'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {perm.label}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {perm.description}
                  </p>
                  <code className="mt-2 inline-block text-[11px] text-slate-500 dark:text-slate-400">
                    {perm.key}
                  </code>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggle(perm.key)}
                  className="mt-1 h-4.5 w-4.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 dark:border-slate-700"
                />
              </label>
            );
          })}
        </div>

        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Superadmin-Only Guardrails (Non-Delegable)
              </h4>
              <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-300/90">
                These privileges can never be granted to ADMIN or USER roles, preventing privilege escalation:
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {superadminOnly.map((perm) => (
                  <code
                    key={perm}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                  >
                    {perm}
                  </code>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSave}
        title="Update ADMIN Role Permissions"
        description="Apply the updated permission matrix to all users with the ADMIN role? This takes effect immediately on protected backend routes."
        confirmLabel="Apply Permissions"
        variant="primary"
        loading={saving}
      />
    </div>
  );
}
