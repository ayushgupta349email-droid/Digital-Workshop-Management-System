import React, { useEffect, useState } from 'react';
import {
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import migration0003Sql from '../../supabase/migrations/0003_inventory_upi_storage.sql?raw';
import { DEFAULT_WORKER_PERMISSIONS } from '../db/database';
import { checkSupabaseSchemaStatus, measureStorageUsage, updateBusinessSettings, type StorageUsageReport } from '../db/operations';
import { inspectSupabaseHealth, type SupabaseHealthReport } from '../db/sync';
import { clearAllDataAndReset } from '../db/seed';
import { getSupabaseClient, getSupabaseInfo } from '../lib/supabase';
import { generateUpiQrDataUrl, hasUpiConfigured } from '../lib/upi';
import { getGeminiApiKey, setGeminiApiKey } from '../lib/diaryScanner';
import { useApp } from '../context/AppContext';
import { formatDateTime } from '../lib/utils';
import { Badge, Card, PageHeader } from '../components/ui/Primitives';
import type { BusinessSettings, WorkerPermissions } from '../types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function SettingsPage() {
  const {
    settings,
    currentUser,
    refreshData,
    toast,
    pendingSyncCount,
    triggerSync,
    isSyncing,
    lastSyncedAt,
    verifySettingsRecoveryPassword,
    updatePortalPassword,
  } = useApp();

  // Settings lock gate — ALWAYS starts locked and re-locks on unmount / tab hidden!
  const [settingsUnlocked, setSettingsUnlocked] = useState(false);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockShow, setUnlockShow] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Password management inside Settings
  const [newAdminPass, setNewAdminPass] = useState('');
  const [newWorkerPass, setNewWorkerPass] = useState('');
  const [newRecoveryPass, setNewRecoveryPass] = useState('');
  const [savingPass, setSavingPass] = useState<'admin' | 'worker' | 'settings_recovery' | null>(null);

  // Gemini Vision API key (strictly stored in browser localStorage!)
  const [geminiDraft, setGeminiDraft] = useState(() => getGeminiApiKey());
  const [showGeminiKey, setShowGeminiKey] = useState(false);

  const [form, setForm] = useState<BusinessSettings>(settings);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        setSettingsUnlocked(false);
        setUnlockInput('');
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const handleUnlockSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    setUnlocking(true);
    const ok = await verifySettingsRecoveryPassword(unlockInput);
    setUnlocking(false);
    if (!ok) {
      setUnlockError('Incorrect Settings password.');
      return;
    }
    setSettingsUnlocked(true);
    setUnlockInput('');
  };

  const handleChangePassword = async (target: 'admin' | 'worker' | 'settings_recovery', value: string) => {
    if (value.trim().length < 4) {
      toast('Password must be at least 4 characters.', 'error');
      return;
    }
    setSavingPass(target);
    try {
      await updatePortalPassword(target, value);
      if (target === 'admin') setNewAdminPass('');
      else if (target === 'worker') setNewWorkerPass('');
      else setNewRecoveryPass('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Password update failed', 'error');
    } finally {
      setSavingPass(null);
    }
  };

  const handleSaveGeminiKey = () => {
    setGeminiApiKey(geminiDraft);
    toast(
      geminiDraft.trim()
        ? 'Gemini API key saved on this device!'
        : 'Gemini API key removed from this device.',
      'success'
    );
  };
  const supa = getSupabaseInfo();
  const [schemaMsg, setSchemaMsg] = useState<string>('');
  const [schemaReady, setSchemaReady] = useState<boolean>(false);
  const [healthReport, setHealthReport] = useState<SupabaseHealthReport | null>(null);
  const [checkingSchema, setCheckingSchema] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authErrorHint, setAuthErrorHint] = useState('');
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [storageReport, setStorageReport] = useState<StorageUsageReport | null>(null);
  const [sampleQr, setSampleQr] = useState<string>('');

  useEffect(() => {
    setForm(settings);
    void measureStorageUsage(settings).then(setStorageReport);
  }, [settings]);

  useEffect(() => {
    if (!hasUpiConfigured(form) || !form.upiId) {
      setSampleQr('');
      return;
    }
    let mounted = true;
    void generateUpiQrDataUrl({
      upiId: form.upiId,
      payeeName: form.upiPayeeName || form.businessName,
      amount: 2000,
      note: 'Sample Bill WB-00001',
      width: 160,
    }).then((url) => {
      if (mounted) setSampleQr(url);
    });
    return () => {
      mounted = false;
    };
  }, [form.upiId, form.upiPayeeName, form.businessName]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    void client.auth.getSession().then(({ data }) => {
      setSignedInEmail(data?.session?.user?.email ?? null);
    });
    void runSchemaCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runSchemaCheck = async () => {
    setCheckingSchema(true);
    const [res, health] = await Promise.all([
      checkSupabaseSchemaStatus(),
      inspectSupabaseHealth(),
    ]);
    setSchemaReady(res.schemaReady);
    setSchemaMsg(health.message || res.message);
    setHealthReport(health);
    setSignedInEmail(health.userEmail);
    setCheckingSchema(false);
  };

  const handleAuth = async (mode: 'signin' | 'signup') => {
    const client = getSupabaseClient();
    if (!client || !authEmail.trim() || !authPassword) {
      setAuthErrorHint('Please enter both email address and password (min 6 characters).');
      return;
    }
    setAuthErrorHint('');
    setAuthBusy(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await client.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
          options: { data: { full_name: authName.trim() || authEmail.split('@')[0] } },
        });
        if (error) throw error;
        if (data.session) {
          setSignedInEmail(data.user?.email ?? authEmail.trim());
          toast('Owner account created & signed in! Syncing now...', 'success');
          void triggerSync();
        } else {
          setAuthErrorHint(
            'Account created! Check your Gmail inbox (and Spam) for the Supabase confirmation link, click it, then tap Sign In. (Tip: you can also turn off "Confirm email" in Supabase Dashboard → Authentication → Providers → Email for instant login.)'
          );
          toast('Verification email sent — check inbox!', 'success');
        }
      } else {
        const { data, error } = await client.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) throw error;
        setSignedInEmail(data.user?.email ?? authEmail.trim());
        setAuthErrorHint('');
        toast('Signed in to Supabase!', 'success');
        void triggerSync();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      if (msg.toLowerCase().includes('invalid login credentials')) {
        setAuthErrorHint(
          'No app account matches this email/password yet (this is separate from your Supabase dashboard login). Click "Create Account" on the right to register this email, or verify the password / confirm the email in Supabase Dashboard → Authentication → Users.'
        );
      } else if (msg.toLowerCase().includes('email not confirmed')) {
        setAuthErrorHint(
          'Email is not confirmed yet! Open the verification email in your inbox, OR confirm the user manually in Supabase Dashboard → Authentication → Users.'
        );
      } else {
        setAuthErrorHint(msg);
      }
      toast(msg, 'error');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAuthResetPassword = async () => {
    const client = getSupabaseClient();
    if (!client || !authEmail.trim()) {
      setAuthErrorHint('Enter your email address first, then click Forgot Password.');
      return;
    }
    setAuthBusy(true);
    try {
      const { error } = await client.auth.resetPasswordForEmail(authEmail.trim());
      if (error) throw error;
      toast('Password reset email sent! Check your inbox.', 'success');
      setAuthErrorHint('Check your email inbox for the password reset link.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send reset email';
      setAuthErrorHint(msg);
      toast(msg, 'error');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (!client) return;
    await client.auth.signOut();
    setSignedInEmail(null);
    toast('Signed out of Supabase cloud', 'info');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateBusinessSettings(form, currentUser);
    toast('Business settings saved!', 'success');
    refreshData();
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logoDataUrl: String(reader.result) }));
    };
    reader.readAsDataURL(file);
  };

  const handleReset = async (withDemo: boolean) => {
    const msg = withDemo
      ? 'Reset ALL local data and reload sample hydraulic workshop demo data?'
      : 'Clear ALL local demo data so you can start fresh with real diary migration?';
    if (!window.confirm(msg)) return;
    await clearAllDataAndReset(withDemo);
    refreshData();
    toast(withDemo ? 'Demo dataset restored!' : 'Database cleared — ready for real migration!', 'info');
  };

  if (!settingsUnlocked) {
    return (
      <div className="max-w-md mx-auto py-12">
        <Card className="p-6 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Business Settings Locked</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enter your Settings / Recovery Password to access Business Settings, API keys & password controls.
              This screen re-locks automatically whenever you leave it.
            </p>
          </div>

          <form onSubmit={handleUnlockSettings} className="space-y-3">
            <div className="relative">
              <input
                type={unlockShow ? 'text' : 'password'}
                required
                autoFocus
                value={unlockInput}
                onChange={(e) => setUnlockInput(e.target.value)}
                placeholder="Enter Settings password..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 pr-10 text-sm"
              />
              <button
                type="button"
                onClick={() => setUnlockShow((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {unlockShow ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {unlockError && (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                {unlockError}
              </p>
            )}
            <button
              type="submit"
              disabled={unlocking}
              className="w-full rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold text-sm py-2.5"
            >
              {unlocking ? 'Verifying...' : 'Unlock Settings'}
            </button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Settings"
        subtitle="Configure branding, numbering, UPI QR, API key, passwords, storage & Supabase cloud sync."
        actions={
          <button
            type="button"
            onClick={() => setSettingsUnlocked(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            <Lock className="w-3.5 h-3.5" /> Lock Settings
          </button>
        }
      />

      {/* Supabase Cloud Connection Status */}
      <Card className="p-5 space-y-4 border-sky-200 bg-sky-50/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-sky-100 text-sky-700">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-slate-900 text-sm">Supabase Backend Status</h2>
                <Badge variant={supa.configured ? (schemaReady ? 'emerald' : 'amber') : 'slate'}>
                  {supa.configured ? (schemaReady ? 'Schema Live' : 'Pending SQL Setup') : 'Local Offline Mode'}
                </Badge>
                {signedInEmail && <Badge variant="sky">Signed in: {signedInEmail}</Badge>}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {supa.configured
                  ? `${supa.url} • ${schemaMsg || 'Checking schema...'} (${pendingSyncCount} pending)`
                  : 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local (or Vercel Env Vars) to enable cloud sync.'}
              </p>
            </div>
          </div>
          {supa.configured && (
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void runSchemaCheck()}
                disabled={checkingSchema}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white hover:bg-sky-50 text-sky-800 text-xs font-semibold px-3 py-2"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Check DB
              </button>
              <button
                type="button"
                onClick={() => void triggerSync()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold px-4 py-2"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync Now
              </button>
            </div>
          )}
        </div>

        {supa.configured && (
          <div className="space-y-3">
            {lastSyncedAt && (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                Last full 2-way sync: <strong>{formatDateTime(lastSyncedAt)}</strong>
              </p>
            )}

            {/* 1-Click Copy button when Inventory (0003) SQL still needs to be run */}
            {healthReport && !healthReport.migration003Ready && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-amber-900 dark:text-amber-200">
                  <strong>Why Inventory is yellow:</strong> Table <code className="font-mono">inventory_items</code> is not created in Supabase yet. Copy the SQL below, paste in <strong>Supabase Dashboard → SQL Editor → Run</strong>, then click <strong>Check DB</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(migration0003Sql);
                    toast('Copied 0003 SQL! Paste & Run in Supabase SQL Editor.', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs px-4 py-2 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy 0003 SQL
                </button>
              </div>
            )}

            {/* Per-table live health checklist */}
            {healthReport && healthReport.tables.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-1">
                {healthReport.tables.map((t) => (
                  <div
                    key={t.table}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-1 ${
                      t.status === 'live'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                        : t.status === 'rls_locked'
                        ? 'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/40 dark:border-sky-800 dark:text-sky-300'
                        : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <span className="truncate font-semibold">{t.label}</span>
                    <span className="font-bold uppercase text-[9px] shrink-0">
                      {t.status === 'live' ? 'LIVE' : t.status === 'rls_locked' ? 'AUTH' : 'SQL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {supa.configured && schemaReady && (
          <div className="pt-3 border-t border-sky-200/80 dark:border-sky-800/80">
            {signedInEmail ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 dark:text-slate-200">
                  Auto-sync active as <strong>{signedInEmail}</strong> (stays signed in on this device).
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => void triggerSync()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    {isSyncing ? 'Syncing...' : 'Push + Pull Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  One-time Supabase Cloud Account Login (stays signed in on this device so data syncs automatically across your Office PC &amp; Android phones):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    placeholder="Full Name (for Create Account)"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <input
                    type="email"
                    placeholder="Email address"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <div className="relative">
                    <input
                      type={showAuthPass ? 'text' : 'password'}
                      placeholder="Password (min 6 chars)"
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 pr-9 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showAuthPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                {authErrorHint && (
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2 leading-relaxed">
                    {authErrorHint}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleAuth('signin')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold px-4 py-2"
                  >
                    <LogIn className="w-3.5 h-3.5" /> Sign In
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleAuth('signup')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold px-4 py-2"
                  >
                    Create Account (First Time)
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleAuthResetPassword()}
                    className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline ml-1"
                  >
                    Forgot Cloud Password?
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Tip: This creates your app login inside <strong>Supabase → Authentication → Users</strong> (separate from your Supabase Dashboard account).
                </p>
              </div>
            )}
          </div>
        )}
      </Card>

      <form onSubmit={handleSave} className="space-y-5">
        {/* Branding */}
        <Card className="p-5 space-y-4">
          <h2 className="font-bold text-slate-900">Business Profile & Branding</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Business Name</label>
              <input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tagline / Subtitle</label>
              <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Address</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Logo Upload</label>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="text-xs text-slate-600" />
            </div>
          </div>
        </Card>

        {/* Numbering & Billing Preferences */}
        <Card className="p-5 space-y-4">
          <h2 className="font-bold text-slate-900">Document Numbering & Billing Cycle</h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Bill Prefix</label>
              <input value={form.billPrefix} onChange={(e) => setForm({ ...form, billPrefix: e.target.value.toUpperCase() })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Challan Prefix</label>
              <input value={form.challanPrefix} onChange={(e) => setForm({ ...form, challanPrefix: e.target.value.toUpperCase() })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Receipt Prefix</label>
              <input value={form.receiptPrefix} onChange={(e) => setForm({ ...form, receiptPrefix: e.target.value.toUpperCase() })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Work Prefix</label>
              <input value={form.workPrefix} onChange={(e) => setForm({ ...form, workPrefix: e.target.value.toUpperCase() })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Default Due Days</label>
              <input type="number" min="0" value={form.defaultDueDays} onChange={(e) => setForm({ ...form, defaultDueDays: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-2">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={form.enableTax} onChange={(e) => setForm({ ...form, enableTax: e.target.checked })} />
              Enable Optional GST / Tax on Bills
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={form.challanShowAmounts} onChange={(e) => setForm({ ...form, challanShowAmounts: e.target.checked })} />
              Show Amounts on Challans by default
            </label>
          </div>

          {form.enableTax && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <input placeholder="Tax Label (GST)" value={form.taxLabel} onChange={(e) => setForm({ ...form, taxLabel: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <input type="number" placeholder="Default Tax Rate %" value={form.defaultTaxRate} onChange={(e) => setForm({ ...form, defaultTaxRate: Number(e.target.value) })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <input placeholder="GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Bill Footer Note</label>
              <textarea rows={2} value={form.billFooterNote} onChange={(e) => setForm({ ...form, billFooterNote: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Receipt Footer Note</label>
              <textarea rows={2} value={form.receiptFooterNote} onChange={(e) => setForm({ ...form, receiptFooterNote: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
        </Card>

        {/* UPI Payment QR Code Settings (for Bill Amount-Locked QR) */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white">Bill UPI Payment QR Code</h2>
              <p className="text-xs text-slate-500">
                Automatically prints a QR code on every bill with the exact bill amount pre-filled — customers just enter their PIN.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Your UPI ID *</label>
                <input
                  value={form.upiId || ''}
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  placeholder="e.g. ayushenterprise@okaxis"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payee Name</label>
                <input
                  value={form.upiPayeeName || ''}
                  onChange={(e) => setForm({ ...form, upiPayeeName: e.target.value })}
                  placeholder="Ayush Enterprise"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <p className="sm:col-span-2 text-[11px] text-slate-500">
                Works with Google Pay, PhonePe, Paytm, BHIM & all UPI apps. Generated 100% offline inside both Bill Preview and Bill PDFs!
              </p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 bg-slate-50/70">
              {sampleQr ? (
                <>
                  <img src={sampleQr} alt="Sample ₹2,000 UPI QR" className="w-24 h-24 rounded-lg bg-white p-1" />
                  <p className="text-[10px] font-bold text-emerald-700 mt-1.5">Sample ₹2,000 Bill QR</p>
                </>
              ) : (
                <p className="text-[11px] text-slate-400 text-center py-4">
                  Enter a valid UPI ID (with @) to preview QR
                </p>
              )}
            </div>
          </div>
        </Card>

        {/* Supabase Storage & Database Usage Meter (%) */}
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">Supabase Storage & Database Usage (%)</h2>
                <p className="text-xs text-slate-500">
                  {storageReport?.note || 'Measuring storage...'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={storageReport?.source === 'supabase_live' ? 'emerald' : 'amber'}>
                {storageReport?.source === 'supabase_live' ? 'Live Postgres Meter' : 'Estimated Usage'}
              </Badge>
              <button
                type="button"
                onClick={() => void measureStorageUsage(form).then(setStorageReport)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50"
              >
                Refresh
              </button>
            </div>
          </div>

          {storageReport && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Database Meter */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex justify-between items-baseline">
                  <span className="text-xs font-bold uppercase text-slate-500">Database Used</span>
                  <span className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {storageReport.dbPercent.toFixed(2)}%
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      storageReport.dbPercent >= 80
                        ? 'bg-rose-500'
                        : storageReport.dbPercent >= 50
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(storageReport.dbPercent > 0 ? 1.5 : 0, storageReport.dbPercent)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>{formatBytes(storageReport.dbUsedBytes)} used</span>
                  <span>
                    {formatBytes(Math.max(0, storageReport.dbQuotaBytes - storageReport.dbUsedBytes))} left (
                    {(100 - storageReport.dbPercent).toFixed(2)}%)
                  </span>
                </div>
              </div>

              {/* File Storage Meter */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex justify-between items-baseline">
                  <span className="text-xs font-bold uppercase text-slate-500">File Storage Used</span>
                  <span className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {storageReport.filePercent.toFixed(2)}%
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      storageReport.filePercent >= 80
                        ? 'bg-rose-500'
                        : storageReport.filePercent >= 50
                        ? 'bg-amber-500'
                        : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.max(storageReport.filePercent > 0 ? 1.5 : 0, storageReport.filePercent)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>{formatBytes(storageReport.fileUsedBytes)} used</span>
                  <span>
                    {formatBytes(Math.max(0, storageReport.fileQuotaBytes - storageReport.fileUsedBytes))} left (
                    {(100 - storageReport.filePercent).toFixed(2)}%)
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Plan Quota Settings */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">DB Quota (MB)</label>
              <input
                type="number"
                min="10"
                value={form.supabaseDbQuotaMb ?? 500}
                onChange={(e) => setForm({ ...form, supabaseDbQuotaMb: Number(e.target.value) || 500 })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Storage Quota (MB)</label>
              <input
                type="number"
                min="10"
                value={form.supabaseStorageQuotaMb ?? 1024}
                onChange={(e) => setForm({ ...form, supabaseStorageQuotaMb: Number(e.target.value) || 1024 })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
              />
            </div>
            {storageReport && (
              <div className="col-span-2 flex items-end text-xs text-slate-500 pb-1.5">
                Total records tracked: <strong className="ml-1 tabular-nums">{storageReport.totalRows}</strong>
                <span className="mx-2">•</span>
                Local data: <strong className="ml-1 tabular-nums">{formatBytes(storageReport.localBytes)}</strong>
              </div>
            )}
          </div>
        </Card>

        {/* Editable 2-Portal Access Permission Matrix */}
        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white">
                Editable 2-Portal Access Permission Matrix
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Toggle exactly what your Workshop Manager / Worker Portal can see or do. Changes apply immediately!
              </p>
            </div>
            <Badge variant="emerald">Live Permissions</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3 text-left">Capability</th>
                  <th className="px-5 py-3 text-center">Office / Admin Portal</th>
                  <th className="px-5 py-3 text-center">Workshop Worker Portal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(
                  [
                    ['recordWork', 'Record Work (Tap Builder / Photo Scan / Voice / Manual)'],
                    ['viewAllWork', 'View All Workshop Entries (off = own entries only)'],
                    ['viewCustomers', 'View Customer List & Add Quick Parties'],
                    ['manageInventory', 'View & Manage Inventory Status (High / Med / Low)'],
                    ['createChallans', 'Work Challans (create & print)'],
                    ['viewBilling', 'Weekly Billing & Bills'],
                    ['recordPayments', 'Payments & Receipts'],
                    ['viewLedger', 'Customer Ledger & Dues'],
                    ['viewReports', 'Reports, Charts & Exports'],
                    ['viewAudit', 'Audit & History'],
                  ] as Array<[keyof WorkerPermissions, string]>
                ).map(([key, label]) => {
                  const perms = {
                    ...DEFAULT_WORKER_PERMISSIONS,
                    ...(form.workerPermissions ?? {}),
                    manageInventory: Boolean(
                      form.workerPermissions?.manageInventory ?? form.workerCanManageInventory ?? false
                    ),
                  };
                  const enabled = Boolean(perms[key]);
                  return (
                    <tr key={key}>
                      <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-200">{label}</td>
                      <td className="px-5 py-3 text-center">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold" title="Always enabled for Admin">
                          ✓ Always
                        </span>
                      </td>
                      <td className="px-5 py-3 text-center">
                        <button
                          type="button"
                          onClick={async () => {
                            const updatedPerms: WorkerPermissions = { ...perms, [key]: !enabled };
                            const patch: Partial<BusinessSettings> = {
                              workerPermissions: updatedPerms,
                              ...(key === 'manageInventory' ? { workerCanManageInventory: !enabled } : {}),
                            };
                            setForm((prev) => ({ ...prev, ...patch }));
                            await updateBusinessSettings(patch, currentUser);
                            refreshData();
                            toast(
                              `Worker permission "${label.split(' (')[0]}" ${!enabled ? 'enabled' : 'disabled'}`,
                              'info'
                            );
                          }}
                          className={`inline-flex items-center justify-center min-w-[78px] rounded-full px-3 py-1 text-xs font-bold border transition-colors ${
                            enabled
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {enabled ? 'Allowed ✓' : 'Off'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Security & Passwords (Admin, Worker & Shared Settings/Recovery Password) */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white">Security & Passwords</h2>
              <p className="text-xs text-slate-500">
                The <strong>Settings Password</strong> and <strong>Admin Recovery Password</strong> are the exact same password (stored securely as a SHA-256 hash).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Admin Portal Password
              </label>
              <input
                type="password"
                value={newAdminPass}
                onChange={(e) => setNewAdminPass(e.target.value)}
                placeholder="New admin password"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={savingPass === 'admin'}
                onClick={() => void handleChangePassword('admin', newAdminPass)}
                className="w-full rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold py-2"
              >
                {savingPass === 'admin' ? 'Updating...' : 'Update Admin Password'}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Worker Portal Password
              </label>
              <input
                type="password"
                value={newWorkerPass}
                onChange={(e) => setNewWorkerPass(e.target.value)}
                placeholder="New worker password"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={savingPass === 'worker'}
                onClick={() => void handleChangePassword('worker', newWorkerPass)}
                className="w-full rounded-lg bg-amber-500 text-slate-950 text-xs font-bold py-2"
              >
                {savingPass === 'worker' ? 'Updating...' : 'Update Worker Password'}
              </button>
            </div>

            <div className="rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/40 p-3.5 space-y-2">
              <label className="block text-xs font-bold text-slate-800 dark:text-amber-200">
                Settings & Recovery Password
              </label>
              <input
                type="password"
                value={newRecoveryPass}
                onChange={(e) => setNewRecoveryPass(e.target.value)}
                placeholder="New shared password"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={savingPass === 'settings_recovery'}
                onClick={() => void handleChangePassword('settings_recovery', newRecoveryPass)}
                className="w-full rounded-lg bg-amber-500 text-slate-950 text-xs font-bold py-2"
              >
                {savingPass === 'settings_recovery' ? 'Updating...' : 'Update Settings / Recovery'}
              </button>
            </div>
          </div>
        </Card>

        {/* AI Diary Photo Scanner API Key (Moved here from Work Entry Hub!) */}
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">AI Diary Scanner (Gemini Vision API Key)</h2>
                <p className="text-xs text-slate-500">
                  Stored <strong>only in this browser</strong> (never pushed to GitHub or Supabase). Get a free key from{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-600 dark:text-sky-400 underline font-semibold"
                  >
                    Google AI Studio
                  </a>
                  .
                </p>
              </div>
            </div>
            <Badge variant={getGeminiApiKey() ? 'emerald' : 'amber'}>
              {getGeminiApiKey() ? 'Configured' : 'Not Set'}
            </Badge>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type={showGeminiKey ? 'text' : 'password'}
                value={geminiDraft}
                onChange={(e) => setGeminiDraft(e.target.value)}
                placeholder="Paste Gemini API key (AIza...)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 pr-10 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() => setShowGeminiKey((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showGeminiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSaveGeminiKey}
              className="rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold px-5 py-2.5 shrink-0"
            >
              Save API Key
            </button>
          </div>
        </Card>

        <div className="flex justify-end">
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-6 py-2.5">
            <Save className="w-4 h-4" /> Save Settings
          </button>
        </div>
      </form>

      {/* Historical Migration / Data Reset */}
      <Card className="p-5 space-y-3 border-slate-300">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-slate-600" />
          <h2 className="font-bold text-slate-900 text-sm">Local Database & Diary Migration Tools</h2>
        </div>
        <p className="text-xs text-slate-500">
          When you are ready to replace the sample data (Rahul Traders, Sharma Enterprise, etc.) with your real physical diary balances, clear local demo data and enter customers with their opening balances.
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void handleReset(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold">
            <RefreshCw className="w-3.5 h-3.5" /> Restore Sample Demo Data
          </button>
          <button onClick={() => void handleReset(false)} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3.5 py-2 text-xs font-semibold">
            <Trash2 className="w-3.5 h-3.5" /> Clear Demo Data (Start Fresh Migration)
          </button>
        </div>
      </Card>
    </div>
  );
}
