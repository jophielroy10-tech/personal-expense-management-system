import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  HardDriveUpload,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  createBackup,
  downloadBackupFile,
  getBackups,
  restoreSavedBackup,
  restoreUploadedBackup,
} from '../../services/api';
import Button from '../common/Button';
import ConfirmDialog from '../common/ConfirmDialog';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import { formatAdminDateTime } from './adminHelpers';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** exp;
  return `${val.toFixed(exp === 0 ? 0 : 1)} ${units[exp]}`;
}

export default function AdminBackupTab({ onNotify, onRefreshParent }) {
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [uploadTarget, setUploadTarget] = useState(null);
  const fileInputRef = useRef(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getBackups();
      setBackups(res?.data || []);
    } catch (err) {
      setError(err.message || 'Unable to load SQLite backup files.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreate = async () => {
    setCreating(true);
    try {
      const res = await createBackup();
      onNotify?.({
        type: 'success',
        message: res.message || `Created SQLite backup ${res.data?.filename}`,
      });
      await loadBackups();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.({ type: 'error', message: err.message || 'Backup creation failed.' });
    } finally {
      setCreating(false);
    }
  };

  const handleRestoreSaved = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await restoreSavedBackup(restoreTarget.filename);
      onNotify?.({
        type: 'success',
        message: res.message || 'SQLite database restored cleanly (recovery snapshot saved).',
      });
      setRestoreTarget(null);
      await loadBackups();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.({ type: 'error', message: err.message || 'Restore failed.' });
      setRestoreTarget(null);
    } finally {
      setRestoring(false);
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadTarget(file);
  };

  const handleRestoreUpload = async () => {
    if (!uploadTarget) return;
    setRestoring(true);
    try {
      const res = await restoreUploadedBackup(uploadTarget);
      onNotify?.({
        type: 'success',
        message: res.message || 'Database restored from uploaded SQLite file.',
      });
      setUploadTarget(null);
      await loadBackups();
      onRefreshParent?.();
    } catch (err) {
      onNotify?.({ type: 'error', message: err.message || 'Uploaded backup validation failed.' });
      setUploadTarget(null);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Database className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            SQLite Database Backup &amp; Recovery
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Uses SQLite&apos;s safe backup API and creates an automatic pre-restore recovery snapshot before replacing active data. Restricted to Superadmin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".db,.sqlite,.sqlite3"
            onChange={handleFileChange}
            className="hidden"
          />
          <Button
            variant="outline"
            leftIcon={HardDriveUpload}
            loading={restoring}
            onClick={() => fileInputRef.current?.click()}
          >
            Restore Uploaded File
          </Button>
          <Button leftIcon={Database} loading={creating} onClick={handleCreate}>
            Create SQLite Backup
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
        <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <p className="leading-relaxed">
          All uploaded and saved backup files undergo SQLite header &amp; schema integrity verification prior to restoration, ensuring corrupt files cannot overwrite <code className="font-mono">personal_finance.db</code>.
        </p>
      </div>

      {loading ? (
        <Loader fullHeight label="Loading local SQLite snapshots..." />
      ) : error ? (
        <ErrorMessage title="Unable to list backups" message={error} onRetry={loadBackups} />
      ) : backups.length === 0 ? (
        <EmptyState
          icon={Database}
          title="No database backups saved yet"
          description="Create your first verified SQLite snapshot stored locally inside server/storage/backups/."
          actionLabel="Create SQLite Backup"
          onAction={handleCreate}
        />
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {backups.map((backup) => (
            <div
              key={backup.filename}
              className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {backup.filename}
                  </p>
                  {backup.isRecovery ? (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                      Pre-Restore Recovery
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {formatBytes(backup.sizeBytes)} &middot; Created {formatAdminDateTime(backup.createdAt)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={Download}
                  onClick={() => downloadBackupFile(backup.filename)}
                >
                  Download
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={RotateCcw}
                  onClick={() => setRestoreTarget(backup)}
                >
                  Restore
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleRestoreSaved}
        title="Restore Database Snapshot"
        description={
          restoreTarget
            ? `Restore SQLite from "${restoreTarget.filename}"? An automatic recovery snapshot of the current database will be created first.`
            : ''
        }
        confirmLabel="Confirm Restore"
        variant="danger"
        loading={restoring}
      />

      <ConfirmDialog
        isOpen={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        onConfirm={handleRestoreUpload}
        title="Restore Uploaded Database File"
        description={
          uploadTarget
            ? `Validate and restore from "${uploadTarget.name}"? A recovery backup of your active database is saved automatically before switching.`
            : ''
        }
        confirmLabel="Validate & Restore"
        variant="danger"
        loading={restoring}
      />
    </div>
  );
}
