import { db } from './database';
import { getSupabaseClient } from '../lib/supabase';
import { nowISO, uid } from '../lib/utils';
import type {
  AuditLog,
  Bill,
  BusinessSettings,
  Challan,
  Customer,
  DocumentLineItem,
  InventoryItem,
  LedgerEntry,
  Payment,
  PaymentAllocation,
  WorkEntry,
} from '../types';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDemoRecord(row: Record<string, unknown>): boolean {
  const id = row.id;
  if (typeof id === 'string' && !UUID_REGEX.test(id)) return true;
  const idem = row.idempotencyKey;
  if (typeof idem === 'string' && idem.startsWith('seed-')) return true;
  for (const fk of ['customerId', 'billId', 'paymentId', 'challanId']) {
    const val = row[fk];
    if (typeof val === 'string' && val.length > 0 && !UUID_REGEX.test(val)) return true;
  }
  return false;
}

const CLIENT_ONLY_KEYS = new Set([
  'syncState',
  'customerName',
  'billNumber',
  'challanNumber',
  'createdByName',
  'recordedByName',
  'items',
]);

export function toSnakeCase(str: string): string {
  return str.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

export function toCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

const FK_FIELDS = new Set([
  'customerId',
  'itemId',
  'billId',
  'challanId',
  'workerId',
  'deviceId',
  'paymentId',
  'referenceId',
  'entityId',
  'createdBy',
  'recordedBy',
  'issuedBy',
  'cancelledBy',
  'reversedBy',
  'updatedBy',
  'performedBy',
]);

export function toSupabasePayload(payload: Record<string, unknown>, extraOmit: string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const omitSet = new Set(extraOmit);
  for (const [k, v] of Object.entries(payload)) {
    if (CLIENT_ONLY_KEYS.has(k) || omitSet.has(k) || v === undefined) continue;
    if (k === 'id' && typeof v === 'string' && !UUID_REGEX.test(v)) continue;
    if (FK_FIELDS.has(k) && typeof v === 'string' && !UUID_REGEX.test(v)) {
      out[toSnakeCase(k)] = null;
      continue;
    }
    out[toSnakeCase(k)] = v;
  }
  return out;
}

export function fromSupabaseRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[toCamelCase(k)] = v === null ? undefined : v;
  }
  return out;
}

export interface TableHealthItem {
  table: string;
  label: string;
  status: 'live' | 'missing' | 'rls_locked' | 'error';
  detail?: string;
}

export interface SupabaseHealthReport {
  configured: boolean;
  reachable: boolean;
  signedIn: boolean;
  userEmail: string | null;
  coreReady: boolean;
  migration003Ready: boolean;
  storageRpcReady: boolean;
  tables: TableHealthItem[];
  message: string;
}

const REQUIRED_TABLES: Array<{ table: string; label: string; core: boolean }> = [
  { table: 'customers', label: 'Customers', core: true },
  { table: 'work_entries', label: 'Work Entries', core: true },
  { table: 'challans', label: 'Challans', core: true },
  { table: 'bills', label: 'Bills', core: true },
  { table: 'bill_items', label: 'Bill Snapshots', core: true },
  { table: 'payments', label: 'Payments', core: true },
  { table: 'payment_allocations', label: 'Payment Allocations', core: true },
  { table: 'ledger_entries', label: 'Customer Ledger', core: true },
  { table: 'business_settings', label: 'Business Settings', core: true },
  { table: 'audit_logs', label: 'Audit Logs', core: true },
  { table: 'inventory_items', label: 'Inventory (0003)', core: false },
];

