import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ClipboardList,
  Database,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  adminGenerateResetCode,
  adminResetUserPassword,
  adminRevokeUserSessions,
  createAdminUser,
  getAdminAuditLogs,
  getAdminLoginAttempts,
  getAdminOverview,
  getAdminRolesMatrix,
  getAdminSecurityCenter,
  getAdminSystemSettings,
  getAdminUserProfile,
  getAdminUsers,
  updateAdminRolePermissions,
  updateAdminSystemSettings,
  updateAdminUserProfile,
  updateAdminUserRole,
  updateAdminUserStatus,
} from '../services/api';
import Button from '../components/common/Button';
import Toast from '../components/common/Toast';
import AdminOverviewTab from '../components/admin/AdminOverviewTab';
import AdminUsersTab from '../components/admin/AdminUsersTab';
import AdminRolesTab from '../components/admin/AdminRolesTab';
import AdminAuditLogsTab from '../components/admin/AdminAuditLogsTab';
import AdminLoginMonitoringTab from '../components/admin/AdminLoginMonitoringTab';
import AdminSecurityTab from '../components/admin/AdminSecurityTab';
import AdminSystemSettingsTab from '../components/admin/AdminSystemSettingsTab';
import AdminBackupTab from '../components/admin/AdminBackupTab';
import AdminProfileTab from '../components/admin/AdminProfileTab';
import { formatRoleLabel, hasAdminPermission } from '../components/admin/adminHelpers';

const SIDEBAR_SECTIONS = [
  {
    id: 'overview',
    label: 'Overview',
    subtitle: 'System user counts, login telemetry, and reset statistics',
    icon: LayoutDashboard,
    superAdminOnly: true,
  },
  {
    id: 'users',
    label: 'User Management',
    subtitle: 'Search, filter, provision, update, and control user accounts',
    icon: Users,
    permission: 'admin:users:read',
  },
  {
    id: 'roles',
    label: 'Role Management',
    subtitle: 'Configure SUPERADMIN, ADMIN, and USER RBAC permissions',
    icon: ShieldCheck,
    superAdminOnly: true,
  },
  {
    id: 'audit-logs',
    label: 'Activity Logs',
    subtitle: 'Filterable audit trail across authentication and admin actions',
    icon: ClipboardList,
    permission: 'admin:audit:read',
  },
  {
    id: 'login-monitoring',
    label: 'Login Monitoring',
    subtitle: 'Inspect login successes, failed attempts, and client telemetry',
    icon: Activity,
    permission: 'admin:audit:read',
  },
  {
    id: 'security',
    label: 'Security Center',
    subtitle: 'Reset codes, forced password updates, and active session revocation',
    icon: Lock,
    permission: 'admin:audit:read',
  },
  {
    id: 'system-settings',
    label: 'System Settings',
    subtitle: 'Health metrics, database counts, registration, and maintenance controls',
    icon: Settings,
    superAdminOnly: true,
  },
  {
    id: 'backup',
    label: 'Database & Backup',
    subtitle: 'Create verified SQLite backups and safely restore snapshots',
    icon: Database,
    superAdminOnly: true,
  },
  {
    id: 'profile',
    label: 'My Profile',
    subtitle: 'Account summary, active permissions, theme, and password update',
    icon: User,
    alwaysVisible: true,
  },
];

