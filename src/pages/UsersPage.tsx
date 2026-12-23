import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Plus, ShieldCheck, Smartphone } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { formatDateTime, nowISO, uid } from '../lib/utils';
import { Badge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { DeviceRecord, UserProfile, UserRole } from '../types';

export function UsersPage() {
  const { settings, dataVersion, refreshData, toast, updatePortalPassword } = useApp();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', role: 'worker' as UserRole });

  const [devOpen, setDevOpen] = useState(false);
  const [devForm, setDevForm] = useState({ userId: '', deviceName: '', platform: 'Android PWA' });

  // Portal Password Controls (Editable anytime by Admin)
  const [workerPass, setWorkerPass] = useState('');
  const [showWorkerPass, setShowWorkerPass] = useState(false);
  const [adminPass, setAdminPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [savingPass, setSavingPass] = useState<'worker' | 'admin' | null>(null);

  useEffect(() => {
    Promise.all([db.users.toArray(), db.devices.toArray()]).then(([u, d]) => {
      setUsers(u);
      setDevices(d);
    });
  }, [dataVersion]);

  const handleSavePortalPassword = async (target: 'worker' | 'admin') => {
    const val = target === 'worker' ? workerPass : adminPass;
    if (val.trim().length < 4) {
      toast('Password must be at least 4 characters', 'error');
      return;
    }
    setSavingPass(target);
    try {
      await updatePortalPassword(target, val);
      if (target === 'worker') setWorkerPass('');
      else setAdminPass('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update password', 'error');
    } finally {
      setSavingPass(null);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) return;
    await db.users.put({
      id: uid(),
      fullName: form.fullName.trim(),
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      role: form.role,
      isActive: true,
      deviceLimit: 2,
      createdAt: nowISO(),
    });
    toast(`${form.role === 'admin' ? 'Admin' : 'Worker'} added`, 'success');
    setForm({ fullName: '', phone: '', email: '', role: 'worker' });
    setOpenAdd(false);
    refreshData();
  };

  const toggleUserActive = async (u: UserProfile) => {
    await db.users.put({ ...u, isActive: !u.isActive });
    toast(`${u.fullName} ${u.isActive ? 'deactivated' : 'activated'}`, 'info');
    refreshData();
  };

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devForm.userId || !devForm.deviceName.trim()) return;
    await db.devices.put({
      id: uid(),
      userId: devForm.userId,
      deviceName: devForm.deviceName.trim(),
      deviceCode: `DEV-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      platform: devForm.platform,
      isActive: true,
      lastSeenAt: nowISO(),
      createdAt: nowISO(),
    });
    toast('Device registered', 'success');
    setDevOpen(false);
    setDevForm({ userId: '', deviceName: '', platform: 'Android PWA' });
    refreshData();
  };

  const MATRIX = [
    ['Record Work (Voice / Guided / Manual)', true, true],
    ['View Own Recorded Work Entries', true, true],
    ['View Active Customer Names', true, true],
    ['Full Customer Profiles & Opening Balances', true, false],
    ['Work Challans & Weekly Billing', true, false],
    ['Payments, Receipts & Reversals', true, false],
    ['Customer Ledger, Dues & Ageing', true, false],
    ['Reports & Excel / CSV / PDF Exports', true, false],
    ['Manage Workers, Devices & Portal Passwords', true, false],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workers & Portal Password"
        subtitle="Manage your 2 portals — Office / Admin and Workshop Manager / Worker — and edit portal passwords anytime."
        actions={
          <>
            <button
              onClick={() => setDevOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-sm font-semibold"
            >
              <Smartphone className="w-4 h-4" /> Register Device
            </button>
            <button
              onClick={() => setOpenAdd(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 px-4 py-2 text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> Add Worker / Admin
            </button>
          </>
        }
      />

      {/* Portal Passwords Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5 border-amber-300/70 dark:border-amber-700/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-400">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white text-sm">Workshop Worker Portal Password</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Set or change the password used by your workshop manager/workers.
                </p>
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                type={showWorkerPass ? 'text' : 'password'}
                value={workerPass}
                onChange={(e) => setWorkerPass(e.target.value)}
                placeholder="Enter new worker password (min 4 chars)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5 pr-9 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowWorkerPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showWorkerPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              disabled={savingPass === 'worker'}
              onClick={() => void handleSavePortalPassword('worker')}
              className="rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm px-4 py-2 shrink-0"
            >
              {savingPass === 'worker' ? 'Saving...' : 'Update'}
            </button>
          </div>
          {settings.workerPortalPasswordUpdatedAt && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Last updated: {formatDateTime(settings.workerPortalPasswordUpdatedAt)}
            </p>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white text-sm">Office / Admin Portal Password</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Change the password used to unlock the Admin portal.
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                type={showAdminPass ? 'text' : 'password'}
                value={adminPass}
                onChange={(e) => setAdminPass(e.target.value)}
                placeholder="Enter new admin password (min 4 chars)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2.5 pr-9 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowAdminPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              disabled={savingPass === 'admin'}
              onClick={() => void handleSavePortalPassword('admin')}
              className="rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-bold text-sm px-4 py-2 shrink-0"
            >
              {savingPass === 'admin' ? 'Saving...' : 'Update'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Stored safely as a SHA-256 hash — editable anytime.
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-slate-500" /> Staff & Workers ({users.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {users.map((u) => (
              <div key={u.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className={`font-semibold text-sm ${u.isActive ? 'text-slate-900 dark:text-white' : 'text-slate-400 line-through'}`}>
                    {u.fullName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{u.phone || u.email || 'No contact'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={u.role === 'admin' ? 'violet' : 'amber'}>
                    {u.role === 'admin' ? 'Office / Admin' : 'Worker'}
                  </Badge>
                  <button
                    onClick={() => void toggleUserActive(u)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white underline"
                  >
                    {u.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-slate-500" /> Registered Phones & Devices ({devices.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {devices.map((d) => {
              const owner = users.find((u) => u.id === d.userId);
              return (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">{d.deviceName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {owner?.fullName || 'Unknown'} • {d.platform} • Last seen {formatDateTime(d.lastSeenAt)}
                    </p>
                  </div>
                  <Badge variant={d.isActive ? 'emerald' : 'slate'}>{d.deviceCode}</Badge>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* 2-Portal Permission Matrix */}
      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white">
          2-Portal Access Permission Matrix
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 text-left">Capability</th>
                <th className="px-4 py-2.5 text-center">Office / Admin Portal</th>
                <th className="px-4 py-2.5 text-center">Workshop Worker Portal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {MATRIX.map((row) => (
                <tr key={String(row[0])}>
                  <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">{row[0]}</td>
                  <td className="px-4 py-2.5 text-center">
                    {row[1] ? <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓</span> : <span className="text-slate-300 dark:text-slate-600">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    {row[2] ? <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓</span> : <span className="text-slate-300 dark:text-slate-600">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="Add Worker / Admin" size="md">
        <form onSubmit={handleAddUser} className="space-y-4">
          <input
            required
            placeholder="Full Name *"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          />
          <input
            placeholder="Phone Number"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          />
          <input
            type="email"
            placeholder="Email (optional)"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          />
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          >
            <option value="worker">Workshop Manager / Worker</option>
            <option value="admin">Office / Admin</option>
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpenAdd(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-sm font-semibold">
              Add User
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={devOpen} onClose={() => setDevOpen(false)} title="Register Device" size="md">
        <form onSubmit={handleAddDevice} className="space-y-4">
          <select
            required
            value={devForm.userId}
            onChange={(e) => setDevForm({ ...devForm, userId: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          >
            <option value="">Assign to user...</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
          <input
            required
            placeholder="Device Name (e.g. Workshop Redmi Note 12)"
            value={devForm.deviceName}
            onChange={(e) => setDevForm({ ...devForm, deviceName: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          />
          <input
            placeholder="Platform (e.g. Android PWA)"
            value={devForm.platform}
            onChange={(e) => setDevForm({ ...devForm, platform: e.target.value })}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDevOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-sm font-semibold">
              Register
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
