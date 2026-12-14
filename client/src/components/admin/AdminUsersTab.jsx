import { useState } from 'react';
import {
  ArrowUpDown,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  KeyRound,
  Pencil,
  Power,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import Button from '../common/Button';
import ConfirmDialog from '../common/ConfirmDialog';
import EmptyState from '../common/EmptyState';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import {
  CreateUserModal,
  EditProfileModal,
  ResetPasswordModal,
  RoleChangeModal,
  UserProfileModal,
} from './AdminUserModals';
import {
  ROLE_BADGE_CLASSES,
  STATUS_BADGE_CLASSES,
  formatAdminDateTime,
  formatRoleLabel,
  hasAdminPermission,
} from './adminHelpers';

export default function AdminUsersTab({
  currentUser,
  usersData,
  loading,
  error,
  filters,
  onChangeFilters,
  onRetry,
  onFetchProfile,
  onCreateUser,
  onUpdateProfile,
  onChangeRole,
  onChangeStatus,
  onResetPassword,
  onIssueResetCode,
  onRevokeSessions,
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [roleTarget, setRoleTarget] = useState(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileData, setProfileData] = useState(null);

  const [statusConfirm, setStatusConfirm] = useState(null);
  const [revokeConfirm, setRevokeConfirm] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const items = usersData?.items || [];
  const pagination = usersData?.pagination || { page: 1, totalPages: 1, total: 0 };

  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);
  const canCreate = hasAdminPermission(currentUser, 'admin:users:create');
  const canEdit = hasAdminPermission(currentUser, 'admin:users:update');
  const canStatus = hasAdminPermission(currentUser, 'admin:users:status');
  const canPassword = hasAdminPermission(currentUser, 'admin:users:password');
  const canRevoke = hasAdminPermission(currentUser, 'admin:sessions:revoke');

  const handleOpenProfile = async (userRow) => {
    setProfileOpen(true);
    setProfileLoading(true);
    setProfileData(null);
    try {
      const data = await onFetchProfile(userRow.id);
      setProfileData(data);
    } finally {
      setProfileLoading(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusConfirm) return;
    setActionLoading(true);
    try {
      await onChangeStatus(statusConfirm.user.id, statusConfirm.nextStatus);
      setStatusConfirm(null);
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeConfirm) return;
    setActionLoading(true);
    try {
      await onRevokeSessions(revokeConfirm.id);
      setRevokeConfirm(null);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Search Users
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search username, name, or email..."
                  value={filters.search}
                  onChange={(e) => onChangeFilters({ ...filters, search: e.target.value, page: 1 })}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Role
              </label>
              <select
                value={filters.role}
                onChange={(e) => onChangeFilters({ ...filters, role: e.target.value, page: 1 })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">All Roles</option>
                <option value="superadmin">SUPERADMIN</option>
                <option value="admin">ADMIN</option>
                <option value="user">USER</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Account Status
              </label>
              <select
                value={filters.status}
                onChange={(e) => onChangeFilters({ ...filters, status: e.target.value, page: 1 })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Sort By
              </label>
              <div className="flex gap-1.5">
                <select
                  value={filters.sortBy}
                  onChange={(e) => onChangeFilters({ ...filters, sortBy: e.target.value, page: 1 })}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="createdAt">Registered</option>
                  <option value="lastLoginAt">Last Login</option>
                  <option value="name">Name</option>
                  <option value="username">Username</option>
                </select>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      sortDir: filters.sortDir === 'desc' ? 'asc' : 'desc',
                      page: 1,
                    })
                  }
                  title={`Order: ${filters.sortDir === 'desc' ? 'Newest / Z-A' : 'Oldest / A-Z'}`}
                >
                  <ArrowUpDown className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          {canCreate ? (
            <Button leftIcon={UserPlus} onClick={() => setCreateOpen(true)} className="shrink-0">
              Create User
            </Button>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            Showing {items.length} of {pagination.total} user account(s)
          </span>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={RotateCcw}
            onClick={() =>
              onChangeFilters({
                search: '',
                role: 'all',
                status: 'all',
                sortBy: 'createdAt',
                sortDir: 'desc',
                page: 1,
              })
            }
          >
            Reset Filters
          </Button>
        </div>
      </div>

      {loading ? (
        <Loader fullHeight label="Loading user directory..." />
      ) : error ? (
        <ErrorMessage title="Unable to load users" message={error} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No matching accounts found"
          description="Try clearing search filters or provision a new user account."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Activity Summary</th>
                  <th className="px-4 py-3">Created / Last Login</th>
                  <th className="px-4 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const canManageTarget = isSuperAdmin || u.role === 'user';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {u.name}
                          </span>
                          {isSelf ? (
                            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                              You
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">@{u.username}</span> &middot; {u.email}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            ROLE_BADGE_CLASSES[u.role] || ROLE_BADGE_CLASSES.user
                          }`}
                        >
                          {formatRoleLabel(u.role)}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                              STATUS_BADGE_CLASSES[u.status] || STATUS_BADGE_CLASSES.active
                            }`}
                          >
                            {u.status}
                          </span>
                          {u.mustChangePassword ? (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                              Must change password
                            </span>
                          ) : null}
                          {u.pendingReset ? (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              Reset Code: {u.pendingReset.resetCode}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        <div>
                          <span className="font-semibold">{u.activeSessionCount}</span> active session(s)
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {u.auditEventCount} audit event(s) &middot; {u.failedLoginCount} failed logins
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                        <div>Created: {formatAdminDateTime(u.createdAt)}</div>
                        <div>Login: {formatAdminDateTime(u.lastLoginAt)}</div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenProfile(u)}
                            title="View profile & security activity"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>

                          {canEdit && canManageTarget ? (
                            <button
                              type="button"
                              onClick={() => setEditTarget(u)}
                              title="Edit profile & username"
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          ) : null}

                          {canPassword && canManageTarget ? (
                            <button
                              type="button"
                              onClick={() => setResetTarget(u)}
                              title="Reset user password or issue reset code"
                              className="rounded-lg border border-slate-200 p-1.5 text-amber-600 hover:bg-amber-50 dark:border-slate-700 dark:text-amber-400 dark:hover:bg-amber-950/30"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </button>
                          ) : null}

                          {isSuperAdmin ? (
                            <button
                              type="button"
                              onClick={() => setRoleTarget(u)}
                              title="Change user role"
                              className="rounded-lg border border-slate-200 p-1.5 text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-400 dark:hover:bg-indigo-950/30"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                            </button>
                          ) : null}

                          {canStatus && canManageTarget && !isSelf ? (
                            <>
                              {u.status === 'active' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusConfirm({
                                      user: u,
                                      nextStatus: 'suspended',
                                      title: 'Suspend User Account',
                                      description: `Temporarily suspend ${u.name} (@${u.username})? Their active sessions will be revoked immediately.`,
                                      confirmLabel: 'Suspend Account',
                                      variant: 'danger',
                                    })
                                  }
                                  title="Suspend account"
                                  className="rounded-lg border border-slate-200 p-1.5 text-amber-600 hover:bg-amber-50 dark:border-slate-700 dark:text-amber-400 dark:hover:bg-amber-950/30"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusConfirm({
                                      user: u,
                                      nextStatus: 'active',
                                      title:
                                        u.status === 'suspended'
                                          ? 'Restore User Account'
                                          : 'Activate User Account',
                                      description: `Re-activate ${u.name} (@${u.username}) so they can sign in again?`,
                                      confirmLabel:
                                        u.status === 'suspended'
                                          ? 'Restore Account'
                                          : 'Activate Account',
                                      variant: 'primary',
                                    })
                                  }
                                  title="Activate / Restore account"
                                  className="rounded-lg border border-slate-200 p-1.5 text-emerald-600 hover:bg-emerald-50 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                </button>
                              )}

                              {u.status !== 'deactivated' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusConfirm({
                                      user: u,
                                      nextStatus: 'deactivated',
                                      title: 'Deactivate Account',
                                      description: `Mark ${u.name} (@${u.username}) as deactivated? All active sessions are revoked and login is blocked while preserving audit integrity.`,
                                      confirmLabel: 'Deactivate',
                                      variant: 'danger',
                                    })
                                  }
                                  title="Deactivate account"
                                  className="rounded-lg border border-slate-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </>
                          ) : null}

                          {canRevoke && canManageTarget && !isSelf && u.activeSessionCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => setRevokeConfirm(u)}
                              title="Revoke active sessions"
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/30"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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

      <CreateUserModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        isSuperAdmin={isSuperAdmin}
        onSubmit={async (payload) => {
          await onCreateUser(payload);
          setCreateOpen(false);
        }}
      />

      <EditProfileModal
        userTarget={editTarget}
        onClose={() => setEditTarget(null)}
        onSubmit={async (userId, payload) => {
          await onUpdateProfile(userId, payload);
          setEditTarget(null);
        }}
      />

      <ResetPasswordModal
        userTarget={resetTarget}
        onClose={() => setResetTarget(null)}
        onResetPassword={onResetPassword}
        onIssueCode={onIssueResetCode}
      />

      <RoleChangeModal
        userTarget={roleTarget}
        currentUserId={currentUser?.id}
        onClose={() => setRoleTarget(null)}
        onSubmit={async (userId, role) => {
          await onChangeRole(userId, role);
          setRoleTarget(null);
        }}
      />

      <UserProfileModal
        isOpen={profileOpen}
        loading={profileLoading}
        profileData={profileData}
        onClose={() => setProfileOpen(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(statusConfirm)}
        onClose={() => setStatusConfirm(null)}
        onConfirm={handleConfirmStatus}
        title={statusConfirm?.title}
        description={statusConfirm?.description}
        confirmLabel={statusConfirm?.confirmLabel || 'Confirm'}
        variant={statusConfirm?.variant || 'danger'}
        loading={actionLoading}
      />

      <ConfirmDialog
        isOpen={Boolean(revokeConfirm)}
        onClose={() => setRevokeConfirm(null)}
        onConfirm={handleConfirmRevoke}
        title="Revoke User Sessions"
        description={
          revokeConfirm
            ? `Terminate all active sessions for ${revokeConfirm.name} (@${revokeConfirm.username}) immediately?`
            : ''
        }
        confirmLabel="Revoke Sessions"
        variant="danger"
        loading={actionLoading}
      />
    </div>
  );
}
