import { useState } from 'react';
import {
  Activity,
  Ban,
  Cpu,
  Database,
  KeyRound,
  Lock,
  Server,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Loader from '../common/Loader';
import ErrorMessage from '../common/ErrorMessage';
import EmptyState from '../common/EmptyState';
import {
  AUDIT_STATUS_CLASSES,
  ROLE_BADGE_CLASSES,
  STATUS_BADGE_CLASSES,
  formatActionType,
  formatAdminDateTime,
  formatRoleLabel,
} from './adminHelpers';

const HEALTH_BADGE_STYLES = {
  ACTIVE:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  WARNING:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300',
  INACTIVE:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300',
  NOT_CONFIGURED:
    'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function StatCard({ label, value, sublabel, icon: Icon, accent = 'teal' }) {
  const accentMap = {
    teal: 'bg-teal-50 text-teal-600 dark:bg-teal-950/50 dark:text-teal-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400',
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {value}
          </p>
          {sublabel ? (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sublabel}</p>
          ) : null}
        </div>
        <div className={`rounded-xl p-2.5 ${accentMap[accent] || accentMap.teal}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

export default function AdminOverviewTab({ overview, loading, error, onRetry }) {
  const [chartRange, setChartRange] = useState('7d');

  if (loading && !overview) {
    return <Loader fullHeight label="Loading system analytics..." />;
  }

  if (error && !overview) {
    return <ErrorMessage title="Unable to load overview" message={error} onRetry={onRetry} />;
  }

  if (!overview?.stats) {
    return (
      <EmptyState
        icon={Activity}
        title="Overview data unavailable"
        description="System metrics will appear once user and security records exist."
        actionLabel="Retry"
        onAction={onRetry}
      />
    );
  }

  const {
    stats,
    systemHealth = {},
    recentRegistrations = [],
    recentlyActiveUsers = [],
    recentlySuspendedAccounts = [],
    recentLogins = [],
    recentResetEvents = [],
    recentAuditEvents = [],
    activitySeries = [],
    activitySeries30d = [],
    privacyNotice,
  } = overview;

  const displayedSeries =
    chartRange === '30d' && activitySeries30d.length > 0 ? activitySeries30d : activitySeries;

  const healthItems = [
    { label: 'Backend API', status: systemHealth.backend || 'ACTIVE', icon: Server },
    { label: 'SQLite Database', status: systemHealth.database || 'ACTIVE', icon: Database },
    { label: 'Authentication', status: systemHealth.authentication || 'ACTIVE', icon: ShieldCheck },
    {
      label: `AI (${systemHealth.aiProviderName || 'Fallback'})`,
      status: systemHealth.aiProvider || 'NOT_CONFIGURED',
      icon: Cpu,
    },
  ];

  return (
    <div className="space-y-6">
      {error ? (
        <ErrorMessage
          title="Background refresh failed"
          message={error}
          onRetry={onRetry}
        />
      ) : null}

      {privacyNotice ? (
        <div className="flex items-start gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-sm text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200">
          <Lock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-teal-600 dark:text-teal-400" />
          <p className="leading-relaxed">{privacyNotice}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {healthItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2.5">
                <Icon className="h-4.5 w-4.5 text-slate-500 dark:text-slate-400" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {item.label}
                </span>
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                  HEALTH_BADGE_STYLES[item.status] || HEALTH_BADGE_STYLES.NOT_CONFIGURED
                }`}
              >
                {item.status}
              </span>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Registered Users"
          value={stats.totalUsers}
          sublabel={`${stats.newUsersToday ?? 0} today · ${stats.newUsersThisWeek ?? 0} this week · ${stats.newRegistrationsThisMonth} this month`}
          icon={Users}
          accent="teal"
        />
        <StatCard
          label="Active Accounts"
          value={stats.activeUsers}
          sublabel={`${stats.activeSessions} active sessions right now`}
          icon={UserCheck}
          accent="emerald"
        />
        <StatCard
          label="Suspended / Deactivated"
          value={`${stats.suspendedUsers} / ${stats.deactivatedUsers}`}
          sublabel={`${stats.suspendedUsers} suspended, ${stats.deactivatedUsers} deactivated`}
          icon={Ban}
          accent="amber"
        />
        <StatCard
          label="Privileged Roles"
          value={`${stats.totalSuperadmins} / ${stats.totalAdmins}`}
          sublabel={`${stats.totalSuperadmins} Superadmins, ${stats.totalAdmins} Admins`}
          icon={ShieldCheck}
          accent="indigo"
        />
        <StatCard
          label="Successful Logins"
          value={stats.successfulLogins}
          sublabel={`${stats.successfulLoginsToday ?? 0} today (${stats.totalLoginAttempts} total attempts)`}
          icon={Activity}
          accent="emerald"
        />
        <StatCard
          label="Failed Login Attempts"
          value={stats.failedLogins}
          sublabel={`${stats.failedLoginsToday ?? 0} today · ${stats.failedLogins24h} in last 24h`}
          icon={ShieldAlert}
          accent="rose"
        />
        <StatCard
          label="Password Resets"
          value={stats.totalResetEvents}
          sublabel={`${stats.resetsToday ?? 0} today · ${stats.pendingResetRequests} pending codes`}
          icon={KeyRound}
          accent="amber"
        />
        <StatCard
          label="Forced Password Changes"
          value={stats.forcedPasswordUsers}
          sublabel="Accounts requiring update on next login"
          icon={UserPlus}
          accent="indigo"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Analytics Timeframe Window
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Toggle registration, authentication, and password reset trends from SQLite
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setChartRange('7d')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
              chartRange === '7d'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Last 7 Days
          </button>
          <button
            type="button"
            onClick={() => setChartRange('30d')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
              chartRange === '30d'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Last 30 Days
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {chartRange === '30d' ? '30-Day' : '7-Day'} Authentication Telemetry
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Successful vs. failed login attempts recorded from SQLite
            </p>
          </div>
          <div className="h-68 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={displayedSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748b" />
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
                  name="Successful Logins"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="failedLogins"
                  name="Failed Logins"
                  fill="#f43f5e"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {chartRange === '30d' ? '30-Day' : '7-Day'} Registrations &amp; Password Resets
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              New accounts and password reset actions across the selected window
            </p>
          </div>
          <div className="h-68 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={displayedSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748b" />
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
                <Area
                  type="monotone"
                  dataKey="registrations"
                  name="Registrations"
                  stroke="#0d9488"
                  fill="#0d9488"
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="passwordResets"
                  name="Password Resets"
                  stroke="#f59e0b"
                  fill="#f59e0b"
                  fillOpacity={0.16}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent Registrations
          </h3>
          <div className="mt-4 overflow-x-auto">
            {recentRegistrations.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                No registered accounts yet.
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2.5 pr-3">Account</th>
                    <th className="pb-2.5 pr-3">Role</th>
                    <th className="pb-2.5 pr-3">Status</th>
                    <th className="pb-2.5">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {recentRegistrations.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {u.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          @{u.username} &middot; {u.email}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            ROLE_BADGE_CLASSES[u.role] || ROLE_BADGE_CLASSES.user
                          }`}
                        >
                          {formatRoleLabel(u.role)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            STATUS_BADGE_CLASSES[u.status] || STATUS_BADGE_CLASSES.active
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(u.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent Login Activity
          </h3>
          <div className="mt-4 overflow-x-auto">
            {recentLogins.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                No login attempts recorded yet.
              </p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2.5 pr-3">Identifier</th>
                    <th className="pb-2.5 pr-3">Outcome</th>
                    <th className="pb-2.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {recentLogins.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.identifier || item.username || 'Unknown'}
                        </div>
                        {item.failureReason ? (
                          <div className="text-xs text-rose-600 dark:text-rose-400">
                            {item.failureReason}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {item.ipAddress || 'local'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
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
                      <td className="py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Latest Administrative &amp; Security Events
          </h3>
          <div className="mt-4 space-y-2.5">
            {recentAuditEvents.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                No audit events recorded yet.
              </p>
            ) : (
              recentAuditEvents.slice(0, 6).map((evt) => (
                <div
                  key={evt.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {evt.description || formatActionType(evt.actionType)}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {formatAdminDateTime(evt.createdAt)}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      AUDIT_STATUS_CLASSES[evt.status] || AUDIT_STATUS_CLASSES.success
                    }`}
                  >
                    {evt.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recently Active &amp; Suspended Accounts
          </h3>
          <div className="mt-4 space-y-4">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Sign-Ins
              </h4>
              {recentlyActiveUsers.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  No accounts have signed in since tracking started.
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {recentlyActiveUsers.slice(0, 5).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300"
                    >
                      <span className="font-medium">
                        {u.name} <span className="text-slate-400">(@{u.username})</span>
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(u.lastLoginAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Suspended Accounts ({recentlySuspendedAccounts.length})
              </h4>
              {recentlySuspendedAccounts.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  No accounts are currently suspended.
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {recentlySuspendedAccounts.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-300"
                    >
                      <span className="font-medium">
                        {u.name} (@{u.username})
                      </span>
                      <span>{formatAdminDateTime(u.updatedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {recentResetEvents.length > 0 ? (
              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recent Password Resets ({recentResetEvents.length})
                </h4>
                <div className="mt-2 space-y-1.5">
                  {recentResetEvents.slice(0, 3).map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300"
                    >
                      <span>
                        @{evt.userUsername || evt.userEmail} ({evt.method})
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatAdminDateTime(evt.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
