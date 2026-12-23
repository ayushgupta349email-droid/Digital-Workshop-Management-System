import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Eye,
  Printer,
  RotateCcw,
  Share2,
  Wallet,
} from 'lucide-react';
import { db } from '../db/database';
import {
  allocateAdvanceToBill,
  getAllCustomerBalances,
  recordPayment,
  reversePayment,
} from '../db/operations';
import { useApp } from '../context/AppContext';
import { downloadBlob, formatCurrency, formatDate, shareViaWhatsApp, todayISO } from '../lib/utils';
import { generateReceiptPDF } from '../lib/pdf';
import { ReceiptPreview } from '../components/DocumentPreviews';
import { Badge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { AllocationMode, Bill, Customer, Payment, PaymentAllocation, PaymentMode } from '../types';

export function PaymentsPage() {
  const { settings, currentUser, dataVersion, refreshData, toast } = useApp();
  const [searchParams] = useSearchParams();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [allocations, setAllocations] = useState<PaymentAllocation[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});

  // Payment Form
  const [customerId, setCustomerId] = useState(searchParams.get('customer') || '');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [allocationMode, setAllocationMode] = useState<AllocationMode>(searchParams.get('bill') ? 'specific' : 'fifo');
  const [targetBillId, setTargetBillId] = useState(searchParams.get('bill') || '');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Modals
  const [preview, setPreview] = useState<Payment | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [revReason, setRevReason] = useState('');
  const [allocating, setAllocating] = useState<Payment | null>(null);
  const [allocBillId, setAllocBillId] = useState('');
  const [allocAmt, setAllocAmt] = useState('');

  useEffect(() => {
    (async () => {
      const [c, b, p, al, bal] = await Promise.all([
        db.customers.toArray(),
        db.bills.toArray(),
        db.payments.toArray(),
        db.paymentAllocations.toArray(),
        getAllCustomerBalances(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      setBills(b);
      setPayments(p.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt)));
      setAllocations(al);
      setBalances(bal);
    })();
  }, [dataVersion]);

  const customerUnpaidBills = bills
    .filter((b) => b.customerId === customerId && b.status !== 'cancelled' && b.status !== 'draft' && b.balanceDue > 0)
    .sort((a, b) => a.billDate.localeCompare(b.billDate));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !(Number(amount) > 0)) {
      toast('Select customer and valid amount', 'error');
      return;
    }
    try {
      const res = await recordPayment(
        {
          customerId,
          amount: Number(amount),
          paymentDate,
          paymentMode,
          allocationMode,
          targetBillId: allocationMode === 'specific' ? targetBillId : undefined,
          referenceNumber,
          notes,
        },
        currentUser
      );
      toast(`Receipt ${res.payment.receiptNumber} saved (${formatCurrency(res.payment.amount)})`, 'success');
      setAmount('');
      setReferenceNumber('');
      setNotes('');
      setPreview(res.payment);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save payment', 'error');
    }
  };

  const handleReverse = async () => {
    if (!reversing || !revReason.trim()) {
      toast('Enter a reversal reason', 'error');
      return;
    }
    try {
      await reversePayment(reversing.id, revReason, currentUser);
      toast(`Payment ${reversing.receiptNumber} reversed.`, 'info');
      setReversing(null);
      setRevReason('');
      setPreview(null);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Reversal failed', 'error');
    }
  };

  const handleAllocateAdvance = async () => {
    if (!allocating || !allocBillId || !(Number(allocAmt) > 0)) return;
    try {
      await allocateAdvanceToBill(allocating.id, allocBillId, Number(allocAmt), currentUser);
      toast('Advance allocated to bill!', 'success');
      setAllocating(null);
      setAllocBillId('');
      setAllocAmt('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Allocation failed', 'error');
    }
  };

  const getPayAllocs = (payId: string) => allocations.filter((a) => a.paymentId === payId);

  const handlePDF = (p: Payment) => {
    const cusBal = balances[p.customerId] ?? 0;
    const blob = generateReceiptPDF(p, settings, getPayAllocs(p.id), cusBal);
    downloadBlob(blob, `${p.receiptNumber}_${p.customerName.replace(/\s+/g, '_')}.pdf`);
  };

  const handleShare = async (p: Payment) => {
    const cus = customers.find((c) => c.id === p.customerId);
    const cusBal = balances[p.customerId] ?? 0;
    const blob = generateReceiptPDF(p, settings, getPayAllocs(p.id), cusBal);
    const msg = `Payment Receipt ${p.receiptNumber} — ${settings.businessName}\nReceived: ${formatCurrency(p.amount)} (${p.paymentMode.toUpperCase()})\nDate: ${formatDate(p.paymentDate)}\nTotal Outstanding: ${formatCurrency(cusBal)}`;
    await shareViaWhatsApp(cus?.phone, msg, blob, `${p.receiptNumber}.pdf`);
  };

  const totalCollected = payments.filter((p) => p.status === 'active').reduce((s, p) => s + p.amount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments & Receipts"
        subtitle={`Record full, partial, instalment or advance payments • Total Active Collections: ${formatCurrency(totalCollected)}`}
      />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        {/* Record Payment Form */}
        <Card className="xl:col-span-2 p-5 h-fit">
          <div className="flex items-center gap-2 mb-4">
            <Wallet className="w-5 h-5 text-emerald-600" />
            <h2 className="font-bold text-slate-900">Record Payment</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Customer *</label>
              <select
                required
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setTargetBillId('');
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Due: {formatCurrency(balances[c.id] ?? 0)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  placeholder="3000"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Mode</label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ref / UTR #</label>
                <input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            {/* Allocation Rule */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <p className="text-[11px] font-bold uppercase text-slate-500">Allocation Rule</p>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { key: 'specific', label: 'Against Bill' },
                  { key: 'fifo', label: 'Oldest First' },
                  { key: 'advance', label: 'Advance' },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAllocationMode(opt.key as AllocationMode)}
                    className={`rounded-lg py-1.5 text-xs font-semibold border transition-colors ${
                      allocationMode === opt.key
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {allocationMode === 'specific' && customerId && (
                <select
                  value={targetBillId}
                  onChange={(e) => setTargetBillId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs mt-1"
                >
                  <option value="">Select unpaid bill...</option>
                  {customerUnpaidBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNumber} — Due {formatCurrency(b.balanceDue)} ({formatDate(b.billDate, 'dd MMM')})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. First instalment..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm py-2.5 inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" /> Save Payment & Generate Receipt
            </button>
          </form>
        </Card>

        {/* Payment History */}
        <Card className="xl:col-span-3 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-bold text-slate-900 text-sm">Payment History ({payments.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left">Receipt #</th>
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-4 py-2.5 text-left">Mode</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-left">Allocation</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => {
                  const allocs = getPayAllocs(p.id).filter((a) => !a.isReversed);
                  return (
                    <tr key={p.id} className={p.status === 'reversed' ? 'opacity-55 bg-rose-50/20' : 'hover:bg-slate-50/70'}>
                      <td className="px-4 py-2.5 font-mono text-xs font-bold">{p.receiptNumber}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.customerName}</td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(p.paymentDate)}</td>
                      <td className="px-4 py-2.5 text-xs uppercase text-slate-600">{p.paymentMode.replace('_', ' ')}</td>
                      <td className={`px-4 py-2.5 text-right tabular-nums font-bold ${p.status === 'reversed' ? 'line-through text-slate-400' : 'text-emerald-700'}`}>
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {p.status === 'reversed' ? (
                          <Badge variant="rose">Reversed</Badge>
                        ) : allocs.length ? (
                          <span className="text-slate-600">{allocs.map((a) => a.billNumber).join(', ')}</span>
                        ) : (
                          <Badge variant="sky">Advance</Badge>
                        )}
                        {p.status === 'active' && p.unallocatedAmount > 0 && (
                          <button
                            onClick={() => {
                              setAllocating(p);
                              setAllocAmt(String(p.unallocatedAmount));
                            }}
                            className="block text-[10px] font-bold text-sky-700 hover:underline mt-0.5"
                          >
                            Allocate {formatCurrency(p.unallocatedAmount)}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1">
                          <button onClick={() => setPreview(p)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Receipt">
                            <Eye className="w-4 h-4" />
                          </button>
                          <button onClick={() => handlePDF(p)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="PDF">
                            <Download className="w-4 h-4" />
                          </button>
                          <button onClick={() => void handleShare(p)} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700" title="WhatsApp">
                            <Share2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Receipt Preview Modal */}
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.receiptNumber ?? 'Receipt'} size="lg">
        {preview && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap justify-between gap-2">
              {preview.status === 'active' && (
                <button
                  onClick={() => setReversing(preview)}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 px-3 py-2 text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reverse Payment
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">
                  <Printer className="w-4 h-4" /> Print
                </button>
                <button onClick={() => handlePDF(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3 py-2 text-xs font-semibold">
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button onClick={() => void handleShare(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-semibold">
                  <Share2 className="w-4 h-4" /> WhatsApp
                </button>
              </div>
            </div>
            <ReceiptPreview
              payment={preview}
              settings={settings}
              allocations={getPayAllocs(preview.id)}
              totalCustomerDue={balances[preview.customerId] ?? 0}
            />
          </div>
        )}
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal open={Boolean(reversing)} onClose={() => setReversing(null)} title={`Reverse ${reversing?.receiptNumber ?? ''}`} size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Creates a debit reversal entry in the ledger and reopens the linked bill balance. Original receipt stays in audit history.
          </p>
          <textarea
            rows={2}
            value={revReason}
            onChange={(e) => setRevReason(e.target.value)}
            placeholder="Reason (e.g. cheque bounced, wrong amount)..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setReversing(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Keep
            </button>
            <button onClick={() => void handleReverse()} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold">
              Confirm Reversal
            </button>
          </div>
        </div>
      </Modal>

      {/* Allocate Advance Modal */}
      <Modal open={Boolean(allocating)} onClose={() => setAllocating(null)} title={`Allocate Advance (${allocating?.receiptNumber ?? ''})`} size="md">
        {allocating && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Available unallocated advance: <strong>{formatCurrency(allocating.unallocatedAmount)}</strong>
            </p>
            <select
              value={allocBillId}
              onChange={(e) => setAllocBillId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select unpaid bill...</option>
              {bills
                .filter((b) => b.customerId === allocating.customerId && b.balanceDue > 0 && b.status !== 'cancelled' && b.status !== 'draft')
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.billNumber} — Due {formatCurrency(b.balanceDue)}
                  </option>
                ))}
            </select>
            <input
              type="number"
              min="1"
              max={allocating.unallocatedAmount}
              step="0.01"
              value={allocAmt}
              onChange={(e) => setAllocAmt(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setAllocating(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
                Cancel
              </button>
              <button onClick={() => void handleAllocateAdvance()} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-sm font-semibold">
                Apply Allocation
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