export async function inspectSupabaseHealth(): Promise<SupabaseHealthReport> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      configured: false,
      reachable: false,
      signedIn: false,
      userEmail: null,
      coreReady: false,
      migration003Ready: false,
      storageRpcReady: false,
      tables: [],
      message: 'Supabase URL or Anon Key is missing from environment variables.',
    };
  }

  let signedIn = false;
  let userEmail: string | null = null;
  try {
    const { data } = await client.auth.getSession();
    signedIn = Boolean(data?.session?.user);
    userEmail = data?.session?.user?.email ?? null;
  } catch {
    // ignore
  }

  const tables: TableHealthItem[] = [];
  let reachable = false;
  let coreMissing = 0;
  let migration003Ready = true;

  for (const t of REQUIRED_TABLES) {
    try {
      const { error } = await client.from(t.table).select('id').limit(1);
      reachable = true;
      if (!error) {
        tables.push({ table: t.table, label: t.label, status: 'live' });
      } else if (error.code === 'PGRST205' || error.message.includes('schema cache')) {
        tables.push({ table: t.table, label: t.label, status: 'missing', detail: 'Run SQL migration' });
        if (t.core) coreMissing++;
        else migration003Ready = false;
      } else if (error.code === '42501') {
        tables.push({ table: t.table, label: t.label, status: 'rls_locked', detail: 'Sign in required' });
      } else {
        tables.push({ table: t.table, label: t.label, status: 'error', detail: error.message });
        if (t.core) coreMissing++;
        else migration003Ready = false;
      }
    } catch (err) {
      tables.push({
        table: t.table,
        label: t.label,
        status: 'error',
        detail: err instanceof Error ? err.message : 'Network error',
      });
      if (t.core) coreMissing++;
    }
  }

  // Test storage RPC (only executable when signed in)
  let storageRpcReady = false;
  if (signedIn) {
    try {
      const { error } = await client.rpc('get_storage_usage');
      storageRpcReady = !error;
    } catch {
      storageRpcReady = false;
    }
  }

  const coreReady = coreMissing === 0;
  let message = 'All core Supabase tables are live.';
  if (!coreReady) {
    message = 'Core tables missing — run supabase/SETUP_ALL_IN_ONE.sql in Supabase SQL Editor.';
  } else if (!migration003Ready) {
    message = 'Core tables live! Run supabase/migrations/0003_inventory_upi_storage.sql to enable cloud Inventory & live Storage %.';
  } else if (!signedIn) {
    message = 'Database ready! Sign in once with your Supabase account to turn on live cloud sync.';
  } else if (!storageRpcReady) {
    message = 'Signed in & synced! Run migration 0003 to enable the live Postgres Storage % meter.';
  } else {
    message = 'Fully connected — cloud sync & live storage meter are active.';
  }

  return {
    configured: true,
    reachable,
    signedIn,
    userEmail,
    coreReady,
    migration003Ready,
    storageRpcReady,
    tables,
    message,
  };
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  errors: number;
  errorDetails: string[];
  skippedDemo: number;
  message: string;
}

const BUSINESS_SETTINGS_COLUMNS = new Set([
  'id',
  'business_name',
  'tagline',
  'address',
  'phone',
  'email',
  'currency',
  'default_billing_cycle',
  'week_start_day',
  'default_due_days',
  'enable_tax',
  'tax_label',
  'default_tax_rate',
  'gstin',
  'challan_prefix',
  'bill_prefix',
  'receipt_prefix',
  'challan_show_amounts',
  'bill_footer_note',
  'receipt_footer_note',
  'financial_year_start_month',
  'migration_date',
  'worker_portal_password_hash',
  'worker_portal_password_updated_at',
  'admin_portal_password_hash',
  'settings_recovery_password_hash',
  'settings_recovery_password_updated_at',
  'worker_can_manage_inventory',
  'upi_id',
  'upi_payee_name',
  'supabase_db_quota_mb',
  'supabase_storage_quota_mb',
  'updated_at',
]);

/**
 * Push all UUID-keyed local records + pending sync queue to Supabase.
 * Non-UUID local seed demo rows are skipped cleanly so demo data never pollutes production DB.
 */
