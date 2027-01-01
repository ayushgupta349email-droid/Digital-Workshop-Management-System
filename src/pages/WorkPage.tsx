import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, Edit3, FileSpreadsheet, Mic, Search } from 'lucide-react';
import { db } from '../db/database';
import { cancelWorkEntry, updateWorkEntry } from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate } from '../lib/utils';
import { Card, Modal, PageHeader, WorkStatusBadge } from '../components/ui/Primitives';
import type { Customer, WorkBillingStatus, WorkEntry } from '../types';

export function WorkPage() {
  const { currentUser, canAccessFinance, hasPermission, dataVersion, refreshData, toast } = useApp();
  const navigate = useNavigate();

  const [entries, setEntries] = useState<WorkEntry[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkBillingStatus>('all');
  const [customerFilter, setCustomerFilter] = useState('all');

  const [editing, setEditing] = useState<WorkEntry | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [cancelling, setCancelling] = useState<WorkEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    (async () => {
      const [w, c] = await Promise.all([db.workEntries.toArray(), db.customers.toArray()]);
      const visible = hasPermission('viewAllWork') || canAccessFinance ? w : w.filter((x) => x.workerId === currentUser.id);
      setEntries(visible.sort((a, b) => b.workDate.localeCompare(a.workDate) || b.createdAt.localeCompare(a.createdAt)));
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
    })();
  }, [dataVersion, canAccessFinance, currentUser.id]);

  const filtered = entries.filter((w) => {
    if (statusFilter !== 'all' && w.billingStatus !== statusFilter) return false;
    if (customerFilter !== 'all' && w.customerId !== customerFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      w.itemName.toLowerCase().includes(q) ||
      w.customerName.toLowerCase().includes(q) ||
      w.workCode.toLowerCase().includes(q) ||
      w.workerName.toLowerCase().includes(q)
    );
  });

  const unbilledCount = entries.filter((w) => w.billingStatus === 'unbilled').length;
  const unpricedCount = entries.filter((w) => w.billingStatus === 'unbilled' && w.rate === undefined).length;

  const openEdit = (w: WorkEntry) => {
    setEditing(w);
    setEditQty(String(w.quantity));
    setEditRate(w.rate !== undefined ? String(w.rate) : '');
    setEditDesc(w.description || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await updateWorkEntry(
        editing.id,
        {
          quantity: Number(editQty),
          rate: editRate === '' ? undefined : Number(editRate),
          description: editDesc,
        },
        currentUser,
        'Rate/details updated from Work Register'
      );
      toast(`Updated ${editing.workCode}`, 'success');
      setEditing(null);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelling || !cancelReason.trim()) {
      toast('Please enter a cancellation reason', 'error');
      return;
    }
    try {
      await cancelWorkEntry(cancelling.id, cancelReason, currentUser);
      toast(`Cancelled ${cancelling.workCode}`, 'info');
      setCancelling(null);
      setCancelReason('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work & Job Register"
        subtitle={`${unbilledCount} unbilled entries${unpricedCount ? ` • ${unpricedCount} waiting for rate` : ''}`}
        actions={
          <>
            <button
              onClick={() => navigate('/voice')}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-sm px-4 py-2"
            >
              <Mic className="w-4 h-4" /> Add Work
            </button>
            {canAccessFinance && (
              <button
                onClick={() => navigate('/billing')}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-4 py-2"
              >
                <FileSpreadsheet className="w-4 h-4" /> Go to Billing
              </button>
            )}
          </>
        }
      />

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search work code, item, customer, worker..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={customerFilter}
          onChange={(e) => setCustomerFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="unbilled">Unbilled</option>
          <option value="selected">In Draft Bill</option>
          <option value="billed">Billed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Work ID</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Customer</th>
                <th className="px-4 py-3 text-left">Item / Service</th>
                <th className="px-4 py-3 text-right">Qty</th>
                {canAccessFinance && <th className="px-4 py-3 text-right">Rate</th>}
                {canAccessFinance && <th className="px-4 py-3 text-right">Amount</th>}
                <th className="px-4 py-3 text-left">Worker</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{w.workCode}</td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(w.workDate)}</td>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{w.customerName}</td>
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-slate-800">{w.itemName}</p>
                    {w.description && <p className="text-[11px] text-slate-400">{w.description}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {w.quantity} {w.unit}
                  </td>
                  {canAccessFinance && (
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                      {w.rate !== undefined ? formatCurrency(w.rate) : <span className="text-amber-600 text-xs font-semibold">Set rate</span>}
                    </td>
                  )}
                  {canAccessFinance && (
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                      {w.amount !== undefined ? formatCurrency(w.amount) : '—'}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-xs text-slate-500">{w.workerName.split(' ')[0]}</td>
                  <td className="px-4 py-2.5">
                    <WorkStatusBadge status={w.billingStatus} />
                    {w.billNumber && <p className="text-[10px] font-mono text-slate-400 mt-0.5">{w.billNumber}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {w.billingStatus === 'unbilled' && (
                      <div className="inline-flex gap-1">
                        <button
                          onClick={() => openEdit(w)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          title="Edit / assign rate"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setCancelling(w)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Cancel entry"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-400">
                    No matching work entries.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={`Edit ${editing?.workCode ?? ''}`} size="md">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity</label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={editQty}
                onChange={(e) => setEditQty(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Rate per {editing?.unit}</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={editRate}
                onChange={(e) => setEditRate(e.target.value)}
                placeholder="Assign rate"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Description</label>
            <input
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Close
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(cancelling)} onClose={() => setCancelling(null)} title={`Cancel ${cancelling?.workCode ?? ''}`} size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Entries are never deleted for audit safety. Enter a reason to cancel this work entry.
          </p>
          <textarea
            rows={2}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason (e.g. duplicate recording, customer cancelled job)..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setCancelling(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Keep Entry
            </button>
            <button onClick={() => void handleConfirmCancel()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold">
              Confirm Cancel
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
