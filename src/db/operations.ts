import { db, DEFAULT_SETTINGS } from './database';
import type {
  Adjustment,
  AgeingBuckets,
  AllocationMode,
  AuditLog,
  Bill,
  BillStatus,
  BusinessSettings,
  Challan,
  Customer,
  CustomerType,
  DocumentLineItem,
  InventoryItem,
  InventoryStatus,
  LedgerEntry,
  Payment,
  PaymentAllocation,
  PaymentMode,
  UserProfile,
  WorkEntry,
  WorkshopItem,
} from '../types';
import { addDaysISO, daysBetween, nowISO, round2, todayISO, uid } from '../lib/utils';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

// ============================================================================
// Internal Helpers: Sequences, Audit, Sync Queue
// ============================================================================

async function nextNumber(docType: string, prefix: string, defaultPad = 5): Promise<string> {
  const existing = await db.sequences.get(docType);
  const nextVal = (existing?.lastValue ?? 0) + 1;
  const padding = existing?.padding ?? defaultPad;
  await db.sequences.put({ docType, lastValue: nextVal, padding });
  return `${prefix}-${String(nextVal).padStart(padding, '0')}`;
}

async function getSettingsSafe(): Promise<BusinessSettings> {
  return (await db.settings.get(1)) ?? DEFAULT_SETTINGS;
}

async function logAudit(params: {
  entityType: string;
  entityId?: string;
  entityLabel?: string;
  action: AuditLog['action'];
  reason?: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  actor: UserProfile;
}): Promise<void> {
  const entry: AuditLog = {
    id: uid(),
    entityType: params.entityType,
    entityId: params.entityId,
    entityLabel: params.entityLabel,
    action: params.action,
    reason: params.reason,
    oldValues: params.oldValues,
    newValues: params.newValues,
    performedBy: params.actor.id,
    performedByName: params.actor.fullName,
    createdAt: nowISO(),
  };
  await db.auditLogs.put(entry);
}

async function enqueueSync(
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>,
  idempotencyKey = uid()
): Promise<void> {
  if (!isSupabaseConfigured) return;
  await db.syncQueue.add({
    entityType,
    entityId,
    operation: 'upsert',
    payload,
    idempotencyKey,
    status: 'pending',
    createdAt: nowISO(),
    attempts: 0,
  });
}

// ============================================================================
// Ledger Balance & Ageing Engine (Single Source of Truth)
// ============================================================================

export async function getCustomerBalance(customerId: string, asOfDate?: string): Promise<number> {
  const entries = await db.ledgerEntries.where('customerId').equals(customerId).toArray();
  const filtered = asOfDate ? entries.filter((e) => e.entryDate <= asOfDate) : entries;
  const total = filtered.reduce((sum, e) => sum + e.debit - e.credit, 0);
  return round2(total);
}

export async function getAllCustomerBalances(asOfDate?: string): Promise<Record<string, number>> {
  const entries = await db.ledgerEntries.toArray();
  const map: Record<string, number> = {};
  for (const e of entries) {
    if (asOfDate && e.entryDate > asOfDate) continue;
    map[e.customerId] = round2((map[e.customerId] ?? 0) + e.debit - e.credit);
  }
  return map;
}

export function computeBillDisplayStatus(bill: Bill, today = todayISO()): BillStatus {
  if (bill.status === 'cancelled') return 'cancelled';
  if (bill.status === 'draft') return 'draft';
  if (bill.balanceDue <= 0.005) return 'paid';
  if (bill.dueDate < today) return 'overdue';
  if (bill.paidAmount > 0) return 'partially_paid';
  return 'issued';
}

export async function refreshBillDerivedStatuses(): Promise<void> {
  const bills = await db.bills.toArray();
  const today = todayISO();
  const updates: Bill[] = [];
  for (const b of bills) {
    if (b.status === 'cancelled' || b.status === 'draft') continue;
    const expected = computeBillDisplayStatus(b, today);
    if (expected !== b.status) {
      updates.push({ ...b, status: expected });
    }
  }
  if (updates.length) await db.bills.bulkPut(updates);
}

export function calculateAgeingBuckets(
  customer: Customer,
  customerBills: Bill[],
  unallocatedAdvance: number,
  today = todayISO()
): AgeingBuckets {
  const buckets: AgeingBuckets = {
    bucket0to7: 0,
    bucket8to30: 0,
    bucket31to60: 0,
    bucket60Plus: 0,
    total: 0,
  };

  const add = (daysOld: number, amt: number) => {
    if (amt <= 0) return;
    if (daysOld <= 7) buckets.bucket0to7 = round2(buckets.bucket0to7 + amt);
    else if (daysOld <= 30) buckets.bucket8to30 = round2(buckets.bucket8to30 + amt);
    else if (daysOld <= 60) buckets.bucket31to60 = round2(buckets.bucket31to60 + amt);
    else buckets.bucket60Plus = round2(buckets.bucket60Plus + amt);
    buckets.total = round2(buckets.total + amt);
  };

  // Opening balance aged from migration date
  if (customer.openingBalance > 0) {
    add(daysBetween(customer.openingBalanceDate, today), customer.openingBalance);
  }

  // Unpaid issued bills
  for (const b of customerBills) {
    if (b.status === 'draft' || b.status === 'cancelled' || b.balanceDue <= 0) continue;
    add(Math.max(0, daysBetween(b.billDate, today)), b.balanceDue);
  }

  // Subtract unallocated advance from oldest bucket first for net ageing visibility
  let remainingAdv = Math.max(0, unallocatedAdvance);
  if (remainingAdv > 0) {
    const order: Array<keyof AgeingBuckets> = ['bucket60Plus', 'bucket31to60', 'bucket8to30', 'bucket0to7'];
    for (const k of order) {
      if (remainingAdv <= 0) break;
      const cut = Math.min(buckets[k], remainingAdv);
      buckets[k] = round2(buckets[k] - cut);
      buckets.total = round2(buckets.total - cut);
      remainingAdv = round2(remainingAdv - cut);
    }
  }

  return buckets;
}

// ============================================================================
// Customers
// ============================================================================

