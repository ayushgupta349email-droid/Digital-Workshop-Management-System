import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Share2,
  Wallet,
} from 'lucide-react';
import { db } from '../db/database';
import { calculateAgeingBuckets, getCustomerBalance, updateCustomer } from '../db/operations';
import { useApp } from '../context/AppContext';
import { downloadBlob, formatCurrency, formatDate, shareViaWhatsApp } from '../lib/utils';
import { generateStatementPDF } from '../lib/pdf';
import {
  Badge,
  BillStatusBadge,
  Card,
  PageHeader,
  WorkStatusBadge,
} from '../components/ui/Primitives';
import type { AgeingBuckets, Bill, Challan, Customer, LedgerEntry, Payment, WorkEntry } from '../types';

type Tab = 'details' | 'work' | 'bills' | 'payments' | 'dues' | 'ledger';

export function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings, currentUser, canAccessFinance, dataVersion, refreshData, toast } = useApp();

  const [tab, setTab] = useState<Tab>('ledger');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [workEntries, setWorkEntries] = useState<WorkEntry[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [challans, setChallans] = useState<Challan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [balance, setBalance] = useState(0);
  const [ageing, setAgeing] = useState<AgeingBuckets | null>(null);
  const [advanceTotal, setAdvanceTotal] = useState(0);

  useEffect(() => {
    if (!canAccessFinance && tab !== 'details' && tab !== 'work') setTab('details');
  }, [canAccessFinance, tab]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const c = await db.customers.get(id);
      if (!c) return;
      setCustomer(c);
      const [w, b, ch, p, lg, bal] = await Promise.all([
        db.workEntries.where('customerId').equals(id).toArray(),
        db.bills.where('customerId').equals(id).toArray(),
        db.challans.where('customerId').equals(id).toArray(),
        db.payments.where('customerId').equals(id).toArray(),
        db.ledgerEntries.where('customerId').equals(id).toArray(),
        getCustomerBalance(id),
      ]);
      setWorkEntries(w.sort((a, b) => b.workDate.localeCompare(a.workDate)));
      setBills(b.sort((a, b) => b.billDate.localeCompare(a.billDate)));
      setChallans(ch.sort((a, b) => b.challanDate.localeCompare(a.challanDate)));
      setPayments(p.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)));
      setLedger(lg.sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.createdAt.localeCompare(b.createdAt)));
      setBalance(bal);
      const adv = p.filter((x) => x.status === 'active').reduce((s, x) => s + x.unallocatedAmount, 0);
      setAdvanceTotal(adv);
      setAgeing(calculateAgeingBuckets(c, b, adv));
    })();
  }, [id, dataVersion]);

  if (!customer) {
    return (
      <div className="p-8 text-center text-slate-500">
        Customer not found.{' '}
        <button onClick={() => navigate('/customers')} className="text-amber-600 font-semibold">
          Go back
        </button>
      </div>
    );
  }

  const handleDownloadStatement = () => {
    const blob = generateStatementPDF(customer, ledger, settings, 'Complete History');
    downloadBlob(blob, `${customer.name.replace(/\s+/g, '_')}_Statement.pdf`);
  };

  const handleWhatsAppStatement = async () => {
    const blob = generateStatementPDF(customer, ledger, settings, 'Complete History');
    const msg = `Account Statement for ${customer.name}\nClosing Outstanding Balance: ${formatCurrency(balance)}\n— ${settings.businessName}`;
    await shareViaWhatsApp(customer.phone, msg, blob, `${customer.name.replace(/\s+/g, '_')}_Statement.pdf`);
  };

  const handleToggleStatus = async () => {
    const nextStatus = customer.status === 'active' ? 'inactive' : 'active';
    await updateCustomer(customer.id, { status: nextStatus }, currentUser);
    toast(`Customer marked ${nextStatus}`, 'info');
    refreshData();
  };

  const tabs: Array<{ key: Tab; label: string; financeOnly?: boolean }> = [
    { key: 'ledger', label: 'Account Ledger', financeOnly: true },
    { key: 'work', label: `Work Records (${workEntries.length})` },
    { key: 'bills', label: `Bills & Challans (${bills.length + challans.length})`, financeOnly: true },
    { key: 'payments', label: `Payments (${payments.length})`, financeOnly: true },
    { key: 'dues', label: 'Outstanding Dues', financeOnly: true },
    { key: 'details', label: 'Details' },
  ];

  let running = 0;

  return (
    <div className="space-y-6">
      <button
        onClick={() => navigate('/customers')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers
      </button>

      <PageHeader
        title={customer.name}
        subtitle={`${customer.customerCode} • ${customer.phone || 'No phone'} • ${customer.status.toUpperCase()}`}
        actions={
          canAccessFinance && (
            <>
              <button
                onClick={() => navigate(`/billing?customer=${customer.id}`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs sm:text-sm px-3.5 py-2"
              >
                <FileSpreadsheet className="w-4 h-4" /> Prepare Bill
              </button>
              <button
                onClick={() => navigate(`/payments?customer=${customer.id}`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm px-3.5 py-2"
              >
                <Wallet className="w-4 h-4" /> Record Payment
              </button>
              <button
                onClick={handleDownloadStatement}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm px-3.5 py-2"
              >
                <Download className="w-4 h-4" /> Statement PDF
              </button>
              <button
                onClick={() => void handleWhatsAppStatement()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-700 font-semibold text-xs sm:text-sm px-3.5 py-2"
              >
                <Share2 className="w-4 h-4" /> WhatsApp
              </button>
            </>
          )
        }
      />

      {/* Balance Summary Strip */}
      {canAccessFinance && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-400">Current Ledger Balance</p>
            <p className={`text-xl font-extrabold tabular-nums mt-1 ${balance > 0 ? 'text-rose-700' : balance < 0 ? 'text-sky-700' : 'text-emerald-700'}`}>
              {formatCurrency(Math.abs(balance))}
              {balance < 0 && <span className="text-xs ml-1 font-semibold">(Adv)</span>}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-400">Total Billed</p>
            <p className="text-xl font-extrabold tabular-nums mt-1 text-slate-900">
              {formatCurrency(bills.filter((b) => b.status !== 'cancelled' && b.status !== 'draft').reduce((s, b) => s + b.netAmount, 0))}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-400">Total Received</p>
            <p className="text-xl font-extrabold tabular-nums mt-1 text-emerald-700">
              {formatCurrency(payments.filter((p) => p.status === 'active').reduce((s, p) => s + p.amount, 0))}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-400">Unallocated Advance</p>
            <p className="text-xl font-extrabold tabular-nums mt-1 text-sky-700">{formatCurrency(advanceTotal)}</p>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {tabs
          .filter((t) => !t.financeOnly || canAccessFinance)
          .map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                tab === t.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {/* LEDGER */}
      {tab === 'ledger' && canAccessFinance && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Ref #</th>
                  <th className="px-4 py-3 text-left">Particulars</th>
                  <th className="px-4 py-3 text-right">Debit (Billed)</th>
                  <th className="px-4 py-3 text-right">Credit (Paid)</th>
                  <th className="px-4 py-3 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.map((e) => {
                  running += e.debit - e.credit;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(e.entryDate)}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{e.referenceNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-800">{e.particulars}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-rose-700 font-medium">
                        {e.debit > 0 ? formatCurrency(e.debit) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700 font-medium">
                        {e.credit > 0 ? formatCurrency(e.credit) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-slate-900">
                        {formatCurrency(running)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between text-sm">
            <span className="font-semibold">Closing Outstanding Balance (Reconciled)</span>
            <span className="text-lg font-extrabold tabular-nums">{formatCurrency(balance)}</span>
          </div>
        </Card>
      )}

      {/* WORK RECORDS */}
      {tab === 'work' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left">Code</th>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-4 py-2.5 text-left">Item</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  {canAccessFinance && <th className="px-4 py-2.5 text-right">Amount</th>}
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-left">Bill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workEntries.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{w.workCode}</td>
                    <td className="px-4 py-2.5 text-xs">{formatDate(w.workDate)}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{w.itemName}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {w.quantity} {w.unit}
                    </td>
                    {canAccessFinance && (
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {w.amount !== undefined ? formatCurrency(w.amount) : '—'}
                      </td>
                    )}
                    <td className="px-4 py-2.5"><WorkStatusBadge status={w.billingStatus} /></td>
                    <td className="px-4 py-2.5 text-xs font-mono text-slate-500">{w.billNumber || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* BILLS & CHALLANS */}
      {tab === 'bills' && canAccessFinance && (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">Bills</div>
            <div className="divide-y divide-slate-100">
              {bills.map((b) => (
                <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900 text-sm">{b.billNumber}</p>
                    <p className="text-xs text-slate-500">
                      {formatDate(b.periodFrom, 'dd MMM')} – {formatDate(b.periodTo)} • Prev: {formatCurrency(b.previousBalance)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-sm font-bold tabular-nums">{formatCurrency(b.netAmount)}</p>
                      <p className="text-xs text-rose-700 tabular-nums">Due: {formatCurrency(b.balanceDue)}</p>
                    </div>
                    <BillStatusBadge status={b.status} />
                  </div>
                </div>
              ))}
              {!bills.length && <p className="p-6 text-center text-sm text-slate-400">No bills yet.</p>}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">Work Challans</div>
            <div className="divide-y divide-slate-100">
              {challans.map((ch) => (
                <div key={ch.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="font-bold text-slate-900 text-sm">{ch.challanNumber}</p>
                    <p className="text-xs text-slate-500">{formatDate(ch.challanDate)} • {ch.totalItems} items</p>
                  </div>
                  <Badge variant={ch.status === 'billed' ? 'emerald' : 'sky'}>{ch.status}</Badge>
                </div>
              ))}
              {!challans.length && <p className="p-6 text-center text-sm text-slate-400">No challans yet.</p>}
            </div>
          </Card>
        </div>
      )}

      {/* PAYMENTS */}
      {tab === 'payments' && canAccessFinance && (
        <Card className="overflow-hidden">
          <div className="divide-y divide-slate-100">
            {payments.map((p) => (
              <div key={p.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-900 text-sm">{p.receiptNumber}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(p.paymentDate)} • {p.paymentMode.replace('_', ' ').toUpperCase()}
                    {p.notes ? ` • ${p.notes}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className={`font-extrabold tabular-nums text-sm ${p.status === 'reversed' ? 'line-through text-slate-400' : 'text-emerald-700'}`}>
                    {formatCurrency(p.amount)}
                  </p>
                  {p.unallocatedAmount > 0 && <Badge variant="sky">Advance: {formatCurrency(p.unallocatedAmount)}</Badge>}
                </div>
              </div>
            ))}
            {!payments.length && <p className="p-6 text-center text-sm text-slate-400">No payments recorded yet.</p>}
          </div>
        </Card>
      )}

      {/* DUES AGEING */}
      {tab === 'dues' && canAccessFinance && ageing && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-semibold">0–7 Days</p>
            <p className="text-xl font-bold tabular-nums mt-1 text-slate-900">{formatCurrency(ageing.bucket0to7)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-semibold">8–30 Days</p>
            <p className="text-xl font-bold tabular-nums mt-1 text-amber-700">{formatCurrency(ageing.bucket8to30)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-semibold">31–60 Days</p>
            <p className="text-xl font-bold tabular-nums mt-1 text-orange-700">{formatCurrency(ageing.bucket31to60)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-semibold">60+ Days</p>
            <p className="text-xl font-bold tabular-nums mt-1 text-rose-700">{formatCurrency(ageing.bucket60Plus)}</p>
          </Card>
        </div>
      )}

      {/* DETAILS */}
      {tab === 'details' && (
        <Card className="p-5 space-y-4 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-400">Contact Person</p>
              <p className="font-semibold text-slate-900">{customer.contactPerson || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Phone</p>
              <p className="font-semibold text-slate-900">{customer.phone || '—'}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs text-slate-400">Address</p>
              <p className="font-semibold text-slate-900">{customer.address || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Customer Type</p>
              <p className="font-semibold capitalize">{customer.customerType}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Opening Balance (Migration)</p>
              <p className="font-semibold tabular-nums">
                {formatCurrency(customer.openingBalance)} ({formatDate(customer.openingBalanceDate)})
              </p>
            </div>
            {customer.notes && (
              <div className="sm:col-span-2">
                <p className="text-xs text-slate-400">Notes</p>
                <p className="text-slate-700">{customer.notes}</p>
              </div>
            )}
          </div>
          {canAccessFinance && (
            <button
              onClick={() => void handleToggleStatus()}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold hover:bg-slate-50"
            >
              Mark as {customer.status === 'active' ? 'Inactive' : 'Active'}
            </button>
          )}
        </Card>
      )}
    </div>
  );
}