export async function pushAllToSupabase(): Promise<{
  pushed: number;
  errors: number;
  errorDetails: string[];
  skippedDemo: number;
}> {
  const client = getSupabaseClient();
  if (!client) return { pushed: 0, errors: 0, errorDetails: [], skippedDemo: 0 };

  let pushed = 0;
  let errors = 0;
  const errorDetails: string[] = [];
  let skippedDemo = 0;

  const recordErr = (table: string, msg: string) => {
    errors++;
    errorDetails.push(`${table}: ${msg}`);
    console.warn(`[Supabase sync] ${table}: ${msg}`);
  };

  const upsertRows = async (table: string, rows: Array<Record<string, unknown>>, extraOmit: string[] = []) => {
    const valid: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      const id = r.id;
      if (typeof id === 'string' && !UUID_REGEX.test(id)) {
        skippedDemo++;
        continue;
      }
      valid.push(toSupabasePayload(r, extraOmit));
    }
    if (!valid.length) return;
    const { error } = await client.from(table).upsert(valid);
    if (error) {
      recordErr(table, error.message);
    } else {
      pushed += valid.length;
    }
  };

  // 1. Flush explicit pending queue first
  const pending = await db.syncQueue.where('status').equals('pending').toArray();
  for (const item of pending) {
    try {
      if (!UUID_REGEX.test(item.entityId) || isDemoRecord(item.payload ?? {})) {
        if (item.id !== undefined) await db.syncQueue.update(item.id, { status: 'synced' });
        skippedDemo++;
        continue;
      }
      const cleanPayload = toSupabasePayload(item.payload);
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

  // 2. Push core tables in FK dependency order
  const [customers, challans, bills, workEntries, payments, allocations, ledger, inventory, settingsRow] =
    await Promise.all([
      db.customers.toArray(),
      db.challans.toArray(),
      db.bills.toArray(),
      db.workEntries.toArray(),
      db.payments.toArray(),
      db.paymentAllocations.toArray(),
      db.ledgerEntries.toArray(),
      db.inventoryItems.toArray(),
      db.settings.get(1),
    ]);

  await upsertRows('customers', customers as unknown as Array<Record<string, unknown>>);
  await upsertRows('challans', challans.filter((c) => UUID_REGEX.test(c.customerId)) as unknown as Array<Record<string, unknown>>);
  await upsertRows('bills', bills.filter((b) => UUID_REGEX.test(b.customerId)) as unknown as Array<Record<string, unknown>>);

  // Push immutable bill_items & challan_items snapshots (delete+reinsert per UUID bill/challan)
  for (const b of bills) {
    if (!UUID_REGEX.test(b.id) || !UUID_REGEX.test(b.customerId) || !b.items?.length) continue;
    try {
      await client.from('bill_items').delete().eq('bill_id', b.id);
      const biRows = b.items.map((it) => ({
        bill_id: b.id,
        work_entry_id: it.workEntryId && UUID_REGEX.test(it.workEntryId) ? it.workEntryId : null,
        item_name: it.itemName,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        amount: it.amount,
        work_date: it.workDate || null,
        description: it.description || null,
      }));
      const { error } = await client.from('bill_items').insert(biRows);
      if (!error) pushed += biRows.length;
    } catch (err) {
      recordErr('bill_items', err instanceof Error ? err.message : 'insert failed');
    }
  }
  for (const ch of challans) {
    if (!UUID_REGEX.test(ch.id) || !UUID_REGEX.test(ch.customerId) || !ch.items?.length) continue;
    try {
      await client.from('challan_items').delete().eq('challan_id', ch.id);
      const ciRows = ch.items.map((it) => ({
        challan_id: ch.id,
        work_entry_id: it.workEntryId && UUID_REGEX.test(it.workEntryId) ? it.workEntryId : null,
        item_name: it.itemName,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        amount: it.amount,
        work_date: it.workDate || null,
        description: it.description || null,
      }));
      const { error } = await client.from('challan_items').insert(ciRows);
      if (!error) pushed += ciRows.length;
    } catch (err) {
      recordErr('challan_items', err instanceof Error ? err.message : 'insert failed');
    }
  }

  await upsertRows('work_entries', workEntries.filter((w) => UUID_REGEX.test(w.customerId)) as unknown as Array<Record<string, unknown>>, ['voiceTranscript']);
  await upsertRows('payments', payments.filter((p) => UUID_REGEX.test(p.customerId)) as unknown as Array<Record<string, unknown>>);
  await upsertRows(
    'payment_allocations',
    allocations.filter((a) => UUID_REGEX.test(a.paymentId) && UUID_REGEX.test(a.billId)) as unknown as Array<Record<string, unknown>>
  );
  await upsertRows(
    'ledger_entries',
    ledger.filter((l) => UUID_REGEX.test(l.customerId)) as unknown as Array<Record<string, unknown>>
  );

  // Inventory (ignore gracefully if migration 0003 isn't run yet)
  if (inventory.length) {
    try {
      await upsertRows('inventory_items', inventory as unknown as Array<Record<string, unknown>>);
    } catch {
      // ignore if table missing
    }
  }

  // Business Settings (single row id = 1, strictly whitelisted columns to prevent PGRST204)
  if (settingsRow) {
    try {
      const raw = toSupabasePayload(settingsRow as unknown as Record<string, unknown>, [
        'logoDataUrl',
        'workPrefix',
        'customerPrefix',
        'workerPermissions',
      ]);
      const filtered: Record<string, unknown> = { id: 1 };
      for (const [k, v] of Object.entries(raw)) {
        if (BUSINESS_SETTINGS_COLUMNS.has(k)) {
          filtered[k] = v;
        }
      }
      // Auto-strip any unmigrated optional column on PGRST204 so sync never breaks!
      let attempts = 0;
      let lastErr = null;
      while (attempts < 10) {
        // Row id=1 is seeded by 0001_initial_schema.sql; use UPDATE (matches settings_update_owner RLS policy)
        const { id: _rowId, ...updateFields } = filtered;
        const { error } = await client.from('business_settings').update(updateFields).eq('id', 1);
        if (!error) {
          lastErr = null;
          break;
        }
        const m = error.message.match(/Could not find the '([^']+)' column/i);
        if (m && m[1] && m[1] in filtered) {
          delete filtered[m[1]];
          attempts++;
          continue;
        }
        lastErr = error.message;
        break;
      }
      if (lastErr) {
        recordErr('business_settings', lastErr);
      }
    } catch (err) {
      recordErr('business_settings', err instanceof Error ? err.message : 'upsert failed');
    }
  }

  return { pushed, errors, errorDetails, skippedDemo };
}