export async function createCustomer(
  input: {
    name: string;
    contactPerson?: string;
    phone?: string;
    address?: string;
    customerType: CustomerType;
    openingBalance?: number;
    openingBalanceDate?: string;
    billingCycle?: string;
    notes?: string;
  },
  actor: UserProfile
): Promise<Customer> {
  const settings = await getSettingsSafe();
  const customerCode = await nextNumber('customer', settings.customerPrefix, 4);
  const id = uid();
  const opening = round2(input.openingBalance ?? 0);
  const openingDate = input.openingBalanceDate || todayISO();
  const now = nowISO();

  const customer: Customer = {
    id,
    customerCode,
    name: input.name.trim(),
    contactPerson: input.contactPerson?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    address: input.address?.trim() || undefined,
    customerType: input.customerType,
    openingBalance: opening,
    openingBalanceDate: openingDate,
    billingCycle: input.billingCycle || settings.defaultBillingCycle,
    status: 'active',
    notes: input.notes?.trim() || undefined,
    syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction('rw', [db.customers, db.ledgerEntries, db.auditLogs, db.syncQueue], async () => {
    await db.customers.put(customer);
    if (opening !== 0) {
      const ledger: LedgerEntry = {
        id: uid(),
        customerId: id,
        entryDate: openingDate,
        entryType: 'opening_balance',
        referenceType: 'customer',
        referenceId: id,
        referenceNumber: customerCode,
        particulars: opening > 0 ? 'Opening balance (receivable from diary)' : 'Opening advance balance',
        debit: opening > 0 ? opening : 0,
        credit: opening < 0 ? Math.abs(opening) : 0,
        createdBy: actor.id,
        createdByName: actor.fullName,
        createdAt: now,
      };
      await db.ledgerEntries.put(ledger);
    }
    await logAudit({
      entityType: 'customer',
      entityId: id,
      entityLabel: customer.name,
      action: opening !== 0 ? 'migrate' : 'create',
      reason: opening !== 0 ? `Customer created with opening balance ₹${opening}` : 'Customer created',
      newValues: { customerCode, name: customer.name, openingBalance: opening },
      actor,
    });
    await enqueueSync('customers', id, { ...customer });
  });

  return customer;
}

export async function updateCustomer(
  id: string,
  updates: Partial<Pick<Customer, 'name' | 'contactPerson' | 'phone' | 'address' | 'customerType' | 'billingCycle' | 'status' | 'notes'>>,
  actor: UserProfile
): Promise<Customer> {
  const existing = await db.customers.get(id);
  if (!existing) throw new Error('Customer not found');
  const next: Customer = {
    ...existing,
    ...updates,
    name: (updates.name ?? existing.name).trim(),
    syncState: isSupabaseConfigured ? 'pending_sync' : existing.syncState,
    updatedAt: nowISO(),
  };
  await db.transaction('rw', [db.customers, db.workEntries, db.auditLogs], async () => {
    await db.customers.put(next);
    if (updates.name && updates.name.trim() !== existing.name) {
      await db.workEntries.where('customerId').equals(id).modify({ customerName: next.name });
    }
    await logAudit({
      entityType: 'customer',
      entityId: id,
      entityLabel: next.name,
      action: 'update',
      oldValues: { name: existing.name, phone: existing.phone, status: existing.status },
      newValues: { name: next.name, phone: next.phone, status: next.status },
      actor,
    });
  });
  return next;
}

// ============================================================================
// Items Directory
// ============================================================================

export async function saveItem(
  input: {
    id?: string;
    name: string;
    category: string;
    defaultUnit: string;
    defaultRate?: number;
    aliases?: string[];
    isActive?: boolean;
    notes?: string;
  },
  actor: UserProfile
): Promise<WorkshopItem> {
  const now = nowISO();
  const existing = input.id ? await db.items.get(input.id) : undefined;
  const item: WorkshopItem = {
    id: existing?.id ?? uid(),
    name: input.name.trim(),
    category: input.category.trim() || 'Hydraulic',
    defaultUnit: input.defaultUnit.trim() || 'pcs',
    defaultRate: input.defaultRate !== undefined && Number.isFinite(input.defaultRate) ? round2(input.defaultRate) : undefined,
    aliases: input.aliases ?? existing?.aliases ?? [],
    isActive: input.isActive ?? existing?.isActive ?? true,
    notes: input.notes?.trim() || undefined,
    syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.items.put(item);
  await logAudit({
    entityType: 'item',
    entityId: item.id,
    entityLabel: item.name,
    action: existing ? 'update' : 'create',
    oldValues: existing ? { defaultRate: existing.defaultRate, defaultUnit: existing.defaultUnit } : undefined,
    newValues: { defaultRate: item.defaultRate, defaultUnit: item.defaultUnit, isActive: item.isActive },
    actor,
  });
  return item;
}

// ============================================================================
// Work Entries
// ============================================================================

export async function createWorkEntries(
  entries: Array<{
    customerId: string;
    itemId?: string;
    itemName: string;
    quantity: number;
    unit: string;
    rate?: number;
    amount?: number;
    description?: string;
    workDate?: string;
    recordedVia: 'voice_natural' | 'voice_guided' | 'manual';
    voiceTranscript?: string;
  }>,
  actor: UserProfile
): Promise<WorkEntry[]> {
  const settings = await getSettingsSafe();
  const created: WorkEntry[] = [];
  const now = nowISO();

  await db.transaction('rw', [db.workEntries, db.customers, db.sequences, db.auditLogs, db.syncQueue], async () => {
    for (const input of entries) {
      const customer = await db.customers.get(input.customerId);
      if (!customer) throw new Error('Customer not found');
      const qty = Number(input.quantity);
      if (!(qty > 0)) throw new Error('Quantity must be greater than zero');

      const rate = input.rate !== undefined && Number.isFinite(input.rate) ? round2(input.rate) : undefined;
      const amount =
        input.amount !== undefined && Number.isFinite(input.amount)
          ? round2(input.amount)
          : rate !== undefined
          ? round2(rate * qty)
          : undefined;

      const workCode = await nextNumber('work', settings.workPrefix, 5);
      const id = uid();
      const idempotencyKey = uid();

      const work: WorkEntry = {
        id,
        workCode,
        customerId: customer.id,
        customerName: customer.name,
        itemId: input.itemId,
        itemName: input.itemName.trim(),
        quantity: qty,
        unit: input.unit.trim() || 'pcs',
        rate,
        amount,
        description: input.description?.trim() || undefined,
        workDate: input.workDate || todayISO(),
        recordedAt: now,
        recordedVia: input.recordedVia,
        voiceTranscript: input.voiceTranscript,
        workerId: actor.id,
        workerName: actor.fullName,
        billingStatus: 'unbilled',
        syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      };
      await db.workEntries.put(work);
      await logAudit({
        entityType: 'work_entry',
        entityId: id,
        entityLabel: `${workCode} (${customer.name})`,
        action: 'create',
        newValues: { itemName: work.itemName, quantity: work.quantity, unit: work.unit, rate, amount, via: work.recordedVia },
        actor,
      });
      await enqueueSync('work_entries', id, { ...work }, idempotencyKey);
      created.push(work);
    }
  });

  return created;
}

export async function updateWorkEntry(
  id: string,
  updates: Partial<Pick<WorkEntry, 'itemName' | 'quantity' | 'unit' | 'rate' | 'amount' | 'description' | 'workDate'>>,
  actor: UserProfile,
  reason?: string
): Promise<WorkEntry> {
  const existing = await db.workEntries.get(id);
  if (!existing) throw new Error('Work entry not found');
  if (existing.billingStatus === 'billed') {
    throw new Error('Cannot edit a billed work entry. Cancel the bill or issue an adjustment instead.');
  }
  if (existing.billingStatus === 'cancelled') {
    throw new Error('Cannot edit a cancelled work entry.');
  }

  const quantity = updates.quantity !== undefined ? Number(updates.quantity) : existing.quantity;
  const rate =
    updates.rate !== undefined
      ? Number.isFinite(updates.rate)
        ? round2(updates.rate)
        : undefined
      : existing.rate;
  const amount =
    updates.amount !== undefined && Number.isFinite(updates.amount)
      ? round2(updates.amount)
      : rate !== undefined
      ? round2(rate * quantity)
      : undefined;

  const updated: WorkEntry = {
    ...existing,
    ...updates,
    quantity,
    rate,
    amount,
    syncState: isSupabaseConfigured ? 'pending_sync' : existing.syncState,
    updatedAt: nowISO(),
  };

  await db.transaction('rw', [db.workEntries, db.auditLogs], async () => {
    await db.workEntries.put(updated);
    await logAudit({
      entityType: 'work_entry',
      entityId: id,
      entityLabel: existing.workCode,
      action: 'update',
      reason: reason || 'Work entry updated',
      oldValues: { itemName: existing.itemName, quantity: existing.quantity, rate: existing.rate, amount: existing.amount },
      newValues: { itemName: updated.itemName, quantity: updated.quantity, rate: updated.rate, amount: updated.amount },
      actor,
    });
  });

  return updated;
}

export async function cancelWorkEntry(id: string, reason: string, actor: UserProfile): Promise<void> {
  const existing = await db.workEntries.get(id);
  if (!existing) throw new Error('Work entry not found');
  if (existing.billingStatus === 'billed') {
    throw new Error('Cannot cancel a billed work entry directly. Cancel the bill first.');
  }
  if (!reason.trim()) throw new Error('Cancellation reason is required');

  await db.transaction('rw', [db.workEntries, db.auditLogs], async () => {
    await db.workEntries.put({
      ...existing,
      billingStatus: 'cancelled',
      cancelReason: reason.trim(),
      updatedAt: nowISO(),
    });
    await logAudit({
      entityType: 'work_entry',
      entityId: id,
      entityLabel: existing.workCode,
      action: 'cancel',
      reason: reason.trim(),
      oldValues: { billingStatus: existing.billingStatus },
      newValues: { billingStatus: 'cancelled' },
      actor,
    });
  });
}

// ============================================================================
// Challans
// ============================================================================

export async function createChallan(
  input: {
    customerId: string;
    workEntryIds: string[];
    periodFrom: string;
    periodTo: string;
    showAmounts: boolean;
    notes?: string;
  },
  actor: UserProfile
): Promise<Challan> {
  const settings = await getSettingsSafe();
  const customer = await db.customers.get(input.customerId);
  if (!customer) throw new Error('Customer not found');
  const entries = (await db.workEntries.bulkGet(input.workEntryIds)).filter((w): w is WorkEntry => Boolean(w));
  if (!entries.length) throw new Error('Select at least one work entry for the challan');

  const challanNumber = await nextNumber('challan', settings.challanPrefix, 5);
  const id = uid();
  const items: DocumentLineItem[] = entries.map((w) => ({
    workEntryId: w.id,
    itemName: w.itemName,
    quantity: w.quantity,
    unit: w.unit,
    rate: w.rate ?? 0,
    amount: w.amount ?? 0,
    workDate: w.workDate,
    description: w.description,
  }));
  const totalItems = round2(items.reduce((s, i) => s + i.quantity, 0));
  const totalAmount = round2(items.reduce((s, i) => s + i.amount, 0));
  const now = nowISO();

  const challan: Challan = {
    id,
    challanNumber,
    customerId: customer.id,
    customerName: customer.name,
    periodFrom: input.periodFrom,
    periodTo: input.periodTo,
    challanDate: todayISO(),
    showAmounts: input.showAmounts,
    items,
    totalItems,
    totalAmount,
    notes: input.notes?.trim() || undefined,
    status: 'issued',
    syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
    createdBy: actor.id,
    createdByName: actor.fullName,
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction('rw', [db.challans, db.workEntries, db.auditLogs], async () => {
    await db.challans.put(challan);
    for (const w of entries) {
      await db.workEntries.put({ ...w, challanId: id, challanNumber, updatedAt: now });
    }
    await logAudit({
      entityType: 'challan',
      entityId: id,
      entityLabel: challanNumber,
      action: 'create',
      newValues: { customer: customer.name, totalItems, itemCount: items.length },
      actor,
    });
  });

  return challan;
}

// ============================================================================
// Bills (Immutable Snapshot + Separate Carry-Forward Balance)
// ============================================================================

export async function generateBill(
  input: {
    customerId: string;
    workEntries: Array<{ workEntryId: string; rate: number }>;
    periodFrom: string;
    periodTo: string;
    billDate?: string;
    dueDays?: number;
    discount?: number;
    adjustment?: number;
    taxRate?: number;
    notes?: string;
    issueImmediately: boolean;
  },
  actor: UserProfile
): Promise<Bill> {
  const settings = await getSettingsSafe();
  const customer = await db.customers.get(input.customerId);
  if (!customer) throw new Error('Customer not found');
  if (!input.workEntries.length) throw new Error('Select at least one unbilled work entry');

  const id = uid();
  const idempotencyKey = uid();
  const billDate = input.billDate || todayISO();
  const dueDate = addDaysISO(billDate, input.dueDays ?? settings.defaultDueDays);
  const now = nowISO();

  let createdBill!: Bill;

  await db.transaction(
    'rw',
    [db.bills, db.workEntries, db.challans, db.ledgerEntries, db.sequences, db.auditLogs, db.syncQueue],
    async () => {
      const lineItems: DocumentLineItem[] = [];
      const workDocs: WorkEntry[] = [];

      for (const req of input.workEntries) {
        const w = await db.workEntries.get(req.workEntryId);
        if (!w) throw new Error('Work entry not found');
        if (w.customerId !== customer.id) throw new Error('Work entries must belong to the same customer');
        if (w.billingStatus === 'billed') {
          throw new Error(`Work entry ${w.workCode} is already billed (${w.billNumber}). Double-billing prevented.`);
        }
        if (w.billingStatus === 'cancelled') {
          throw new Error(`Work entry ${w.workCode} is cancelled.`);
        }
        const rate = round2(req.rate);
        if (rate < 0) throw new Error('Rate cannot be negative');
        const amount = round2(w.quantity * rate);

        lineItems.push({
          workEntryId: w.id,
          itemName: w.itemName,
          quantity: w.quantity,
          unit: w.unit,
          rate,
          amount,
          workDate: w.workDate,
          description: w.description,
        });
        workDocs.push({ ...w, rate, amount });
      }

      const subtotal = round2(lineItems.reduce((s, i) => s + i.amount, 0));
      const discount = round2(Math.max(0, input.discount ?? 0));
      const adjustment = round2(input.adjustment ?? 0);
      const taxableBase = Math.max(0, subtotal - discount + adjustment);
      const taxRate = settings.enableTax ? round2(input.taxRate ?? settings.defaultTaxRate) : 0;
      const taxAmount = settings.enableTax ? round2((taxableBase * taxRate) / 100) : 0;
      const netAmount = round2(taxableBase + taxAmount);

      // CRITICAL: Previous balance is read from ledger right before this bill.
      // It is displayed on the bill as carried-forward liability, NOT debited again!
      const previousBalance = await getCustomerBalance(customer.id);
      const totalPayable = round2(previousBalance + netAmount);
      const billNumber = await nextNumber('bill', settings.billPrefix, 5);

      const bill: Bill = {
        id,
        billNumber,
        customerId: customer.id,
        customerName: customer.name,
        billDate,
        periodFrom: input.periodFrom,
        periodTo: input.periodTo,
        dueDate,
        items: lineItems,
        subtotal,
        discount,
        adjustment,
        taxRate,
        taxAmount,
        netAmount,
        previousBalance,
        totalPayable,
        paidAmount: 0,
        balanceDue: netAmount,
        status: input.issueImmediately ? 'issued' : 'draft',
        notes: input.notes?.trim() || undefined,
        issuedAt: input.issueImmediately ? now : undefined,
        issuedBy: input.issueImmediately ? actor.id : undefined,
        syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
        idempotencyKey,
        createdBy: actor.id,
        createdByName: actor.fullName,
        createdAt: now,
        updatedAt: now,
      };

      await db.bills.put(bill);

      for (const w of workDocs) {
        await db.workEntries.put({
          ...w,
          billingStatus: input.issueImmediately ? 'billed' : 'selected',
          billId: id,
          billNumber,
          updatedAt: now,
        });
        if (w.challanId && input.issueImmediately) {
          const ch = await db.challans.get(w.challanId);
          if (ch && ch.status !== 'cancelled') {
            await db.challans.put({ ...ch, status: 'billed', billId: id, billNumber, updatedAt: now });
          }
        }
      }

      if (input.issueImmediately) {
        const ledger: LedgerEntry = {
          id: uid(),
          customerId: customer.id,
          entryDate: billDate,
          entryType: 'bill',
          referenceType: 'bill',
          referenceId: id,
          referenceNumber: billNumber,
          particulars: `Bill ${billNumber} (${input.periodFrom} to ${input.periodTo})`,
          debit: netAmount,
          credit: 0,
          notes: previousBalance > 0 ? `Previous balance carried forward: ₹${previousBalance}` : undefined,
          createdBy: actor.id,
          createdByName: actor.fullName,
          createdAt: now,
        };
        await db.ledgerEntries.put(ledger);
      }

      await logAudit({
        entityType: 'bill',
        entityId: id,
        entityLabel: billNumber,
        action: input.issueImmediately ? 'issue' : 'create',
        reason: input.issueImmediately ? 'Weekly bill generated & issued' : 'Draft bill created',
        newValues: { customer: customer.name, netAmount, previousBalance, totalPayable, itemCount: lineItems.length },
        actor,
      });

      await enqueueSync('bills', id, { ...bill }, idempotencyKey);
      createdBill = bill;
    }
  );

  return createdBill;
}

export async function issueDraftBill(billId: string, actor: UserProfile): Promise<Bill> {
  const bill = await db.bills.get(billId);
  if (!bill) throw new Error('Bill not found');
  if (bill.status !== 'draft') throw new Error('Only draft bills can be issued');

  const now = nowISO();
  let updated!: Bill;

  await db.transaction('rw', [db.bills, db.workEntries, db.ledgerEntries, db.auditLogs], async () => {
    const previousBalance = await getCustomerBalance(bill.customerId);
    updated = {
      ...bill,
      previousBalance,
      totalPayable: round2(previousBalance + bill.netAmount),
      status: 'issued',
      issuedAt: now,
      issuedBy: actor.id,
      updatedAt: now,
    };
    await db.bills.put(updated);

    await db.workEntries.where('billId').equals(billId).modify({
      billingStatus: 'billed',
      updatedAt: now,
    });

    await db.ledgerEntries.put({
      id: uid(),
      customerId: bill.customerId,
      entryDate: bill.billDate,
      entryType: 'bill',
      referenceType: 'bill',
      referenceId: bill.id,
      referenceNumber: bill.billNumber,
      particulars: `Bill ${bill.billNumber} (${bill.periodFrom} to ${bill.periodTo})`,
      debit: bill.netAmount,
      credit: 0,
      createdBy: actor.id,
      createdByName: actor.fullName,
      createdAt: now,
    });

    await logAudit({
      entityType: 'bill',
      entityId: bill.id,
      entityLabel: bill.billNumber,
      action: 'issue',
      reason: 'Draft bill issued',
      newValues: { netAmount: bill.netAmount, previousBalance },
      actor,
    });
  });

  return updated;
}

export async function cancelBill(billId: string, reason: string, actor: UserProfile): Promise<void> {
  if (!reason.trim()) throw new Error('Cancellation reason is required');
  const bill = await db.bills.get(billId);
  if (!bill) throw new Error('Bill not found');
  if (bill.status === 'cancelled') throw new Error('Bill is already cancelled');

  const now = nowISO();
  await db.transaction(
    'rw',
    [db.bills, db.workEntries, db.paymentAllocations, db.payments, db.ledgerEntries, db.auditLogs],
    async () => {
      const wasIssued = bill.status !== 'draft';

      // Release linked work entries back to unbilled
      await db.workEntries.where('billId').equals(billId).modify({
        billingStatus: 'unbilled',
        billId: undefined,
        billNumber: undefined,
        updatedAt: now,
      });

      // Reverse any payment allocations on this bill -> move back to unallocated advance!
      const allocs = await db.paymentAllocations.where('billId').equals(billId).toArray();
      for (const al of allocs) {
        if (al.isReversed) continue;
        await db.paymentAllocations.put({ ...al, isReversed: true });
        const pay = await db.payments.get(al.paymentId);
        if (pay && pay.status === 'active') {
          await db.payments.put({
            ...pay,
            unallocatedAmount: round2(pay.unallocatedAmount + al.amount),
            updatedAt: now,
          });
        }
      }

      // Create reversal entry in ledger (never delete original bill entry!)
      if (wasIssued) {
        await db.ledgerEntries.put({
          id: uid(),
          customerId: bill.customerId,
          entryDate: todayISO(),
          entryType: 'bill_reversal',
          referenceType: 'bill',
          referenceId: bill.id,
          referenceNumber: bill.billNumber,
          particulars: `Bill Cancelled: ${bill.billNumber} (${reason.trim()})`,
          debit: 0,
          credit: bill.netAmount,
          createdBy: actor.id,
          createdByName: actor.fullName,
          createdAt: now,
        });
      }

      await db.bills.put({
        ...bill,
        status: 'cancelled',
        paidAmount: 0,
        balanceDue: 0,
        cancelReason: reason.trim(),
        cancelledAt: now,
        cancelledBy: actor.id,
        updatedAt: now,
      });

      await logAudit({
        entityType: 'bill',
        entityId: bill.id,
        entityLabel: bill.billNumber,
        action: 'cancel',
        reason: reason.trim(),
        oldValues: { status: bill.status, netAmount: bill.netAmount, paidAmount: bill.paidAmount },
        newValues: { status: 'cancelled' },
        actor,
      });
    }
  );
}

// ============================================================================
// Payments, Allocations & Reversals
// ============================================================================

export async function recordPayment(
  input: {
    customerId: string;
    amount: number;
    paymentDate?: string;
    paymentMode: PaymentMode;
    allocationMode: AllocationMode;
    targetBillId?: string;
    referenceNumber?: string;
    notes?: string;
    recordedVia?: 'manual' | 'voice';
  },
  actor: UserProfile
): Promise<{ payment: Payment; allocations: PaymentAllocation[] }> {
  const settings = await getSettingsSafe();
  const customer = await db.customers.get(input.customerId);
  if (!customer) throw new Error('Customer not found');
  const amount = round2(Number(input.amount));
  if (!(amount > 0)) throw new Error('Payment amount must be greater than zero');

  const paymentDate = input.paymentDate || todayISO();
  const now = nowISO();
  const id = uid();
  const idempotencyKey = uid();

  let savedPayment!: Payment;
  const savedAllocations: PaymentAllocation[] = [];

  await db.transaction(
    'rw',
    [db.payments, db.paymentAllocations, db.bills, db.ledgerEntries, db.sequences, db.auditLogs, db.syncQueue],
    async () => {
      const receiptNumber = await nextNumber('receipt', settings.receiptPrefix, 5);
      let remaining = amount;
      const allocBillRefs: string[] = [];

      if (input.allocationMode === 'specific' && input.targetBillId) {
        const bill = await db.bills.get(input.targetBillId);
        if (bill && bill.status !== 'cancelled' && bill.status !== 'draft' && bill.balanceDue > 0) {
          const apply = round2(Math.min(remaining, bill.balanceDue));
          if (apply > 0) {
            const al: PaymentAllocation = {
              id: uid(),
              paymentId: id,
              billId: bill.id,
              billNumber: bill.billNumber,
              amount: apply,
              isReversed: false,
              createdAt: now,
            };
            await db.paymentAllocations.put(al);
            savedAllocations.push(al);
            allocBillRefs.push(bill.billNumber);

            const newPaid = round2(bill.paidAmount + apply);
            const newDue = round2(Math.max(0, bill.netAmount - newPaid));
            const updatedBill: Bill = {
              ...bill,
              paidAmount: newPaid,
              balanceDue: newDue,
              updatedAt: now,
            };
            updatedBill.status = computeBillDisplayStatus(updatedBill);
            await db.bills.put(updatedBill);
            remaining = round2(remaining - apply);
          }
        }
      } else if (input.allocationMode === 'fifo') {
        const customerBills = (await db.bills.where('customerId').equals(customer.id).toArray())
          .filter((b) => b.status !== 'cancelled' && b.status !== 'draft' && b.balanceDue > 0)
          .sort((a, b) => a.billDate.localeCompare(b.billDate) || a.createdAt.localeCompare(b.createdAt));

        for (const bill of customerBills) {
          if (remaining <= 0) break;
          const apply = round2(Math.min(remaining, bill.balanceDue));
          if (apply <= 0) continue;

          const al: PaymentAllocation = {
            id: uid(),
            paymentId: id,
            billId: bill.id,
            billNumber: bill.billNumber,
            amount: apply,
            isReversed: false,
            createdAt: now,
          };
          await db.paymentAllocations.put(al);
          savedAllocations.push(al);
          allocBillRefs.push(bill.billNumber);

          const newPaid = round2(bill.paidAmount + apply);
          const newDue = round2(Math.max(0, bill.netAmount - newPaid));
          const updatedBill: Bill = {
            ...bill,
            paidAmount: newPaid,
            balanceDue: newDue,
            updatedAt: now,
          };
          updatedBill.status = computeBillDisplayStatus(updatedBill);
          await db.bills.put(updatedBill);
          remaining = round2(remaining - apply);
        }
      }

      const payment: Payment = {
        id,
        receiptNumber,
        customerId: customer.id,
        customerName: customer.name,
        amount,
        unallocatedAmount: remaining,
        paymentDate,
        paymentMode: input.paymentMode,
        allocationMode: input.allocationMode,
        referenceNumber: input.referenceNumber?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        recordedVia: input.recordedVia ?? 'manual',
        status: 'active',
        syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
        idempotencyKey,
        recordedBy: actor.id,
        recordedByName: actor.fullName,
        createdAt: now,
        updatedAt: now,
      };
      await db.payments.put(payment);

      const modeLabel = input.paymentMode.replace('_', ' ').toUpperCase();
      const refText = allocBillRefs.length ? ` (${allocBillRefs.join(', ')})` : remaining === amount ? ' (Unallocated Advance)' : '';
      await db.ledgerEntries.put({
        id: uid(),
        customerId: customer.id,
        entryDate: paymentDate,
        entryType: 'payment',
        referenceType: 'payment',
        referenceId: id,
        referenceNumber: receiptNumber,
        particulars: `Payment received — ${modeLabel}${refText}`,
        debit: 0,
        credit: amount,
        notes: input.referenceNumber ? `Ref: ${input.referenceNumber}` : undefined,
        createdBy: actor.id,
        createdByName: actor.fullName,
        createdAt: now,
      });

      await logAudit({
        entityType: 'payment',
        entityId: id,
        entityLabel: receiptNumber,
        action: 'create',
        reason: input.notes || 'Payment recorded',
        newValues: { customer: customer.name, amount, mode: input.paymentMode, allocationMode: input.allocationMode, unallocated: remaining },
        actor,
      });

      await enqueueSync('payments', id, { ...payment }, idempotencyKey);
      savedPayment = payment;
    }
  );

  return { payment: savedPayment, allocations: savedAllocations };
}

export async function allocateAdvanceToBill(
  paymentId: string,
  billId: string,
  amountToApply: number,
  actor: UserProfile
): Promise<void> {
  const pay = await db.payments.get(paymentId);
  const bill = await db.bills.get(billId);
  if (!pay || pay.status !== 'active') throw new Error('Active payment not found');
  if (!bill || bill.status === 'cancelled' || bill.status === 'draft') throw new Error('Valid issued bill required');

  const apply = round2(Math.min(amountToApply, pay.unallocatedAmount, bill.balanceDue));
  if (!(apply > 0)) throw new Error('Allocation amount must be positive and within available balance');
  const now = nowISO();

  await db.transaction('rw', [db.payments, db.bills, db.paymentAllocations, db.auditLogs], async () => {
    await db.paymentAllocations.put({
      id: uid(),
      paymentId: pay.id,
      billId: bill.id,
      billNumber: bill.billNumber,
      amount: apply,
      isReversed: false,
      createdAt: now,
    });
    await db.payments.put({
      ...pay,
      unallocatedAmount: round2(pay.unallocatedAmount - apply),
      updatedAt: now,
    });
    const newPaid = round2(bill.paidAmount + apply);
    const updatedBill: Bill = {
      ...bill,
      paidAmount: newPaid,
      balanceDue: round2(Math.max(0, bill.netAmount - newPaid)),
      updatedAt: now,
    };
    updatedBill.status = computeBillDisplayStatus(updatedBill);
    await db.bills.put(updatedBill);

    await logAudit({
      entityType: 'payment',
      entityId: pay.id,
      entityLabel: pay.receiptNumber,
      action: 'allocate',
      reason: `Allocated ₹${apply} to ${bill.billNumber}`,
      newValues: { billNumber: bill.billNumber, amount: apply },
      actor,
    });
  });
}

export async function reversePayment(paymentId: string, reason: string, actor: UserProfile): Promise<void> {
  if (!reason.trim()) throw new Error('Reversal reason is required');
  const pay = await db.payments.get(paymentId);
  if (!pay) throw new Error('Payment not found');
  if (pay.status === 'reversed') throw new Error('Payment already reversed');

  const now = nowISO();
  await db.transaction('rw', [db.payments, db.paymentAllocations, db.bills, db.ledgerEntries, db.auditLogs], async () => {
    const allocs = await db.paymentAllocations.where('paymentId').equals(paymentId).toArray();
    for (const al of allocs) {
      if (al.isReversed) continue;
      await db.paymentAllocations.put({ ...al, isReversed: true });
      const bill = await db.bills.get(al.billId);
      if (bill && bill.status !== 'cancelled') {
        const newPaid = round2(Math.max(0, bill.paidAmount - al.amount));
        const updatedBill: Bill = {
          ...bill,
          paidAmount: newPaid,
          balanceDue: round2(Math.max(0, bill.netAmount - newPaid)),
          updatedAt: now,
        };
        updatedBill.status = computeBillDisplayStatus(updatedBill);
        await db.bills.put(updatedBill);
      }
    }

    await db.ledgerEntries.put({
      id: uid(),
      customerId: pay.customerId,
      entryDate: todayISO(),
      entryType: 'payment_reversal',
      referenceType: 'payment',
      referenceId: pay.id,
      referenceNumber: pay.receiptNumber,
      particulars: `Payment Reversed: ${pay.receiptNumber} (${reason.trim()})`,
      debit: pay.amount,
      credit: 0,
      createdBy: actor.id,
      createdByName: actor.fullName,
      createdAt: now,
    });

    await db.payments.put({
      ...pay,
      status: 'reversed',
      unallocatedAmount: 0,
      reversalReason: reason.trim(),
      reversedAt: now,
      reversedBy: actor.id,
      updatedAt: now,
    });

    await logAudit({
      entityType: 'payment',
      entityId: pay.id,
      entityLabel: pay.receiptNumber,
      action: 'reverse',
      reason: reason.trim(),
      oldValues: { status: 'active', amount: pay.amount },
      newValues: { status: 'reversed' },
      actor,
    });
  });
}

// ============================================================================
// Adjustments (Debit / Credit Notes)
// ============================================================================

export async function createAdjustment(
  input: {
    customerId: string;
    billId?: string;
    adjustmentDate?: string;
    direction: 'debit' | 'credit';
    amount: number;
    reason: string;
  },
  actor: UserProfile
): Promise<Adjustment> {
  const customer = await db.customers.get(input.customerId);
  if (!customer) throw new Error('Customer not found');
  if (!input.reason.trim()) throw new Error('Reason is required');
  const amount = round2(Number(input.amount));
  if (!(amount > 0)) throw new Error('Amount must be greater than zero');

  const adjNum = await nextNumber('adjustment', 'ADJ', 5);
  const bill = input.billId ? await db.bills.get(input.billId) : undefined;
  const now = nowISO();

  const adj: Adjustment = {
    id: uid(),
    adjustmentNumber: adjNum,
    customerId: customer.id,
    customerName: customer.name,
    billId: bill?.id,
    billNumber: bill?.billNumber,
    adjustmentDate: input.adjustmentDate || todayISO(),
    direction: input.direction,
    amount,
    reason: input.reason.trim(),
    createdBy: actor.id,
    createdByName: actor.fullName,
    createdAt: now,
  };

  await db.transaction('rw', [db.adjustments, db.ledgerEntries, db.auditLogs], async () => {
    await db.adjustments.put(adj);
    await db.ledgerEntries.put({
      id: uid(),
      customerId: customer.id,
      entryDate: adj.adjustmentDate,
      entryType: input.direction === 'debit' ? 'adjustment_debit' : 'adjustment_credit',
      referenceType: 'adjustment',
      referenceId: adj.id,
      referenceNumber: adjNum,
      particulars: `Adjustment (${input.direction === 'debit' ? 'Debit' : 'Credit'}): ${adj.reason}`,
      debit: input.direction === 'debit' ? amount : 0,
      credit: input.direction === 'credit' ? amount : 0,
      createdBy: actor.id,
      createdByName: actor.fullName,
      createdAt: now,
    });
    await logAudit({
      entityType: 'adjustment',
      entityId: adj.id,
      entityLabel: adjNum,
      action: 'create',
      reason: adj.reason,
      newValues: { customer: customer.name, direction: input.direction, amount },
      actor,
    });
  });

  return adj;
}

// ============================================================================
// Standalone Inventory Availability (NOT connected to sales/billing)
// ============================================================================

export async function saveInventoryItem(
  input: {
    id?: string;
    name: string;
    category?: string;
    location?: string;
    status: InventoryStatus;
    notes?: string;
  },
  actor: UserProfile
): Promise<InventoryItem> {
  const now = nowISO();
  const existing = input.id ? await db.inventoryItems.get(input.id) : undefined;
  const item: InventoryItem = {
    id: existing?.id ?? uid(),
    name: input.name.trim(),
    category: input.category?.trim() || undefined,
    location: input.location?.trim() || undefined,
    status: input.status,
    notes: input.notes?.trim() || undefined,
    updatedBy: actor.id,
    updatedByName: actor.fullName,
    syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.inventoryItems.put(item);
  await enqueueSync('inventory_items', item.id, { ...item });
  return item;
}

export async function updateInventoryStatus(
  id: string,
  status: InventoryStatus,
  actor: UserProfile
): Promise<void> {
  const existing = await db.inventoryItems.get(id);
  if (!existing) throw new Error('Inventory item not found');
  const next: InventoryItem = {
    ...existing,
    status,
    updatedBy: actor.id,
    updatedByName: actor.fullName,
    syncState: isSupabaseConfigured ? 'pending_sync' : 'local',
    updatedAt: nowISO(),
  };
  await db.inventoryItems.put(next);
  await enqueueSync('inventory_items', id, { ...next });
}

export async function deleteInventoryItem(id: string): Promise<void> {
  await db.inventoryItems.delete(id);
}

// ============================================================================
// Storage & Database Usage Measurement (%)
// ============================================================================

export interface StorageUsageReport {
  source: 'supabase_live' | 'estimated';
  dbUsedBytes: number;
  dbQuotaBytes: number;
  dbPercent: number;
  fileUsedBytes: number;
  fileQuotaBytes: number;
  filePercent: number;
  totalRows: number;
  localBytes: number;
  tableBreakdown: Array<{ table: string; rows: number; bytes: number }>;
  note: string;
}

export async function measureStorageUsage(settings: BusinessSettings): Promise<StorageUsageReport> {
  const dbQuotaMb = Math.max(1, Number(settings.supabaseDbQuotaMb ?? 500));
  const storageQuotaMb = Math.max(1, Number(settings.supabaseStorageQuotaMb ?? 1024));
  const dbQuotaBytes = dbQuotaMb * 1024 * 1024;
  const fileQuotaBytes = storageQuotaMb * 1024 * 1024;

  // Measure actual serialized bytes across all local IndexedDB tables
  const tables: Array<[string, () => Promise<unknown[]>]> = [
    ['customers', () => db.customers.toArray()],
    ['work_entries', () => db.workEntries.toArray()],
    ['bills', () => db.bills.toArray()],
    ['challans', () => db.challans.toArray()],
    ['payments', () => db.payments.toArray()],
    ['ledger_entries', () => db.ledgerEntries.toArray()],
    ['inventory_items', () => db.inventoryItems.toArray()],
    ['audit_logs', () => db.auditLogs.toArray()],
  ];

  const enc = new TextEncoder();
  let localBytes = 0;
  let totalRows = 0;
  const tableBreakdown: Array<{ table: string; rows: number; bytes: number }> = [];

  for (const [name, fetcher] of tables) {
    const rows = await fetcher();
    const bytes = enc.encode(JSON.stringify(rows)).length;
    totalRows += rows.length;
    localBytes += bytes;
    tableBreakdown.push({ table: name, rows: rows.length, bytes });
  }

  // Add logo data URL size if uploaded in settings
  const logoBytes = settings.logoDataUrl ? enc.encode(settings.logoDataUrl).length : 0;

  // Attempt live Supabase DB/Storage RPC if configured & authenticated
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data: session } = await client.auth.getSession();
      if (session?.session) {
        const { data, error } = await client.rpc('get_storage_usage');
        if (!error && data && typeof data === 'object') {
          const d = data as { db_bytes?: number; storage_bytes?: number };
          const dbUsedBytes = Number(d.db_bytes ?? 0);
          const fileUsedBytes = Number(d.storage_bytes ?? 0);
          return {
            source: 'supabase_live',
            dbUsedBytes,
            dbQuotaBytes,
            dbPercent: Math.min(100, round2((dbUsedBytes / dbQuotaBytes) * 100)),
            fileUsedBytes,
            fileQuotaBytes,
            filePercent: Math.min(100, round2((fileUsedBytes / fileQuotaBytes) * 100)),
            totalRows,
            localBytes: localBytes + logoBytes,
            tableBreakdown,
            note: 'Live database & storage bucket usage read directly from Supabase.',
          };
        }
      }
    } catch {
      // Fall through cleanly to estimated measurement
    }
  }

  // Honest fallback estimate (includes Postgres row overhead factor ~2.5x vs compact JSON)
  const estimatedDbBytes = Math.round(localBytes * 2.5);
  return {
    source: 'estimated',
    dbUsedBytes: estimatedDbBytes,
    dbQuotaBytes,
    dbPercent: Math.min(100, round2((estimatedDbBytes / dbQuotaBytes) * 100)),
    fileUsedBytes: logoBytes,
    fileQuotaBytes,
    filePercent: Math.min(100, round2((logoBytes / fileQuotaBytes) * 100)),
    totalRows,
    localBytes: localBytes + logoBytes,
    tableBreakdown,
    note: client
      ? 'Estimated from local records. Sign in & run migration 0003 in Supabase SQL Editor for live Postgres byte metering.'
      : 'Measured from local IndexedDB records against your configured Supabase quota.',
  };
}

// ============================================================================
// Settings & Sync
// ============================================================================

export async function updateBusinessSettings(
  updates: Partial<BusinessSettings>,
  actor: UserProfile
): Promise<BusinessSettings> {
  const existing = await getSettingsSafe();
  const next: BusinessSettings = {
    ...existing,
    ...updates,
    id: 1,
    updatedAt: nowISO(),
  };
  await db.settings.put(next);
  await logAudit({
    entityType: 'settings',
    entityId: '1',
    entityLabel: next.businessName,
    action: 'settings',
    reason: 'Business settings updated',
    newValues: { businessName: next.businessName, billPrefix: next.billPrefix, enableTax: next.enableTax },
    actor,
  });
  return next;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CLIENT_ONLY_KEYS = new Set([
  'syncState',
  'customerName',
  'billNumber',
  'challanNumber',
  'createdByName',
  'recordedByName',
  'items',
]);

function toSnakeCase(str: string): string {
  return str.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

function toCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function toSupabasePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (CLIENT_ONLY_KEYS.has(k) || v === undefined) continue;
    // Drop non-UUID foreign keys from local demo seed rows
    if ((k === 'id' || k.endsWith('Id') || k === 'createdBy' || k === 'recordedBy' || k === 'issuedBy' || k === 'cancelledBy' || k === 'reversedBy') && typeof v === 'string' && !UUID_REGEX.test(v)) {
      if (k === 'id') continue;
      out[toSnakeCase(k)] = null;
      continue;
    }
    out[toSnakeCase(k)] = v;
  }
  return out;
}

function fromSupabaseRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[toCamelCase(k)] = v === null ? undefined : v;
  }
  return out;
}

