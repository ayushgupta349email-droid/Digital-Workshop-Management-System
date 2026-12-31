import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, RotateCcw, Trash2, UserPlus, Zap } from 'lucide-react';
import { createCustomer, createWorkEntries } from '../../db/operations';
import {
  buildHydraulicItemName,
  loadChipConfig,
  resetChipConfig,
  saveChipConfig,
  type TapBuilderChipConfig,
} from '../../lib/tapBuilder';
import { useApp } from '../../context/AppContext';
import { formatCurrency, formatDate } from '../../lib/utils';
import { Badge, Modal } from '../ui/Primitives';
import type { Customer, WorkEntry } from '../../types';

interface QueuedLine {
  id: string;
  customerId: string;
  customerName: string;
  itemName: string;
  quantity: number;
  unit: string;
  rate?: number;
  amount?: number;
}

const QUICK_QTYS = [1, 2, 3, 4, 5, 6, 10];
const LENGTH_UNITS = ['mm', 'ft', 'mtr', 'inch'];

export function TapBuilderPanel({
  customers,
  recentEntries,
  workDate,
  onSaved,
}: {
  customers: Customer[];
  recentEntries: WorkEntry[];
  workDate: string;
  onSaved: () => void;
}) {
  const { currentUser, refreshData, toast } = useApp();
  const [chips, setChips] = useState<TapBuilderChipConfig>(() => loadChipConfig());
  const [customerId, setCustomerId] = useState('');

  // Chip selections
  const [size, setSize] = useState('');
  const [itemType, setItemType] = useState('');
  const [length, setLength] = useState('');
  const [lengthUnit, setLengthUnit] = useState('mm');
  const [fitting, setFitting] = useState('');
  const [endSize, setEndSize] = useState('');
  const [showEndSize, setShowEndSize] = useState(false);

  // Quantity, Unit, Rate & Manual override
  const [qty, setQty] = useState<number>(1);
  const [unit, setUnit] = useState('pcs');
  const [rateRaw, setRateRaw] = useState('');
  const [manualOverride, setManualOverride] = useState('');
  const [isOverridden, setIsOverridden] = useState(false);

  // Multi-line Queue
  const [queue, setQueue] = useState<QueuedLine[]>([]);
  const [saving, setSaving] = useState(false);

  // Custom chip modal
  const [addChipTarget, setAddChipTarget] = useState<keyof TapBuilderChipConfig | null>(null);
  const [newChipText, setNewChipText] = useState('');

  // Quick-add customer modal
  const [quickCusOpen, setQuickCusOpen] = useState(false);
  const [newCusName, setNewCusName] = useState('');
  const [newCusPhone, setNewCusPhone] = useState('');

  const builtPreview = buildHydraulicItemName({
    size,
    itemType,
    length,
    lengthUnit,
    fitting,
    endSize: showEndSize ? endSize : size,
  });

  const activeItemName = isOverridden ? manualOverride : builtPreview;

  // Keep manual override box synced when user clicks chips
  useEffect(() => {
    if (!isOverridden) {
      setManualOverride(builtPreview);
    }
  }, [builtPreview, isOverridden]);

  const repeatCandidates = (
    customerId
      ? recentEntries.filter((w) => w.customerId === customerId)
      : recentEntries
  ).slice(0, 6);

  const clearBuilder = () => {
    setSize('');
    setItemType('');
    setLength('');
    setFitting('');
    setEndSize('');
    setShowEndSize(false);
    setQty(1);
    setRateRaw('');
    setManualOverride('');
    setIsOverridden(false);
  };

  const applyRepeat = (w: WorkEntry) => {
    setCustomerId(w.customerId);
    setIsOverridden(true);
    setManualOverride(w.itemName);
    setQty(w.quantity);
    setUnit(w.unit);
    setRateRaw(w.rate !== undefined ? String(w.rate) : '');
    toast(`Copied "${w.itemName}" — adjust length/qty & save!`, 'info');
  };

  const buildCurrentEntry = (): QueuedLine | null => {
    if (!customerId) {
      toast('Please select a Customer / Party first', 'error');
      return null;
    }
    const name = activeItemName.trim();
    if (!name) {
      toast('Tap chips or type an item description first', 'error');
      return null;
    }
    const cus = customers.find((c) => c.id === customerId);
    if (!cus) return null;
    const rate = rateRaw !== '' && Number(rateRaw) >= 0 ? Number(rateRaw) : undefined;
    return {
      id: Math.random().toString(36).slice(2, 10),
      customerId: cus.id,
      customerName: cus.name,
      itemName: name,
      quantity: qty > 0 ? qty : 1,
      unit,
      rate,
      amount: rate !== undefined ? Math.round(rate * (qty > 0 ? qty : 1) * 100) / 100 : undefined,
    };
  };

  const handleAddToQueue = () => {
    const entry = buildCurrentEntry();
    if (!entry) return;
    setQueue((prev) => [...prev, entry]);
    clearBuilder();
    toast('Added to list! Tap next job or Save All.', 'success');
  };

  const handleSaveAll = async () => {
    const toSave = [...queue];
    if (!toSave.length) {
      const single = buildCurrentEntry();
      if (!single) return;
      toSave.push(single);
    }

    setSaving(true);
    try {
      await createWorkEntries(
        toSave.map((item) => ({
          customerId: item.customerId,
          itemName: item.itemName,
          quantity: item.quantity,
          unit: item.unit,
          rate: item.rate,
          amount: item.amount,
          workDate,
          recordedVia: 'manual',
        })),
        currentUser
      );
      toast(`Saved ${toSave.length} job entry(s)!`, 'success');
      setQueue([]);
      clearBuilder();
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCustomChip = () => {
    if (!addChipTarget || !newChipText.trim()) return;
    const val = newChipText.trim();
    const updated: TapBuilderChipConfig = {
      ...chips,
      [addChipTarget]: chips[addChipTarget].includes(val)
        ? chips[addChipTarget]
        : [...chips[addChipTarget], val],
    };
    setChips(updated);
    saveChipConfig(updated);
    setNewChipText('');
    setAddChipTarget(null);
    toast(`Added "${val}" button!`, 'success');
  };

  const handleResetChips = () => {
    if (!window.confirm('Reset all Tap Builder buttons back to defaults?')) return;
    setChips(resetChipConfig());
    toast('Chips reset to defaults', 'info');
  };

  const handleQuickAddCustomer = async () => {
    if (!newCusName.trim()) return;
    const cus = await createCustomer(
      { name: newCusName.trim(), phone: newCusPhone.trim(), customerType: 'company' },
      currentUser
    );
    setCustomerId(cus.id);
    setNewCusName('');
    setNewCusPhone('');
    setQuickCusOpen(false);
    refreshData();
    toast(`Customer "${cus.name}" created!`, 'success');
  };

  const chipClass = (active: boolean) =>
    `px-3 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all active:scale-95 ${
      active
        ? 'bg-slate-900 text-amber-400 border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 shadow-xs'
        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-400'
    }`;

  return (
    <div className="space-y-5">
      {/* Customer Row */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Customer / Party *
            </label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-sm font-semibold"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customerCode})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setQuickCusOpen(true)}
            className="mt-5 inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <UserPlus className="w-4 h-4" /> New Party
          </button>
        </div>

        {/* Repeat Recent Jobs Strip */}
        {repeatCandidates.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              {customerId ? 'Repeat Recent for This Customer (1 Tap)' : 'Repeat Recent Workshop Jobs (1 Tap)'}
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {repeatCandidates.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => applyRepeat(w)}
                  className="shrink-0 text-left rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 px-3 py-1.5 transition-colors"
                >
                  <p className="text-xs font-bold text-slate-900 dark:text-amber-100 whitespace-nowrap">
                    {w.itemName}
                  </p>
                  <p className="text-[10px] text-amber-800 dark:text-amber-300">
                    {w.quantity} {w.unit} • {w.customerName.split(' ')[0]} • {formatDate(w.workDate, 'dd MMM')}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tap-Builder Chip Composer */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            <h2 className="font-bold text-slate-900 dark:text-white text-sm">
              Tap Chips to Build Exact Spec (Zero Typos, 100% Offline)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetChips}
              className="text-[11px] font-semibold text-slate-400 hover:text-slate-700 inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset chips
            </button>
            <button
              type="button"
              onClick={clearBuilder}
              className="text-[11px] font-bold text-rose-600 hover:underline"
            >
              Clear
            </button>
          </div>
        </div>

        {/* 1. Size */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">1. Size</span>
            <button
              type="button"
              onClick={() => setAddChipTarget('sizes')}
              className="text-[11px] font-semibold text-sky-600 hover:underline"
            >
              + Add size
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {chips.sizes.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setIsOverridden(false);
                  setSize((prev) => (prev === s ? '' : s));
                }}
                className={chipClass(size === s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Hose / Part Type */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">2. Hose / Part Type</span>
            <button
              type="button"
              onClick={() => setAddChipTarget('types')}
              className="text-[11px] font-semibold text-sky-600 hover:underline"
            >
              + Add type
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {chips.types.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setIsOverridden(false);
                  setItemType((prev) => (prev === t ? '' : t));
                }}
                className={chipClass(itemType === t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Length (Optional) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              3. Length (Optional)
            </span>
            <div className="flex gap-2">
              <input
                type="number"
                inputMode="decimal"
                value={length}
                onChange={(e) => {
                  setIsOverridden(false);
                  setLength(e.target.value);
                }}
                placeholder="e.g. 1200 or 1500"
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums"
              />
              <div className="flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden shrink-0">
                {LENGTH_UNITS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => {
                      setIsOverridden(false);
                      setLengthUnit(u);
                    }}
                    className={`px-2.5 py-2 text-xs font-bold transition-colors ${
                      lengthUnit === u
                        ? 'bg-slate-900 text-amber-400 dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 5. Rate (Optional) */}
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Rate per unit (₹, Optional)
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={rateRaw}
              onChange={(e) => setRateRaw(e.target.value)}
              placeholder="Leave blank to price later in Admin"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        {/* 4. End Fitting (Optional) */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                4. End Fitting (Optional)
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showEndSize}
                  onChange={(e) => {
                    setIsOverridden(false);
                    setShowEndSize(e.target.checked);
                  }}
                />
                Different 2nd end size
              </label>
            </div>
            <button
              type="button"
              onClick={() => setAddChipTarget('fittings')}
              className="text-[11px] font-semibold text-sky-600 hover:underline"
            >
              + Add fitting
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {chips.fittings.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setIsOverridden(false);
                  setFitting((prev) => (prev === f ? '' : f));
                }}
                className={chipClass(fitting === f)}
              >
                {f}
              </button>
            ))}
          </div>

          {showEndSize && (
            <div className="mt-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <p className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">2nd End Size</p>
              <div className="flex flex-wrap gap-1.5">
                {chips.sizes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setIsOverridden(false);
                      setEndSize((prev) => (prev === s ? '' : s));
                    }}
                    className={chipClass(endSize === s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 5. Qty & Unit */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              5. Quantity
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_QTYS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setQty(n)}
                  className={`w-9 h-9 rounded-xl text-sm font-bold border transition-all ${
                    qty === n
                      ? 'bg-slate-900 text-amber-400 border-slate-900 dark:bg-amber-500 dark:text-slate-950'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {n}
                </button>
              ))}
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={qty}
                onChange={(e) => setQty(Number(e.target.value) || 1)}
                className="w-20 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm text-center font-bold tabular-nums"
              />
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Unit
            </span>
            <div className="flex flex-wrap gap-1.5">
              {chips.units.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={chipClass(unit === u)}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Live Output Line (Editable Plain Text Override) */}
        <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold uppercase tracking-wider text-amber-400">
              Output Line (editable for one-off specs)
            </span>
            {isOverridden && (
              <button
                type="button"
                onClick={() => setIsOverridden(false)}
                className="text-sky-300 underline"
              >
                Sync back to chips
              </button>
            )}
          </div>
          <input
            value={activeItemName}
            onChange={(e) => {
              setIsOverridden(true);
              setManualOverride(e.target.value);
            }}
            placeholder='Tap chips above or type e.g. 5/16" LPG hose x 1500mm long x 5/16" BSP F/F'
            className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-300 font-mono">
              Qty: <strong>{qty}{unit}</strong>
              {rateRaw && Number(rateRaw) > 0 && ` • Total: ${formatCurrency(Number(rateRaw) * qty)}`}
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleAddToQueue}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-4 py-2"
              >
                <Plus className="w-4 h-4" /> Add Line to List
              </button>
              {queue.length === 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveAll()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold px-5 py-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Save Now
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Multi-line Queue */}
      {queue.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-emerald-500/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Ready to Save ({queue.length} line{queue.length > 1 ? 's' : ''})
              </h3>
              <Badge variant="emerald">Batch Queue</Badge>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-5 py-2"
            >
              <CheckCircle2 className="w-4 h-4" /> Save All ({queue.length})
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {queue.map((q) => (
              <div key={q.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-slate-900 dark:text-white break-words">
                    {q.itemName} - {q.quantity}
                    {q.unit} - {q.customerName}
                    {q.amount !== undefined ? ` - ${formatCurrency(q.amount)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQueue((p) => p.filter((x) => x.id !== q.id))}
                  className="p-1.5 text-slate-400 hover:text-rose-600 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom Chip Modal */}
      <Modal
        open={Boolean(addChipTarget)}
        onClose={() => setAddChipTarget(null)}
        title={`Add Custom ${addChipTarget ?? ''} Button`}
        size="md"
      >
        <div className="space-y-4">
          <input
            value={newChipText}
            onChange={(e) => setNewChipText(e.target.value)}
            placeholder={
              addChipTarget === 'sizes'
                ? 'e.g. 2-1/2"'
                : addChipTarget === 'types'
                ? 'e.g. Steam hose'
                : 'e.g. SAE Flange'
            }
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setAddChipTarget(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Cancel
            </button>
            <button
              onClick={handleSaveCustomChip}
              className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-sm font-bold"
            >
              Add Button
            </button>
          </div>
        </div>
      </Modal>

      {/* Quick Create Customer Modal */}
      <Modal open={quickCusOpen} onClose={() => setQuickCusOpen(false)} title="Quick Add Party" size="md">
        <div className="space-y-4">
          <input
            value={newCusName}
            onChange={(e) => setNewCusName(e.target.value)}
            placeholder="Party / Business Name *"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            value={newCusPhone}
            onChange={(e) => setNewCusPhone(e.target.value)}
            placeholder="Phone (Optional)"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setQuickCusOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Cancel
            </button>
            <button
              onClick={() => void handleQuickAddCustomer()}
              className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-sm font-bold"
            >
              Create & Select
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
