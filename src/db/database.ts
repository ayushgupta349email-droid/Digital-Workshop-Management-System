import Dexie, { type Table } from 'dexie';
import type {
  Adjustment,
  AuditLog,
  Bill,
  BusinessSettings,
  Challan,
  Customer,
  DeviceRecord,
  InventoryItem,
  LedgerEntry,
  Payment,
  PaymentAllocation,
  SequenceRecord,
  SyncQueueItem,
  UserProfile,
  WorkEntry,
  WorkshopItem,
} from '../types';

export class WorkshopDatabase extends Dexie {
  settings!: Table<BusinessSettings, number>;
  sequences!: Table<SequenceRecord, string>;
  users!: Table<UserProfile, string>;
  devices!: Table<DeviceRecord, string>;
  customers!: Table<Customer, string>;
  items!: Table<WorkshopItem, string>;
  workEntries!: Table<WorkEntry, string>;
  challans!: Table<Challan, string>;
  bills!: Table<Bill, string>;
  payments!: Table<Payment, string>;
  paymentAllocations!: Table<PaymentAllocation, string>;
  ledgerEntries!: Table<LedgerEntry, string>;
  adjustments!: Table<Adjustment, string>;
  auditLogs!: Table<AuditLog, string>;
  syncQueue!: Table<SyncQueueItem, number>;
  inventoryItems!: Table<InventoryItem, string>;

  constructor() {
    super('WorkshopManagementDB_v1');
    this.version(1).stores({
      settings: 'id',
      sequences: 'docType',
      users: 'id, role, isActive',
      devices: 'id, userId, deviceCode, isActive',
      customers: 'id, customerCode, name, status, syncState',
      items: 'id, name, category, isActive, syncState',
      workEntries: 'id, workCode, customerId, workDate, billingStatus, billId, challanId, workerId, syncState, idempotencyKey',
      challans: 'id, challanNumber, customerId, challanDate, status, billId, syncState',
      bills: 'id, billNumber, customerId, billDate, dueDate, status, syncState, idempotencyKey',
      payments: 'id, receiptNumber, customerId, paymentDate, paymentMode, status, syncState, idempotencyKey',
      paymentAllocations: 'id, paymentId, billId, isReversed',
      ledgerEntries: 'id, customerId, entryDate, entryType, referenceType, referenceId',
      adjustments: 'id, adjustmentNumber, customerId, billId, adjustmentDate',
      auditLogs: 'id, entityType, entityId, action, createdAt',
      syncQueue: '++id, entityType, entityId, status, idempotencyKey',
    });
    this.version(2).stores({
      settings: 'id',
      sequences: 'docType',
      users: 'id, role, isActive',
      devices: 'id, userId, deviceCode, isActive',
      customers: 'id, customerCode, name, status, syncState',
      items: 'id, name, category, isActive, syncState',
      workEntries: 'id, workCode, customerId, workDate, billingStatus, billId, challanId, workerId, syncState, idempotencyKey',
      challans: 'id, challanNumber, customerId, challanDate, status, billId, syncState',
      bills: 'id, billNumber, customerId, billDate, dueDate, status, syncState, idempotencyKey',
      payments: 'id, receiptNumber, customerId, paymentDate, paymentMode, status, syncState, idempotencyKey',
      paymentAllocations: 'id, paymentId, billId, isReversed',
      ledgerEntries: 'id, customerId, entryDate, entryType, referenceType, referenceId',
      adjustments: 'id, adjustmentNumber, customerId, billId, adjustmentDate',
      auditLogs: 'id, entityType, entityId, action, createdAt',
      syncQueue: '++id, entityType, entityId, status, idempotencyKey',
      inventoryItems: 'id, name, status, category, updatedAt',
    });
  }
}

export const db = new WorkshopDatabase();

export const DEFAULT_WORKER_PERMISSIONS = {
  recordWork: true,
  viewAllWork: false,
  viewCustomers: true,
  manageInventory: false,
  createChallans: false,
  viewBilling: false,
  recordPayments: false,
  viewLedger: false,
  viewReports: false,
  viewAudit: false,
};

export const DEFAULT_SETTINGS: BusinessSettings = {
  id: 1,
  businessName: 'Ayush Enterprise',
  tagline: 'Hydraulic Fittings, Pipes & Workshop Services',
  address: 'Industrial Area, Phase II, Workshop Shed No. 14',
  phone: '+91 98250 00000',
  email: 'office@ayushenterprise.in',
  currency: 'INR',
  defaultBillingCycle: 'weekly',
  weekStartDay: 1,
  defaultDueDays: 7,
  enableTax: false,
  taxLabel: 'GST',
  defaultTaxRate: 18,
  gstin: '',
  challanPrefix: 'WC',
  billPrefix: 'WB',
  receiptPrefix: 'RC',
  workPrefix: 'WK',
  customerPrefix: 'CUS',
  challanShowAmounts: false,
  billFooterNote: 'Thank you for your business. Please clear dues by the due date.',
  receiptFooterNote: 'Payment received with thanks. Retain this receipt for your records.',
  financialYearStartMonth: 4,
  workerCanManageInventory: false,
  workerPermissions: { ...DEFAULT_WORKER_PERMISSIONS },
  upiId: '',
  upiPayeeName: 'Ayush Enterprise',
  supabaseDbQuotaMb: 500,
  supabaseStorageQuotaMb: 1024,
  updatedAt: new Date().toISOString(),
};
