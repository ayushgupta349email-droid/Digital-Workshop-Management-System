import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Mic,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { format, subMonths, startOfMonth, endOfMonth } from 'date-fns';
import { db } from '../db/database';
import { getAllCustomerBalances } from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate, getCurrentWeekRange, todayISO } from '../lib/utils';
import { Card, PageHeader, StatCard, WorkStatusBadge } from '../components/ui/Primitives';
import type { Bill, Customer, Payment, WorkEntry } from '../types';

export function DashboardPage() {
  const { currentUser, canAccessFinance, dataVersion, settings } = useApp();
  const navigate = useNavigate();

  const [todayWorkCount, setTodayWorkCount] = useState(0);
  const [weekBilled, setWeekBilled] = useState(0);
  const [weekReceived, setWeekReceived] = useState(0);
  const [totalOutstanding, setTotalOutstanding] = useState(0);
  const [unbilledByCustomer, setUnbilledByCustomer] = useState<Array<{ id: string; name: string; count: number; estAmount: number }>>([]);
  const [pendingCustomers, setPendingCustomers] = useState<Array<{ id: string; name: string; due: number; lastPayDate?: string; overdueCount: number }>>([]);
  const [recentWork, setRecentWork] = useState<WorkEntry[]>([]);
  const [monthlyChart, setMonthlyChart] = useState<Array<{ month: string; billed: number; received: number }>>([]);

  useEffect(() => {
    (async () => {
      const today = todayISO();
      const week = getCurrentWeekRange((settings.weekStartDay as 0 | 1 | 2 | 3 | 4 | 5 | 6) ?? 1);
      const [allWork, allBills, allPayments, allCustomers, balances] = await Promise.all([
        db.workEntries.toArray(),
        db.bills.toArray(),
        db.payments.toArray(),
        db.customers.toArray(),
        getAllCustomerBalances(),
      ]);

      const visibleWork = canAccessFinance ? allWork : allWork.filter((w) => w.workerId === currentUser.id);
      setTodayWorkCount(visibleWork.filter((w) => w.workDate === today && w.billingStatus !== 'cancelled').length);
      setRecentWork(
        [...visibleWork]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 6)
      );

      if (!canAccessFinance) return;

      // Distinct metrics: Billed vs Received vs Outstanding (never mixed!)
      const activeBills = allBills.filter((b) => b.status !== 'cancelled' && b.status !== 'draft');
      const activePayments = allPayments.filter((p) => p.status === 'active');

      const wb = activeBills
        .filter((b) => b.billDate >= week.from && b.billDate <= week.to)
        .reduce((s, b) => s + b.netAmount, 0);
      const wr = activePayments
        .filter((p) => p.paymentDate >= week.from && p.paymentDate <= week.to)
        .reduce((s, p) => s + p.amount, 0);
      const totalDue = Object.values(balances).reduce((s, v) => s + Math.max(0, v), 0);

      setWeekBilled(wb);
      setWeekReceived(wr);
      setTotalOutstanding(totalDue);

      // Unbilled work reminders
      const unbilledMap: Record<string, { id: string; name: string; count: number; estAmount: number }> = {};
      for (const w of allWork) {
        if (w.billingStatus !== 'unbilled') continue;
        if (!unbilledMap[w.customerId]) {
          unbilledMap[w.customerId] = { id: w.customerId, name: w.customerName, count: 0, estAmount: 0 };
        }
        unbilledMap[w.customerId].count += 1;
        unbilledMap[w.customerId].estAmount += w.amount ?? 0;
      }
      setUnbilledByCustomer(Object.values(unbilledMap).sort((a, b) => b.count - a.count));

      // Pending payment reminders
      const lastPayByCus: Record<string, string> = {};
      for (const p of activePayments) {
        if (!lastPayByCus[p.customerId] || p.paymentDate > lastPayByCus[p.customerId]) {
          lastPayByCus[p.customerId] = p.paymentDate;
        }
      }
      const overdueCountByCus: Record<string, number> = {};
      for (const b of activeBills) {
        if (b.status === 'overdue') {
          overdueCountByCus[b.customerId] = (overdueCountByCus[b.customerId] ?? 0) + 1;
        }
      }
      const pendingList = allCustomers
        .map((c: Customer) => ({
          id: c.id,
          name: c.name,
          due: balances[c.id] ?? 0,
          lastPayDate: lastPayByCus[c.id],
          overdueCount: overdueCountByCus[c.id] ?? 0,
        }))
        .filter((x) => x.due > 0)
        .sort((a, b) => b.due - a.due);
      setPendingCustomers(pendingList);

      // Monthly Billed vs Received chart (last 4 months)
      const now = new Date();
      const chartData: Array<{ month: string; billed: number; received: number }> = [];
      for (let i = 3; i >= 0; i--) {
        const ref = subMonths(now, i);
        const start = format(startOfMonth(ref), 'yyyy-MM-dd');
        const end = format(endOfMonth(ref), 'yyyy-MM-dd');
        const billedSum = activeBills
          .filter((b: Bill) => b.billDate >= start && b.billDate <= end)
          .reduce((s, b) => s + b.netAmount, 0);
        const recSum = activePayments
          .filter((p: Payment) => p.paymentDate >= start && p.paymentDate <= end)
          .reduce((s, p) => s + p.amount, 0);
        chartData.push({
          month: format(ref, 'MMM yy'),
          billed: Math.round(billedSum),
          received: Math.round(recSum),
        });
      }
      setMonthlyChart(chartData);
    })();
  }, [canAccessFinance, currentUser.id, dataVersion, settings.weekStartDay]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={canAccessFinance ? 'Business Overview' : `Welcome, ${currentUser.fullName.split(' ')[0]}`}
        subtitle={
          canAccessFinance
            ? 'Daily work, weekly billing, payments received and total outstanding dues tracked separately.'
            : 'Record daily workshop jobs using your voice or guided entry.'
        }
        actions={
          <>
            <button
              onClick={() => navigate('/voice')}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-sm px-4 py-2.5 shadow-xs transition-colors"
            >
              <Mic className="w-4 h-4" />
              Record Work (Voice)
            </button>
            {canAccessFinance && (
              <button
                onClick={() => navigate('/billing')}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-4 py-2.5 transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Weekly Billing
              </button>
            )}
          </>
        }
      />

      {/* Worker Simplified View */}
      {!canAccessFinance ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <StatCard
              label="My Entries Today"
              value={todayWorkCount}
              sublabel="Recorded work jobs"
              icon={ClipboardList}
              tone="blue"
              onClick={() => navigate('/work')}
            />
            <StatCard
              label="Quick Action"
              value="Speak Job"
              sublabel="Hindi, Hinglish, English & Gujarati"
              icon={Mic}
              tone="amber"
              onClick={() => navigate('/voice')}
            />
          </div>
          <Card>
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm">My Recent Work Entries</h2>
              <button onClick={() => navigate('/work')} className="text-xs font-semibold text-amber-600 hover:text-amber-700">
                View All
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {recentWork.map((w) => (
                <div key={w.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {w.quantity} {w.unit} × {w.itemName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {w.customerName} • {formatDate(w.workDate)}
                    </p>
                  </div>
                  <WorkStatusBadge status={w.billingStatus} />
                </div>
              ))}
              {!recentWork.length && (
                <p className="px-5 py-8 text-center text-sm text-slate-400">No entries yet. Tap Record Work (Voice) to start.</p>
              )}
            </div>
          </Card>
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              label="Today's Work"
              value={todayWorkCount}
              sublabel="Job entries recorded today"
              icon={ClipboardList}
              tone="blue"
              onClick={() => navigate('/work')}
            />
            <StatCard
              label="This Week's Billing"
              value={formatCurrency(weekBilled)}
              sublabel="Issued bills (excludes drafts)"
              icon={FileSpreadsheet}
              tone="slate"
              onClick={() => navigate('/billing')}
            />
            <StatCard
              label="Payments Received"
              value={formatCurrency(weekReceived)}
              sublabel="Cash / UPI / Bank this week"
              icon={Wallet}
              tone="emerald"
              onClick={() => navigate('/payments')}
            />
            <StatCard
              label="Total Outstanding"
              value={formatCurrency(totalOutstanding)}
              sublabel={`${pendingCustomers.length} customer(s) with dues`}
              icon={TrendingUp}
              tone="rose"
              onClick={() => navigate('/ledger')}
            />
          </div>

          {/* Chart + Reminders */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <Card className="xl:col-span-2 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-bold text-slate-900">Billed vs Payments Received</h2>
                  <p className="text-xs text-slate-500">Monthly comparison (separate financial measures)</p>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyChart} barGap={6}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="month" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                    />
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val)}
                      contentStyle={{ borderRadius: 12, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#f8fafc', fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="billed" name="Billed" fill="#0f172a" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="received" name="Received" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {/* Unbilled Work Reminder */}
            <Card className="p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <h2 className="font-bold text-slate-900 text-sm">Unbilled Work Reminder</h2>
                </div>
                <button
                  onClick={() => navigate('/billing')}
                  className="text-xs font-semibold text-amber-600 hover:text-amber-700 inline-flex items-center gap-1"
                >
                  Bill Now <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-2.5 flex-1">
                {unbilledByCustomer.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => navigate(`/billing?customer=${c.id}`)}
                    className="w-full text-left rounded-xl border border-amber-200/80 bg-amber-50/60 hover:bg-amber-50 px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-amber-800">{c.count} unbilled entry(s)</p>
                    </div>
                    <span className="text-xs font-bold text-slate-700 tabular-nums">
                      {c.estAmount > 0 ? `~${formatCurrency(c.estAmount)}` : 'Needs rate'}
                    </span>
                  </button>
                ))}
                {!unbilledByCustomer.length && (
                  <p className="text-xs text-slate-400 py-8 text-center">All work entries are billed. Great job!</p>
                )}
              </div>
            </Card>
          </div>

          {/* Pending Payment Reminders + Recent Work */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                  <h2 className="font-bold text-slate-900 text-sm">Pending Payment Reminders</h2>
                </div>
                <button
                  onClick={() => navigate('/ledger')}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Open Ledger
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {pendingCustomers.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => navigate(`/customers/${c.id}`)}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {c.name}{' '}
                        {c.overdueCount > 0 && (
                          <span className="ml-1.5 text-[10px] font-bold uppercase bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded-full">
                            {c.overdueCount} overdue
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        Last payment: {c.lastPayDate ? formatDate(c.lastPayDate) : 'No payment yet'}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-rose-700 tabular-nums shrink-0">
                      {formatCurrency(c.due)}
                    </p>
                  </div>
                ))}
                {!pendingCustomers.length && (
                  <p className="px-5 py-8 text-center text-sm text-slate-400">No pending customer dues.</p>
                )}
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-bold text-slate-900 text-sm">Recent Workshop Activity</h2>
                <button
                  onClick={() => navigate('/work')}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  View All
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {recentWork.map((w) => (
                  <div key={w.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {w.quantity} {w.unit} × {w.itemName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {w.customerName} • {formatDate(w.workDate)} • {w.workerName.split(' ')[0]}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {w.amount !== undefined && (
                        <span className="text-xs font-semibold text-slate-700 tabular-nums">
                          {formatCurrency(w.amount)}
                        </span>
                      )}
                      <WorkStatusBadge status={w.billingStatus} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