/**
 * Pull all live records from Supabase into IndexedDB, reconstructing nested
 * bill/challan item snapshots and display labels for seamless multi-device sync.
 */
export async function pullAllFromSupabase(): Promise<{ pulled: number; errors: number; errorDetails: string[] }> {
  const client = getSupabaseClient();
  if (!client) return { pulled: 0, errors: 0, errorDetails: [] };

  let pulled = 0;
  let errors = 0;
  const errorDetails: string[] = [];
  const recPullErr = (tbl: string, err: unknown) => {
    errors++;
    const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'pull failed';
    errorDetails.push(`pull ${tbl}: ${msg}`);
    console.warn(`[Supabase pull] ${tbl}:`, err);
  };

  const fetchTable = async (table: string): Promise<Array<Record<string, unknown>>> => {
    const { data, error } = await client.from(table).select('*').limit(5000);
    if (error) throw error;
    return (data ?? []).map((r) => fromSupabaseRow(r as Record<string, unknown>));
  };

  try {
    const cusRows = await fetchTable('customers');
    const cusNameById = new Map<string, string>();
    const customers: Customer[] = cusRows.map((r) => {
      const id = String(r.id);
      const name = String(r.name ?? '');
      cusNameById.set(id, name);
      return {
        ...(r as unknown as Customer),
        openingBalance: Number(r.openingBalance ?? 0),
        syncState: 'synced',
      };
    });
    if (customers.length) {
      await db.customers.bulkPut(customers);
      pulled += customers.length;
    }

    // Also include existing local customer names for FK lookup
    const allLocalCus = await db.customers.toArray();
    allLocalCus.forEach((c) => cusNameById.set(c.id, c.name));

    // Bills + Bill Items snapshots
    try {
      const [billRows, billItemRows] = await Promise.all([
        fetchTable('bills'),
        fetchTable('bill_items').catch(() => [] as Array<Record<string, unknown>>),
      ]);
      const itemsByBill = new Map<string, DocumentLineItem[]>();
      for (const bi of billItemRows) {
        const bid = String(bi.billId ?? '');
        if (!bid) continue;
        const list = itemsByBill.get(bid) ?? [];
        list.push({
          workEntryId: bi.workEntryId ? String(bi.workEntryId) : undefined,
          itemName: String(bi.itemName ?? ''),
          quantity: Number(bi.quantity ?? 1),
          unit: String(bi.unit ?? 'pcs'),
          rate: Number(bi.rate ?? 0),
          amount: Number(bi.amount ?? 0),
          workDate: bi.workDate ? String(bi.workDate) : undefined,
          description: bi.description ? String(bi.description) : undefined,
        });
        itemsByBill.set(bid, list);
      }
      const bills: Bill[] = billRows.map((r) => {
        const id = String(r.id);
        const cusId = String(r.customerId ?? '');
        return {
          ...(r as unknown as Bill),
          customerName: cusNameById.get(cusId) ?? 'Customer',
          items: itemsByBill.get(id) ?? [],
          subtotal: Number(r.subtotal ?? 0),
          discount: Number(r.discount ?? 0),
          adjustment: Number(r.adjustment ?? 0),
          taxRate: Number(r.taxRate ?? 0),
          taxAmount: Number(r.taxAmount ?? 0),
          netAmount: Number(r.netAmount ?? 0),
          previousBalance: Number(r.previousBalance ?? 0),
          totalPayable: Number(r.totalPayable ?? 0),
          paidAmount: Number(r.paidAmount ?? 0),
          balanceDue: Number(r.balanceDue ?? 0),
          createdByName: 'Cloud Sync',
          syncState: 'synced',
        };
      });
      if (bills.length) {
        await db.bills.bulkPut(bills);
        pulled += bills.length;
      }
    } catch (err) {
      recPullErr('bills', err);
    }

    // Challans + Challan Items
    try {
      const [chRows, chItemRows] = await Promise.all([
        fetchTable('challans'),
        fetchTable('challan_items').catch(() => [] as Array<Record<string, unknown>>),
      ]);
      const itemsByCh = new Map<string, DocumentLineItem[]>();
      for (const ci of chItemRows) {
        const cid = String(ci.challanId ?? '');
        if (!cid) continue;
        const list = itemsByCh.get(cid) ?? [];
        list.push({
          workEntryId: ci.workEntryId ? String(ci.workEntryId) : undefined,
          itemName: String(ci.itemName ?? ''),
          quantity: Number(ci.quantity ?? 1),
          unit: String(ci.unit ?? 'pcs'),
          rate: Number(ci.rate ?? 0),
          amount: Number(ci.amount ?? 0),
          workDate: ci.workDate ? String(ci.workDate) : undefined,
          description: ci.description ? String(ci.description) : undefined,
        });
        itemsByCh.set(cid, list);
      }
      const challans: Challan[] = chRows.map((r) => ({
        ...(r as unknown as Challan),
        customerName: cusNameById.get(String(r.customerId ?? '')) ?? 'Customer',
        items: itemsByCh.get(String(r.id)) ?? [],
        totalItems: Number(r.totalItems ?? 0),
        totalAmount: Number(r.totalAmount ?? 0),
        createdByName: 'Cloud Sync',
        syncState: 'synced',
      }));
      if (challans.length) {
        await db.challans.bulkPut(challans);
        pulled += challans.length;
      }
    } catch (err) {
      recPullErr('challans', err);
    }

    // Work Entries
    try {
      const workRows = await fetchTable('work_entries');
      const localBills = await db.bills.toArray();
      const billNoById = new Map(localBills.map((b) => [b.id, b.billNumber]));
      const entries: WorkEntry[] = workRows.map((r) => ({
        ...(r as unknown as WorkEntry),
        customerName: cusNameById.get(String(r.customerId ?? '')) ?? 'Customer',
        quantity: Number(r.quantity ?? 1),
        rate: r.rate !== undefined ? Number(r.rate) : undefined,
        amount: r.amount !== undefined ? Number(r.amount) : undefined,
        workerName: String(r.workerName ?? 'Worker'),
        billNumber: r.billId ? billNoById.get(String(r.billId)) : undefined,
        syncState: 'synced',
      }));
      if (entries.length) {
        await db.workEntries.bulkPut(entries);
        pulled += entries.length;
      }
    } catch (err) {
      recPullErr('work_entries', err);
    }

    // Payments & Allocations
    try {
      const [payRows, allocRows] = await Promise.all([
        fetchTable('payments'),
        fetchTable('payment_allocations').catch(() => [] as Array<Record<string, unknown>>),
      ]);
      const localBills = await db.bills.toArray();
      const billNoById = new Map(localBills.map((b) => [b.id, b.billNumber]));

      const payments: Payment[] = payRows.map((r) => ({
        ...(r as unknown as Payment),
        customerName: cusNameById.get(String(r.customerId ?? '')) ?? 'Customer',
        amount: Number(r.amount ?? 0),
        unallocatedAmount: Number(r.unallocatedAmount ?? 0),
        recordedByName: 'Cloud Sync',
        syncState: 'synced',
      }));
      if (payments.length) {
        await db.payments.bulkPut(payments);
        pulled += payments.length;
      }

      const allocations: PaymentAllocation[] = allocRows.map((r) => ({
        ...(r as unknown as PaymentAllocation),
        billNumber: billNoById.get(String(r.billId ?? '')) ?? '',
        amount: Number(r.amount ?? 0),
        isReversed: Boolean(r.isReversed),
      }));
      if (allocations.length) {
        await db.paymentAllocations.bulkPut(allocations);
        pulled += allocations.length;
      }
    } catch (err) {
      recPullErr('payments', err);
    }

    // Ledger Entries
    try {
      const ledgerRows = await fetchTable('ledger_entries');
      const ledger: LedgerEntry[] = ledgerRows.map((r) => ({
        ...(r as unknown as LedgerEntry),
        debit: Number(r.debit ?? 0),
        credit: Number(r.credit ?? 0),
        createdByName: 'Cloud Sync',
      }));
      if (ledger.length) {
        await db.ledgerEntries.bulkPut(ledger);
        pulled += ledger.length;
      }
    } catch (err) {
      recPullErr('ledger_entries', err);
    }

    // Inventory Items (optional migration 0003)
    try {
      const invRows = await fetchTable('inventory_items');
      const items: InventoryItem[] = invRows.map((r) => ({
        ...(r as unknown as InventoryItem),
        updatedByName: String(r.updatedByName ?? 'Cloud User'),
        syncState: 'synced',
      }));
      if (items.length) {
        await db.inventoryItems.bulkPut(items);
        pulled += items.length;
      }
    } catch {
      // ignore if migration 0003 not applied yet
    }

    // Audit Logs
    try {
      const audRows = await fetchTable('audit_logs');
      const logs: AuditLog[] = audRows.map((r) => ({
        ...(r as unknown as AuditLog),
        performedByName: String(r.performedByName ?? 'Cloud User'),
      }));
      if (logs.length) {
        await db.auditLogs.bulkPut(logs);
        pulled += logs.length;
      }
    } catch (err) {
      recPullErr('audit_logs', err);
    }

    // Business Settings (merge cloud values safely without wiping local password hashes if missing)
    try {
      const settingsRows = await fetchTable('business_settings');
      const remote = settingsRows[0];
      if (remote) {
        const local = await db.settings.get(1);
        const merged: BusinessSettings = {
          ...(local as BusinessSettings),
          businessName: String(remote.businessName ?? local?.businessName ?? 'Ayush Enterprise'),
          tagline: String(remote.tagline ?? local?.tagline ?? ''),
          address: String(remote.address ?? local?.address ?? ''),
          phone: String(remote.phone ?? local?.phone ?? ''),
          email: String(remote.email ?? local?.email ?? ''),
          upiId: remote.upiId !== undefined ? String(remote.upiId) : local?.upiId,
          upiPayeeName: remote.upiPayeeName !== undefined ? String(remote.upiPayeeName) : local?.upiPayeeName,
          workerCanManageInventory:
            remote.workerCanManageInventory !== undefined
              ? Boolean(remote.workerCanManageInventory)
              : local?.workerCanManageInventory,
          updatedAt: String(remote.updatedAt ?? nowISO()),
        };
        await db.settings.put(merged);
      }
    } catch {
      // ignore
    }
  } catch (err) {
    recPullErr('customers', err);
  }

  return { pulled, errors, errorDetails };
}

