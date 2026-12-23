import { db, DEFAULT_SETTINGS } from './database';
import type {
  AuditLog,
  Bill,
  Challan,
  Customer,
  DeviceRecord,
  LedgerEntry,
  Payment,
  PaymentAllocation,
  UserProfile,
  WorkEntry,
  WorkshopItem,
} from '../types';
import { addDaysISO, nowISO, todayISO } from '../lib/utils';

export const DEMO_USERS: UserProfile[] = [
  {
    id: 'u-owner',
    fullName: 'Ayush Patel (Owner)',
    phone: '9825000001',
    email: 'owner@asenterprise.in',
    role: 'owner',
    isActive: true,
    deviceLimit: 5,
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'u-office',
    fullName: 'Priya Shah (Office)',
    phone: '9825000002',
    email: 'office@asenterprise.in',
    role: 'office_admin',
    isActive: true,
    deviceLimit: 3,
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'u-worker1',
    fullName: 'Ramesh Kumar (Worker)',
    phone: '9825000003',
    role: 'worker',
    isActive: true,
    deviceLimit: 2,
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'u-worker2',
    fullName: 'Suresh Verma (Worker)',
    phone: '9825000004',
    role: 'worker',
    isActive: true,
    deviceLimit: 2,
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'u-accounts',
    fullName: 'Nitin Mehta (Accounts)',
    phone: '9825000005',
    email: 'accounts@asenterprise.in',
    role: 'accounts',
    isActive: true,
    deviceLimit: 2,
    createdAt: '2026-12-01T09:00:00Z',
  },
];

