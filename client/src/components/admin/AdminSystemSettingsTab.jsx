import { useEffect, useState } from 'react';
import { AlertTriangle, Cpu, Database, Lock, Save, Server, Settings } from 'lucide-react';
import Button from '../common/Button';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorMessage from '../common/ErrorMessage';
import Input from '../common/Input';
import Loader from '../common/Loader';
import { formatAdminDateTime } from './adminHelpers';

export default function AdminSystemSettingsTab({
  systemData,
  loading,
  error,
  onRetry,
  onSaveSettings,
}) {
  const [form, setForm] = useState({
    allowRegistration: true,
    maintenanceMode: false,
    maintenanceMessage: '',
    sessionMaxAgeHours: 168,
  });
  const [saving, setSaving] = useState(false);
  const [confirmMaintenanceOpen, setConfirmMaintenanceOpen] = useState(false);

  useEffect(() => {
    if (systemData?.settings) {
      setForm({
        allowRegistration: Boolean(systemData.settings.allowRegistration),
        maintenanceMode: Boolean(systemData.settings.maintenanceMode),
        maintenanceMessage:
          systemData.settings.maintenanceMessage ||
          'System is currently undergoing scheduled maintenance. Only Superadmin access is active.',
        sessionMaxAgeHours: Number(systemData.settings.sessionMaxAgeHours || 168),
      });
    }
  }, [systemData]);

  if (loading) {
    return <Loader fullHeight label="Loading system configuration..." />;
  }

  if (error) {
    return <ErrorMessage title="Unable to load system settings" message={error} onRetry={onRetry} />;
  }

  if (!systemData) {
    return null;
  }

  const {
    application = {},
    health = {},
    databaseMetrics = {},
    sessionConfig = {},
    aiConfig = {},
    backupStatus = {},
  } = systemData;

  const submitSettings = async () => {
    setSaving(true);
    try {
      await onSaveSettings(form);
      setConfirmMaintenanceOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = (e) => {
    e.preventDefault();
    if (form.maintenanceMode && !systemData?.settings?.maintenanceMode) {
      setConfirmMaintenanceOpen(true);
      return;
    }
    submitSettings();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Application
            </span>
            <Server className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {application.name} v{application.version}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ports: {application.configuredPorts?.frontend ?? 5173} (UI) /{' '}
            {application.configuredPorts?.backend ?? application.backendPort} (API) &middot; Node{' '}
            {application.nodeVersion}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Backend &amp; SQLite Health
            </span>
            <Database className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-lg font-bold capitalize text-emerald-600 dark:text-emerald-400">
            {health.backend} / {health.database}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {health.databaseType || 'SQLite'} &middot; Uptime: {health.uptimeSeconds}s &middot; Env:{' '}
            {application.environment}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Total DB Records
            </span>
            <Cpu className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {databaseMetrics.totalDatabaseRecords}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {databaseMetrics.usersCount} users &middot; {databaseMetrics.transactionsCount} transactions &middot; {databaseMetrics.auditLogsCount} audits
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Local Backup Status
            </span>
            <Lock className="h-4.5 w-4.5 text-amber-500" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            {backupStatus.backupCount} Snapshot(s)
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Last backup: {backupStatus.lastBackupAt ? formatAdminDateTime(backupStatus.lastBackupAt) : 'None yet'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <form
          onSubmit={handleSaveClick}
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs xl:col-span-2 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Settings className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
                System Governance Controls
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Manage registration availability, session lifetime defaults, and maintenance mode.
              </p>
            </div>
            <Button type="submit" leftIcon={Save} loading={saving}>
              Save Settings
            </Button>
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Allow Public User Registration
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                When disabled, self-service signup on /register is blocked and only Superadmin/Admin provisioning can add accounts.
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.allowRegistration}
              onChange={(e) => setForm((p) => ({ ...p, allowRegistration: e.target.checked }))}
              className="mt-1 h-4.5 w-4.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
          </label>

          <label
            className={`flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-4 ${
              form.maintenanceMode
                ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Maintenance Mode
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Suspends access across the application for regular USER and ADMIN accounts (503 Maintenance Mode) while keeping Superadmin control active.
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.maintenanceMode}
              onChange={(e) => setForm((p) => ({ ...p, maintenanceMode: e.target.checked }))}
              className="mt-1 h-4.5 w-4.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
          </label>

          <Input
            label="Maintenance Notice Message"
            value={form.maintenanceMessage}
            onChange={(e) => setForm((p) => ({ ...p, maintenanceMessage: e.target.value }))}
            maxLength={240}
            helperText="Displayed on the sign-in screen when maintenance mode is active."
          />

          <Input
            label="Session Lifetime (Hours)"
            type="number"
            min={1}
            max={720}
            value={form.sessionMaxAgeHours}
            onChange={(e) =>
              setForm((p) => ({ ...p, sessionMaxAgeHours: Number(e.target.value) || 168 }))
            }
            helperText="Controls SQLite session expiration window (1 to 720 hours)."
          />
        </form>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Session Security Configuration
            </h4>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Cookie Name</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-200">{sessionConfig.cookieName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">HttpOnly Cookie</dt>
                <dd className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {sessionConfig.httpOnly ? 'Enabled' : 'Disabled'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">SameSite Policy</dt>
                <dd className="font-mono uppercase text-slate-800 dark:text-slate-200">
                  {sessionConfig.sameSite}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Storage Backend</dt>
                <dd className="text-slate-800 dark:text-slate-200">{sessionConfig.store}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI &amp; Tunnel Status (Sanitized)
            </h4>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              API key values are never returned to the client.
            </p>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">AI Provider</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">
                  {aiConfig.configuredProvider || 'Local Fallback'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Active Model</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-200">
                  {aiConfig.activeModel || 'Rule-based fallback'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">AI Configuration</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-200">
                  {aiConfig.status || (aiConfig.hasApiKey ? 'ACTIVE' : 'NOT_CONFIGURED')}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Cloudflare Quick Tunnel</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-200">
                  {aiConfig.allowCloudflareQuickTunnel ? 'Allowed' : 'Disabled'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Database Table Counts
            </h4>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                <dt className="text-slate-500 dark:text-slate-400">Transactions</dt>
                <dd className="font-bold text-slate-900 dark:text-slate-100">
                  {databaseMetrics.transactionsCount}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                <dt className="text-slate-500 dark:text-slate-400">Budgets</dt>
                <dd className="font-bold text-slate-900 dark:text-slate-100">
                  {databaseMetrics.budgetsCount}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                <dt className="text-slate-500 dark:text-slate-400">Goals</dt>
                <dd className="font-bold text-slate-900 dark:text-slate-100">
                  {databaseMetrics.goalsCount}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                <dt className="text-slate-500 dark:text-slate-400">Login Logs</dt>
                <dd className="font-bold text-slate-900 dark:text-slate-100">
                  {databaseMetrics.loginAttemptsCount}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmMaintenanceOpen}
        onClose={() => setConfirmMaintenanceOpen(false)}
        onConfirm={submitSettings}
        title="Enable Maintenance Mode"
        description="Enabling Maintenance Mode will immediately block non-Superadmin users from accessing API routes until turned off. Continue?"
        confirmLabel="Enable Maintenance Mode"
        variant="danger"
        loading={saving}
      />
    </div>
  );
}
