import React, { useEffect, useState } from 'react';
import { Edit3, Plus, Search, Wrench } from 'lucide-react';
import { db } from '../db/database';
import { saveItem } from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/utils';
import { Badge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { WorkshopItem } from '../types';

export function ItemsPage() {
  const { currentUser, isAdminOrOwner, canAccessFinance, dataVersion, refreshData, toast } = useApp();
  const [items, setItems] = useState<WorkshopItem[]>([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    id: undefined as string | undefined,
    name: '',
    category: 'Hydraulic',
    defaultUnit: 'pcs',
    defaultRate: '',
    aliases: '',
    isActive: true,
    notes: '',
  });

  useEffect(() => {
    db.items.toArray().then((list) => setItems(list.sort((a, b) => a.name.localeCompare(b.name))));
  }, [dataVersion]);

  const filtered = items.filter((it) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      it.name.toLowerCase().includes(q) ||
      it.category.toLowerCase().includes(q) ||
      it.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const openNew = () => {
    setForm({ id: undefined, name: '', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: '', aliases: '', isActive: true, notes: '' });
    setOpen(true);
  };

  const openEdit = (it: WorkshopItem) => {
    setForm({
      id: it.id,
      name: it.name,
      category: it.category,
      defaultUnit: it.defaultUnit,
      defaultRate: it.defaultRate !== undefined ? String(it.defaultRate) : '',
      aliases: it.aliases.join(', '),
      isActive: it.isActive,
      notes: it.notes || '',
    });
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    await saveItem(
      {
        id: form.id,
        name: form.name,
        category: form.category,
        defaultUnit: form.defaultUnit,
        defaultRate: form.defaultRate === '' ? undefined : Number(form.defaultRate),
        aliases: form.aliases
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: form.isActive,
        notes: form.notes,
      },
      currentUser
    );
    toast(form.id ? 'Item updated' : 'Item added to directory', 'success');
    setOpen(false);
    refreshData();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Item & Service Directory"
        subtitle="Hydraulic pipes, hoses, fittings, crimping, repairs & voice recognition aliases."
        actions={
          <button
            onClick={openNew}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-4 py-2.5"
          >
            <Plus className="w-4 h-4" /> Add Item / Service
          </button>
        }
      />

      <Card className="p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items, categories, spoken aliases..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((it) => (
          <Card key={it.id} className="p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-600 shrink-0" />
                <p className="font-bold text-slate-900 truncate">{it.name}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <Badge variant="slate">{it.category}</Badge>
                <Badge variant="sky">{it.defaultUnit}</Badge>
                {canAccessFinance && it.defaultRate !== undefined && (
                  <Badge variant="emerald">{formatCurrency(it.defaultRate)}</Badge>
                )}
                {!it.isActive && <Badge variant="rose">Inactive</Badge>}
              </div>
              {it.aliases.length > 0 && (
                <p className="text-[11px] text-slate-400 mt-2">Voice aliases: {it.aliases.join(', ')}</p>
              )}
            </div>
            {isAdminOrOwner && (
              <button
                onClick={() => openEdit(it)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
              >
                <Edit3 className="w-4 h-4" />
              </button>
            )}
          </Card>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? 'Edit Item' : 'Add Item / Service'} size="md">
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Item / Service Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Hydraulic">Hydraulic</option>
                <option value="Repair">Repair</option>
                <option value="Service">Service</option>
                <option value="Spares">Spares</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Default Unit</label>
              <select
                value={form.defaultUnit}
                onChange={(e) => setForm({ ...form, defaultUnit: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="pcs">pcs</option>
                <option value="job">job</option>
                <option value="set">set</option>
                <option value="mtr">mtr</option>
                <option value="ft">ft</option>
                <option value="kg">kg</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Default Rate (₹, optional)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.defaultRate}
              onChange={(e) => setForm({ ...form, defaultRate: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Voice Aliases (comma separated)</label>
            <input
              value={form.aliases}
              onChange={(e) => setForm({ ...form, aliases: e.target.value })}
              placeholder="pipe, hose pipe, nali"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Active in directory
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              Save Item
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
