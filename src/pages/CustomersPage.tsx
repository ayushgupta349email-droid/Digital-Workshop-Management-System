import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, ChevronRight, Plus, Search, User } from 'lucide-react';
import { db } from '../db/database';
import { createCustomer, getAllCustomerBalances } from '../db/operations';
import { useApp } from '../context/AppContext';
import { formatCurrency, todayISO } from '../lib/utils';
import { Badge, Card, EmptyState, Modal, PageHeader } from '../components/ui/Primitives';
import type { Customer, CustomerType } from '../types';

export function CustomersPage() {
  const { currentUser, canAccessFinance, dataVersion, refreshData, toast } = useApp();
  const navigate = useNavigate();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [unbilledCounts, setUnbilledCounts] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');

  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
    customerType: 'company' as CustomerType,
    openingBalance: '',
    openingBalanceDate: todayISO(),
    notes: '',
  });

  useEffect(() => {
    (async () => {
      const [c, bal, work] = await Promise.all([
        db.customers.toArray(),
        canAccessFinance ? getAllCustomerBalances() : Promise.resolve({}),
        db.workEntries.toArray(),
      ]);
      setCustomers(c.sort((a, b) => a.name.localeCompare(b.name)));
      setBalances(bal);
      const counts: Record<string, number> = {};
      for (const w of work) {
        if (w.billingStatus === 'unbilled') counts[w.customerId] = (counts[w.customerId] ?? 0) + 1;
      }
      setUnbilledCounts(counts);
    })();
  }, [dataVersion, canAccessFinance]);

  const filtered = customers.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      (c.phone ?? '').includes(q)
    );
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      const created = await createCustomer(
        {
          name: form.name,
          contactPerson: form.contactPerson,
          phone: form.phone,
          address: form.address,
          customerType: form.customerType,
          openingBalance: canAccessFinance && form.openingBalance ? Number(form.openingBalance) : 0,
          openingBalanceDate: form.openingBalanceDate,
          notes: form.notes,
        },
        currentUser
      );
      toast(`Customer ${created.customerCode} (${created.name}) created`, 'success');
      setForm({
        name: '',
        contactPerson: '',
        phone: '',
        address: '',
        customerType: 'company',
        openingBalance: '',
        openingBalanceDate: todayISO(),
        notes: '',
      });
      setOpenAdd(false);
      refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create customer', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        subtitle="Individual profiles with complete work history, bills, payments, dues & account ledgers."
        actions={
          <button
            onClick={() => setOpenAdd(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm px-4 py-2.5"
          >
            <Plus className="w-4 h-4" /> Add Customer
          </button>
        }
      />

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, code, or phone..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="active">Active Customers</option>
          <option value="inactive">Inactive</option>
          <option value="all">All</option>
        </select>
      </Card>

      {filtered.length ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => {
            const bal = balances[c.id] ?? 0;
            const unbilled = unbilledCounts[c.id] ?? 0;
            return (
              <Card
                key={c.id}
                className="p-5 hover:border-slate-300 hover:shadow-sm cursor-pointer transition-all flex flex-col justify-between gap-4"
              >
                <div onClick={() => navigate(`/customers/${c.id}`)} className="flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        {c.customerType === 'company' ? <Building2 className="w-5 h-5" /> : <User className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{c.name}</p>
                        <p className="text-xs text-slate-500 font-mono">{c.customerCode}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  </div>

                  <div className="mt-3 text-xs text-slate-500 space-y-0.5">
                    {c.contactPerson && <p>Contact: {c.contactPerson}</p>}
                    {c.phone && <p>Phone: {c.phone}</p>}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex gap-1.5">
                      {unbilled > 0 && <Badge variant="amber">{unbilled} unbilled</Badge>}
                      {c.status === 'inactive' && <Badge variant="slate">Inactive</Badge>}
                    </div>
                    {canAccessFinance && (
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase text-slate-400">
                          {bal > 0 ? 'Balance Due' : bal < 0 ? 'Advance Credit' : 'Settled'}
                        </p>
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            bal > 0 ? 'text-rose-700' : bal < 0 ? 'text-sky-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(Math.abs(bal))}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={Building2}
            title="No customers found"
            description="Create a customer profile to start tracking work, bills, and balances."
          />
        </Card>
      )}

      <Modal
        open={openAdd}
        onClose={() => setOpenAdd(false)}
        title="Add New Customer"
        subtitle="You can enter an opening balance from your old physical diary."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Person / Business Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="e.g. Desai Earthmovers"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Customer Type</label>
              <select
                value={form.customerType}
                onChange={(e) => setForm({ ...form, customerType: e.target.value as CustomerType })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="company">Company / Business</option>
                <option value="individual">Individual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Person</label>
              <input
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Address</label>
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {canAccessFinance && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Opening Balance (₹ from diary)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    placeholder="0 (use - for advance)"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Migration / Opening Date</label>
                  <input
                    type="date"
                    value={form.openingBalanceDate}
                    onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpenAdd(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              Save Customer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