export const DEFAULT_ITEMS: WorkshopItem[] = [
  { id: 'it-1', name: 'Hydraulic Pipe', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: 1000, aliases: ['pipe', 'hydraulic hose pipe', 'hose pipe'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-2', name: 'Hydraulic Fitting', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: 500, aliases: ['fitting', 'fittings', 'connector', 'nipple'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-3', name: 'Hydraulic Hose Assembly', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: 1400, aliases: ['hose', 'hose assembly', 'high pressure hose'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-4', name: 'Pipe Repair', category: 'Repair', defaultUnit: 'job', defaultRate: 500, aliases: ['repair', 'pipe repairing', 'leak repair', 'welding'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-5', name: 'Hose Crimping', category: 'Service', defaultUnit: 'job', defaultRate: 250, aliases: ['crimping', 'crimp', 'pressing'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-6', name: 'Quick Coupling', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: 350, aliases: ['coupler', 'coupling', 'male female'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-7', name: 'O-Ring / Seal Kit', category: 'Spares', defaultUnit: 'set', defaultRate: 180, aliases: ['seal', 'o ring', 'seal kit'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-8', name: 'Valve Repair', category: 'Repair', defaultUnit: 'job', defaultRate: 800, aliases: ['valve', 'control valve repair'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-9', name: 'Cylinder Seal Replacement', category: 'Repair', defaultUnit: 'job', defaultRate: 1600, aliases: ['cylinder', 'ram seal', 'piston seal'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-10', name: 'Swivel Elbow', category: 'Hydraulic', defaultUnit: 'pcs', defaultRate: 420, aliases: ['elbow', 'swivel', 'bend'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-11', name: 'Banjo Bolt & Washer', category: 'Spares', defaultUnit: 'set', defaultRate: 120, aliases: ['banjo', 'washer', 'bolt'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
  { id: 'it-12', name: 'Pressure Testing', category: 'Service', defaultUnit: 'job', defaultRate: 300, aliases: ['testing', 'pressure check', 'hydro test'], isActive: true, syncState: 'local', createdAt: nowISO(), updatedAt: nowISO() },
];

export async function initializeDatabase(loadDemoData = true): Promise<void> {
  const existingSettings = await db.settings.get(1);
  if (existingSettings) return;

  await db.settings.put({ ...DEFAULT_SETTINGS, updatedAt: nowISO() });
  await db.users.bulkPut(DEMO_USERS);

  const devices: DeviceRecord[] = [
    {
      id: 'dev-1',
      userId: 'u-worker1',
      deviceName: 'Ramesh Android Phone',
      deviceCode: 'AND-RK01',
      platform: 'Android PWA',
      isActive: true,
      lastSeenAt: nowISO(),
      createdAt: '2026-12-01T09:00:00Z',
    },
    {
      id: 'dev-2',
      userId: 'u-worker2',
      deviceName: 'Suresh Android Phone',
      deviceCode: 'AND-SV02',
      platform: 'Android PWA',
      isActive: true,
      lastSeenAt: nowISO(),
      createdAt: '2026-12-01T09:00:00Z',
    },
    {
      id: 'dev-3',
      userId: 'u-owner',
      deviceName: 'Office Desktop PC',
      deviceCode: 'WEB-OFF01',
      platform: 'Windows Chrome',
      isActive: true,
      lastSeenAt: nowISO(),
      createdAt: '2026-12-01T09:00:00Z',
    },
  ];
  await db.devices.bulkPut(devices);
  await db.items.bulkPut(DEFAULT_ITEMS);

  if (!loadDemoData) {
    await db.sequences.bulkPut([
      { docType: 'customer', lastValue: 0, padding: 4 },
      { docType: 'work', lastValue: 0, padding: 5 },
      { docType: 'challan', lastValue: 0, padding: 5 },
      { docType: 'bill', lastValue: 0, padding: 5 },
      { docType: 'receipt', lastValue: 0, padding: 5 },
      { docType: 'adjustment', lastValue: 0, padding: 5 },
    ]);
    return;
  }

  await seedRealisticDemoData();
}

/**
 * Seeds realistic data matching the exact Rahul Traders Week 1 → Week 2 continuity example
 * plus Sharma Enterprise, ABC Enterprise, and Patel Earthmovers.
 */
export async function seedRealisticDemoData(): Promise<void> {
  const today = todayISO();
  const d = (daysAgo: number) => addDaysISO(today, -daysAgo);

  const customers: Customer[] = [
    {
      id: 'cus-rahul',
      customerCode: 'CUS-0001',
      name: 'Rahul Traders',
      contactPerson: 'Rahul Bhai',
      phone: '9825111222',
      address: 'GIDC Plot 42, Opp. Highway Weighbridge',
      customerType: 'company',
      openingBalance: 0,
      openingBalanceDate: d(35),
      billingCycle: 'weekly',
      status: 'active',
      notes: 'Regular weekly billing every Sunday/Monday. Usually pays in instalments.',
      syncState: 'local',
      createdBy: 'u-owner',
      createdAt: d(35) + 'T09:00:00Z',
      updatedAt: nowISO(),
    },
    {
      id: 'cus-sharma',
      customerCode: 'CUS-0002',
      name: 'Sharma Enterprise',
      contactPerson: 'Vikram Sharma',
      phone: '9825333444',
      address: 'Ring Road, Near Transport Nagar',
      customerType: 'company',
      openingBalance: 12000,
      openingBalanceDate: d(45),
      billingCycle: 'weekly',
      status: 'active',
      notes: 'Old physical diary balance ₹12,000 carried forward.',
      syncState: 'local',
      createdBy: 'u-owner',
      createdAt: d(45) + 'T09:00:00Z',
      updatedAt: nowISO(),
    },
    {
      id: 'cus-abc',
      customerCode: 'CUS-0003',
      name: 'ABC Enterprise',
      contactPerson: 'Manish Desai',
      phone: '9825555666',
      address: 'Metro Industrial Park, Unit 7',
      customerType: 'company',
      openingBalance: 0,
      openingBalanceDate: d(40),
      billingCycle: 'weekly',
      status: 'active',
      notes: 'Prefers UPI payment after bill WhatsApp PDF.',
      syncState: 'local',
      createdBy: 'u-owner',
      createdAt: d(40) + 'T09:00:00Z',
      updatedAt: nowISO(),
    },
    {
      id: 'cus-patel',
      customerCode: 'CUS-0004',
      name: 'Patel Earthmovers',
      contactPerson: 'Kiran Patel',
      phone: '9825777888',
      address: 'Canal Road Quarry Yard',
      customerType: 'company',
      openingBalance: 5500,
      openingBalanceDate: d(65),
      billingCycle: 'weekly',
      status: 'active',
      notes: 'Heavy excavator hydraulic hoses.',
      syncState: 'local',
      createdBy: 'u-owner',
      createdAt: d(65) + 'T09:00:00Z',
      updatedAt: nowISO(),
    },
  ];

  // Rahul Traders:
  // Week 1 (billed WB-00001): 2 Hydraulic Pipe (₹2,000) + 3 Hydraulic Fitting (₹1,500) + 1 Pipe Repair (₹500) + 1 Hydraulic Pipe (₹2,000? Let's make exact ₹6,000!)
  //   -> 2 Hydraulic Pipe @ 1500 = 3000, 3 Hydraulic Fitting @ 500 = 1500, 1 Pipe Repair @ 1500? Even cleaner: 3 Hydraulic Pipe @ 1000 = 3000, 4 Hydraulic Fitting @ 500 = 2000, 2 Pipe Repair @ 500 = 1000 => ₹6,000!
  //   -> Paid ₹3,000 (₹2,000 Cash + ₹1,000 UPI) => Carried forward ₹3,000!
  // Week 2 (billed WB-00002): 2 Hydraulic Hose Assembly @ 1400 = 2800 + 2 Swivel Elbow @ 420 = 840 + 4 Hose Crimping @ 340 = 1360 => ₹5,000!
  //   -> Total Payable shown on Bill 2 = Prev ₹3,000 + New ₹5,000 = ₹8,000
  //   -> Paid ₹2,000 => Remaining Due = ₹6,000!
  // Plus unbilled work this week for Rahul Traders & Sharma Enterprise so unbilled reminders & Weekly Billing shine!

  const workEntries: WorkEntry[] = [
    // Rahul Week 1 (Billed on WB-00001 = ₹6,000)
    {
      id: 'wk-1', workCode: 'WK-00001', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-1', itemName: 'Hydraulic Pipe', quantity: 3, unit: 'pcs', rate: 1000, amount: 3000,
      description: 'High pressure 1-inch pipe', workDate: d(18), recordedAt: d(18) + 'T10:30:00Z',
      recordedVia: 'voice_natural', voiceTranscript: 'Rahul Traders ke liye 3 hydraulic pipe',
      workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'billed',
      billId: 'bill-1', billNumber: 'WB-00001', challanId: 'ch-1', challanNumber: 'WC-00001',
      syncState: 'local', idempotencyKey: 'seed-wk-1', createdAt: d(18) + 'T10:30:00Z', updatedAt: d(14) + 'T18:00:00Z',
    },
    {
      id: 'wk-2', workCode: 'WK-00002', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-2', itemName: 'Hydraulic Fitting', quantity: 4, unit: 'pcs', rate: 500, amount: 2000,
      workDate: d(17), recordedAt: d(17) + 'T14:10:00Z',
      recordedVia: 'voice_guided', workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'billed',
      billId: 'bill-1', billNumber: 'WB-00001', challanId: 'ch-1', challanNumber: 'WC-00001',
      syncState: 'local', idempotencyKey: 'seed-wk-2', createdAt: d(17) + 'T14:10:00Z', updatedAt: d(14) + 'T18:00:00Z',
    },
    {
      id: 'wk-3', workCode: 'WK-00003', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-4', itemName: 'Pipe Repair', quantity: 2, unit: 'job', rate: 500, amount: 1000,
      description: 'Weld & leak check', workDate: d(15), recordedAt: d(15) + 'T16:00:00Z',
      recordedVia: 'manual', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'billed',
      billId: 'bill-1', billNumber: 'WB-00001', challanId: 'ch-1', challanNumber: 'WC-00001',
      syncState: 'local', idempotencyKey: 'seed-wk-3', createdAt: d(15) + 'T16:00:00Z', updatedAt: d(14) + 'T18:00:00Z',
    },
    // Rahul Week 2 (Billed on WB-00002 = ₹5,000)
    {
      id: 'wk-4', workCode: 'WK-00004', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-3', itemName: 'Hydraulic Hose Assembly', quantity: 2, unit: 'pcs', rate: 1400, amount: 2800,
      workDate: d(10), recordedAt: d(10) + 'T11:20:00Z',
      recordedVia: 'voice_natural', voiceTranscript: 'Rahul Traders 2 hydraulic hose assembly',
      workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'billed',
      billId: 'bill-2', billNumber: 'WB-00002', syncState: 'local', idempotencyKey: 'seed-wk-4',
      createdAt: d(10) + 'T11:20:00Z', updatedAt: d(7) + 'T18:00:00Z',
    },
    {
      id: 'wk-5', workCode: 'WK-00005', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-10', itemName: 'Swivel Elbow', quantity: 2, unit: 'pcs', rate: 420, amount: 840,
      workDate: d(9), recordedAt: d(9) + 'T13:05:00Z',
      recordedVia: 'voice_natural', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'billed',
      billId: 'bill-2', billNumber: 'WB-00002', syncState: 'local', idempotencyKey: 'seed-wk-5',
      createdAt: d(9) + 'T13:05:00Z', updatedAt: d(7) + 'T18:00:00Z',
    },
    {
      id: 'wk-6', workCode: 'WK-00006', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-5', itemName: 'Hose Crimping', quantity: 4, unit: 'job', rate: 340, amount: 1360,
      description: 'Double-braid heavy crimping', workDate: d(8), recordedAt: d(8) + 'T15:40:00Z',
      recordedVia: 'manual', workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'billed',
      billId: 'bill-2', billNumber: 'WB-00002', syncState: 'local', idempotencyKey: 'seed-wk-6',
      createdAt: d(8) + 'T15:40:00Z', updatedAt: d(7) + 'T18:00:00Z',
    },
    // ABC Enterprise (Fully paid bill WB-00003 = ₹4,500)
    {
      id: 'wk-7', workCode: 'WK-00007', customerId: 'cus-abc', customerName: 'ABC Enterprise',
      itemId: 'it-9', itemName: 'Cylinder Seal Replacement', quantity: 2, unit: 'job', rate: 1600, amount: 3200,
      workDate: d(12), recordedAt: d(12) + 'T11:00:00Z',
      recordedVia: 'manual', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'billed',
      billId: 'bill-3', billNumber: 'WB-00003', syncState: 'local', idempotencyKey: 'seed-wk-7',
      createdAt: d(12) + 'T11:00:00Z', updatedAt: d(11) + 'T17:00:00Z',
    },
    {
      id: 'wk-8', workCode: 'WK-00008', customerId: 'cus-abc', customerName: 'ABC Enterprise',
      itemId: 'it-12', itemName: 'Pressure Testing', quantity: 1, unit: 'job', rate: 300, amount: 300,
      workDate: d(11), recordedAt: d(11) + 'T12:15:00Z',
      recordedVia: 'voice_natural', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'billed',
      billId: 'bill-3', billNumber: 'WB-00003', syncState: 'local', idempotencyKey: 'seed-wk-8',
      createdAt: d(11) + 'T12:15:00Z', updatedAt: d(11) + 'T17:00:00Z',
    },
    {
      id: 'wk-9', workCode: 'WK-00009', customerId: 'cus-abc', customerName: 'ABC Enterprise',
      itemId: 'it-1', itemName: 'Hydraulic Pipe', quantity: 1, unit: 'pcs', rate: 1000, amount: 1000,
      workDate: d(11), recordedAt: d(11) + 'T15:30:00Z',
      recordedVia: 'voice_natural', workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'billed',
      billId: 'bill-3', billNumber: 'WB-00003', syncState: 'local', idempotencyKey: 'seed-wk-9',
      createdAt: d(11) + 'T15:30:00Z', updatedAt: d(11) + 'T17:00:00Z',
    },
    // Unbilled work entries ready for Weekly Billing!
    {
      id: 'wk-10', workCode: 'WK-00010', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-1', itemName: 'Hydraulic Pipe', quantity: 2, unit: 'pcs', rate: 1000, amount: 2000,
      description: 'Urgent replacement pipe', workDate: d(2), recordedAt: d(2) + 'T09:45:00Z',
      recordedVia: 'voice_natural', voiceTranscript: 'Rahul Traders 2 hydraulic pipe',
      workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'unbilled',
      syncState: 'local', idempotencyKey: 'seed-wk-10', createdAt: d(2) + 'T09:45:00Z', updatedAt: d(2) + 'T09:45:00Z',
    },
    {
      id: 'wk-11', workCode: 'WK-00011', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      itemId: 'it-2', itemName: 'Hydraulic Fitting', quantity: 3, unit: 'pcs',
      description: 'Rate to be decided by office', workDate: today, recordedAt: nowISO(),
      recordedVia: 'voice_natural', voiceTranscript: 'Rahul Traders ke liye 3 hydraulic fitting',
      workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'unbilled',
      syncState: 'local', idempotencyKey: 'seed-wk-11', createdAt: nowISO(), updatedAt: nowISO(),
    },
    {
      id: 'wk-12', workCode: 'WK-00012', customerId: 'cus-sharma', customerName: 'Sharma Enterprise',
      itemId: 'it-3', itemName: 'Hydraulic Hose Assembly', quantity: 3, unit: 'pcs', rate: 1400, amount: 4200,
      workDate: d(3), recordedAt: d(3) + 'T11:30:00Z',
      recordedVia: 'manual', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'unbilled',
      syncState: 'local', idempotencyKey: 'seed-wk-12', createdAt: d(3) + 'T11:30:00Z', updatedAt: d(3) + 'T11:30:00Z',
    },
    {
      id: 'wk-13', workCode: 'WK-00013', customerId: 'cus-sharma', customerName: 'Sharma Enterprise',
      itemId: 'it-8', itemName: 'Valve Repair', quantity: 1, unit: 'job', rate: 800, amount: 800,
      description: 'Main loader valve', workDate: today, recordedAt: nowISO(),
      recordedVia: 'voice_guided', workerId: 'u-worker2', workerName: 'Suresh Verma (Worker)', billingStatus: 'unbilled',
      syncState: 'local', idempotencyKey: 'seed-wk-13', createdAt: nowISO(), updatedAt: nowISO(),
    },
    {
      id: 'wk-14', workCode: 'WK-00014', customerId: 'cus-patel', customerName: 'Patel Earthmovers',
      itemId: 'it-6', itemName: 'Quick Coupling', quantity: 4, unit: 'pcs', rate: 350, amount: 1400,
      workDate: d(1), recordedAt: d(1) + 'T16:20:00Z',
      recordedVia: 'voice_natural', workerId: 'u-worker1', workerName: 'Ramesh Kumar (Worker)', billingStatus: 'unbilled',
      syncState: 'local', idempotencyKey: 'seed-wk-14', createdAt: d(1) + 'T16:20:00Z', updatedAt: d(1) + 'T16:20:00Z',
    },
  ];

  const challans: Challan[] = [
    {
      id: 'ch-1',
      challanNumber: 'WC-00001',
      customerId: 'cus-rahul',
      customerName: 'Rahul Traders',
      periodFrom: d(19),
      periodTo: d(14),
      challanDate: d(14),
      showAmounts: false,
      items: [
        { workEntryId: 'wk-1', itemName: 'Hydraulic Pipe', quantity: 3, unit: 'pcs', rate: 1000, amount: 3000, workDate: d(18) },
        { workEntryId: 'wk-2', itemName: 'Hydraulic Fitting', quantity: 4, unit: 'pcs', rate: 500, amount: 2000, workDate: d(17) },
        { workEntryId: 'wk-3', itemName: 'Pipe Repair', quantity: 2, unit: 'job', rate: 500, amount: 1000, workDate: d(15) },
      ],
      totalItems: 9,
      totalAmount: 6000,
      status: 'billed',
      billId: 'bill-1',
      billNumber: 'WB-00001',
      syncState: 'local',
      createdBy: 'u-office',
      createdByName: 'Priya Shah (Office)',
      createdAt: d(14) + 'T17:00:00Z',
      updatedAt: d(14) + 'T18:00:00Z',
    },
  ];

  const bills: Bill[] = [
    {
      id: 'bill-1',
      billNumber: 'WB-00001',
      customerId: 'cus-rahul',
      customerName: 'Rahul Traders',
      billDate: d(14),
      periodFrom: d(19),
      periodTo: d(14),
      dueDate: d(7),
      items: [
        { workEntryId: 'wk-1', itemName: 'Hydraulic Pipe', quantity: 3, unit: 'pcs', rate: 1000, amount: 3000, workDate: d(18) },
        { workEntryId: 'wk-2', itemName: 'Hydraulic Fitting', quantity: 4, unit: 'pcs', rate: 500, amount: 2000, workDate: d(17) },
        { workEntryId: 'wk-3', itemName: 'Pipe Repair', quantity: 2, unit: 'job', rate: 500, amount: 1000, workDate: d(15) },
      ],
      subtotal: 6000,
      discount: 0,
      adjustment: 0,
      taxRate: 0,
      taxAmount: 0,
      netAmount: 6000,
      previousBalance: 0,
      totalPayable: 6000,
      paidAmount: 3000,
      balanceDue: 3000,
      status: 'overdue',
      notes: 'Week 1 hydraulic jobs',
      issuedAt: d(14) + 'T18:00:00Z',
      issuedBy: 'u-office',
      syncState: 'local',
      idempotencyKey: 'seed-bill-1',
      createdBy: 'u-office',
      createdByName: 'Priya Shah (Office)',
      createdAt: d(14) + 'T18:00:00Z',
      updatedAt: d(12) + 'T10:00:00Z',
    },
    {
      id: 'bill-2',
      billNumber: 'WB-00002',
      customerId: 'cus-rahul',
      customerName: 'Rahul Traders',
      billDate: d(7),
      periodFrom: d(13),
      periodTo: d(7),
      dueDate: today,
      items: [
        { workEntryId: 'wk-4', itemName: 'Hydraulic Hose Assembly', quantity: 2, unit: 'pcs', rate: 1400, amount: 2800, workDate: d(10) },
        { workEntryId: 'wk-5', itemName: 'Swivel Elbow', quantity: 2, unit: 'pcs', rate: 420, amount: 840, workDate: d(9) },
        { workEntryId: 'wk-6', itemName: 'Hose Crimping', quantity: 4, unit: 'job', rate: 340, amount: 1360, workDate: d(8) },
      ],
      subtotal: 5000,
      discount: 0,
      adjustment: 0,
      taxRate: 0,
      taxAmount: 0,
      netAmount: 5000,
      previousBalance: 3000,
      totalPayable: 8000,
      paidAmount: 2000,
      balanceDue: 3000,
      status: 'partially_paid',
      notes: 'Week 2 hydraulic jobs (Prev ₹3,000 carried forward)',
      issuedAt: d(7) + 'T18:00:00Z',
      issuedBy: 'u-office',
      syncState: 'local',
      idempotencyKey: 'seed-bill-2',
      createdBy: 'u-office',
      createdByName: 'Priya Shah (Office)',
      createdAt: d(7) + 'T18:00:00Z',
      updatedAt: d(4) + 'T12:00:00Z',
    },
    {
      id: 'bill-3',
      billNumber: 'WB-00003',
      customerId: 'cus-abc',
      customerName: 'ABC Enterprise',
      billDate: d(10),
      periodFrom: d(16),
      periodTo: d(10),
      dueDate: d(3),
      items: [
        { workEntryId: 'wk-7', itemName: 'Cylinder Seal Replacement', quantity: 2, unit: 'job', rate: 1600, amount: 3200, workDate: d(12) },
        { workEntryId: 'wk-8', itemName: 'Pressure Testing', quantity: 1, unit: 'job', rate: 300, amount: 300, workDate: d(11) },
        { workEntryId: 'wk-9', itemName: 'Hydraulic Pipe', quantity: 1, unit: 'pcs', rate: 1000, amount: 1000, workDate: d(11) },
      ],
      subtotal: 4500,
      discount: 0,
      adjustment: 0,
      taxRate: 0,
      taxAmount: 0,
      netAmount: 4500,
      previousBalance: 0,
      totalPayable: 4500,
      paidAmount: 4500,
      balanceDue: 0,
      status: 'paid',
      issuedAt: d(10) + 'T17:00:00Z',
      issuedBy: 'u-owner',
      syncState: 'local',
      idempotencyKey: 'seed-bill-3',
      createdBy: 'u-owner',
      createdByName: 'Ayush Patel (Owner)',
      createdAt: d(10) + 'T17:00:00Z',
      updatedAt: d(8) + 'T15:00:00Z',
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay-1', receiptNumber: 'RC-00001', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      amount: 2000, unallocatedAmount: 0, paymentDate: d(13), paymentMode: 'cash', allocationMode: 'specific',
      notes: 'First instalment against WB-00001', recordedVia: 'manual', status: 'active',
      syncState: 'local', idempotencyKey: 'seed-pay-1', recordedBy: 'u-owner', recordedByName: 'Ayush Patel (Owner)',
      createdAt: d(13) + 'T11:00:00Z', updatedAt: d(13) + 'T11:00:00Z',
    },
    {
      id: 'pay-2', receiptNumber: 'RC-00002', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      amount: 1000, unallocatedAmount: 0, paymentDate: d(12), paymentMode: 'upi', allocationMode: 'specific',
      referenceNumber: 'UPI-634829104', notes: 'Second instalment against WB-00001', recordedVia: 'voice', status: 'active',
      syncState: 'local', idempotencyKey: 'seed-pay-2', recordedBy: 'u-owner', recordedByName: 'Ayush Patel (Owner)',
      createdAt: d(12) + 'T10:00:00Z', updatedAt: d(12) + 'T10:00:00Z',
    },
    {
      id: 'pay-3', receiptNumber: 'RC-00003', customerId: 'cus-abc', customerName: 'ABC Enterprise',
      amount: 4500, unallocatedAmount: 0, paymentDate: d(8), paymentMode: 'upi', allocationMode: 'specific',
      referenceNumber: 'UPI-889201445', notes: 'Full settlement WB-00003', recordedVia: 'manual', status: 'active',
      syncState: 'local', idempotencyKey: 'seed-pay-3', recordedBy: 'u-accounts', recordedByName: 'Nitin Mehta (Accounts)',
      createdAt: d(8) + 'T15:00:00Z', updatedAt: d(8) + 'T15:00:00Z',
    },
    {
      id: 'pay-4', receiptNumber: 'RC-00004', customerId: 'cus-rahul', customerName: 'Rahul Traders',
      amount: 2000, unallocatedAmount: 0, paymentDate: d(4), paymentMode: 'cash', allocationMode: 'specific',
      notes: 'Week 2 partial payment against WB-00002', recordedVia: 'voice', status: 'active',
      syncState: 'local', idempotencyKey: 'seed-pay-4', recordedBy: 'u-owner', recordedByName: 'Ayush Patel (Owner)',
      createdAt: d(4) + 'T12:00:00Z', updatedAt: d(4) + 'T12:00:00Z',
    },
  ];

  const allocations: PaymentAllocation[] = [
    { id: 'al-1', paymentId: 'pay-1', billId: 'bill-1', billNumber: 'WB-00001', amount: 2000, isReversed: false, createdAt: d(13) + 'T11:00:00Z' },
    { id: 'al-2', paymentId: 'pay-2', billId: 'bill-1', billNumber: 'WB-00001', amount: 1000, isReversed: false, createdAt: d(12) + 'T10:00:00Z' },
    { id: 'al-3', paymentId: 'pay-3', billId: 'bill-3', billNumber: 'WB-00003', amount: 4500, isReversed: false, createdAt: d(8) + 'T15:00:00Z' },
    { id: 'al-4', paymentId: 'pay-4', billId: 'bill-2', billNumber: 'WB-00002', amount: 2000, isReversed: false, createdAt: d(4) + 'T12:00:00Z' },
  ];

  // Exact ledger reconciliation:
  // Rahul Traders: +6000 (WB-00001) - 2000 (RC-00001) - 1000 (RC-00002) + 5000 (WB-00002) - 2000 (RC-00004) = ₹6,000!
  // Sharma Enterprise: +12000 (opening balance) = ₹12,000!
  // ABC Enterprise: +4500 - 4500 = ₹0!
  // Patel Earthmovers: +5500 (opening balance) = ₹5,500!
  const ledgerEntries: LedgerEntry[] = [
    {
      id: 'lg-1', customerId: 'cus-sharma', entryDate: d(45), entryType: 'opening_balance',
      referenceType: 'customer', referenceId: 'cus-sharma', referenceNumber: 'CUS-0002',
      particulars: 'Opening balance from physical diary', debit: 12000, credit: 0,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(45) + 'T09:00:00Z',
    },
    {
      id: 'lg-2', customerId: 'cus-patel', entryDate: d(65), entryType: 'opening_balance',
      referenceType: 'customer', referenceId: 'cus-patel', referenceNumber: 'CUS-0004',
      particulars: 'Opening balance from physical diary', debit: 5500, credit: 0,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(65) + 'T09:00:00Z',
    },
    {
      id: 'lg-3', customerId: 'cus-rahul', entryDate: d(14), entryType: 'bill',
      referenceType: 'bill', referenceId: 'bill-1', referenceNumber: 'WB-00001',
      particulars: 'Weekly Bill WB-00001 (Week 1)', debit: 6000, credit: 0,
      createdBy: 'u-office', createdByName: 'Priya Shah (Office)', createdAt: d(14) + 'T18:00:00Z',
    },
    {
      id: 'lg-4', customerId: 'cus-rahul', entryDate: d(13), entryType: 'payment',
      referenceType: 'payment', referenceId: 'pay-1', referenceNumber: 'RC-00001',
      particulars: 'Payment received — Cash (WB-00001)', debit: 0, credit: 2000,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(13) + 'T11:00:00Z',
    },
    {
      id: 'lg-5', customerId: 'cus-rahul', entryDate: d(12), entryType: 'payment',
      referenceType: 'payment', referenceId: 'pay-2', referenceNumber: 'RC-00002',
      particulars: 'Payment received — UPI (WB-00001)', debit: 0, credit: 1000,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(12) + 'T10:00:00Z',
    },
    {
      id: 'lg-6', customerId: 'cus-abc', entryDate: d(10), entryType: 'bill',
      referenceType: 'bill', referenceId: 'bill-3', referenceNumber: 'WB-00003',
      particulars: 'Weekly Bill WB-00003', debit: 4500, credit: 0,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(10) + 'T17:00:00Z',
    },
    {
      id: 'lg-7', customerId: 'cus-abc', entryDate: d(8), entryType: 'payment',
      referenceType: 'payment', referenceId: 'pay-3', referenceNumber: 'RC-00003',
      particulars: 'Payment received — UPI (WB-00003)', debit: 0, credit: 4500,
      createdBy: 'u-accounts', createdByName: 'Nitin Mehta (Accounts)', createdAt: d(8) + 'T15:00:00Z',
    },
    {
      id: 'lg-8', customerId: 'cus-rahul', entryDate: d(7), entryType: 'bill',
      referenceType: 'bill', referenceId: 'bill-2', referenceNumber: 'WB-00002',
      particulars: 'Weekly Bill WB-00002 (Week 2)', debit: 5000, credit: 0,
      createdBy: 'u-office', createdByName: 'Priya Shah (Office)', createdAt: d(7) + 'T18:00:00Z',
    },
    {
      id: 'lg-9', customerId: 'cus-rahul', entryDate: d(4), entryType: 'payment',
      referenceType: 'payment', referenceId: 'pay-4', referenceNumber: 'RC-00004',
      particulars: 'Payment received — Cash (WB-00002)', debit: 0, credit: 2000,
      createdBy: 'u-owner', createdByName: 'Ayush Patel (Owner)', createdAt: d(4) + 'T12:00:00Z',
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-1', entityType: 'customer', entityId: 'cus-sharma', entityLabel: 'Sharma Enterprise',
      action: 'migrate', reason: 'Historical opening balance imported from diary',
      newValues: { openingBalance: 12000 }, performedBy: 'u-owner', performedByName: 'Ayush Patel (Owner)',
      createdAt: d(45) + 'T09:05:00Z',
    },
    {
      id: 'aud-2', entityType: 'bill', entityId: 'bill-1', entityLabel: 'WB-00001',
      action: 'issue', reason: 'Week 1 bill issued to Rahul Traders',
      newValues: { netAmount: 6000, previousBalance: 0, totalPayable: 6000 },
      performedBy: 'u-office', performedByName: 'Priya Shah (Office)', createdAt: d(14) + 'T18:00:00Z',
    },
    {
      id: 'aud-3', entityType: 'payment', entityId: 'pay-1', entityLabel: 'RC-00001',
      action: 'create', reason: 'Cash instalment received',
      newValues: { amount: 2000, mode: 'cash', bill: 'WB-00001' },
      performedBy: 'u-owner', performedByName: 'Ayush Patel (Owner)', createdAt: d(13) + 'T11:00:00Z',
    },
    {
      id: 'aud-4', entityType: 'bill', entityId: 'bill-2', entityLabel: 'WB-00002',
      action: 'issue', reason: 'Week 2 bill issued (carried forward ₹3,000)',
      newValues: { netAmount: 5000, previousBalance: 3000, totalPayable: 8000 },
      performedBy: 'u-office', performedByName: 'Priya Shah (Office)', createdAt: d(7) + 'T18:00:00Z',
    },
    {
      id: 'aud-5', entityType: 'payment', entityId: 'pay-4', entityLabel: 'RC-00004',
      action: 'create', reason: 'Partial payment via voice record',
      newValues: { amount: 2000, mode: 'cash', bill: 'WB-00002' },
      performedBy: 'u-owner', performedByName: 'Ayush Patel (Owner)', createdAt: d(4) + 'T12:00:00Z',
    },
  ];

  await db.transaction(
    'rw',
    [db.customers, db.workEntries, db.challans, db.bills, db.payments, db.paymentAllocations, db.ledgerEntries, db.auditLogs, db.sequences],
    async () => {
      await db.customers.bulkPut(customers);
      await db.workEntries.bulkPut(workEntries);
      await db.challans.bulkPut(challans);
      await db.bills.bulkPut(bills);
      await db.payments.bulkPut(payments);
      await db.paymentAllocations.bulkPut(allocations);
      await db.ledgerEntries.bulkPut(ledgerEntries);
      await db.auditLogs.bulkPut(auditLogs);
      await db.sequences.bulkPut([
        { docType: 'customer', lastValue: 4, padding: 4 },
        { docType: 'work', lastValue: 14, padding: 5 },
        { docType: 'challan', lastValue: 1, padding: 5 },
        { docType: 'bill', lastValue: 3, padding: 5 },
        { docType: 'receipt', lastValue: 4, padding: 5 },
        { docType: 'adjustment', lastValue: 0, padding: 5 },
      ]);
    }
  );
}

export async function clearAllDataAndReset(withDemoData: boolean): Promise<void> {
  await db.delete();
  await db.open();
  await initializeDatabase(withDemoData);
}
