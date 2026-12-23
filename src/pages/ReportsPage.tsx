import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { subDays, format } from 'date-fns';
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

export function ReportsPage() {
  const { settings, dataVersion } = useApp();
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

  const fWork = work.filter((w) => w.workDate >= from && w.workDate <= to && w.billingStatus !== 'cancelled');
  const fBills = bills.filter((b) => b.billDate >= from && b.billDate <= to && b.status !== 'cancelled' && b.status !== 'draft');
  const fPayments = payments.filter((p) => p.paymentDate >= from && p.paymentDate <= to && p.status === 'active');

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
        const totalBilled = fBills.reduce((s, b) => s + b.netAmount, 0);
        const totalRec = fPayments.reduce((s, p) => s + p.amount, 0);
        const totalOut = Object.values(balances).reduce((s, v) => s + Math.max(0, v), 0);
        const modes = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'].map((m) => ({
          Metric: `Collected (${m.toUpperCase()})`,
          Value: fPayments.filter((p) => p.paymentMode === m).reduce((s, p) => s + p.amount, 0),
        }));
        return {
          title: 'Business Financial Summary',
          rows: [
            { Metric: 'Work Entries Recorded', Value: fWork.length },
            { Metric: 'Total Billed Value (Issued Bills)', Value: totalBilled },
            { Metric: 'Total Cash / Payments Received', Value: totalRec },
            { Metric: 'Total Receivable Outstanding (All Time)', Value: totalOut },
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

  const totalBilled = fBills.reduce((s, b) => s + b.netAmount, 0);
  const totalReceived = fPayments.reduce((s, p) => s + p.amount, 0);
  const totalDueAll = Object.values(balances).reduce((s, v) => s + Math.max(0, v), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Exports"
        subtitle="Filter by custom date range and export to Excel (.xlsx), CSV or PDF."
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
              tab === t.key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Table */}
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
