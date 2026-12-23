import React, { useEffect, useState } from 'react';
import { Cloud, Database, LogIn, LogOut, RefreshCw, Save, Trash2 } from 'lucide-react';
import { checkSupabaseSchemaStatus, updateBusinessSettings } from '../db/operations';
import { clearAllDataAndReset } from '../db/seed';
import { getSupabaseClient, getSupabaseInfo } from '../lib/supabase';
import { useApp } from '../context/AppContext';
import { Badge, Card, PageHeader } from '../components/ui/Primitives';
import type { BusinessSettings } from '../types';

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

  useEffect(() => {
    setForm(settings);
  }, [settings]);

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
