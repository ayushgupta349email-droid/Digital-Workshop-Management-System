import React, { useEffect, useState } from 'react';
import { Download, Eye, FileCheck2, Plus, Printer, Share2 } from 'lucide-react';
import { db } from '../db/database';
import { createChallan } from '../db/operations';
import { useApp } from '../context/AppContext';
import { downloadBlob, formatDate, getCurrentWeekRange, shareViaWhatsApp } from '../lib/utils';
import { generateChallanPDF } from '../lib/pdf';
import { ChallanPreview } from '../components/DocumentPreviews';
import { Badge, Card, EmptyState, Modal, PageHeader } from '../components/ui/Primitives';
import type { Challan, Customer, WorkEntry } from '../types';

export function ChallansPage() {
  const { settings, currentUser, dataVersion, refreshData, toast } = useApp();
  const [challans, setChallans] = useState<Challan[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [unbilledWork, setUnbilledWork] = useState<WorkEntry[]>([]);

  const [openCreate, setOpenCreate] = useState(false);
  const [selCustomerId, setSelCustomerId] = useState('');
  const [selectedWorkIds, setSelectedWorkIds] = useState<string[]>([]);
  const [period, setPeriod] = useState(() => getCurrentWeekRange(1));
  const [showAmounts, setShowAmounts] = useState(settings.challanShowAmounts);
  const [notes, setNotes] = useState('');

  const [preview, setPreview] = useState<Challan | null>(null);

  useEffect(() => {
    (async () => {
      const [ch, c, w] = await Promise.all([
        db.challans.toArray(),
        db.customers.toArray(),
        db.workEntries.where('billingStatus').equals('unbilled').toArray(),
      ]);
      setChallans(ch.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setCustomers(c);
      setUnbilledWork(w);
    })();
  }, [dataVersion]);

  const customerWork = unbilledWork.filter((w) => w.customerId === selCustomerId);

  const handleCreate = async () => {
    if (!selCustomerId || !selectedWorkIds.length) {
      toast('Select customer and at least one work entry', 'error');
      return;
    }
    try {
      const ch = await createChallan(
        {
          customerId: selCustomerId,
          workEntryIds: selectedWorkIds,
          periodFrom: period.from,
          periodTo: period.to,
          showAmounts,
          notes,
        },
        currentUser
      );
      toast(`Challan ${ch.challanNumber} created!`, 'success');
      setOpenCreate(false);
      setSelectedWorkIds([]);
      setNotes('');
      setPreview(ch);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create challan', 'error');
    }
  };

  const handlePDF = (ch: Challan) => {
    const cus = customers.find((c) => c.id === ch.customerId);
    const blob = generateChallanPDF(ch, settings, cus);
    downloadBlob(blob, `${ch.challanNumber}_${ch.customerName.replace(/\s+/g, '_')}.pdf`);
  };

  const handleShare = async (ch: Challan) => {
    const cus = customers.find((c) => c.id === ch.customerId);
    const blob = generateChallanPDF(ch, settings, cus);
    const msg = `Work Challan ${ch.challanNumber} from ${settings.businessName}\nCustomer: ${ch.customerName}\nTotal Items: ${ch.totalItems}`;
    await shareViaWhatsApp(cus?.phone, msg, blob, `${ch.challanNumber}.pdf`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work Challans"
        subtitle="Printable non-financial (or optional amount) work slips for customers."
        actions={
          <button
            onClick={() => setOpenCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-4 py-2.5"
          >
            <Plus className="w-4 h-4" /> New Challan
          </button>
        }
      />

      {challans.length ? (
        <Card className="overflow-hidden">
          <div className="divide-y divide-slate-100">
            {challans.map((ch) => (
              <div key={ch.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{ch.challanNumber}</span>
                    <Badge variant={ch.status === 'billed' ? 'emerald' : 'sky'}>{ch.status}</Badge>
                    {ch.billNumber && <span className="text-xs font-mono text-slate-400">→ {ch.billNumber}</span>}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {ch.customerName} • {formatDate(ch.periodFrom, 'dd MMM')} – {formatDate(ch.periodTo)} • {ch.totalItems} items
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setPreview(ch)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    title="View / Print"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handlePDF(ch)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    title="Download PDF"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleShare(ch)}
                    className="p-2 rounded-lg border border-emerald-200 hover:bg-emerald-50 text-emerald-700"
                    title="Share WhatsApp"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card>
          <EmptyState icon={FileCheck2} title="No challans yet" description="Create a work challan from unbilled entries." />
        </Card>
      )}

      <Modal open={openCreate} onClose={() => setOpenCreate(false)} title="Create Work Challan" size="lg">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Customer *</label>
              <select
                value={selCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelCustomerId(id);
                  setSelectedWorkIds(unbilledWork.filter((w) => w.customerId === id).map((w) => w.id));
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Period From</label>
              <input
                type="date"
                value={period.from}
                onChange={(e) => setPeriod({ ...period, from: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Period To</label>
              <input
                type="date"
                value={period.to}
                onChange={(e) => setPeriod({ ...period, to: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {selCustomerId && (
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {customerWork.map((w) => {
                const checked = selectedWorkIds.includes(w.id);
                return (
                  <label key={w.id} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedWorkIds((prev) => (checked ? prev.filter((x) => x !== w.id) : [...prev, w.id]))
                      }
                    />
                    <span className="flex-1 font-medium text-slate-900">{w.itemName}</span>
                    <span className="text-xs text-slate-500">{formatDate(w.workDate)}</span>
                    <span className="font-semibold tabular-nums">
                      {w.quantity} {w.unit}
                    </span>
                  </label>
                );
              })}
              {!customerWork.length && (
                <p className="p-4 text-xs text-slate-400 text-center">No unbilled work entries for this customer.</p>
              )}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={showAmounts} onChange={(e) => setShowAmounts(e.target.checked)} />
            Show rates & amounts on challan
          </label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpenCreate(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Cancel
            </button>
            <button onClick={() => void handleCreate()} className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              Generate Challan
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.challanNumber ?? 'Challan'} size="xl">
        {preview && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap justify-end gap-2">
              <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold">
                <Printer className="w-4 h-4" /> Print
              </button>
              <button onClick={() => handlePDF(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 py-2 text-xs font-semibold">
                <Download className="w-4 h-4" /> Download PDF
              </button>
              <button onClick={() => void handleShare(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-semibold">
                <Share2 className="w-4 h-4" /> Share WhatsApp
              </button>
            </div>
            <ChallanPreview
              challan={preview}
              settings={settings}
              customer={customers.find((c) => c.id === preview.customerId)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