export async function checkSupabaseSchemaStatus(): Promise<{
  configured: boolean;
  reachable: boolean;
  schemaReady: boolean;
  message: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { configured: false, reachable: false, schemaReady: false, message: 'Supabase credentials not set.' };
  }
  try {
    const { error } = await client.from('customers').select('id').limit(1);
    if (!error) {
      return { configured: true, reachable: true, schemaReady: true, message: 'Connected — database schema is live & ready.' };
    }
    if (error.code === 'PGRST205' || error.message.includes('schema cache')) {
      return {
        configured: true,
        reachable: true,
        schemaReady: false,
        message: 'Connected to Supabase, but tables are not created yet. Run supabase/SETUP_ALL_IN_ONE.sql in Supabase SQL Editor.',
      };
    }
    // 401/permission error means table EXISTS behind RLS (sign in required)
    if (error.code === '42501') {
      return { configured: true, reachable: true, schemaReady: true, message: 'Schema is ready — sign in with Supabase Auth to sync.' };
    }
    return { configured: true, reachable: true, schemaReady: false, message: error.message };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      schemaReady: false,
      message: err instanceof Error ? err.message : 'Network error reaching Supabase',
    };
  }
}

export async function pullFromSupabase(): Promise<{ pulled: number; errors: number }> {
  const client = getSupabaseClient();
  if (!client) return { pulled: 0, errors: 0 };

  let pulled = 0;
  let errors = 0;

  const pullTable = async <T extends { id: string }>(
    remote: string,
    localPut: (rows: T[]) => Promise<unknown>,
    transform?: (row: Record<string, unknown>) => T
  ) => {
    try {
      const { data, error } = await client.from(remote).select('*').limit(1000);
      if (error) throw error;
      if (data?.length) {
        const mapped = data.map((r) => {
          const camel = fromSupabaseRow(r as Record<string, unknown>);
          return transform ? transform(camel) : ({ ...camel, syncState: 'synced' } as unknown as T);
        });
        await localPut(mapped);
        pulled += mapped.length;
      }
    } catch {
      errors++;
    }
  };

  await pullTable<Customer>('customers', (rows) => db.customers.bulkPut(rows));
  await pullTable<WorkshopItem>('items', (rows) => db.items.bulkPut(rows));
  await pullTable<LedgerEntry>('ledger_entries', (rows) => db.ledgerEntries.bulkPut(rows), (r) => ({
    ...(r as unknown as LedgerEntry),
    debit: Number(r.debit ?? 0),
    credit: Number(r.credit ?? 0),
    createdByName: String(r.createdByName ?? 'Cloud User'),
  }));
  await pullTable<AuditLog>('audit_logs', (rows) => db.auditLogs.bulkPut(rows), (r) => ({
    ...(r as unknown as AuditLog),
    performedByName: String(r.performedByName ?? 'Cloud User'),
  }));

  return { pulled, errors };
}

