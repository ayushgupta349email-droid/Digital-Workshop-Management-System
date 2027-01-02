import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  CloudOff,
  FileCheck2,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Moon,
  PackageCheck,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn } from '../lib/utils';
import { InstallAppButton } from './InstallAppButton';

import type { WorkerPermissions } from '../types';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  perm?: keyof WorkerPermissions;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Daily Operations',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/voice', label: 'Work Entry Hub', icon: Mic, perm: 'recordWork' },
      { to: '/work', label: 'Work & Jobs', icon: ClipboardList },
      { to: '/inventory', label: 'Inventory Status', icon: PackageCheck, perm: 'manageInventory' },
    ],
  },
  {
    title: 'Office & Billing',
    items: [
      { to: '/customers', label: 'Customers', icon: Users, perm: 'viewCustomers' },
      { to: '/challans', label: 'Work Challans', icon: FileCheck2, perm: 'createChallans' },
      { to: '/billing', label: 'Weekly Billing', icon: FileSpreadsheet, perm: 'viewBilling' },
      { to: '/payments', label: 'Payments & Receipts', icon: Wallet, perm: 'recordPayments' },
      { to: '/ledger', label: 'Ledger & Dues', icon: BookOpen, perm: 'viewLedger' },
    ],
  },
  {
    title: 'Reports & Admin',
    items: [
      { to: '/reports', label: 'Reports & Exports', icon: BarChart3, perm: 'viewReports' },
      { to: '/users', label: 'Workers & Password', icon: ShieldCheck, adminOnly: true },
      { to: '/audit', label: 'Audit & History', icon: History, perm: 'viewAudit' },
      { to: '/settings', label: 'Business Settings', icon: Settings, adminOnly: true },
    ],
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    settings,
    currentUser,
    users,
    isAdmin,
    hasPermission,
    theme,
    toggleTheme,
    lockPortal,
    selectWorkerIdentity,
    isOnline,
    supabaseConnected,
    supabaseUserEmail,
    isSyncing,
    lastSyncedAt,
    pendingSyncCount,
    triggerSync,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  const activeWorkers = users.filter((u) => u.role === 'worker' && u.isActive);

  const mobileTabs = isAdmin
    ? [
        { to: '/', label: 'Home', icon: LayoutDashboard },
        { to: '/voice', label: 'Voice', icon: Mic },
        { to: '/billing', label: 'Bills', icon: FileSpreadsheet },
        { to: '/payments', label: 'Pay', icon: Wallet },
        { to: '/ledger', label: 'Dues', icon: BookOpen },
      ]
    : [
        { to: '/', label: 'Home', icon: LayoutDashboard },
        { to: '/voice', label: 'Voice', icon: Mic },
        { to: '/work', label: 'My Work', icon: ClipboardList },
        { to: '/customers', label: 'Customers', icon: Users },
      ];

  const SidebarContent = (
    <div className="flex flex-col h-full bg-slate-950 text-slate-100 border-r border-slate-800/80">
      {/* Brand */}
      <div className="px-4 py-4 border-b border-slate-800/80 flex items-center gap-3">
        {settings.logoDataUrl ? (
          <img src={settings.logoDataUrl} alt="Logo" className="w-9 h-9 rounded-xl object-cover bg-white" />
        ) : (
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center justify-center text-sm shrink-0">
            {settings.businessName.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-bold text-sm truncate text-white">{settings.businessName}</p>
          <p className="text-[11px] text-amber-400 font-semibold truncate">
            {isAdmin ? 'Office / Admin Portal' : 'Workshop Worker Portal'}
          </p>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => {
            if (i.adminOnly && !isAdmin) return false;
            if (i.perm && !hasPermission(i.perm)) return false;
            return true;
          });
          if (!items.length) return null;
          return (
            <div key={group.title}>
              <p className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        'flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm font-medium transition-colors',
                        active
                          ? 'bg-amber-500/15 text-amber-400 ring-1 ring-inset ring-amber-500/30'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      )}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Portal Footer */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-900/70 space-y-2.5">
        {!isAdmin && activeWorkers.length > 1 && (
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Recording As Worker
            </label>
            <select
              value={currentUser.id}
              onChange={(e) => selectWorkerIdentity(e.target.value)}
              className="w-full rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              {activeWorkers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </div>
        )}

        <InstallAppButton variant="sidebar" />

        <div className="flex gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 py-2 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
          <button
            type="button"
            onClick={() => void lockPortal()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-800/80 text-xs font-semibold text-rose-200 py-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Switch Portal
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 transition-colors">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 z-30">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{SidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-14 flex items-center justify-between gap-3 transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-semibold text-sm text-slate-800 dark:text-white truncate lg:hidden">
              {settings.businessName}
            </span>
            <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-800 dark:text-slate-100">{currentUser.fullName}</span>
              <span>•</span>
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                {isAdmin ? 'Office / Admin Portal' : 'Workshop Worker Portal'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle dark mode"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Network Status */}
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium',
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              )}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
            </span>

            {/* Cloud Sync Status + Last Sync Date & Time right beside it */}
            <div className="inline-flex items-center gap-2">
              {supabaseConnected && (
                <span
                  className="text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full px-2.5 py-1"
                  title={lastSyncedAt ? `Last successful sync: ${new Date(lastSyncedAt).toLocaleString('en-IN')}` : 'No successful cloud sync yet on this device'}
                >
                  <span className="hidden sm:inline">Last sync: </span>
                  {lastSyncedAt
                    ? new Date(lastSyncedAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })
                    : 'Not yet'}
                </span>
              )}
              <button
                onClick={() => void triggerSync()}
                disabled={isSyncing}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors',
                  supabaseConnected && supabaseUserEmail
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                    : supabaseConnected
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 hover:bg-amber-100'
                    : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                )}
                title={
                  supabaseConnected
                    ? supabaseUserEmail
                      ? `Signed in as ${supabaseUserEmail} — click to sync now${lastSyncedAt ? ` (Last: ${new Date(lastSyncedAt).toLocaleString('en-IN')})` : ''}`
                      : 'Supabase connected — sign in once in Business Settings to activate sync'
                    : 'Local mode'
                }
              >
                {supabaseConnected ? (
                  <RefreshCw className={cn('w-3 h-3', isSyncing && 'animate-spin')} />
                ) : (
                  <CloudOff className="w-3 h-3" />
                )}
                <span className="hidden sm:inline">
                  {!supabaseConnected
                    ? 'Local'
                    : isSyncing
                    ? 'Syncing...'
                    : !supabaseUserEmail
                    ? 'Cloud Login'
                    : pendingSyncCount
                    ? `Sync (${pendingSyncCount})`
                    : 'Cloud Synced'}
                </span>
              </button>
            </div>

            {/* Quick Lock / Switch Portal (triggers Master Sync before locking) */}
            <button
              type="button"
              onClick={() => void lockPortal()}
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              title="Sync & Switch Portal (auto-locks after 5 min inactivity)"
            >
              <LogOut className="w-3 h-3" /> Lock
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex justify-around px-1 py-1.5 shadow-[0_-2px_10px_rgba(0,0,0,0.04)]">
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.to === '/' ? location.pathname === '/' : location.pathname.startsWith(tab.to);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={cn(
                'flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-semibold transition-colors',
                active ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
              )}
            >
              <Icon className={cn('w-5 h-5', tab.to === '/voice' && active && 'text-red-500')} />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
