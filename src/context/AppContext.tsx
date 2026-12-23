import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { db, DEFAULT_SETTINGS } from '../db/database';
import { initializeDatabase } from '../db/seed';
import { refreshBillDerivedStatuses, syncPendingQueue } from '../db/operations';
import { isSupabaseConfigured } from '../lib/supabase';
import type { BusinessSettings, UserProfile } from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AppContextValue {
  ready: boolean;
  settings: BusinessSettings;
  currentUser: UserProfile;
  users: UserProfile[];
  isOnline: boolean;
  supabaseConnected: boolean;
  pendingSyncCount: number;
  dataVersion: number;
  refreshData: () => void;
  setActiveUser: (userId: string) => void;
  triggerSync: () => Promise<void>;
  toast: (text: string, type?: ToastMessage['type']) => void;
  canAccessFinance: boolean;
  isAdminOrOwner: boolean;
  isOwner: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const FALLBACK_USER: UserProfile = {
  id: 'u-owner',
  fullName: 'Ayush Patel (Owner)',
  role: 'owner',
  isActive: true,
  deviceLimit: 5,
  createdAt: new Date().toISOString(),
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_SETTINGS);
  const [users, setUsers] = useState<UserProfile[]>([FALLBACK_USER]);
  const [currentUser, setCurrentUser] = useState<UserProfile>(FALLBACK_USER);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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
      const savedId = localStorage.getItem('wms_active_user_id');
      const matched = uList.find((u) => u.id === savedId && u.isActive) ?? uList.find((u) => u.role === 'owner') ?? uList[0];
      if (matched) setCurrentUser(matched);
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
      await initializeDatabase(true);
      await refreshBillDerivedStatuses();
      await loadMeta();
      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [loadMeta]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      toast('Back online', 'info');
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
  }, [toast]);

  const setActiveUser = useCallback(
    (userId: string) => {
      const u = users.find((x) => x.id === userId);
      if (!u) return;
      localStorage.setItem('wms_active_user_id', u.id);
      setCurrentUser(u);
      toast(`Switched view to ${u.fullName} (${u.role.replace('_', ' ')})`, 'info');
    },
    [users, toast]
  );

  const triggerSync = useCallback(async () => {
    const res = await syncPendingQueue();
    toast(res.message, res.errors > 0 ? 'error' : 'info');
    refreshData();
  }, [toast, refreshData]);

  const isOwner = currentUser.role === 'owner';
  const isAdminOrOwner = currentUser.role === 'owner' || currentUser.role === 'office_admin';
  const canAccessFinance = isAdminOrOwner || currentUser.role === 'accounts';

  return (
    <AppContext.Provider
      value={{
        ready,
        settings,
        currentUser,
        users,
        isOnline,
        supabaseConnected: isSupabaseConfigured,
        pendingSyncCount,
        dataVersion,
        refreshData,
        setActiveUser,
        triggerSync,
        toast,
        canAccessFinance,
        isAdminOrOwner,
        isOwner,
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