export default function SuperAdmin({ theme = 'light', onToggleTheme }) {
  const { user, refreshAuth, logout } = useAuth();
  const navigate = useNavigate();

  const availableSections = useMemo(
    () =>
      SIDEBAR_SECTIONS.filter((sec) => {
        if (sec.alwaysVisible) return true;
        if (sec.superAdminOnly) return Boolean(user?.isSuperAdmin);
        return hasAdminPermission(user, sec.permission);
      }),
    [user]
  );

  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);

  // Tab data & loading/error states
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState('');

  const [usersFilters, setUsersFilters] = useState({
    search: '',
    role: 'all',
    status: 'all',
    sortBy: 'createdAt',
    sortDir: 'desc',
    page: 1,
    limit: 10,
  });
  const [usersData, setUsersData] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState('');

  const [rolesMatrix, setRolesMatrix] = useState(null);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState('');

  const [auditFilters, setAuditFilters] = useState({
    userId: '',
    actionType: 'all',
    status: 'all',
    startDate: '',
    endDate: '',
    sortDir: 'desc',
    page: 1,
    limit: 20,
  });
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  const [loginFilters, setLoginFilters] = useState({
    search: '',
    success: 'all',
    startDate: '',
    endDate: '',
    sortDir: 'desc',
    page: 1,
    limit: 20,
  });
  const [loginData, setLoginData] = useState(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [securityData, setSecurityData] = useState(null);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityError, setSecurityError] = useState('');

  const [systemData, setSystemData] = useState(null);
  const [systemLoading, setSystemLoading] = useState(false);
  const [systemError, setSystemError] = useState('');

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isSuperAdmin = Boolean(user?.isSuperAdmin);
  const canReadUsers = hasAdminPermission(user, 'admin:users:read');
  const canReadAudit = hasAdminPermission(user, 'admin:audit:read');

  const notify = useCallback((nextToast) => {
    setToast(nextToast);
  }, []);

  useEffect(() => {
    if (!toast?.message) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Keep active tab aligned with granted RBAC permissions
  useEffect(() => {
    if (
      availableSections.length > 0 &&
      !availableSections.some((sec) => sec.id === activeTab)
    ) {
      setActiveTab(availableSections[0].id);
    }
  }, [availableSections, activeTab]);

  const loadOverview = useCallback(async () => {
    if (!isSuperAdmin) {
      if (mountedRef.current) setOverviewLoading(false);
      return;
    }
    if (mountedRef.current) {
      setOverviewLoading(true);
      setOverviewError('');
    }
    try {
      const res = await getAdminOverview();
      if (mountedRef.current) {
        setOverview(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setOverviewError(err.message || 'Unable to load system overview.');
      }
    } finally {
      if (mountedRef.current) {
        setOverviewLoading(false);
      }
    }
  }, [isSuperAdmin]);

  const loadUsers = useCallback(async () => {
    if (!canReadUsers) {
      if (mountedRef.current) setUsersLoading(false);
      return;
    }
    if (mountedRef.current) {
      setUsersLoading(true);
      setUsersError('');
    }
    try {
      const res = await getAdminUsers(usersFilters);
      if (mountedRef.current) {
        setUsersData(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setUsersError(err.message || 'Unable to load managed users.');
      }
    } finally {
      if (mountedRef.current) {
        setUsersLoading(false);
      }
    }
  }, [canReadUsers, usersFilters]);

  const loadRoles = useCallback(async () => {
    if (!isSuperAdmin) {
      if (mountedRef.current) setRolesLoading(false);
      return;
    }
    if (mountedRef.current) {
      setRolesLoading(true);
      setRolesError('');
    }
    try {
      const res = await getAdminRolesMatrix();
      if (mountedRef.current) {
        setRolesMatrix(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setRolesError(err.message || 'Unable to load role matrix.');
      }
    } finally {
      if (mountedRef.current) {
        setRolesLoading(false);
      }
    }
  }, [isSuperAdmin]);

  const loadAuditLogs = useCallback(async () => {
    if (!canReadAudit) {
      if (mountedRef.current) setAuditLoading(false);
      return;
    }
    if (mountedRef.current) {
      setAuditLoading(true);
      setAuditError('');
    }
    try {
      const params = {
        ...auditFilters,
        userId: auditFilters.userId ? Number(auditFilters.userId) : undefined,
      };
      const res = await getAdminAuditLogs(params);
      if (mountedRef.current) {
        setAuditData(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setAuditError(err.message || 'Unable to load audit logs.');
      }
    } finally {
      if (mountedRef.current) {
        setAuditLoading(false);
      }
    }
  }, [canReadAudit, auditFilters]);

  const loadLoginAttempts = useCallback(async () => {
    if (!canReadAudit) {
      if (mountedRef.current) setLoginLoading(false);
      return;
    }
    if (mountedRef.current) {
      setLoginLoading(true);
      setLoginError('');
    }
    try {
      const res = await getAdminLoginAttempts(loginFilters);
      if (mountedRef.current) {
        setLoginData(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setLoginError(err.message || 'Unable to load login monitoring logs.');
      }
    } finally {
      if (mountedRef.current) {
        setLoginLoading(false);
      }
    }
  }, [canReadAudit, loginFilters]);

  const loadSecurity = useCallback(async () => {
    if (!canReadAudit) {
      if (mountedRef.current) setSecurityLoading(false);
      return;
    }
    if (mountedRef.current) {
      setSecurityLoading(true);
      setSecurityError('');
    }
    try {
      const res = await getAdminSecurityCenter();
      if (mountedRef.current) {
        setSecurityData(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setSecurityError(err.message || 'Unable to load security center data.');
      }
    } finally {
      if (mountedRef.current) {
        setSecurityLoading(false);
      }
    }
  }, [canReadAudit]);

  const loadSystemSettings = useCallback(async () => {
    if (!isSuperAdmin) {
      if (mountedRef.current) setSystemLoading(false);
      return;
    }
    if (mountedRef.current) {
      setSystemLoading(true);
      setSystemError('');
    }
    try {
      const res = await getAdminSystemSettings();
      if (mountedRef.current) {
        setSystemData(res.data || null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setSystemError(err.message || 'Unable to load system settings.');
      }
    } finally {
      if (mountedRef.current) {
        setSystemLoading(false);
      }
    }
  }, [isSuperAdmin]);

  // Fetch active tab data whenever tab or its own filters/permissions change (never depend on fetched state)
  useEffect(() => {
    if (activeTab === 'overview') {
      loadOverview();
    } else if (activeTab === 'users') {
      loadUsers();
    } else if (activeTab === 'roles') {
      loadRoles();
    } else if (activeTab === 'audit-logs') {
      loadAuditLogs();
    } else if (activeTab === 'login-monitoring') {
      loadLoginAttempts();
      if (isSuperAdmin) {
        loadOverview();
      }
    } else if (activeTab === 'security') {
      loadSecurity();
    } else if (activeTab === 'system-settings') {
      loadSystemSettings();
    }
  }, [
    activeTab,
    isSuperAdmin,
    loadOverview,
    loadUsers,
    loadRoles,
    loadAuditLogs,
    loadLoginAttempts,
    loadSecurity,
    loadSystemSettings,
  ]);

  const refreshActiveSection = async () => {
    if (activeTab === 'overview') await loadOverview();
    else if (activeTab === 'users') await loadUsers();
    else if (activeTab === 'roles') await loadRoles();
    else if (activeTab === 'audit-logs') await loadAuditLogs();
    else if (activeTab === 'login-monitoring') await Promise.all([loadLoginAttempts(), loadOverview()]);
    else if (activeTab === 'security') await loadSecurity();
    else if (activeTab === 'system-settings') await loadSystemSettings();
  };

  // User administration actions
  const handleFetchProfile = async (userId) => {
    try {
      const res = await getAdminUserProfile(userId);
      return res.data;
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Failed to load user profile.' });
      return null;
    }
  };

  const handleCreateUser = async (payload) => {
    try {
      const res = await createAdminUser(payload);
      notify({ type: 'success', message: res.message || 'User account created.' });
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Could not create user.' });
      throw err;
    }
  };

  const handleUpdateProfile = async (userId, payload) => {
    try {
      const res = await updateAdminUserProfile(userId, payload);
      notify({ type: 'success', message: res.message || 'User profile updated.' });
      await Promise.all([loadUsers(), refreshAuth()]);
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Failed to update profile.' });
      throw err;
    }
  };

  const handleChangeRole = async (userId, role) => {
    try {
      const res = await updateAdminUserRole(userId, role);
      notify({ type: 'success', message: res.message || 'User role updated.' });
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Could not update role.' });
      throw err;
    }
  };

  const handleChangeStatus = async (userId, status) => {
    try {
      const res = await updateAdminUserStatus(userId, status);
      notify({ type: 'success', message: res.message || `Account status changed to ${status}.` });
      await Promise.all([loadUsers(), loadOverview(), loadSecurity()]);
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Could not update account status.' });
      throw err;
    }
  };

  const handleResetPassword = async (userId, payload) => {
    try {
      const res = await adminResetUserPassword(userId, payload);
      notify({
        type: 'success',
        message: res.message || 'Password reset applied and sessions revoked.',
      });
      await Promise.all([loadUsers(), loadSecurity(), loadOverview()]);
      return res.data;
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Password reset failed.' });
      throw err;
    }
  };

  const handleIssueResetCode = async (userId) => {
    try {
      const res = await adminGenerateResetCode(userId);
      notify({
        type: 'success',
        message: `Reset code generated: ${res.data?.resetCode}`,
      });
      await Promise.all([loadUsers(), loadSecurity()]);
      return res.data;
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Could not generate reset code.' });
      throw err;
    }
  };

  const handleRevokeSessions = async (userTargetOrId) => {
    const targetId = typeof userTargetOrId === 'object' ? userTargetOrId.id : userTargetOrId;
    try {
      const res = await adminRevokeUserSessions(targetId);
      notify({ type: 'success', message: res.message || 'User sessions revoked.' });
      await Promise.all([loadUsers(), loadSecurity(), loadOverview()]);
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Failed to revoke sessions.' });
      throw err;
    }
  };

  const handleSaveRolePermissions = async (permMap) => {
    try {
      const res = await updateAdminRolePermissions(permMap);
      setRolesMatrix(res.data);
      await refreshAuth();
      notify({ type: 'success', message: res.message || 'ADMIN role permissions updated.' });
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Failed to update permissions.' });
      throw err;
    }
  };

  const handleSaveSystemSettings = async (payload) => {
    try {
      const res = await updateAdminSystemSettings(payload);
      setSystemData(res.data);
      await refreshAuth();
      notify({ type: 'success', message: res.message || 'System settings updated.' });
    } catch (err) {
      notify({ type: 'error', message: err.message || 'Failed to save system settings.' });
      throw err;
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const currentSection =
    availableSections.find((sec) => sec.id === activeTab) || availableSections[0];

  const renderSidebarNav = (onSelect) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center justify-between px-2 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Control Center
              </h1>
              <p className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                {formatRoleLabel(user?.role)} Console
              </p>
            </div>
          </div>
        </div>

        <nav className="mt-2 space-y-1" aria-label="Superadmin sections">
          {availableSections.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  onSelect?.();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-600 text-white shadow-xs dark:bg-teal-500 dark:text-slate-950'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
        <Link
          to="/"
          className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Personal Finance View
        </Link>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
        >
          <LogOut className="h-4.5 w-4.5 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        <div className="sticky top-0 h-screen overflow-y-auto">{renderSidebarNav()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 border-r border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarNav(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 py-3.5 backdrop-blur-md sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {currentSection?.label || 'Control Center'}
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {currentSection?.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              @{user?.username} ({formatRoleLabel(user?.role)})
            </span>
            <Button
              variant="outline"
              size="sm"
              leftIcon={RefreshCw}
              onClick={refreshActiveSection}
            >
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl">
            {activeTab === 'overview' ? (
              <AdminOverviewTab
                overview={overview}
                loading={overviewLoading}
                error={overviewError}
                onRetry={loadOverview}
              />
            ) : null}

            {activeTab === 'users' ? (
              <AdminUsersTab
                currentUser={user}
                usersData={usersData}
                loading={usersLoading}
                error={usersError}
                filters={usersFilters}
                onChangeFilters={setUsersFilters}
                onRetry={loadUsers}
                onFetchProfile={handleFetchProfile}
                onCreateUser={handleCreateUser}
                onUpdateProfile={handleUpdateProfile}
                onChangeRole={handleChangeRole}
                onChangeStatus={handleChangeStatus}
                onResetPassword={handleResetPassword}
                onIssueResetCode={handleIssueResetCode}
                onRevokeSessions={handleRevokeSessions}
              />
            ) : null}

            {activeTab === 'roles' ? (
              <AdminRolesTab
                matrix={rolesMatrix}
                loading={rolesLoading}
                error={rolesError}
                onRetry={loadRoles}
                onSavePermissions={handleSaveRolePermissions}
              />
            ) : null}

            {activeTab === 'audit-logs' ? (
              <AdminAuditLogsTab
                logsData={auditData}
                loading={auditLoading}
                error={auditError}
                filters={auditFilters}
                onChangeFilters={setAuditFilters}
                onRetry={loadAuditLogs}
              />
            ) : null}

            {activeTab === 'login-monitoring' ? (
              <AdminLoginMonitoringTab
                loginData={loginData}
                activitySeries={overview?.activitySeries || []}
                loading={loginLoading}
                error={loginError}
                filters={loginFilters}
                onChangeFilters={setLoginFilters}
                onRetry={loadLoginAttempts}
              />
            ) : null}

            {activeTab === 'security' ? (
              <AdminSecurityTab
                currentUser={user}
                securityData={securityData}
                loading={securityLoading}
                error={securityError}
                onRetry={loadSecurity}
                onRevokeSessions={handleRevokeSessions}
              />
            ) : null}

            {activeTab === 'system-settings' ? (
              <AdminSystemSettingsTab
                systemData={systemData}
                loading={systemLoading}
                error={systemError}
                onRetry={loadSystemSettings}
                onSaveSettings={handleSaveSystemSettings}
              />
            ) : null}

            {activeTab === 'backup' ? (
              <AdminBackupTab onNotify={notify} onRefreshParent={loadSystemSettings} />
            ) : null}

            {activeTab === 'profile' ? (
              <AdminProfileTab
                user={user}
                theme={theme}
                onToggleTheme={onToggleTheme}
                onNotify={notify}
                onRefreshAuth={refreshAuth}
              />
            ) : null}
          </div>
        </main>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
