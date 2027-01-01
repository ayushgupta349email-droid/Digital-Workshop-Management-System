import React, { useEffect, useState } from 'react';
import { PackageCheck, Plus, Search, Shield, Trash2 } from 'lucide-react';
import { db } from '../db/database';
import {
  deleteInventoryItem,
  saveInventoryItem,
  updateBusinessSettings,
  updateInventoryStatus,
} from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatDateTime } from '../lib/utils';
import { Badge, Card, EmptyState, Modal, PageHeader } from '../components/ui/Primitives';
import type { InventoryItem, InventoryStatus } from '../types';

const STATUS_META: Record<
  InventoryStatus,
  { label: string; badge: 'emerald' | 'amber' | 'rose'; activeBtn: string }
> = {
  high: {
    label: 'High',
    badge: 'emerald',
    activeBtn: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
  },
  medium: {
    label: 'Medium',
    badge: 'amber',
    activeBtn: 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs',
  },
  low: {
    label: 'Low',
    badge: 'rose',
    activeBtn: 'bg-rose-600 text-white border-rose-600 shadow-xs',
  },
};

export function InventoryPage() {
  const { settings, currentUser, isAdmin, dataVersion, refreshData, toast } = useApp();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InventoryStatus>('all');
  const [openAdd, setOpenAdd] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: '',
    location: '',
    status: 'medium' as InventoryStatus,
    notes: '',
  });

  useEffect(() => {
    db.inventoryItems
      .toArray()
      .then((list) => setItems(list.sort((a, b) => a.name.localeCompare(b.name))));
  }, [dataVersion]);

  const counts = {
    all: items.length,
    high: items.filter((i) => i.status === 'high').length,
    medium: items.filter((i) => i.status === 'medium').length,
    low: items.filter((i) => i.status === 'low').length,
  };

  const filtered = items.filter((i) => {
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      i.name.toLowerCase().includes(q) ||
      (i.category ?? '').toLowerCase().includes(q) ||
      (i.location ?? '').toLowerCase().includes(q)
    );
  });

  const openNewModal = () => {
    setEditing(null);
    setForm({ name: '', category: '', location: '', status: 'medium', notes: '' });
    setOpenAdd(true);
  };

  const openEditModal = (it: InventoryItem) => {
    setEditing(it);
    setForm({
      name: it.name,
      category: it.category ?? '',
      location: it.location ?? '',
      status: it.status,
      notes: it.notes ?? '',
    });
    setOpenAdd(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    await saveInventoryItem(
      {
        id: editing?.id,
        name: form.name,
        category: form.category,
        location: form.location,
        status: form.status,
        notes: form.notes,
      },
      currentUser
    );
    toast(editing ? 'Inventory item updated' : 'Inventory item added', 'success');
    setOpenAdd(false);
    refreshData();
  };

  const handleQuickStatus = async (item: InventoryItem, status: InventoryStatus) => {
    if (item.status === status) return;
    await updateInventoryStatus(item.id, status, currentUser);
    toast(`${item.name} → ${STATUS_META[status].label}`, 'info');
    refreshData();
  };

  const handleDelete = async (item: InventoryItem) => {
    if (!window.confirm(`Remove "${item.name}" from inventory list?`)) return;
    await deleteInventoryItem(item.id);
    toast('Removed from inventory', 'info');
    refreshData();
  };

  const toggleWorkerPermission = async () => {
    const next = !(settings.workerPermissions?.manageInventory ?? settings.workerCanManageInventory);
    await updateBusinessSettings(
      {
        workerCanManageInventory: next,
        workerPermissions: {
          ...(settings.workerPermissions ?? {
            recordWork: true,
            viewAllWork: false,
            viewCustomers: true,
            manageInventory: false,
            createChallans: false,
            viewBilling: false,
            recordPayments: false,
            viewLedger: false,
            viewReports: false,
            viewAudit: false,
          }),
          manageInventory: next,
        },
      },
      currentUser
    );
    toast(
      next
        ? 'Workers can now view & manage Inventory status!'
        : 'Inventory restricted to Admin Portal only.',
      'info'
    );
    refreshData();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Availability"
        subtitle="Standalone stock check (High / Medium / Low) — completely separate from sales, bills & work entries."
        actions={
          <button
            onClick={openNewModal}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-semibold text-sm px-4 py-2.5"
          >
            <Plus className="w-4 h-4" /> Add Stock Item
          </button>
        }
      />

      {/* Admin Toggle for Worker Access */}
      {isAdmin && (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/20">
          <div className="flex items-start gap-2.5">
            <Shield className="w-4 h-4 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Worker Portal Inventory Access</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Allow your workshop manager / workers to see and update High / Medium / Low stock statuses.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void toggleWorkerPermission()}
            className={`rounded-xl px-4 py-2 text-xs font-bold border transition-colors shrink-0 ${
              settings.workerCanManageInventory
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
            }`}
          >
            {settings.workerCanManageInventory ? 'Allowed for Workers ✓' : 'Admin Only (Click to Allow)'}
          </button>
        </Card>
      )}

      {/* Status Filter Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { key: 'all', label: 'All Items', count: counts.all, color: 'text-slate-900 dark:text-white' },
          { key: 'high', label: 'High Stock', count: counts.high, color: 'text-emerald-700 dark:text-emerald-400' },
          { key: 'medium', label: 'Medium Stock', count: counts.medium, color: 'text-amber-700 dark:text-amber-400' },
          { key: 'low', label: 'Low Stock', count: counts.low, color: 'text-rose-700 dark:text-rose-400' },
        ].map((card) => {
          const active = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key as typeof statusFilter)}
              className={`text-left rounded-2xl p-4 border transition-all ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500/20 dark:border-amber-500 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
              }`}
            >
              <p className={`text-[11px] font-semibold uppercase ${active ? 'text-slate-300 dark:text-amber-300' : 'text-slate-400'}`}>
                {card.label}
              </p>
              <p className={`text-2xl font-extrabold tabular-nums mt-1 ${active ? 'text-white' : card.color}`}>
                {card.count}
              </p>
            </button>
          );
        })}
      </div>

      {/* Search */}
      <Card className="p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item name, category or rack/location..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </Card>

      {/* Items List */}
      {filtered.length ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((item) => (
            <Card key={item.id} className="p-4 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="text-left font-bold text-slate-900 dark:text-white hover:underline"
                  >
                    {item.name}
                  </button>
                  <Badge variant={STATUS_META[item.status].badge}>{STATUS_META[item.status].label}</Badge>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                  {item.category && <span>{item.category}</span>}
                  {item.location && <span>• Rack: {item.location}</span>}
                </div>
                {item.notes && <p className="text-xs text-slate-500 dark:text-slate-400">{item.notes}</p>}
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {/* One-tap status toggle buttons */}
                <div className="grid grid-cols-3 gap-1.5">
                  {(['high', 'medium', 'low'] as InventoryStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void handleQuickStatus(item, st)}
                      className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        item.status === st
                          ? STATUS_META[st].activeBtn
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {STATUS_META[st].label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>
                    Updated by {item.updatedByName.split(' ')[0]} • {formatDateTime(item.updatedAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    className="p-1 text-slate-400 hover:text-rose-600"
                    title="Delete item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={PackageCheck}
            title="No inventory items yet"
            description="Track hose rolls, ferrules, fittings, bolts, oil or any workshop stock with simple High / Medium / Low availability."
            action={
              <button
                onClick={openNewModal}
                className="rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold px-4 py-2"
              >
                + Add First Stock Item
              </button>
            }
          />
        </Card>
      )}

      <Modal
        open={openAdd}
        onClose={() => setOpenAdd(false)}
        title={editing ? 'Edit Stock Item' : 'Add Inventory Stock Item'}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Item Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder='e.g. 1/2" R2 Hose Roll or 5/16" BSP Nut'
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Category (optional)</label>
              <input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Hose / Fitting / Oil"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Rack / Location</label>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Shelf B2"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Availability Status</label>
            <div className="grid grid-cols-3 gap-2">
              {(['high', 'medium', 'low'] as InventoryStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setForm({ ...form, status: st })}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    form.status === st
                      ? STATUS_META[st].activeBtn
                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {STATUS_META[st].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Notes</label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Supplier reminder or min reorder note..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpenAdd(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-sm font-semibold">
              Save
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