export async function syncPendingQueue(): Promise<{ pushed: number; pulled: number; errors: number; message: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { pushed: 0, pulled: 0, errors: 0, message: 'Supabase not configured yet — running in Local Offline Mode.' };
  }

  const status = await checkSupabaseSchemaStatus();
  if (!status.schemaReady) {
    return { pushed: 0, pulled: 0, errors: 0, message: status.message };
  }

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData?.session) {
    return { pushed: 0, pulled: 0, errors: 0, message: 'Sign in with Supabase Auth (in Settings) to push/pull cloud data.' };
  }

  const pending = await db.syncQueue.where('status').equals('pending').toArray();
  let pushed = 0;
  let errors = 0;
  for (const item of pending) {
    try {
      const cleanPayload = toSupabasePayload(item.payload);
      if (!UUID_REGEX.test(item.entityId)) {
        if (item.id !== undefined) await db.syncQueue.update(item.id, { status: 'synced' });
        continue;
      }
      const { error } = await client.from(item.entityType).upsert(cleanPayload);
      if (error) throw error;
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, { status: 'synced', attempts: item.attempts + 1 });
      }
      pushed++;
    } catch (err) {
      errors++;
      if (item.id !== undefined) {
        await db.syncQueue.update(item.id, {
          status: 'error',
          attempts: item.attempts + 1,
          errorMessage: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }
  }

  const pullRes = await pullFromSupabase();
  return {
    pushed,
    pulled: pullRes.pulled,
    errors: errors + pullRes.errors,
    message: `Cloud Sync complete — pushed ${pushed}, pulled ${pullRes.pulled}${errors + pullRes.errors ? `, ${errors + pullRes.errors} failed` : ''}.`,
  };
}
