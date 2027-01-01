// ============================================================================
// Core Domain Types — Workshop Work, Billing & Accounts Management System
// ============================================================================

export type UserRole = 'admin' | 'worker';
export type CustomerType = 'individual' | 'company';
export type RecordStatus = 'active' | 'inactive';
export type WorkBillingStatus = 'unbilled' | 'selected' | 'billed' | 'cancelled';
export type BillStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled';
export type PaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';
export type PaymentStatus = 'active' | 'reversed';
export type AllocationMode = 'specific' | 'fifo' | 'advance';
export type SyncState = 'local' | 'pending_sync' | 'synced' | 'sync_error';

export type LedgerEntryType =
  | 'opening_balance'
  | 'bill'
  | 'payment'
  | 'adjustment_debit'
  | 'adjustment_credit'
  | 'bill_reversal'
  | 'payment_reversal';

export interface UserProfile {
  id: string;
  fullName: string;
  phone?: string;
  email?: string;
  role: UserRole;
  isActive: boolean;
  deviceLimit: number;
  createdAt: string;
}

export interface WorkerPermissions {
  recordWork: boolean;
  viewAllWork: boolean;
  viewCustomers: boolean;
  manageInventory: boolean;
  createChallans: boolean;
  viewBilling: boolean;
  recordPayments: boolean;
  viewLedger: boolean;
  viewReports: boolean;
  viewAudit: boolean;
}

export interface BusinessSettings {
  id: number;
  businessName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  logoDataUrl?: string;
  currency: string;
  defaultBillingCycle: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'custom';
  weekStartDay: number; // 1 = Monday
  defaultDueDays: number;
  enableTax: boolean;
  taxLabel: string;
  defaultTaxRate: number;
  gstin: string;
  challanPrefix: string;
  billPrefix: string;
  receiptPrefix: string;
  workPrefix: string;
  customerPrefix: string;
  challanShowAmounts: boolean;
  billFooterNote: string;
  receiptFooterNote: string;
  financialYearStartMonth: number;
  workerPortalPasswordHash?: string;
  workerPortalPasswordUpdatedAt?: string;
  adminPortalPasswordHash?: string;
  settingsRecoveryPasswordHash?: string;
  settingsRecoveryPasswordUpdatedAt?: string;
  workerCanManageInventory?: boolean;
  workerPermissions?: WorkerPermissions;
  upiId?: string;
  upiPayeeName?: string;
  supabaseDbQuotaMb?: number;
  supabaseStorageQuotaMb?: number;
  migrationDate?: string;
  updatedAt: string;
}

export type InventoryStatus = 'high' | 'medium' | 'low';

export interface InventoryItem {
  id: string;
  name: string;
  category?: string;
  location?: string;
  status: InventoryStatus;
  notes?: string;
  updatedBy: string;
  updatedByName: string;
  syncState: SyncState;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceRecord {
  id: string;
  userId: string;
  deviceName: string;
  deviceCode: string;
  platform: string;
  isActive: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  customerCode: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
  customerType: CustomerType;
  openingBalance: number;
  openingBalanceDate: string;
  billingCycle: string;
  status: RecordStatus;
  notes?: string;
  syncState: SyncState;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkshopItem {
  id: string;
  name: string;
  category: string;
  defaultUnit: string;
  defaultRate?: number;
  aliases: string[];
  isActive: boolean;
  notes?: string;
  syncState: SyncState;
  createdAt: string;
  updatedAt: string;
}

export interface WorkEntry {
  id: string;
  workCode: string;
  customerId: string;
  customerName: string; // denormalized for quick offline rendering
  itemId?: string;
  itemName: string;
  quantity: number;
  unit: string;
  rate?: number;
  amount?: number;
  description?: string;
  workDate: string; // YYYY-MM-DD
  recordedAt: string; // ISO
  recordedVia: 'voice_natural' | 'voice_guided' | 'manual';
  voiceTranscript?: string;
  workerId: string;
  workerName: string;
  deviceId?: string;
  billingStatus: WorkBillingStatus;
  billId?: string;
  billNumber?: string;
  challanId?: string;
  challanNumber?: string;
  cancelReason?: string;
  syncState: SyncState;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentLineItem {
  workEntryId?: string;
  itemName: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  workDate?: string;
  description?: string;
}

export interface Challan {
  id: string;
  challanNumber: string;
  customerId: string;
  customerName: string;
  periodFrom: string;
  periodTo: string;
  challanDate: string;
  showAmounts: boolean;
  items: DocumentLineItem[];
  totalItems: number;
  totalAmount: number;
  notes?: string;
  status: 'draft' | 'issued' | 'billed' | 'cancelled';
  billId?: string;
  billNumber?: string;
  syncState: SyncState;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  customerId: string;
  customerName: string;
  billDate: string;
  periodFrom: string;
  periodTo: string;
  dueDate: string;
  items: DocumentLineItem[]; // Immutable snapshot
  subtotal: number;
  discount: number;
  adjustment: number;
  taxRate: number;
  taxAmount: number;
  netAmount: number; // Current bill charges ONLY (debited to ledger)
  previousBalance: number; // Snapshot of customer balance before this bill
  totalPayable: number; // previousBalance + netAmount (display helper, never double-debited)
  paidAmount: number; // Sum of active allocations against this bill
  balanceDue: number; // max(netAmount - paidAmount, 0)
  status: BillStatus;
  notes?: string;
  cancelReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  issuedAt?: string;
  issuedBy?: string;
  syncState: SyncState;
  idempotencyKey: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  amount: number;
  unallocatedAmount: number;
  paymentDate: string;
  paymentMode: PaymentMode;
  allocationMode: AllocationMode;
  referenceNumber?: string;
  notes?: string;
  recordedVia: 'manual' | 'voice';
  status: PaymentStatus;
  reversalReason?: string;
  reversedAt?: string;
  reversedBy?: string;
  syncState: SyncState;
  idempotencyKey: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAllocation {
  id: string;
  paymentId: string;
  billId: string;
  billNumber: string;
  amount: number;
  isReversed: boolean;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  customerId: string;
  entryDate: string; // YYYY-MM-DD
  entryType: LedgerEntryType;
  referenceType: 'customer' | 'bill' | 'payment' | 'adjustment';
  referenceId?: string;
  referenceNumber?: string;
  particulars: string;
  debit: number;
  credit: number;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface Adjustment {
  id: string;
  adjustmentNumber: string;
  customerId: string;
  customerName: string;
  billId?: string;
  billNumber?: string;
  adjustmentDate: string;
  direction: 'debit' | 'credit';
  amount: number;
  reason: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  entityType: string;
  entityId?: string;
  entityLabel?: string;
  action: 'create' | 'update' | 'issue' | 'cancel' | 'reverse' | 'allocate' | 'migrate' | 'settings';
  reason?: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  performedBy: string;
  performedByName: string;
  createdAt: string;
}

export interface SyncQueueItem {
  id?: number;
  entityType: string;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  idempotencyKey: string;
  status: 'pending' | 'synced' | 'error';
  errorMessage?: string;
  createdAt: string;
  attempts: number;
}

export interface SequenceRecord {
  docType: string;
  lastValue: number;
  padding: number;
}

export interface AgeingBuckets {
  bucket0to7: number;
  bucket8to30: number;
  bucket31to60: number;
  bucket60Plus: number;
  total: number;
}
