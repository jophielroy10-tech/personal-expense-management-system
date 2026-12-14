import { useCallback, useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  HardDriveUpload,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Shield,
  Sun,
  Wallet,
} from 'lucide-react';
import Button from '../components/common/Button';
import ConfirmDialog from '../components/common/ConfirmDialog';
import ErrorMessage from '../components/common/ErrorMessage';
import Input from '../components/common/Input';
import Loader from '../components/common/Loader';
import { useAuth } from '../context/AuthContext';
import {
  changeAccountPassword,
  createBackup,
  downloadBackupFile,
  downloadExcelReport,
  downloadPdfReport,
  getAiStatus,
  getBackups,
  getMonthlyBudget,
  restoreSavedBackup,
  restoreUploadedBackup,
  updateMonthlyBudget,
  updateThemeSetting,
} from '../services/api';
import { budgetRupeesToPaise, formatINR, paiseToInputValue } from '../utils/currency';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function Settings() {
  const { user, logout, refreshAuth } = useAuth();
  const { theme, onToggleTheme, apiStatus } = useOutletContext() || {
    theme: 'light',
    onToggleTheme: () => {},
    apiStatus: 'checking',
  };

  const [budgetInfo, setBudgetInfo] = useState(null);
  const [budgetInput, setBudgetInput] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetMessage, setBudgetMessage] = useState('');
  const [budgetError, setBudgetError] = useState('');

  const [backups, setBackups] = useState([]);
  const [loadingBackups, setLoadingBackups] = useState(true);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const [exportingType, setExportingType] = useState('');
  const [aiStatusInfo, setAiStatusInfo] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const fileInputRef = useRef(null);

  const isOwner = Boolean(user?.isOwner);

  const loadSettingsData = useCallback(async () => {
    setLoadingBackups(isOwner);
    try {
      const [budgetRes, backupsRes, aiRes] = await Promise.all([
        getMonthlyBudget(),
        isOwner ? getBackups().catch(() => null) : Promise.resolve(null),
        getAiStatus().catch(() => null),
      ]);
      if (budgetRes?.data) {
        setBudgetInfo(budgetRes.data);
        setBudgetInput(
          budgetRes.data.limitPaise > 0 ? paiseToInputValue(budgetRes.data.limitPaise) : ''
        );
      }
      setBackups(backupsRes?.data || []);
      setAiStatusInfo(aiRes?.data || null);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingBackups(false);
    }
  }, [isOwner]);

  useEffect(() => {
    loadSettingsData();
  }, [loadSettingsData]);

  const handleToggleAndSaveTheme = async () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    onToggleTheme();
    try {
      await updateThemeSetting(nextTheme);
    } catch {
      // Local theme still applied
    }
  };

  const handleSaveBudget = async (event) => {
    event.preventDefault();
    setBudgetError('');
    setBudgetMessage('');

    const limitPaise = budgetRupeesToPaise(budgetInput === '' ? '0' : budgetInput);
    if (limitPaise === null) {
      setBudgetError('Enter a valid non-negative INR budget amount.');
      return;
    }

    setSavingBudget(true);
    try {
      const res = await updateMonthlyBudget({ limitPaise });
      setBudgetInfo(res.data);
      setBudgetMessage('Monthly budget limit updated.');
    } catch (err) {
      setBudgetError(err.message || 'Could not save monthly budget.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupError('');
    setBackupMessage('');
    setCreatingBackup(true);
    try {
      const res = await createBackup();
      setBackupMessage(res.message || `Backup created: ${res.data?.filename}`);
      await loadSettingsData();
    } catch (err) {
      setBackupError(err.message || 'Failed to create SQLite backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleConfirmRestoreSaved = async () => {
    if (!restoreTarget) return;
    setBackupError('');
    setBackupMessage('');
    setRestoring(true);
    try {
      const res = await restoreSavedBackup(restoreTarget.filename);
      setBackupMessage(res.message || 'Database restored successfully.');
      setRestoreTarget(null);
      await Promise.all([loadSettingsData(), refreshAuth()]);
    } catch (err) {
      setBackupError(err.message || 'Database restore failed.');
      setRestoreTarget(null);
    } finally {
      setRestoring(false);
    }
  };

  const handleUploadRestoreChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBackupError('');
    setBackupMessage('');
    setRestoring(true);
    try {
      const res = await restoreUploadedBackup(file);
      setBackupMessage(res.message || 'Database restored from uploaded file.');
      await Promise.all([loadSettingsData(), refreshAuth()]);
    } catch (err) {
      setBackupError(err.message || 'Failed to restore uploaded backup file.');
    } finally {
      setRestoring(false);
    }
  };

  const handleExportData = async (type) => {
    setBackupError('');
    setBackupMessage('');
    setExportingType(type);
    try {
      const filename =
        type === 'excel'
          ? await downloadExcelReport({ preset: 'all' })
          : await downloadPdfReport({ preset: 'all' });
      setBackupMessage(`Exported ${filename}`);
    } catch (err) {
      setBackupError(err.message || 'Export failed.');
    } finally {
      setExportingType('');
    }
  };

  const handleChangeAccountPassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    setPasswordMessage('');

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      const res = await changeAccountPassword({
        email: user?.email,
        currentPassword,
        newPassword,
      });
      setPasswordMessage(res.message || 'Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setPasswordError(err.message || 'Could not update password.');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Appearance & Theme
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Switch between light and dark themes. Preferences persist locally and in SQLite settings.
            </p>
          </div>
          <Button
            variant="outline"
            leftIcon={theme === 'dark' ? Sun : Moon}
            onClick={handleToggleAndSaveTheme}
          >
            {theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          </Button>
        </div>
      </section>

      {isOwner ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Database className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                Database Backup & Restore
              </div>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Backups are created via SQLite&apos;s online backup API in{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                  server/storage/backups/
                </code>
                . Restoration validates integrity and creates a pre-restore recovery snapshot automatically.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".db"
                onChange={handleUploadRestoreChange}
                className="hidden"
              />
              <Button
                variant="outline"
                size="sm"
                leftIcon={HardDriveUpload}
                loading={restoring}
                onClick={() => fileInputRef.current?.click()}
              >
                Restore from File
              </Button>
              <Button
                size="sm"
                leftIcon={Database}
                loading={creatingBackup}
                onClick={handleCreateBackup}
              >
                Backup Database
              </Button>
            </div>
          </div>

          {backupError ? <ErrorMessage message={backupError} className="mt-4" /> : null}
          {backupMessage ? (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {backupMessage}
            </div>
          ) : null}

          <div className="mt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saved Backups ({backups.length})
            </h3>

            {loadingBackups ? (
              <Loader label="Loading backups..." className="py-5" />
            ) : backups.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                No local backups saved yet. Click &quot;Backup Database&quot; to create your first snapshot.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {backups.map((b) => (
                  <div
                    key={b.filename}
                    className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {b.filename}
                        </p>
                        {b.isRecovery ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            Recovery Snapshot
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatBytes(b.sizeBytes)} • {new Date(b.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={Download}
                        onClick={() => downloadBackupFile(b.filename)}
                      >
                        Download
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={RotateCcw}
                        loading={restoring && restoreTarget?.filename === b.filename}
                        onClick={() => setRestoreTarget(b)}
                      >
                        Restore
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Export All Financial Data
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Download a full all-time Excel workbook or PDF summary directly from Settings.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button
              variant="outline"
              size="sm"
              leftIcon={FileSpreadsheet}
              loading={exportingType === 'excel'}
              onClick={() => handleExportData('excel')}
            >
              Export Excel (.xlsx)
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={FileText}
              loading={exportingType === 'pdf'}
              onClick={() => handleExportData('pdf')}
            >
              Export PDF (.pdf)
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900 dark:text-slate-100">
          <Wallet className="h-5 w-5 text-teal-600 dark:text-teal-400" />
          Overall Monthly Budget Limit (INR)
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Quick overall limit for {budgetInfo?.month || 'the current month'}. Category-wise limits can be managed on the Budgets page.
        </p>

        {budgetError ? <ErrorMessage message={budgetError} className="mt-4" /> : null}
        {budgetMessage ? (
          <p className="mt-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
            {budgetMessage}
          </p>
        ) : null}

        <form onSubmit={handleSaveBudget} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input
            label="Budget Limit (₹)"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 30000"
            value={budgetInput}
            onChange={(e) => setBudgetInput(e.target.value)}
            containerClassName="sm:w-64"
          />
          <Button type="submit" loading={savingBudget}>
            Save Budget Limit
          </Button>
        </form>

        {budgetInfo ? (
          <p className="mt-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Current month spent: {formatINR(budgetInfo.spentPaise)} • Remaining:{' '}
            {budgetInfo.hasBudgetConfigured ? formatINR(budgetInfo.remainingPaise) : 'Not configured'}
          </p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 text-base font-semibold text-slate-900 dark:text-slate-100">
          <KeyRound className="h-5 w-5 text-teal-600 dark:text-teal-400" />
          Change Account Password
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Update the password for {user?.email}. Passwords are stored securely with bcrypt.
        </p>

        {passwordError ? <ErrorMessage message={passwordError} className="mt-4" /> : null}
        {passwordMessage ? (
          <p className="mt-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
            {passwordMessage}
          </p>
        ) : null}

        <form onSubmit={handleChangeAccountPassword} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
          <Input
            label="Current Password"
            type="password"
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            label="New Password"
            type="password"
            placeholder="Minimum 8 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Input
            label="Confirm New Password"
            type="password"
            placeholder="Re-enter new password"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            required
          />
          <div className="sm:col-span-3">
            <Button type="submit" loading={changingPassword}>
              Update Password
            </Button>
          </div>
        </form>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Shield className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
            Account & Local Security
          </div>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Account Holder</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{user?.name}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Email</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{user?.email}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Currency</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">INR (₹)</dd>
            </div>
          </dl>
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button variant="outline" size="sm" leftIcon={LogOut} onClick={logout}>
              Sign out
            </Button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Monitor className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400" />
            Application Information
          </div>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Dev Frontend</dt>
              <dd className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                127.0.0.1:5173
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Backend / Prod Host</dt>
              <dd className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                127.0.0.1:3000
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">API Connection</dt>
              <dd className="font-medium capitalize text-slate-900 dark:text-slate-100">
                {apiStatus}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Database Engine</dt>
              <dd className="font-medium text-emerald-600 dark:text-emerald-400">
                Local SQLite (better-sqlite3)
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">AI Intelligence</dt>
              <dd className="font-medium text-teal-600 dark:text-teal-400">
                {aiStatusInfo
                  ? `${aiStatusInfo.providerMode} (${aiStatusInfo.model})`
                  : 'Local Analytical Engine'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <ConfirmDialog
        isOpen={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestoreSaved}
        loading={restoring}
        variant="primary"
        title="Restore Database Backup"
        description={`Restore from "${
          restoreTarget?.filename || ''
        }"? A pre-restore recovery snapshot of your current database will be saved automatically first.`}
        confirmLabel="Restore Backup"
      />
    </div>
  );
}