export async function fullTwoWaySync(): Promise<SyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      pushed: 0,
      pulled: 0,
      errors: 0,
      errorDetails: [],
      skippedDemo: 0,
      message: 'Supabase URL/Key not configured in environment variables.',
    };
  }

  const health = await inspectSupabaseHealth();
  if (!health.coreReady) {
    return {
      pushed: 0,
      pulled: 0,
      errors: 0,
      errorDetails: [],
      skippedDemo: 0,
      message: health.message,
    };
  }

  if (!health.signedIn) {
    return {
      pushed: 0,
      pulled: 0,
      errors: 0,
      errorDetails: [],
      skippedDemo: 0,
      message: 'Sign in once to your Supabase Cloud Account in Settings to enable live sync.',
    };
  }

  const pushRes = await pushAllToSupabase();
  const pullRes = await pullAllFromSupabase();
  const totalErrors = pushRes.errors + pullRes.errors;
  const allDetails = [...pushRes.errorDetails, ...pullRes.errorDetails];
  const demoNote = pushRes.skippedDemo > 0 ? ` (${pushRes.skippedDemo} local demo row(s) skipped)` : '';
  const errNote = allDetails.length > 0 ? ` — ${allDetails[0]}` : '';

  return {
    pushed: pushRes.pushed,
    pulled: pullRes.pulled,
    errors: totalErrors,
    errorDetails: allDetails,
    skippedDemo: pushRes.skippedDemo,
    message:
      totalErrors > 0
        ? `Sync finished with ${totalErrors} error(s)${errNote} (pushed ${pushRes.pushed}, pulled ${pullRes.pulled}).`
        : `Cloud Synced ✓ — pushed ${pushRes.pushed}, pulled ${pullRes.pulled}.${demoNote}`,
  };
}

export function createSyncId(): string {
  return uid();
}
