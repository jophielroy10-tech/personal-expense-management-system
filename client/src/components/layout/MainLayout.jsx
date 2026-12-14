import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeftRight,
  BarChart3,
  FileText,
  LayoutDashboard,
  Lightbulb,
  PieChart,
  Settings,
  ShieldAlert,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import MobileNavigation from './MobileNavigation';
import Modal from '../common/Modal';
import TransactionForm from '../transactions/TransactionForm';
import { useAuth } from '../../context/AuthContext';
import {
  createCategory,
  createTransaction,
  getCategories,
  getSystemHealth,
} from '../../services/api';

const NAV_ITEMS = [
  {
    to: '/',
    label: 'Dashboard',
    shortLabel: 'Home',
    subtitle: 'Real-time overview of income, expenses, budgets, and savings',
    icon: LayoutDashboard,
    group: 'primary',
    mobileQuick: true,
  },
  {
    to: '/transactions',
    label: 'Transactions',
    shortLabel: 'Ledger',
    subtitle: 'Manage and filter all expense and income records',
    icon: ArrowLeftRight,
    group: 'primary',
    mobileQuick: true,
  },
  {
    to: '/income',
    label: 'Income',
    subtitle: 'Track salary, freelance, business, and custom income streams',
    icon: Wallet,
    group: 'primary',
  },
  {
    to: '/budgets',
    label: 'Budgets',
    shortLabel: 'Budgets',
    subtitle: 'Monitor monthly category limits and spending pace',
    icon: PieChart,
    group: 'insights',
    mobileQuick: true,
  },
  {
    to: '/goals',
    label: 'Savings Goals',
    shortLabel: 'Goals',
    subtitle: 'Plan milestones and reserve targets',
    icon: Target,
    group: 'insights',
    mobileQuick: true,
  },
  {
    to: '/analytics',
    label: 'Analytics',
    subtitle: 'Deep-dive trends across categories and months',
    icon: BarChart3,
    group: 'insights',
  },
  {
    to: '/suggestions',
    label: 'Suggestions',
    subtitle: 'Local rule-based insights for smarter saving',
    icon: Lightbulb,
    group: 'insights',
  },
  {
    to: '/ai-advisor',
    label: 'AI Advisor',
    subtitle: 'AI financial intelligence, forecasting, budget advice, and chat assistant',
    icon: Sparkles,
    group: 'insights',
  },
  {
    to: '/reports',
    label: 'Reports',
    subtitle: 'Generate local summaries and export-ready reports',
    icon: FileText,
    group: 'system',
  },
  {
    to: '/settings',
    label: 'Settings',
    subtitle: 'Manage theme preferences, monthly budget, and account session',
    icon: Settings,
    group: 'system',
  },
];

export default function MainLayout({ theme, onToggleTheme }) {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickCategories, setQuickCategories] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [apiStatus, setApiStatus] = useState('checking');
  const location = useLocation();

  useEffect(() => {
    let mounted = true;

    async function checkApi() {
      try {
        await getSystemHealth();
        if (mounted) setApiStatus('connected');
      } catch {
        if (mounted) setApiStatus('offline');
      }
    }

    checkApi();
    return () => {
      mounted = false;
    };
  }, []);

  const openQuickModal = async () => {
    setQuickModalOpen(true);
    try {
      const res = await getCategories();
      setQuickCategories(res.data || []);
    } catch {
      setQuickCategories([]);
    }
  };

  const handleQuickCreateCategory = async (payload) => {
    const res = await createCategory(payload);
    const updated = await getCategories();
    setQuickCategories(updated.data || []);
    return res.data;
  };

  const handleQuickCreateTransaction = async (payload) => {
    await createTransaction(payload);
    setQuickModalOpen(false);
    setRefreshTick((prev) => prev + 1);
  };

  const canAccessControlPanel = Boolean(
    user?.isSuperAdmin ||
      (user?.isAdmin &&
        Array.isArray(user?.permissions) &&
        user.permissions.some((permission) => permission.startsWith('admin:')))
  );

  const visibleNavItems = canAccessControlPanel
    ? [
        ...NAV_ITEMS,
        {
          to: '/superadmin',
          label: user?.isSuperAdmin ? 'Super Admin' : 'Admin Panel',
          subtitle: 'Manage users, roles, security events, audit logs, and system health',
          icon: ShieldAlert,
          group: 'system',
        },
      ]
    : NAV_ITEMS;

  const currentNav =
    visibleNavItems.find((item) =>
      item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
    ) || visibleNavItems[0];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar navItems={visibleNavItems} apiStatus={apiStatus} />

      <div className="flex min-w-0 flex-1 flex-col">
        <Navbar
          pageTitle={currentNav.label}
          pageSubtitle={currentNav.subtitle}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onQuickAction={openQuickModal}
          apiStatus={apiStatus}
          refreshTick={refreshTick}
        />

        <main className="flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-8">
          <div className="mx-auto w-full max-w-7xl">
            <Outlet context={{ apiStatus, theme, onToggleTheme, refreshTick }} />
          </div>
        </main>
      </div>

      <MobileNavigation
        isOpen={mobileMenuOpen}
        onOpen={() => setMobileMenuOpen(true)}
        onClose={() => setMobileMenuOpen(false)}
        navItems={visibleNavItems}
      />

      <Modal
        isOpen={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        title="Add Transaction"
        description="Record a new income or expense entry directly to your local SQLite ledger."
      >
        <TransactionForm
          categories={quickCategories}
          onCreateCategory={handleQuickCreateCategory}
          onSubmit={handleQuickCreateTransaction}
          onCancel={() => setQuickModalOpen(false)}
        />
      </Modal>
    </div>
  );
}
