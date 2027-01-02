import React, { useState } from 'react';
import { Building2, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun, Wrench } from 'lucide-react';
import { useApp, type PortalType } from '../context/AppContext';
import { DEFAULT_ADMIN_PASSWORD, DEFAULT_WORKER_PASSWORD } from '../lib/security';
import { InstallAppButton } from './InstallAppButton';

export function PortalGate() {
  const { settings, users, theme, toggleTheme, unlockPortal, resetAdminWithRecovery } = useApp();
  const activeWorkers = users.filter((u) => u.role === 'worker' && u.isActive);

  const [selectedPortal, setSelectedPortal] = useState<PortalType>('worker');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>(activeWorkers[0]?.id ?? '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin password recovery using the shared Settings & Recovery password
  const [recoverMode, setRecoverMode] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const res = await unlockPortal(selectedPortal, password, selectedWorkerId);
    setSubmitting(false);
    if (!res.ok) setError(res.error || 'Access denied');
  };

  const handleRecoverAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const res = await resetAdminWithRecovery(recoveryInput, newAdminPass);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Recovery failed');
      return;
    }
    setRecoverMode(false);
    setRecoveryInput('');
    setPassword(newAdminPass);
    setNewAdminPass('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top install + theme toggle */}
      <div className="flex items-center justify-end gap-2 p-4">
        <InstallAppButton variant="portal" />
        <button
          type="button"
          onClick={toggleTheme}
          className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-xl space-y-6">
          {/* Brand Header */}
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 font-black text-xl flex items-center justify-center mx-auto shadow-lg shadow-amber-500/20">
              {settings.businessName.slice(0, 2).toUpperCase()}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{settings.businessName}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Digital Workshop Management System — Select Your Portal
            </p>
          </div>

          {/* 2 Portal Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => {
                setSelectedPortal('admin');
                setError('');
                setPassword('');
              }}
              className={`text-left rounded-2xl p-5 border-2 transition-all ${
                selectedPortal === 'admin'
                  ? 'border-amber-500 bg-white dark:bg-slate-900 shadow-md ring-2 ring-amber-500/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 flex items-center justify-center mb-3">
                <Building2 className="w-5 h-5" />
              </div>
              <p className="font-bold text-base">Office / Admin Portal</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Full access: work, weekly billing, challans, payments, ledger, reports & worker passwords.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedPortal('worker');
                setError('');
                setPassword('');
              }}
              className={`text-left rounded-2xl p-5 border-2 transition-all ${
                selectedPortal === 'worker'
                  ? 'border-amber-500 bg-white dark:bg-slate-900 shadow-md ring-2 ring-amber-500/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-3">
                <Wrench className="w-5 h-5" />
              </div>
              <p className="font-bold text-base">Workshop Worker Portal</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Record daily jobs by voice or manual entry & view your own recorded work entries.
              </p>
            </button>
          </div>

          {/* Unlock Form */}
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-bold">
              {selectedPortal === 'admin' ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-amber-500" />
                  Unlock Office / Admin Portal
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-amber-500" />
                  Unlock Workshop Manager / Worker Portal
                </>
              )}
            </div>

            {selectedPortal === 'worker' && activeWorkers.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Who is recording work?
                </label>
                <select
                  value={selectedWorkerId}
                  onChange={(e) => setSelectedWorkerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5 text-sm"
                >
                  {activeWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {selectedPortal === 'admin' ? 'Admin Password' : 'Worker Portal Password (set by Admin)'}
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm py-3 transition-colors"
            >
              {submitting ? 'Unlocking...' : `Enter ${selectedPortal === 'admin' ? 'Admin' : 'Worker'} Portal`}
            </button>

            <p className="text-[11px] text-center text-slate-400 dark:text-slate-500">
              First-time defaults — Admin: <code className="font-mono">{DEFAULT_ADMIN_PASSWORD}</code> • Worker:{' '}
              <code className="font-mono">{DEFAULT_WORKER_PASSWORD}</code>
            </p>

            {selectedPortal === 'admin' && !recoverMode && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setRecoverMode(true);
                    setError('');
                  }}
                  className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Forgot Admin Password? Reset with Recovery Password
                </button>
              </div>
            )}
          </form>

          {selectedPortal === 'admin' && recoverMode && (
            <form
              onSubmit={handleRecoverAdmin}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 p-5 shadow-sm space-y-3"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">Reset Admin Password</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your shared Settings / Recovery Password to set a new Admin password.
              </p>
              <input
                type="password"
                required
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="Recovery / Settings password"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={4}
                value={newAdminPass}
                onChange={(e) => setNewAdminPass(e.target.value)}
                placeholder="New Admin password (min 4 chars)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRecoverMode(false);
                    setError('');
                  }}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 px-4 py-2 text-xs font-bold"
                >
                  Reset Admin Password
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
