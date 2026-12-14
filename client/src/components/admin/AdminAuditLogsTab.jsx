import { ArrowUpDown, ChevronLeft, ChevronRight, ClipboardList, RotateCcw } from 'lucide-react';
import Button from '../common/Button';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import {
  AUDIT_STATUS_CLASSES,
  formatActionType,
  formatAdminDateTime,
} from './adminHelpers';

const COMMON_ACTION_TYPES = [
  'USER_REGISTERED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'PASSWORD_RESET_REQUESTED',
  'PASSWORD_RESET',
  'PASSWORD_CHANGED',
  'USER_CREATED_BY_ADMIN',
  'USER_PROFILE_UPDATED',
  'ROLE_CHANGED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_RESTORED',
  'ACCOUNT_ACTIVATED',
  'ACCOUNT_DEACTIVATED',
  'ADMIN_PASSWORD_RESET',
  'ADMIN_RESET_CODE_ISSUED',
  'SESSIONS_REVOKED',
  'ROLE_PERMISSIONS_UPDATED',
  'SYSTEM_SETTINGS_UPDATED',
  'PERMISSION_DENIED',
  'SUPERADMIN_ACCESS_DENIED',
];

export default function AdminAuditLogsTab({
  logsData,
  loading,
  error,
  filters,
  onChangeFilters,
  onRetry,
}) {
  const items = logsData?.items || [];
  const pagination = logsData?.pagination || { page: 1, totalPages: 1, total: 0 };

  const handleReset = () => {
    onChangeFilters({
      userId: '',
      actionType: 'all',
      status: 'all',
      startDate: '',
      endDate: '',
      page: 1,
    });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              User ID
            </label>
            <input
              type="number"
              min="1"
              placeholder="Any ID"
              value={filters.userId}
              onChange={(e) => onChangeFilters({ ...filters, userId: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Event Type
            </label>
            <select
              value={filters.actionType}
              onChange={(e) => onChangeFilters({ ...filters, actionType: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">All Event Types</option>
              {COMMON_ACTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {formatActionType(type)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Outcome
            </label>
            <select
              value={filters.status}
              onChange={(e) => onChangeFilters({ ...filters, status: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">All Outcomes</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
              <option value="denied">Denied</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Start Date
            </label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => onChangeFilters({ ...filters, startDate: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              End Date
            </label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => onChangeFilters({ ...filters, endDate: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showing {items.length} of {pagination.total} audit events (credentials and tokens are never logged)
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={ArrowUpDown}
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc',
                  page: 1,
                })
              }
            >
              {filters.sortDir === 'asc' ? 'Oldest First' : 'Newest First'}
            </Button>
            <Button variant="ghost" size="sm" leftIcon={RotateCcw} onClick={handleReset}>
              Reset Filters
            </Button>
          </div>
        </div>
      </div>

      {loading ? (
        <Loader fullHeight label="Loading audit trail..." />
      ) : error ? (
        <ErrorMessage title="Unable to load audit logs" message={error} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No matching audit events"
          description="Try broadening your date range, user filter, or event type."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target Account</th>
                  <th className="px-4 py-3">Actor / Admin</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Context</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      #{log.id}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{formatActionType(log.actionType)}</div>
                      <code className="text-[11px] text-slate-400">{log.actionType}</code>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {log.userId ? (
                        <div>
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            @{log.userUsername || `user#${log.userId}`}
                          </span>
                          <div className="text-slate-500 dark:text-slate-400">
                            {log.userEmail || `ID: ${log.userId}`}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">System / Unlinked</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {log.adminId ? (
                        <div>
                          <span className="font-medium text-indigo-700 dark:text-indigo-300">
                            @{log.adminUsername || `admin#${log.adminId}`}
                          </span>
                          <div className="text-slate-500 dark:text-slate-400">
                            {log.adminEmail}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Self / Anonymous</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          AUDIT_STATUS_CLASSES[log.status] || AUDIT_STATUS_CLASSES.success
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="max-w-xs px-4 py-3">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        {log.description || formatActionType(log.actionType)}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {log.metadata && Object.keys(log.metadata).length > 0
                          ? Object.entries(log.metadata)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(' • ')
                          : log.ipAddress || '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {formatAdminDateTime(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={ChevronLeft}
                disabled={pagination.page <= 1}
                onClick={() => onChangeFilters({ ...filters, page: pagination.page - 1 })}
              >
                Prev
              </Button>
              <Button
                variant="outline"
                size="sm"
                rightIcon={ChevronRight}
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => onChangeFilters({ ...filters, page: pagination.page + 1 })}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
