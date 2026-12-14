import { ArrowUpDown, ChevronLeft, ChevronRight, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Button from '../common/Button';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import { STATUS_BADGE_CLASSES, formatAdminDateTime } from './adminHelpers';

export default function AdminLoginMonitoringTab({
  loginData,
  activitySeries = [],
  loading,
  error,
  filters,
  onChangeFilters,
  onRetry,
}) {
  const items = loginData?.items || [];
  const pagination = loginData?.pagination || { page: 1, totalPages: 1, total: 0 };

  const handleReset = () => {
    onChangeFilters({
      search: '',
      success: 'all',
      startDate: '',
      endDate: '',
      page: 1,
    });
  };

  return (
    <div className="space-y-6">
      {activitySeries.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            7-Day Login Attempt Breakdown
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track authentication anomalies and brute-force patterns over time
          </p>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activitySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} stroke="#64748b" />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    borderRadius: '0.75rem',
                    borderColor: '#334155',
                    backgroundColor: '#0f172a',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="successfulLogins"
                  name="Succeeded"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
                <Bar dataKey="failedLogins" name="Failed" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Search Identifier / Email / Username
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search login identifier..."
                value={filters.search}
                onChange={(e) => onChangeFilters({ ...filters, search: e.target.value, page: 1 })}
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Attempt Result
            </label>
            <select
              value={filters.success}
              onChange={(e) => onChangeFilters({ ...filters, success: e.target.value, page: 1 })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">All Attempts</option>
              <option value="true">Successful Only</option>
              <option value="false">Failed Only</option>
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
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Showing {items.length} of {pagination.total} recorded login attempts
          </span>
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
        <Loader fullHeight label="Loading login monitoring records..." />
      ) : error ? (
        <ErrorMessage title="Unable to load login monitoring" message={error} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No login attempts match"
          description="Adjust your search query or date filters to inspect other authentication logs."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Identifier</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Failure Reason</th>
                  <th className="px-4 py-3">Client Info</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {item.identifier || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {item.userId ? (
                        <span>
                          {item.userName} (@{item.userUsername})
                        </span>
                      ) : (
                        <span className="text-slate-400">Unmatched</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          item.success
                            ? STATUS_BADGE_CLASSES.active
                            : STATUS_BADGE_CLASSES.deactivated
                        }`}
                      >
                        {item.success ? 'Success' : 'Failed'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
                      {item.failureReason || '—'}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      <div>{item.ipAddress || 'local'}</div>
                      {item.userAgent ? (
                        <div className="truncate opacity-80">{item.userAgent}</div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {formatAdminDateTime(item.createdAt)}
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
