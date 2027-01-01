import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { subDays, format } from 'date-fns';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db } from '../db/database';
import { getAllCustomerBalances } from '../db/operations';
import { useApp } from '../context/AppContext';
import {
  downloadBlob,
  exportToCSV,
  exportToExcel,
  formatCurrency,
  todayISO,
} from '../lib/utils';
import { generateReportPDF } from '../lib/pdf';
import { Card, PageHeader } from '../components/ui/Primitives';
import type { Bill, Customer, Payment, WorkEntry } from '../types';

type ReportTab = 'work' | 'billing' | 'payments' | 'dues' | 'items' | 'workers' | 'summary';

const PIE_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#f43f5e', '#8b5cf6', '#64748b'];

export function ReportsPage() {
  const { settings, dataVersion, theme } = useApp();
  const [tab, setTab] = useState<ReportTab>('summary');
  const [from, setFrom] = useState(() => format(subDays(new Date(), 30), 'yyyy-MM-dd'));
  const [to, setTo] = useState(todayISO());

  const [work, setWork] = useState<WorkEntry[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});

  useEffect(() => {
    (async () => {
      const [w, b, p, c, bal] = await Promise.all([
        db.workEntries.toArray(),
        db.bills.toArray(),
        db.payments.toArray(),
        db.customers.toArray(),
        getAllCustomerBalances(),
      ]);
      setWork(w);
      setBills(b);
      setPayments(p);
      setCustomers(c);
      setBalances(bal);
    })();
  }, [dataVersion]);

  const fWork = useMemo(
    () => work.filter((w) => w.workDate >= from && w.workDate <= to && w.billingStatus !== 'cancelled'),
    [work, from, to]
  );
  const fBills = useMemo(
    () => bills.filter((b) => b.billDate >= from && b.billDate <= to && b.status !== 'cancelled' && b.status !== 'draft'),
    [bills, from, to]
  );
  const fPayments = useMemo(
    () => payments.filter((p) => p.paymentDate >= from && p.paymentDate <= to && p.status === 'active'),
    [payments, from, to]
  );

  const totalBilled = fBills.reduce((s, b) => s + b.netAmount, 0);
  const totalReceived = fPayments.reduce((s, p) => s + p.amount, 0);
  const totalDueAll = Object.values(balances).reduce((s, v) => s + Math.max(0, v), 0);

  const tooltipStyle = {
    borderRadius: 12,
    border: theme === 'dark' ? '1px solid #334155' : '1px solid #e2e8f0',
    backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
    color: theme === 'dark' ? '#f8fafc' : '#0f172a',
    fontSize: 12,
  };
  const axisTick = { fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 11 };
  const gridStroke = theme === 'dark' ? '#1e293b' : '#e2e8f0';

  const paymentModeData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of fPayments) {
      const k = p.paymentMode.replace('_', ' ').toUpperCase();
      map[k] = (map[k] ?? 0) + p.amount;
    }
    return Object.entries(map).map(([name, value]) => ({ name, value: Math.round(value) }));
  }, [fPayments]);

  const billStatusData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of fBills) {
      const k = b.status.replace('_', ' ').toUpperCase();
      map[k] = (map[k] ?? 0) + 1;
    }
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [fBills]);

  const dailyWorkData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const w of fWork) {
      map[w.workDate] = (map[w.workDate] ?? 0) + 1;
    }
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, count]) => ({ date: date.slice(5), count }));
  }, [fWork]);

  const dailyPayData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of fPayments) {
      map[p.paymentDate] = (map[p.paymentDate] ?? 0) + p.amount;
    }
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, amount]) => ({ date: date.slice(5), amount: Math.round(amount) }));
  }, [fPayments]);

  const topDuesData = useMemo(
    () =>
      customers
        .map((c) => ({ name: c.name.slice(0, 16), due: Math.round(Math.max(0, balances[c.id] ?? 0)) }))
        .filter((x) => x.due > 0)
        .sort((a, b) => b.due - a.due)
        .slice(0, 8),
    [customers, balances]
  );

  const topBillingCustomers = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of fBills) {
      map[b.customerName] = (map[b.customerName] ?? 0) + b.netAmount;
    }
    return Object.entries(map)
      .map(([name, amount]) => ({ name: name.slice(0, 16), amount: Math.round(amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);
  }, [fBills]);

  const topItemsData = useMemo(() => {
    const map: Record<string, { name: string; qty: number; value: number }> = {};
    for (const w of fWork) {
      if (!map[w.itemName]) map[w.itemName] = { name: w.itemName, qty: 0, value: 0 };
      map[w.itemName].qty += w.quantity;
      map[w.itemName].value += w.amount ?? 0;
    }
    return Object.values(map)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 8)
      .map((x) => ({ name: x.name.slice(0, 18), qty: x.qty, value: Math.round(x.value) }));
  }, [fWork]);

  const workerData = useMemo(() => {
    const map: Record<string, number> = {};
    for (const w of fWork) {
      const k = w.workerName.split(' ')[0];
      map[k] = (map[k] ?? 0) + 1;
    }
    return Object.entries(map).map(([name, entries]) => ({ name, entries }));
  }, [fWork]);

  const getReportRows = (): { title: string; rows: Array<Record<string, unknown>> } => {
    switch (tab) {
      case 'work':
        return {
          title: 'Work Report',
          rows: fWork.map((w) => ({
            Code: w.workCode,
            Date: w.workDate,
            Customer: w.customerName,
            Item: w.itemName,
            Qty: w.quantity,
            Unit: w.unit,
            Rate: w.rate ?? '',
            Amount: w.amount ?? '',
            Worker: w.workerName,
            Status: w.billingStatus,
          })),
        };
      case 'billing':
        return {
          title: 'Billing Report',
          rows: fBills.map((b) => ({
            BillNo: b.billNumber,
            Date: b.billDate,
            Customer: b.customerName,
            NetAmount: b.netAmount,
            PrevBalance: b.previousBalance,
            Paid: b.paidAmount,
            BalanceDue: b.balanceDue,
            Status: b.status,
          })),
        };
      case 'payments':
        return {
          title: 'Payments Collection Report',
          rows: fPayments.map((p) => ({
            ReceiptNo: p.receiptNumber,
            Date: p.paymentDate,
            Customer: p.customerName,
            Mode: p.paymentMode.toUpperCase(),
            Amount: p.amount,
            AdvanceUnallocated: p.unallocatedAmount,
            Reference: p.referenceNumber ?? '',
          })),
        };
      case 'dues':
        return {
          title: 'Customer Outstanding Dues',
          rows: customers
            .map((c) => ({
              Code: c.customerCode,
              Customer: c.name,
              Phone: c.phone ?? '',
              OutstandingBalance: balances[c.id] ?? 0,
            }))
            .filter((r) => Number(r.OutstandingBalance) !== 0),
        };
      case 'items': {
        const map: Record<string, { item: string; qty: number; value: number; jobs: number }> = {};
        for (const w of fWork) {
          if (!map[w.itemName]) map[w.itemName] = { item: w.itemName, qty: 0, value: 0, jobs: 0 };
          map[w.itemName].qty += w.quantity;
          map[w.itemName].value += w.amount ?? 0;
          map[w.itemName].jobs += 1;
        }
        return {
          title: 'Item-wise Summary',
          rows: Object.values(map).map((x) => ({
            Item: x.item,
            Entries: x.jobs,
            TotalQty: x.qty,
            EstValue: x.value,
          })),
        };
      }
      case 'workers': {
        const map: Record<string, { worker: string; entries: number; unbilled: number; value: number }> = {};
        for (const w of fWork) {
          if (!map[w.workerName]) map[w.workerName] = { worker: w.workerName, entries: 0, unbilled: 0, value: 0 };
          map[w.workerName].entries += 1;
          if (w.billingStatus === 'unbilled') map[w.workerName].unbilled += 1;
          map[w.workerName].value += w.amount ?? 0;
        }
        return {
          title: 'Worker Productivity Report',
          rows: Object.values(map).map((x) => ({
            Worker: x.worker,
            EntriesRecorded: x.entries,
            Unbilled: x.unbilled,
            EstimatedValue: x.value,
          })),
        };
      }
      default: {
        const modes = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'].map((m) => ({
          Metric: `Collected (${m.toUpperCase()})`,
          Value: fPayments.filter((p) => p.paymentMode === m).reduce((s, p) => s + p.amount, 0),
        }));
        return {
          title: 'Business Financial Summary',
          rows: [
            { Metric: 'Work Entries Recorded', Value: fWork.length },
            { Metric: 'Total Billed Value (Issued Bills)', Value: totalBilled },
            { Metric: 'Total Cash / Payments Received', Value: totalReceived },
            { Metric: 'Total Receivable Outstanding (All Time)', Value: totalDueAll },
            ...modes,
          ],
        };
      }
    }
  };

  const current = getReportRows();
  const headers = current.rows.length ? Object.keys(current.rows[0]) : [];

  const handleExcel = () => exportToExcel(`${current.title.replace(/\s+/g, '_')}_${from}_${to}.xlsx`, tab, current.rows);
  const handleCSV = () => exportToCSV(`${current.title.replace(/\s+/g, '_')}_${from}_${to}.csv`, current.rows);
  const handlePDF = () => {
    const body = current.rows.map((r) => headers.map((h) => String(r[h] ?? '')));
    const blob = generateReportPDF(current.title, `Period: ${from} to ${to}`, headers, body, settings);
    downloadBlob(blob, `${current.title.replace(/\s+/g, '_')}_${from}_${to}.pdf`);
  };

  const renderVisuals = () => {
    if (tab === 'summary') {
      const overviewBars = [
        { name: 'Billed', amount: Math.round(totalBilled), fill: '#0ea5e9' },
        { name: 'Received', amount: Math.round(totalReceived), fill: '#10b981' },
        { name: 'Outstanding', amount: Math.round(totalDueAll), fill: '#f43f5e' },
      ];
      return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Billed vs Received vs Outstanding</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overviewBars}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                  <Bar dataKey="amount" radius={[8, 8, 0, 0]}>
                    {overviewBars.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Payments by Mode</h3>
            <div className="h-64 w-full">
              {paymentModeData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={paymentModeData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={84} paddingAngle={3}>
                      {paymentModeData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">No payments in selected period</div>
              )}
            </div>
          </Card>
        </div>
      );
    }

    if (tab === 'work') {
      return (
        <Card className="p-5">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Daily Work Entries Trend</h3>
          <div className="h-64 w-full">
            {dailyWorkData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyWorkData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Entries" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No work entries in selected period</div>
            )}
          </div>
        </Card>
      );
    }

    if (tab === 'billing') {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Top Customers by Billed Amount</h3>
            <div className="h-64 w-full">
              {topBillingCustomers.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topBillingCustomers}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                    <Bar dataKey="amount" name="Billed" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">No bills in selected period</div>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Bill Status Breakdown</h3>
            <div className="h-64 w-full">
              {billStatusData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={billStatusData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={82} paddingAngle={3}>
                      {billStatusData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">No bills in selected period</div>
              )}
            </div>
          </Card>
        </div>
      );
    }

    if (tab === 'payments') {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Daily Collections</h3>
            <div className="h-64 w-full">
              {dailyPayData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyPayData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                    <Bar dataKey="amount" name="Collected" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">No payments in selected period</div>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Collection Modes</h3>
            <div className="h-64 w-full">
              {paymentModeData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={paymentModeData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={82} paddingAngle={3}>
                      {paymentModeData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">No payments in selected period</div>
              )}
            </div>
          </Card>
        </div>
      );
    }

    if (tab === 'dues') {
      return (
        <Card className="p-5">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Top Customers by Outstanding Dues</h3>
          <div className="h-64 w-full">
            {topDuesData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topDuesData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} contentStyle={tooltipStyle} />
                  <Bar dataKey="due" name="Outstanding" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">Zero pending dues!</div>
            )}
          </div>
        </Card>
      );
    }

    if (tab === 'items') {
      return (
        <Card className="p-5">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Top 8 Items / Jobs by Quantity</h3>
          <div className="h-64 w-full">
            {topItemsData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topItemsData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="qty" name="Total Qty" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No items in selected period</div>
            )}
          </div>
        </Card>
      );
    }

    return (
      <Card className="p-5">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Work Entries Recorded by Worker</h3>
        <div className="h-64 w-full">
          {workerData.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workerData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis tick={axisTick} allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="entries" name="Entries" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">No worker entries in selected period</div>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Visual Analytics"
        subtitle="Visual charts + custom date range filters + Excel (.xlsx), CSV & PDF exports."
        actions={
          <>
            <button onClick={handleExcel} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2">
              <FileSpreadsheet className="w-4 h-4" /> Excel
            </button>
            <button onClick={handleCSV} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold px-3.5 py-2">
              <Download className="w-4 h-4" /> CSV
            </button>
            <button onClick={handlePDF} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3.5 py-2">
              <FileText className="w-4 h-4" /> PDF
            </button>
          </>
        }
      />

      {/* Date Range + Key Separation Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card className="p-4 flex flex-col justify-center gap-2">
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-[10px] font-semibold uppercase text-slate-400">From</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs" />
            </div>
            <div className="flex-1">
              <label className="text-[10px] font-semibold uppercase text-slate-400">To</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs" />
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">Billed Value (Period)</p>
          <p className="text-xl font-extrabold tabular-nums mt-1 text-slate-900">{formatCurrency(totalBilled)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">Cash Collected (Period)</p>
          <p className="text-xl font-extrabold tabular-nums mt-1 text-emerald-700">{formatCurrency(totalReceived)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">Outstanding (Current)</p>
          <p className="text-xl font-extrabold tabular-nums mt-1 text-rose-700">{formatCurrency(totalDueAll)}</p>
        </Card>
      </div>

      {/* Report Category Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { key: 'summary', label: 'Billed vs Received' },
          { key: 'work', label: 'Work' },
          { key: 'billing', label: 'Billing' },
          { key: 'payments', label: 'Payments' },
          { key: 'dues', label: 'Dues' },
          { key: 'items', label: 'Items' },
          { key: 'workers', label: 'Workers' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as ReportTab)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === t.key ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Visual Charts */}
      {renderVisuals()}

      {/* Data Table */}
      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-900">
          {current.title} ({current.rows.length} rows)
        </div>
        <div className="overflow-x-auto">
          {current.rows.length ? (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="px-4 py-2.5 text-left whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {current.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {headers.map((h) => (
                      <td key={h} className="px-4 py-2.5 text-xs tabular-nums whitespace-nowrap text-slate-700">
                        {String(row[h] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-10 text-center text-sm text-slate-400">No records in selected date range.</p>
          )}
        </div>
      </Card>
    </div>
  );
}
