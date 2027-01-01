import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { db, DEFAULT_SETTINGS, DEFAULT_WORKER_PERMISSIONS } from '../db/database';
import { initializeDatabase } from '../db/seed';
import { refreshBillDerivedStatuses, syncPendingQueue, updateBusinessSettings } from '../db/operations';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import { hashPortalPassword, verifyPortalPassword } from '../lib/security';
import type { BusinessSettings, UserProfile, WorkerPermissions } from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export type ThemeMode = 'light' | 'dark';
export type PortalType = 'admin' | 'worker';

interface AppContextValue {
  ready: boolean;
  settings: BusinessSettings;
  currentUser: UserProfile;
  users: UserProfile[];
  isOnline: boolean;
  supabaseConnected: boolean;
  supabaseUserEmail: string | null;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  pendingSyncCount: number;
  dataVersion: number;
  theme: ThemeMode;
  toggleTheme: () => void;
  activePortal: PortalType | null;
  unlockPortal: (portal: PortalType, password: string, workerId?: string) => Promise<{ ok: boolean; error?: string }>;
  lockPortal: (reason?: string) => Promise<void>;
  selectWorkerIdentity: (workerId: string) => void;
  updatePortalPassword: (target: PortalType | 'settings_recovery', newPassword: string) => Promise<void>;
  verifySettingsRecoveryPassword: (password: string) => Promise<boolean>;
  resetAdminWithRecovery: (recoveryPassword: string, newAdminPassword: string) => Promise<{ ok: boolean; error?: string }>;
  refreshData: () => void;
  triggerSync: () => Promise<void>;
  toast: (text: string, type?: ToastMessage['type']) => void;
  isAdmin: boolean;
  workerPerms: WorkerPermissions;
  hasPermission: (perm: keyof WorkerPermissions) => boolean;
  canAccessFinance: boolean;
  isAdminOrOwner: boolean;
  isOwner: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const FALLBACK_ADMIN: UserProfile = {
  id: 'u-admin',
  fullName: 'Ayush Gupta (Admin)',
  role: 'admin',
  isActive: true,
  deviceLimit: 5,
  createdAt: new Date().toISOString(),
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_SETTINGS);
  const [users, setUsers] = useState<UserProfile[]>([FALLBACK_ADMIN]);
  const [currentUser, setCurrentUser] = useState<UserProfile>(FALLBACK_ADMIN);
  const [activePortal, setActivePortal] = useState<PortalType | null>(() => {
    const saved = sessionStorage.getItem('wms_active_portal');
    return saved === 'admin' || saved === 'worker' ? saved : null;
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('wms_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [supabaseUserEmail, setSupabaseUserEmail] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => localStorage.getItem('wms_last_synced_at'));
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Apply dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('wms_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const loadMeta = useCallback(async () => {
    const [s, uList, syncCount] = await Promise.all([
      db.settings.get(1),
      db.users.toArray(),
      db.syncQueue.where('status').equals('pending').count(),
    ]);
    if (s) setSettings(s);
    if (uList.length) {
      setUsers(uList);
      const savedPortal = sessionStorage.getItem('wms_active_portal') as PortalType | null;
      const savedUserId = sessionStorage.getItem('wms_active_user_id');
      if (savedPortal === 'worker') {
        const w =
          uList.find((u) => u.id === savedUserId && u.role === 'worker' && u.isActive) ??
          uList.find((u) => u.role === 'worker' && u.isActive);
        if (w) setCurrentUser(w);
      } else {
        const a = uList.find((u) => u.role === 'admin' && u.isActive) ?? uList[0];
        if (a) setCurrentUser(a);
      }
    }
    setPendingSyncCount(syncCount);
  }, []);

  const refreshData = useCallback(() => {
    setDataVersion((v) => v + 1);
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      // Never auto-seed demo data when connected to live Supabase cloud!
      await initializeDatabase(!isSupabaseConfigured);
      await refreshBillDerivedStatuses();
      await loadMeta();
      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [loadMeta]);

  const triggerSync = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const res = await syncPendingQueue();
      if (res.errors === 0 && !res.message.includes('Sign in') && !res.message.includes('missing')) {
        const ts = new Date().toISOString();
        setLastSyncedAt(ts);
        localStorage.setItem('wms_last_synced_at', ts);
      }
      toast(res.message, res.errors > 0 ? 'error' : 'info');
      refreshData();
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, toast, refreshData]);

  // Listen to Supabase Auth state and auto-sync when signed in & online
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    void client.auth.getSession().then(({ data }) => {
      const email = data?.session?.user?.email ?? null;
      setSupabaseUserEmail(email);
      if (email && navigator.onLine) {
        void syncPendingQueue().then((res) => {
          if (res.errors === 0 && res.message.includes('Cloud Synced')) {
            const ts = new Date().toISOString();
            setLastSyncedAt(ts);
            localStorage.setItem('wms_last_synced_at', ts);
            refreshData();
          }
        });
      }
    });
    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      setSupabaseUserEmail(session?.user?.email ?? null);
    });
    return () => {
      sub?.subscription?.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (supabaseUserEmail) {
        toast('Back online — syncing with Supabase...', 'info');
        void triggerSync();
      } else {
        toast('Back online', 'info');
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      toast('Offline mode — work & payments are saved locally', 'info');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [supabaseUserEmail, toast, triggerSync]);

  const unlockPortal = useCallback(
    async (portal: PortalType, password: string, workerId?: string): Promise<{ ok: boolean; error?: string }> => {
      const latestSettings = (await db.settings.get(1)) ?? settings;
      const targetHash =
        portal === 'worker' ? latestSettings.workerPortalPasswordHash : latestSettings.adminPortalPasswordHash;

      if (!password.trim()) {
        return { ok: false, error: 'Please enter the password.' };
      }
      const valid = await verifyPortalPassword(password, targetHash);
      if (!valid) {
        return { ok: false, error: 'Incorrect password. Please try again.' };
      }

      const uList = await db.users.toArray();
      if (portal === 'worker') {
        const worker =
          uList.find((u) => u.id === workerId && u.role === 'worker' && u.isActive) ??
          uList.find((u) => u.role === 'worker' && u.isActive);
        if (!worker) return { ok: false, error: 'No active worker profile found. Ask Admin to add one.' };
        setCurrentUser(worker);
        sessionStorage.setItem('wms_active_user_id', worker.id);
      } else {
        const admin = uList.find((u) => u.role === 'admin' && u.isActive) ?? FALLBACK_ADMIN;
        setCurrentUser(admin);
        sessionStorage.setItem('wms_active_user_id', admin.id);
      }

      sessionStorage.setItem('wms_active_portal', portal);
      setActivePortal(portal);
      toast(portal === 'admin' ? 'Welcome to Office / Admin Portal' : 'Welcome to Workshop Worker Portal', 'success');
      // Master Sync on every portal login / open!
      const client = getSupabaseClient();
      if (client && navigator.onLine) {
        void client.auth.getSession().then(({ data }) => {
          if (data?.session) {
            void syncPendingQueue().then((res) => {
              if (res.errors === 0) {
                const ts = new Date().toISOString();
                setLastSyncedAt(ts);
                localStorage.setItem('wms_last_synced_at', ts);
                refreshData();
              }
            });
          }
        });
      }
      return { ok: true };
    },
    [settings, toast, refreshData]
  );

  const lockPortal = useCallback(async (reason?: string) => {
    // Master Sync before logout so zero data is ever lost!
    const client = getSupabaseClient();
    if (client && navigator.onLine) {
      const { data } = await client.auth.getSession();
      if (data?.session) {
        toast(reason ? `${reason} — syncing data...` : 'Syncing before logout...', 'info');
        setIsSyncing(true);
        try {
          const res = await syncPendingQueue();
          if (res.errors === 0) {
            const ts = new Date().toISOString();
            setLastSyncedAt(ts);
            localStorage.setItem('wms_last_synced_at', ts);
          }
          toast(
            res.errors === 0
              ? reason
                ? `${reason} — data synced ✓`
                : 'Synced & locked safely ✓'
              : res.message,
            res.errors > 0 ? 'error' : 'success'
          );
        } finally {
          setIsSyncing(false);
        }
      }
    } else if (reason) {
      toast(reason, 'info');
    }
    sessionStorage.removeItem('wms_active_portal');
    sessionStorage.removeItem('wms_active_user_id');
    setActivePortal(null);
  }, [toast]);

  // 5-Minute Inactivity Auto-Logout (with automatic Master Sync before locking!)
  const inactivityTimerRef = useRef<number | null>(null);
  const lockPortalRef = useRef(lockPortal);
  lockPortalRef.current = lockPortal;

  useEffect(() => {
    if (!activePortal) return;
    const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

    const resetTimer = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        void lockPortalRef.current('Auto-logged out after 5 min inactivity');
      }, TIMEOUT_MS);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll', 'pointermove'];
    let lastReset = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastReset > 2000) {
        lastReset = now;
        resetTimer();
      }
    };

    resetTimer();
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));
    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
    };
  }, [activePortal]);

  const selectWorkerIdentity = useCallback(
    (workerId: string) => {
      const w = users.find((u) => u.id === workerId && u.role === 'worker' && u.isActive);
      if (!w) return;
      setCurrentUser(w);
      sessionStorage.setItem('wms_active_user_id', w.id);
      toast(`Recording as ${w.fullName}`, 'info');
    },
    [users, toast]
  );

  const verifySettingsRecoveryPassword = useCallback(
    async (password: string): Promise<boolean> => {
      const latestSettings = (await db.settings.get(1)) ?? settings;
      return verifyPortalPassword(password, latestSettings.settingsRecoveryPasswordHash);
    },
    [settings]
  );

  const updatePortalPassword = useCallback(
    async (target: PortalType | 'settings_recovery', newPassword: string) => {
      if (newPassword.trim().length < 4) {
        throw new Error('Password must be at least 4 characters long.');
      }
      const hash = await hashPortalPassword(newPassword);
      const patch =
        target === 'worker'
          ? { workerPortalPasswordHash: hash, workerPortalPasswordUpdatedAt: new Date().toISOString() }
          : target === 'admin'
          ? { adminPortalPasswordHash: hash }
          : { settingsRecoveryPasswordHash: hash, settingsRecoveryPasswordUpdatedAt: new Date().toISOString() };
      await updateBusinessSettings(patch, currentUser);
      await loadMeta();
      toast(
        target === 'worker'
          ? 'Worker Portal password updated!'
          : target === 'admin'
          ? 'Admin Portal password updated!'
          : 'Settings & Recovery password updated!',
        'success'
      );
    },
    [currentUser, loadMeta, toast]
  );

  const resetAdminWithRecovery = useCallback(
    async (recoveryPassword: string, newAdminPassword: string): Promise<{ ok: boolean; error?: string }> => {
      const latestSettings = (await db.settings.get(1)) ?? settings;
      const valid = await verifyPortalPassword(recoveryPassword, latestSettings.settingsRecoveryPasswordHash);
      if (!valid) {
        return { ok: false, error: 'Incorrect recovery password.' };
      }
      if (newAdminPassword.trim().length < 4) {
        return { ok: false, error: 'New admin password must be at least 4 characters.' };
      }
      const newHash = await hashPortalPassword(newAdminPassword);
      const uList = await db.users.toArray();
      const admin = uList.find((u) => u.role === 'admin' && u.isActive) ?? FALLBACK_ADMIN;
      await updateBusinessSettings({ adminPortalPasswordHash: newHash }, admin);
      await loadMeta();
      toast('Admin password reset successfully! You can now sign in.', 'success');
      return { ok: true };
    },
    [settings, loadMeta, toast]
  );

  const isAdmin = activePortal === 'admin' || currentUser.role === 'admin';
  const workerPerms: WorkerPermissions = {
    ...DEFAULT_WORKER_PERMISSIONS,
    ...(settings.workerPermissions ?? {}),
    manageInventory: Boolean(
      settings.workerPermissions?.manageInventory ?? settings.workerCanManageInventory ?? false
    ),
  };
  const hasPermission = useCallback(
    (perm: keyof WorkerPermissions) => (isAdmin ? true : Boolean(workerPerms[perm])),
    [isAdmin, workerPerms]
  );

  return (
    <AppContext.Provider
      value={{
        ready,
        settings,
        currentUser,
        users,
        isOnline,
        supabaseConnected: isSupabaseConfigured,
        supabaseUserEmail,
        isSyncing,
        lastSyncedAt,
        pendingSyncCount,
        dataVersion,
        theme,
        toggleTheme,
        activePortal,
        unlockPortal,
        lockPortal,
        selectWorkerIdentity,
        updatePortalPassword,
        verifySettingsRecoveryPassword,
        resetAdminWithRecovery,
        refreshData,
        triggerSync,
        toast,
        isAdmin,
        workerPerms,
        hasPermission,
        canAccessFinance: isAdmin || workerPerms.viewBilling || workerPerms.recordPayments || workerPerms.viewLedger,
        isAdminOrOwner: isAdmin,
        isOwner: isAdmin,
      }}
    >
      {children}
      {/* Toast Notifications */}
      <div className="no-print fixed bottom-20 md:bottom-5 right-4 z-[100] flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl px-4 py-3 text-sm font-medium shadow-lg border transition-all ${
              t.type === 'success'
                ? 'bg-emerald-950 text-emerald-50 border-emerald-700'
                : t.type === 'error'
                ? 'bg-red-950 text-red-50 border-red-700'
                : 'bg-slate-900 text-slate-50 border-slate-700'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
