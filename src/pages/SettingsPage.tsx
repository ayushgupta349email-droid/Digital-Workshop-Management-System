import React, { useEffect, useState } from 'react';
import { Cloud, Database, HardDrive, LogIn, LogOut, QrCode, RefreshCw, Save, Trash2 } from 'lucide-react';
import { checkSupabaseSchemaStatus, measureStorageUsage, updateBusinessSettings, type StorageUsageReport } from '../db/operations';
import { clearAllDataAndReset } from '../db/seed';
import { getSupabaseClient, getSupabaseInfo } from '../lib/supabase';
import { generateUpiQrDataUrl, hasUpiConfigured } from '../lib/upi';
import { useApp } from '../context/AppContext';
import { Badge, Card, PageHeader } from '../components/ui/Primitives';
import type { BusinessSettings } from '../types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function SettingsPage() {
  const { settings, currentUser, refreshData, toast, pendingSyncCount, triggerSync } = useApp();
  const [form, setForm] = useState<BusinessSettings>(settings);
  const supa = getSupabaseInfo();
  const [schemaMsg, setSchemaMsg] = useState<string>('');
  const [schemaReady, setSchemaReady] = useState<boolean>(false);
  const [checkingSchema, setCheckingSchema] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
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
    const res = await checkSupabaseSchemaStatus();
    setSchemaReady(res.schemaReady);
    setSchemaMsg(res.message);
    setCheckingSchema(false);
  };

  const handleAuth = async (mode: 'signin' | 'signup') => {
    const client = getSupabaseClient();
    if (!client || !authEmail.trim() || !authPassword) return;
    setAuthBusy(true);
    try {
      if (mode === 'signup') {
        const { error } = await client.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
          options: { data: { full_name: authName.trim() || authEmail.split('@')[0] } },
        });
        if (error) throw error;
        toast('Account created! Check your email if confirmation is enabled, or sign in now.', 'success');
      } else {
        const { data, error } = await client.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) throw error;
        setSignedInEmail(data.user?.email ?? authEmail.trim());
        toast('Signed in to Supabase!', 'success');
        void triggerSync();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Authentication failed', 'error');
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Settings"
        subtitle="Configure business branding, bill/challan/receipt numbering, optional tax, and Supabase cloud sync."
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

        {supa.configured && schemaReady && (
          <div className="pt-3 border-t border-sky-200/80">
            {signedInEmail ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-700">
                  Cloud sync active as <strong>{signedInEmail}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">
                  Supabase Auth Login (the first account signed up becomes <strong>Owner</strong> automatically):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    placeholder="Full Name (for Sign Up)"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="email"
                    placeholder="Email address"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="password"
                    placeholder="Password (min 6 chars)"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleAuth('signin')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold px-4 py-2"
                  >
                    <LogIn className="w-3.5 h-3.5" /> Sign In
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleAuth('signup')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold px-4 py-2"
                  >
                    Create First Owner Account
                  </button>
                </div>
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
