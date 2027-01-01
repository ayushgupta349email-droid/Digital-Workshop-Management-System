import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, PlusCircle } from 'lucide-react';
import { db } from '../db/database';
import {
  calculateAgeingBuckets,
  createAdjustment,
  getAllCustomerBalances,
} from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate, todayISO } from '../lib/utils';
import { Badge, Card, Modal, PageHeader } from '../components/ui/Primitives';
import type { AgeingBuckets, Bill, Customer, Payment } from '../types';

interface CustomerDueRow {
  customer: Customer;
  balance: number;
  advance: number;
  oldestUnpaidDate?: string;
  oldestBillNo?: string;
  lastPaymentDate?: string;
  ageing: AgeingBuckets;
}

export function LedgerPage() {
  const { currentUser, dataVersion, refreshData, toast } = useApp();
  const navigate = useNavigate();

  const [asOfDate, setAsOfDate] = useState(todayISO());
  const [rows, setRows] = useState<CustomerDueRow[]>([]);
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjCusId, setAdjCusId] = useState('');
  const [adjDir, setAdjDir] = useState<'debit' | 'credit'>('credit');
  const [adjAmt, setAdjAmt] = useState('');
  const [adjReason, setAdjReason] = useState('');

  useEffect(() => {
    (async () => {
      const [customers, bills, payments, balances] = await Promise.all([
        db.customers.toArray(),
        db.bills.toArray(),
        db.payments.toArray(),
        getAllCustomerBalances(asOfDate),
      ]);

      const built: CustomerDueRow[] = customers.map((customer) => {
        const cBills = bills.filter((b: Bill) => b.customerId === customer.id);
        const cPays = payments.filter((p: Payment) => p.customerId === customer.id && p.status === 'active');
        const advance = cPays.reduce((s, p) => s + p.unallocatedAmount, 0);
        const unpaid = cBills
          .filter((b) => b.status !== 'cancelled' && b.status !== 'draft' && b.balanceDue > 0)
          .sort((a, b) => a.billDate.localeCompare(b.billDate));
        const lastPay = [...cPays].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))[0];

        return {
          customer,
          balance: balances[customer.id] ?? 0,
          advance,
          oldestUnpaidDate: unpaid[0]?.billDate,
          oldestBillNo: unpaid[0]?.billNumber,
          lastPaymentDate: lastPay?.paymentDate,
          ageing: calculateAgeingBuckets(customer, cBills, advance, asOfDate),
        };
      });

      setRows(built.sort((a, b) => b.balance - a.balance));
    })();
  }, [asOfDate, dataVersion]);

  const totalReceivable = rows.reduce((s, r) => s + Math.max(0, r.balance), 0);
  const totalAdvance = rows.reduce((s, r) => s + r.advance, 0);
  const sumBucket = (key: keyof AgeingBuckets) => rows.reduce((s, r) => s + r.ageing[key], 0);

  const handleSaveAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjCusId || !(Number(adjAmt) > 0) || !adjReason.trim()) {
      toast('Fill all adjustment fields', 'error');
      return;
    }
    try {
      await createAdjustment(
        { customerId: adjCusId, direction: adjDir, amount: Number(adjAmt), reason: adjReason },
        currentUser
      );
      toast('Adjustment posted to customer ledger!', 'success');
      setAdjOpen(false);
      setAdjAmt('');
      setAdjReason('');
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Adjustment failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Ledger & Dues"
        subtitle="Reconciled running balances, dues ageing & as-of-date receivables."
        actions={
          <>
            <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 py-1.5">
              <span className="text-xs font-semibold text-slate-500">As of:</span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="text-xs font-semibold text-slate-800 focus:outline-none"
              />
            </div>
            <button
              onClick={() => setAdjOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold px-4 py-2"
            >
              <PlusCircle className="w-4 h-4" /> Adjustment / Credit Note
            </button>
          </>
        }
      />

      {/* Global Dues Summary & Ageing Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Card className="p-4 lg:col-span-2 bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 dark:border-slate-700">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Total Outstanding</p>
          <p className="text-2xl font-extrabold tabular-nums mt-1 text-white">{formatCurrency(totalReceivable)}</p>
          <p className="text-[11px] text-amber-300 mt-1">Unallocated advances: {formatCurrency(totalAdvance)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">0–7 Days</p>
          <p className="text-lg font-extrabold tabular-nums mt-1 text-slate-900">{formatCurrency(sumBucket('bucket0to7'))}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">8–30 Days</p>
          <p className="text-lg font-extrabold tabular-nums mt-1 text-amber-700">{formatCurrency(sumBucket('bucket8to30'))}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">31–60 Days</p>
          <p className="text-lg font-extrabold tabular-nums mt-1 text-orange-700">{formatCurrency(sumBucket('bucket31to60'))}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase text-slate-400">60+ Days</p>
          <p className="text-lg font-extrabold tabular-nums mt-1 text-rose-700">{formatCurrency(sumBucket('bucket60Plus'))}</p>
        </Card>
      </div>

      {/* Customer-wise Dues Table */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-slate-600" />
          <h2 className="font-bold text-slate-900 text-sm">Customer-wise Outstanding & Ageing</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Customer</th>
                <th className="px-4 py-3 text-right">Balance Due</th>
                <th className="px-4 py-3 text-right">0–7 d</th>
                <th className="px-4 py-3 text-right">8–30 d</th>
                <th className="px-4 py-3 text-right">31–60 d</th>
                <th className="px-4 py-3 text-right">60+ d</th>
                <th className="px-4 py-3 text-left">Oldest Unpaid</th>
                <th className="px-4 py-3 text-left">Last Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr
                  key={r.customer.id}
                  onClick={() => navigate(`/customers/${r.customer.id}`)}
                  className="hover:bg-slate-50 cursor-pointer"
                >
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">{r.customer.name}</p>
                    {r.advance > 0 && <Badge variant="sky">Adv: {formatCurrency(r.advance)}</Badge>}
                  </td>
                  <td className={`px-4 py-3 text-right tabular-nums font-extrabold ${r.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {formatCurrency(r.balance)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs">{r.ageing.bucket0to7 > 0 ? formatCurrency(r.ageing.bucket0to7) : '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs text-amber-700">{r.ageing.bucket8to30 > 0 ? formatCurrency(r.ageing.bucket8to30) : '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs text-orange-700">{r.ageing.bucket31to60 > 0 ? formatCurrency(r.ageing.bucket31to60) : '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-xs text-rose-700 font-semibold">{r.ageing.bucket60Plus > 0 ? formatCurrency(r.ageing.bucket60Plus) : '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {r.oldestBillNo ? `${r.oldestBillNo} (${formatDate(r.oldestUnpaidDate, 'dd MMM')})` : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {r.lastPaymentDate ? formatDate(r.lastPaymentDate) : 'Never'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Post Ledger Adjustment" size="md">
        <form onSubmit={handleSaveAdj} className="space-y-4">
          <p className="text-xs text-slate-500">
            Use credit notes to reduce customer dues (e.g. agreed rate correction) or debit notes to add charges without rewriting old bills.
          </p>
          <select
            required
            value={adjCusId}
            onChange={(e) => setAdjCusId(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Select customer...</option>
            {rows.map((r) => (
              <option key={r.customer.id} value={r.customer.id}>
                {r.customer.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={adjDir}
              onChange={(e) => setAdjDir(e.target.value as 'debit' | 'credit')}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="credit">Credit (Reduce Due)</option>
              <option value="debit">Debit (Increase Due)</option>
            </select>
            <input
              type="number"
              required
              min="1"
              step="0.01"
              value={adjAmt}
              onChange={(e) => setAdjAmt(e.target.value)}
              placeholder="Amount ₹"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <textarea
            required
            rows={2}
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Mandatory reason..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              Post Adjustment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
