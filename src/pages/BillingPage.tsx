import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Printer,
  Search,
  Share2,
  Wallet,
} from 'lucide-react';
import { db } from '../db/database';
import { cancelBill, generateBill, getAllCustomerBalances, issueDraftBill } from '../db/operations';
import { useApp } from '../context/AppContext';
import {
  downloadBlob,
  formatCurrency,
  formatDate,
  getCurrentWeekRange,
  round2,
  shareViaWhatsApp,
  todayISO,
} from '../lib/utils';
import { generateBillPDF } from '../lib/pdf';
import { generateUpiQrDataUrl, hasUpiConfigured } from '../lib/upi';
import { BillPreview } from '../components/DocumentPreviews';
import { BillStatusBadge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { Bill, BillStatus, Customer, WorkEntry } from '../types';

export function BillingPage() {
  const { settings, currentUser, dataVersion, refreshData, toast } = useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'weekly' | 'all'>('weekly');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [unbilledWork, setUnbilledWork] = useState<WorkEntry[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});

  // Weekly billing wizard state
  const [period, setPeriod] = useState(() => getCurrentWeekRange((settings.weekStartDay as 0 | 1 | 2 | 3 | 4 | 5 | 6) ?? 1));
  const [filterByPeriod, setFilterByPeriod] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(searchParams.get('customer') || '');
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [rates, setRates] = useState<Record<string, string>>({});
  const [discount, setDiscount] = useState('');
  const [adjustment, setAdjustment] = useState('');
  const [notes, setNotes] = useState('');
  const [billDate, setBillDate] = useState(todayISO());

  // All bills filters
  const [billSearch, setBillSearch] = useState('');
  const [billStatusFilter, setBillStatusFilter] = useState<'all' | BillStatus>('all');

  // Modals
  const [preview, setPreview] = useState<Bill | null>(null);
  const [cancelling, setCancelling] = useState<Bill | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    (async () => {
      const [c, w, b, bal] = await Promise.all([
        db.customers.toArray(),
        db.workEntries.where('billingStatus').equals('unbilled').toArray(),
        db.bills.toArray(),
        getAllCustomerBalances(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      setUnbilledWork(w.sort((a, b) => a.workDate.localeCompare(b.workDate)));
      setBills(b.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setBalances(bal);
    })();
  }, [dataVersion]);

  const eligibleUnbilled = useMemo(
    () =>
      filterByPeriod
        ? unbilledWork.filter((w) => w.workDate >= period.from && w.workDate <= period.to)
        : unbilledWork,
    [unbilledWork, filterByPeriod, period]
  );

  // Group customers who have unbilled work
  const customerGroups = useMemo(() => {
    const map: Record<string, { customerId: string; name: string; count: number; items: WorkEntry[] }> = {};
    for (const w of eligibleUnbilled) {
      if (!map[w.customerId]) {
        map[w.customerId] = { customerId: w.customerId, name: w.customerName, count: 0, items: [] };
      }
      map[w.customerId].count++;
      map[w.customerId].items.push(w);
    }
    return Object.values(map).sort((a, b) => b.count - a.count);
  }, [eligibleUnbilled]);

  // Select customer for billing
  const selectCustomer = (cusId: string) => {
    setSelectedCustomerId(cusId);
    const items = eligibleUnbilled.filter((w) => w.customerId === cusId);
    const cMap: Record<string, boolean> = {};
    const rMap: Record<string, string> = {};
    for (const w of items) {
      cMap[w.id] = true;
      rMap[w.id] = w.rate !== undefined ? String(w.rate) : '';
    }
    setCheckedIds(cMap);
    setRates(rMap);
    setDiscount('');
    setAdjustment('');
    setNotes('');
  };

  useEffect(() => {
    const urlCus = searchParams.get('customer');
    if (urlCus && eligibleUnbilled.length) {
      selectCustomer(urlCus);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, eligibleUnbilled.length]);

  const selectedWorkList = eligibleUnbilled.filter((w) => w.customerId === selectedCustomerId);
  const activeWorkItems = selectedWorkList.filter((w) => checkedIds[w.id]);

  const subtotal = round2(
    activeWorkItems.reduce((s, w) => s + w.quantity * (Number(rates[w.id] || 0) || 0), 0)
  );
  const discNum = round2(Math.max(0, Number(discount || 0)));
  const adjNum = round2(Number(adjustment || 0));
  const taxableBase = Math.max(0, subtotal - discNum + adjNum);
  const taxAmt = settings.enableTax ? round2((taxableBase * settings.defaultTaxRate) / 100) : 0;
  const netBillAmount = round2(taxableBase + taxAmt);
  const prevBalance = balances[selectedCustomerId] ?? 0;
  const totalPayable = round2(prevBalance + netBillAmount);

  const handleGenerate = async (issueImmediately: boolean) => {
    if (!selectedCustomerId || !activeWorkItems.length) {
      toast('Select at least one work entry', 'error');
      return;
    }
    const missingRate = activeWorkItems.find((w) => rates[w.id] === '' || Number(rates[w.id]) < 0);
    if (missingRate) {
      toast(`Please enter a rate for "${missingRate.itemName}" (${missingRate.workCode})`, 'error');
      return;
    }
    try {
      const bill = await generateBill(
        {
          customerId: selectedCustomerId,
          workEntries: activeWorkItems.map((w) => ({ workEntryId: w.id, rate: Number(rates[w.id]) })),
          periodFrom: period.from,
          periodTo: period.to,
          billDate,
          discount: discNum,
          adjustment: adjNum,
          notes,
          issueImmediately,
        },
        currentUser
      );
      toast(
        `${issueImmediately ? 'Issued' : 'Draft'} bill ${bill.billNumber} (${formatCurrency(bill.netAmount)})`,
        'success'
      );
      setPreview(bill);
      setSelectedCustomerId('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bill generation failed', 'error');
    }
  };

  const handleIssueDraft = async (bill: Bill) => {
    try {
      const updated = await issueDraftBill(bill.id, currentUser);
      toast(`Bill ${updated.billNumber} issued!`, 'success');
      setPreview(updated);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to issue bill', 'error');
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelling || !cancelReason.trim()) {
      toast('Reason is required', 'error');
      return;
    }
    try {
      await cancelBill(cancelling.id, cancelReason, currentUser);
      toast(`Bill ${cancelling.billNumber} cancelled — work entries released to unbilled.`, 'info');
      setCancelling(null);
      setCancelReason('');
      setPreview(null);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  };

  const buildBillPdfWithQr = async (bill: Bill): Promise<Blob> => {
    const cus = customers.find((c) => c.id === bill.customerId);
    let qrUrl: string | undefined;
    if (hasUpiConfigured(settings) && settings.upiId && bill.status !== 'cancelled' && bill.status !== 'paid' && bill.balanceDue > 0) {
      qrUrl = await generateUpiQrDataUrl({
        upiId: settings.upiId,
        payeeName: settings.upiPayeeName || settings.businessName,
        amount: bill.balanceDue,
        note: `${bill.billNumber} - ${bill.customerName}`,
        width: 240,
      });
    }
    return generateBillPDF(bill, settings, cus, qrUrl, bill.balanceDue);
  };

  const handleDownloadPDF = async (bill: Bill) => {
    const blob = await buildBillPdfWithQr(bill);
    downloadBlob(blob, `${bill.billNumber}_${bill.customerName.replace(/\s+/g, '_')}.pdf`);
  };

  const handleShareWhatsApp = async (bill: Bill) => {
    const cus = customers.find((c) => c.id === bill.customerId);
    const blob = await buildBillPdfWithQr(bill);
    const msg = `Bill ${bill.billNumber} — ${settings.businessName}\nCustomer: ${bill.customerName}\nPeriod: ${formatDate(bill.periodFrom, 'dd MMM')} - ${formatDate(bill.periodTo)}\nCurrent Bill: ${formatCurrency(bill.netAmount)}\nPrevious Balance: ${formatCurrency(bill.previousBalance)}\nTotal Payable: ${formatCurrency(bill.totalPayable)}\nBalance Due (this bill): ${formatCurrency(bill.balanceDue)}${hasUpiConfigured(settings) ? `\nPay via UPI QR attached (${settings.upiId})` : ''}`;
    await shareViaWhatsApp(cus?.phone, msg, blob, `${bill.billNumber}.pdf`);
  };

  const filteredBills = bills.filter((b) => {
    if (billStatusFilter !== 'all' && b.status !== billStatusFilter) return false;
    const q = billSearch.toLowerCase().trim();
    if (!q) return true;
    return b.billNumber.toLowerCase().includes(q) || b.customerName.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Billing & Bills"
        subtitle="Collect unbilled work customer-wise, review rates, carry previous balances forward automatically."
        actions={
          <div className="flex bg-slate-200/70 rounded-xl p-1">
            <button
              onClick={() => setTab('weekly')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                tab === 'weekly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Weekly Billing ({customerGroups.length})
            </button>
            <button
              onClick={() => setTab('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                tab === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              All Bills ({bills.length})
            </button>
          </div>
        }
      />

      {tab === 'weekly' ? (
        <div className="space-y-5">
          {/* Date Period Selector */}
          <Card className="p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Period From</label>
              <input
                type="date"
                value={period.from}
                onChange={(e) => setPeriod({ ...period, from: e.target.value })}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Period To</label>
              <input
                type="date"
                value={period.to}
                onChange={(e) => setPeriod({ ...period, to: e.target.value })}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Bill Date</label>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={filterByPeriod}
                onChange={(e) => setFilterByPeriod(e.target.checked)}
              />
              Show only work within these dates
            </label>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Customers with Unbilled Work */}
            <Card className="p-4 space-y-2.5">
              <h2 className="font-bold text-slate-900 text-sm px-1">Customers with Unbilled Work</h2>
              {customerGroups.map((g) => {
                const active = selectedCustomerId === g.customerId;
                const prev = balances[g.customerId] ?? 0;
                return (
                  <button
                    key={g.customerId}
                    onClick={() => selectCustomer(g.customerId)}
                    className={`w-full text-left rounded-xl p-3.5 border transition-all ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm truncate">{g.name}</p>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          active ? 'bg-amber-500 text-slate-950' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {g.count} jobs
                      </span>
                    </div>
                    <p className={`text-xs mt-1 ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                      Prev Balance: {formatCurrency(prev)}
                    </p>
                  </button>
                );
              })}
              {!customerGroups.length && (
                <p className="py-10 text-center text-xs text-slate-400">No unbilled work entries found.</p>
              )}
            </Card>

            {/* Bill Builder */}
            <Card className="lg:col-span-2 p-5">
              {!selectedCustomerId ? (
                <div className="py-16 text-center text-slate-400">
                  <FileSpreadsheet className="w-10 h-10 mx-auto mb-2 opacity-40" />
                  <p className="text-sm font-semibold text-slate-600">Select a customer on the left</p>
                  <p className="text-xs mt-1">Review unbilled work, confirm rates, and generate a weekly bill.</p>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-bold text-lg text-slate-900">
                        {customers.find((c) => c.id === selectedCustomerId)?.name}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Review work entries & edit rates before generating the bill snapshot.
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5 w-8"></th>
                          <th className="px-3 py-2.5 text-left">Item</th>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-right">Qty</th>
                          <th className="px-3 py-2.5 text-right w-28">Rate (₹)</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedWorkList.map((w) => {
                          const checked = Boolean(checkedIds[w.id]);
                          const rateVal = rates[w.id] ?? '';
                          const lineAmt = rateVal === '' ? 0 : round2(w.quantity * Number(rateVal));
                          return (
                            <tr key={w.id} className={!checked ? 'opacity-45' : ''}>
                              <td className="px-3 py-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => setCheckedIds((p) => ({ ...p, [w.id]: !checked }))}
                                />
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="font-medium text-slate-900">{w.itemName}</p>
                                <p className="text-[10px] font-mono text-slate-400">{w.workCode}</p>
                              </td>
                              <td className="px-3 py-2.5 text-xs whitespace-nowrap">{formatDate(w.workDate, 'dd MMM')}</td>
                              <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                                {w.quantity} {w.unit}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={rateVal}
                                  onChange={(e) => setRates((p) => ({ ...p, [w.id]: e.target.value }))}
                                  placeholder="Rate"
                                  className={`w-24 rounded-lg border px-2 py-1 text-right text-sm tabular-nums ${
                                    checked && rateVal === '' ? 'border-amber-500 bg-amber-50' : 'border-slate-300'
                                  }`}
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                                {formatCurrency(lineAmt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Discount / Adjustment / Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Discount (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={discount}
                        onChange={(e) => setDiscount(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Adjustment (+/- ₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={adjustment}
                        onChange={(e) => setAdjustment(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
                      <input
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Weekly bill note..."
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  {/* Totals Preview */}
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-1.5 text-sm">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal ({activeWorkItems.length} items)</span>
                      <span className="tabular-nums font-medium">{formatCurrency(subtotal)}</span>
                    </div>
                    {discNum > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="tabular-nums">- {formatCurrency(discNum)}</span>
                      </div>
                    )}
                    {settings.enableTax && (
                      <div className="flex justify-between text-slate-600">
                        <span>{settings.taxLabel} ({settings.defaultTaxRate}%)</span>
                        <span className="tabular-nums">{formatCurrency(taxAmt)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                      <span>New Work Bill Amount (Debited to Ledger)</span>
                      <span className="tabular-nums">{formatCurrency(netBillAmount)}</span>
                    </div>
                    <div className="flex justify-between text-amber-800">
                      <span>Previous Balance (Carried Forward — NOT double charged)</span>
                      <span className="tabular-nums font-semibold">{formatCurrency(prevBalance)}</span>
                    </div>
                    <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t-2 border-slate-900">
                      <span>Total Payable</span>
                      <span className="tabular-nums">{formatCurrency(totalPayable)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      onClick={() => void handleGenerate(false)}
                      className="rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold text-sm px-4 py-2.5"
                    >
                      Save as Draft
                    </button>
                    <button
                      onClick={() => void handleGenerate(true)}
                      className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-5 py-2.5 inline-flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Generate & Issue Bill
                    </button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : (
        /* ALL BILLS LIST */
        <div className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
                placeholder="Search bill number or customer..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={billStatusFilter}
              onChange={(e) => setBillStatusFilter(e.target.value as typeof billStatusFilter)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="issued">Issued</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="overdue">Overdue</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Bill #</th>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-left">Period</th>
                    <th className="px-4 py-3 text-right">Bill Amt</th>
                    <th className="px-4 py-3 text-right">Prev Bal</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Due</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBills.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{b.billNumber}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{b.customerName}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                        {formatDate(b.periodFrom, 'dd MMM')} – {formatDate(b.periodTo, 'dd MMM')}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{formatCurrency(b.netAmount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-700">{formatCurrency(b.previousBalance)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">{formatCurrency(b.paidAmount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-rose-700">{formatCurrency(b.balanceDue)}</td>
                      <td className="px-4 py-2.5"><BillStatusBadge status={b.status} /></td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1">
                          <button onClick={() => setPreview(b)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="View Bill">
                            <Eye className="w-4 h-4" />
                          </button>
                          <button onClick={() => void handleDownloadPDF(b)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="PDF">
                            <Download className="w-4 h-4" />
                          </button>
                          <button onClick={() => void handleShareWhatsApp(b)} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700" title="WhatsApp">
                            <Share2 className="w-4 h-4" />
                          </button>
                          {b.status !== 'cancelled' && b.status !== 'draft' && b.balanceDue > 0 && (
                            <button
                              onClick={() => navigate(`/payments?customer=${b.customerId}&bill=${b.id}`)}
                              className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700"
                              title="Record Payment"
                            >
                              <Wallet className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Bill Preview Modal */}
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.billNumber ?? 'Bill'} size="xl">
        {preview && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {preview.status === 'draft' && (
                  <button
                    onClick={() => void handleIssueDraft(preview)}
                    className="rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs px-3.5 py-2"
                  >
                    Issue Draft Bill
                  </button>
                )}
                {preview.status !== 'cancelled' && (
                  <button
                    onClick={() => setCancelling(preview)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold text-xs px-3 py-2"
                  >
                    <Ban className="w-3.5 h-3.5" /> Cancel Bill
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold">
                  <Printer className="w-4 h-4" /> Print
                </button>
                <button onClick={() => void handleDownloadPDF(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 py-2 text-xs font-semibold">
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button onClick={() => void handleShareWhatsApp(preview)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-semibold">
                  <Share2 className="w-4 h-4" /> WhatsApp
                </button>
              </div>
            </div>
            <BillPreview
              bill={preview}
              settings={settings}
              customer={customers.find((c) => c.id === preview.customerId)}
            />
          </div>
        )}
      </Modal>

      {/* Cancel Bill Modal */}
      <Modal open={Boolean(cancelling)} onClose={() => setCancelling(null)} title={`Cancel ${cancelling?.billNumber ?? ''}`} size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Cancelling posts a reversal credit entry in the ledger, moves any received payment back to customer advance, and releases all work items back to <strong>Unbilled</strong>.
          </p>
          <textarea
            rows={2}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Mandatory cancellation reason..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setCancelling(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Keep Bill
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
