import React, { useEffect, useState } from 'react';
import { Plus, ShieldCheck, Smartphone } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { formatDateTime, nowISO, uid } from '../lib/utils';
import { Badge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { DeviceRecord, UserProfile, UserRole } from '../types';

export function UsersPage() {
  const { isOwner, dataVersion, refreshData, toast } = useApp();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', role: 'worker' as UserRole });

  const [devOpen, setDevOpen] = useState(false);
  const [devForm, setDevForm] = useState({ userId: '', deviceName: '', platform: 'Android PWA' });

  useEffect(() => {
    Promise.all([db.users.toArray(), db.devices.toArray()]).then(([u, d]) => {
      setUsers(u);
      setDevices(d);
    });
  }, [dataVersion]);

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
    toast('User added', 'success');
    setForm({ fullName: '', phone: '', email: '', role: 'worker' });
    setOpenAdd(false);
    refreshData();
  };

  const toggleUserActive = async (u: UserProfile) => {
    if (u.role === 'owner') return;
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
    ['Record Work (Voice/Manual)', true, true, true, false],
    ['View Own Entries Only', false, false, true, false],
    ['View All Customers & Accounts', true, true, false, true],
    ['Create Challans & Weekly Bills', true, true, false, true],
    ['Record & Reverse Payments', true, true, false, true],
    ['Reports & Excel/CSV/PDF Exports', true, true, false, true],
    ['Manage Workers, Devices & Settings', true, true, false, false],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workers, Users & Devices"
        subtitle="Control access permissions so workers only see work recording, never financial dues."
        actions={
          <>
            <button onClick={() => setDevOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold">
              <Smartphone className="w-4 h-4" /> Register Device
            </button>
            <button onClick={() => setOpenAdd(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 py-2 text-sm font-semibold">
              <Plus className="w-4 h-4" /> Add Worker / User
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-slate-600" /> Staff & Workers ({users.length})
          </div>
          <div className="divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-slate-900">{u.fullName}</p>
                  <p className="text-xs text-slate-500">{u.phone || u.email || 'No contact'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={u.role === 'owner' ? 'violet' : u.role === 'worker' ? 'amber' : 'sky'}>
                    {u.role.replace('_', ' ')}
                  </Badge>
                  {isOwner && u.role !== 'owner' && (
                    <button
                      onClick={() => void toggleUserActive(u)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-900 underline"
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-900 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-slate-600" /> Registered Phones & Devices ({devices.length})
          </div>
          <div className="divide-y divide-slate-100">
            {devices.map((d) => {
              const owner = users.find((u) => u.id === d.userId);
              return (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-900">{d.deviceName}</p>
                    <p className="text-xs text-slate-500">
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

      {/* Role Permission Matrix */}
      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-900">
          Access Permission Matrix
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Capability</th>
                <th className="px-4 py-2.5 text-center">Owner</th>
                <th className="px-4 py-2.5 text-center">Office Admin</th>
                <th className="px-4 py-2.5 text-center">Worker</th>
                <th className="px-4 py-2.5 text-center">Accounts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MATRIX.map((row) => (
                <tr key={String(row[0])}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{row[0]}</td>
                  {[1, 2, 3, 4].map((i) => (
                    <td key={i} className="px-4 py-2.5 text-center">
                      {row[i] ? (
                        <span className="text-emerald-600 font-bold">✓</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="Add Worker / User" size="md">
        <form onSubmit={handleAddUser} className="space-y-4">
          <input required placeholder="Full Name *" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input placeholder="Phone Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="email" placeholder="Email (for Supabase login)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="worker">Worker (Record Work Only)</option>
            <option value="office_admin">Office Admin</option>
            <option value="accounts">Accounts User</option>
            <option value="owner">Owner / Super Admin</option>
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpenAdd(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">Add User</button>
          </div>
        </form>
      </Modal>

      <Modal open={devOpen} onClose={() => setDevOpen(false)} title="Register Device" size="md">
        <form onSubmit={handleAddDevice} className="space-y-4">
          <select required value={devForm.userId} onChange={(e) => setDevForm({ ...devForm, userId: e.target.value })} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">Assign to user...</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </select>
          <input required placeholder="Device Name (e.g. Ramesh Redmi Note 12)" value={devForm.deviceName} onChange={(e) => setDevForm({ ...devForm, deviceName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input placeholder="Platform (e.g. Android PWA)" value={devForm.platform} onChange={(e) => setDevForm({ ...devForm, platform: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDevOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">Register</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
