-- ============================================================================
-- Workshop Work, Billing & Accounts Management System
-- Migration 0001: Complete Initial Schema (All 10 Modules)
-- Compatible with Supabase Postgres 15+
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------- ENUM TYPES ----------
create type user_role as enum ('admin', 'worker');
create type customer_type as enum ('individual', 'company');
create type record_status as enum ('active', 'inactive');
create type work_billing_status as enum ('unbilled', 'selected', 'billed', 'cancelled');
create type bill_status as enum ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'cancelled');
create type payment_mode as enum ('cash', 'upi', 'bank_transfer', 'cheque', 'other');
create type payment_status as enum ('active', 'reversed');
create type ledger_entry_type as enum (
  'opening_balance',
  'bill',
  'payment',
  'adjustment_debit',
  'adjustment_credit',
  'bill_reversal',
  'payment_reversal'
);
create type sync_origin as enum ('web', 'android_pwa', 'migration');

-- ---------- 1. USERS / PROFILES & DEVICES ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text,
  email text,
  role user_role not null default 'worker',
  is_active boolean not null default true,
  device_limit integer not null default 3,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_name text not null,
  device_code text not null unique,
  platform text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------- 2. BUSINESS SETTINGS & NUMBER SEQUENCES ----------
create table public.business_settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'Ayush Enterprise',
  tagline text default 'Hydraulic Fittings & Workshop Services',
  address text default '',
  phone text default '',
  email text default '',
  logo_url text,
  worker_portal_password_hash text,
  worker_portal_password_updated_at timestamptz,
  admin_portal_password_hash text,
  currency text not null default 'INR',
  default_billing_cycle text not null default 'weekly' check (default_billing_cycle in ('daily', 'weekly', 'biweekly', 'monthly', 'custom')),
  week_start_day integer not null default 1 check (week_start_day between 0 and 6),
  default_due_days integer not null default 7,
  enable_tax boolean not null default false,
  tax_label text default 'GST',
  default_tax_rate numeric(6,2) not null default 0,
  gstin text default '',
  challan_prefix text not null default 'WC',
  bill_prefix text not null default 'WB',
  receipt_prefix text not null default 'RC',
  work_prefix text not null default 'WK',
  customer_prefix text not null default 'CUS',
  challan_show_amounts boolean not null default false,
  bill_footer_note text default 'Thank you for your business. Please clear dues by the due date.',
  receipt_footer_note text default 'Payment received with thanks.',
  financial_year_start_month integer not null default 4 check (financial_year_start_month between 1 and 12),
  migration_date date,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

insert into public.business_settings (id) values (1) on conflict (id) do nothing;

create table public.document_sequences (
  doc_type text primary key, -- 'customer' | 'work' | 'challan' | 'bill' | 'receipt' | 'adjustment'
  last_value bigint not null default 0,
  padding integer not null default 5,
  updated_at timestamptz not null default now()
);

insert into public.document_sequences (doc_type, last_value, padding) values
  ('customer', 0, 4),
  ('work', 0, 5),
  ('challan', 0, 5),
  ('bill', 0, 5),
  ('receipt', 0, 5),
  ('adjustment', 0, 5)
on conflict (doc_type) do nothing;

-- ---------- 3. CUSTOMERS ----------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_code text not null unique,
  name text not null,
  contact_person text,
  phone text,
  address text,
  customer_type customer_type not null default 'company',
  opening_balance numeric(14,2) not null default 0,
  opening_balance_date date not null default current_date,
  billing_cycle text default 'weekly',
  status record_status not null default 'active',
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_customers_name on public.customers using gin (to_tsvector('simple', name));
create index idx_customers_status on public.customers(status);

-- ---------- 4. ITEM & SERVICE DIRECTORY ----------
create table public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'Hydraulic',
  default_unit text not null default 'pcs',
  default_rate numeric(12,2),
  aliases text[] not null default '{}',
  is_active boolean not null default true,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_items_active on public.items(is_active);

-- ---------- 5. CHALLANS ----------
create table public.challans (
  id uuid primary key default gen_random_uuid(),
  challan_number text not null unique,
  customer_id uuid not null references public.customers(id),
  period_from date not null,
  period_to date not null,
  challan_date date not null default current_date,
  show_amounts boolean not null default false,
  total_items numeric(12,3) not null default 0,
  total_amount numeric(14,2) not null default 0,
  notes text,
  status text not null default 'issued' check (status in ('draft', 'issued', 'billed', 'cancelled')),
  bill_id uuid,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 6. BILLS (IMMUTABLE SNAPSHOTS) ----------
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  bill_number text not null unique,
  customer_id uuid not null references public.customers(id),
  bill_date date not null default current_date,
  period_from date not null,
  period_to date not null,
  due_date date not null,
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  adjustment numeric(14,2) not null default 0,
  tax_rate numeric(6,2) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  net_amount numeric(14,2) not null default 0,
  previous_balance numeric(14,2) not null default 0,
  total_payable numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  status bill_status not null default 'draft',
  notes text,
  cancel_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id),
  issued_at timestamptz,
  issued_by uuid references public.profiles(id),
  created_by uuid references public.profiles(id),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_bills_customer_status on public.bills(customer_id, status);
create index idx_bills_dates on public.bills(bill_date, due_date);

alter table public.challans
  add constraint fk_challans_bill foreign key (bill_id) references public.bills(id);

-- ---------- 7. WORK ENTRIES ----------
create table public.work_entries (
  id uuid primary key default gen_random_uuid(),
  work_code text not null unique,
  customer_id uuid not null references public.customers(id),
  item_id uuid references public.items(id),
  item_name text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null default 'pcs',
  rate numeric(12,2),
  amount numeric(14,2),
  description text,
  work_date date not null default current_date,
  recorded_at timestamptz not null default now(),
  recorded_via text not null default 'manual' check (recorded_via in ('voice_natural', 'voice_guided', 'manual')),
  voice_transcript text,
  worker_id uuid references public.profiles(id),
  worker_name text,
  device_id uuid references public.devices(id),
  billing_status work_billing_status not null default 'unbilled',
  bill_id uuid references public.bills(id),
  challan_id uuid references public.challans(id),
  cancel_reason text,
  origin sync_origin not null default 'web',
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_work_customer_status on public.work_entries(customer_id, billing_status);
create index idx_work_date on public.work_entries(work_date);
create index idx_work_bill on public.work_entries(bill_id);

-- Snapshot tables for Challan & Bill items
create table public.challan_items (
  id uuid primary key default gen_random_uuid(),
  challan_id uuid not null references public.challans(id) on delete cascade,
  work_entry_id uuid references public.work_entries(id),
  item_name text not null,
  quantity numeric(12,3) not null,
  unit text not null,
  rate numeric(12,2),
  amount numeric(14,2),
  work_date date,
  description text
);

create table public.bill_items (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  work_entry_id uuid references public.work_entries(id),
  item_name text not null,
  quantity numeric(12,3) not null,
  unit text not null,
  rate numeric(12,2) not null default 0,
  amount numeric(14,2) not null default 0,
  work_date date,
  description text
);

-- ---------- 8. PAYMENTS & ALLOCATIONS ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  customer_id uuid not null references public.customers(id),
  amount numeric(14,2) not null check (amount > 0),
  unallocated_amount numeric(14,2) not null default 0 check (unallocated_amount >= 0),
  payment_date date not null default current_date,
  payment_mode payment_mode not null default 'cash',
  allocation_mode text not null default 'specific' check (allocation_mode in ('specific', 'fifo', 'advance')),
  reference_number text,
  notes text,
  recorded_via text not null default 'manual' check (recorded_via in ('manual', 'voice')),
  status payment_status not null default 'active',
  reversal_reason text,
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id),
  recorded_by uuid references public.profiles(id),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_payments_customer_date on public.payments(customer_id, payment_date);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete restrict,
  bill_id uuid not null references public.bills(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  is_reversed boolean not null default false,
  created_at timestamptz not null default now()
);

create index idx_allocations_bill on public.payment_allocations(bill_id);
create index idx_allocations_payment on public.payment_allocations(payment_id);

-- ---------- 9. CUSTOMER LEDGER (SOURCE OF TRUTH FOR BALANCES) ----------
create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  entry_date date not null,
  entry_type ledger_entry_type not null,
  reference_type text not null, -- 'customer' | 'bill' | 'payment' | 'adjustment'
  reference_id uuid,
  reference_number text,
  particulars text not null,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (not (debit > 0 and credit > 0))
);

create index idx_ledger_customer_date on public.ledger_entries(customer_id, entry_date, created_at);

-- ---------- 10. ADJUSTMENTS / CREDIT & DEBIT NOTES ----------
create table public.adjustments (
  id uuid primary key default gen_random_uuid(),
  adjustment_number text not null unique,
  customer_id uuid not null references public.customers(id),
  bill_id uuid references public.bills(id),
  adjustment_date date not null default current_date,
  direction text not null check (direction in ('debit', 'credit')),
  amount numeric(14,2) not null check (amount > 0),
  reason text not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- 11. IMMUTABLE AUDIT LOGS ----------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid,
  entity_label text,
  action text not null, -- 'create' | 'update' | 'issue' | 'cancel' | 'reverse' | 'allocate' | 'migrate' | 'settings'
  reason text,
  old_values jsonb,
  new_values jsonb,
  performed_by uuid references public.profiles(id),
  performed_by_name text,
  device_id uuid references public.devices(id),
  created_at timestamptz not null default now()
);

create index idx_audit_entity on public.audit_logs(entity_type, entity_id);
create index idx_audit_created on public.audit_logs(created_at desc);

-- ---------- UPDATED_AT TRIGGER ----------
create or replace function public.handle_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','customers','items','work_entries','challans','bills','payments','business_settings']
  loop
    execute format('create trigger trg_%I_updated_at before update on public.%I for each row execute function public.handle_updated_at();', t, t);
  end loop;
end $$;


-- ============================================================================
-- Workshop Work, Billing & Accounts Management System
-- Migration 0002: Role Helpers, RLS Policies & Atomic Financial Functions
-- ============================================================================

-- ---------- ROLE HELPERS ----------
create or replace function public.current_user_role()
returns user_role language sql stable security definer as $$
  select role from public.profiles where id = auth.uid() and is_active = true;
$$;

create or replace function public.is_admin_or_owner()
returns boolean language sql stable security definer as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

create or replace function public.can_access_finance()
returns boolean language sql stable security definer as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

-- ---------- ATOMIC DOCUMENT NUMBERING ----------
create or replace function public.next_document_number(p_doc_type text, p_prefix text)
returns text language plpgsql security definer as $$
declare
  v_val bigint;
  v_pad integer;
begin
  update public.document_sequences
     set last_value = last_value + 1, updated_at = now()
   where doc_type = p_doc_type
   returning last_value, padding into v_val, v_pad;

  if not found then
    insert into public.document_sequences(doc_type, last_value, padding)
    values (p_doc_type, 1, 5)
    returning last_value, padding into v_val, v_pad;
  end if;

  return p_prefix || '-' || lpad(v_val::text, v_pad, '0');
end;
$$;

-- ---------- CUSTOMER BALANCE AS OF DATE (LEDGER RECONCILIATION) ----------
create or replace function public.get_customer_balance(p_customer_id uuid, p_as_of date default null)
returns numeric language sql stable security definer as $$
  select coalesce(sum(debit - credit), 0)::numeric(14,2)
    from public.ledger_entries
   where customer_id = p_customer_id
     and (p_as_of is null or entry_date <= p_as_of);
$$;

-- ---------- ENABLE RLS ON ALL TABLES ----------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','devices','business_settings','document_sequences',
    'customers','items','work_entries','challans','challan_items',
    'bills','bill_items','payments','payment_allocations',
    'ledger_entries','adjustments','audit_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security;', t);
  end loop;
end $$;

-- ---------- PROFILES & DEVICES ----------
create policy "profiles_select_self_or_admin" on public.profiles
  for select using (id = auth.uid() or public.can_access_finance());
create policy "profiles_manage_owner" on public.profiles
  for all using (public.is_admin_or_owner());

create policy "devices_select_self_or_admin" on public.devices
  for select using (user_id = auth.uid() or public.is_admin_or_owner());
create policy "devices_manage_self_or_owner" on public.devices
  for all using (user_id = auth.uid() or public.is_admin_or_owner());

-- ---------- SETTINGS & SEQUENCES ----------
create policy "settings_select_authenticated" on public.business_settings
  for select using (auth.uid() is not null);
create policy "settings_update_owner" on public.business_settings
  for update using (public.is_admin_or_owner());

create policy "sequences_select_authenticated" on public.document_sequences
  for select using (auth.uid() is not null);
create policy "sequences_update_staff" on public.document_sequences
  for update using (public.is_admin_or_owner());

-- ---------- CUSTOMERS ----------
-- Workers can see active customer names for recording work (UI hides financial columns)
create policy "customers_select_authenticated" on public.customers
  for select using (auth.uid() is not null);
create policy "customers_insert_staff" on public.customers
  for insert with check (auth.uid() is not null);
create policy "customers_update_admin" on public.customers
  for update using (public.is_admin_or_owner());

-- ---------- ITEMS ----------
create policy "items_select_authenticated" on public.items
  for select using (auth.uid() is not null);
create policy "items_insert_authenticated" on public.items
  for insert with check (auth.uid() is not null);
create policy "items_update_admin" on public.items
  for update using (public.is_admin_or_owner());

-- ---------- WORK ENTRIES ----------
-- Workers see only their own entries; Admin/Owner/Accounts see all
create policy "work_select_by_role" on public.work_entries
  for select using (
    worker_id = auth.uid()
    or public.can_access_finance()
  );
create policy "work_insert_authenticated" on public.work_entries
  for insert with check (auth.uid() is not null);
create policy "work_update_by_role" on public.work_entries
  for update using (
    public.is_admin_or_owner()
    or (worker_id = auth.uid() and billing_status = 'unbilled')
  );

-- ---------- FINANCIAL TABLES: RESTRICTED TO OWNER / OFFICE ADMIN / ACCOUNTS ----------
create policy "challans_select_finance" on public.challans
  for select using (public.can_access_finance());
create policy "challans_manage_admin" on public.challans
  for all using (public.is_admin_or_owner());

create policy "challan_items_select_finance" on public.challan_items
  for select using (public.can_access_finance());
create policy "challan_items_manage_admin" on public.challan_items
  for all using (public.is_admin_or_owner());

create policy "bills_select_finance" on public.bills
  for select using (public.can_access_finance());
create policy "bills_manage_finance" on public.bills
  for all using (public.can_access_finance());

create policy "bill_items_select_finance" on public.bill_items
  for select using (public.can_access_finance());
create policy "bill_items_manage_finance" on public.bill_items
  for all using (public.can_access_finance());

create policy "payments_select_finance" on public.payments
  for select using (public.can_access_finance());
create policy "payments_manage_finance" on public.payments
  for all using (public.can_access_finance());

create policy "allocations_select_finance" on public.payment_allocations
  for select using (public.can_access_finance());
create policy "allocations_manage_finance" on public.payment_allocations
  for all using (public.can_access_finance());

create policy "ledger_select_finance" on public.ledger_entries
  for select using (public.can_access_finance());
create policy "ledger_insert_finance" on public.ledger_entries
  for insert with check (public.can_access_finance());

create policy "adjustments_select_finance" on public.adjustments
  for select using (public.can_access_finance());
create policy "adjustments_insert_finance" on public.adjustments
  for insert with check (public.can_access_finance());

create policy "audit_select_admin" on public.audit_logs
  for select using (public.is_admin_or_owner());
create policy "audit_insert_authenticated" on public.audit_logs
  for insert with check (auth.uid() is not null);

-- ---------- AUTO-CREATE PROFILE ON SUPABASE AUTH SIGNUP ----------
-- First user to sign up automatically becomes 'admin'; subsequent users default to 'worker'
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_count integer;
  v_role user_role;
begin
  select count(*) into v_user_count from public.profiles;
  if v_user_count = 0 then
    v_role := 'admin';
  else
    v_role := 'worker';
  end if;

  insert into public.profiles (id, full_name, email, role, is_active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.email,
    v_role,
    true
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ============================================================================
-- Migration 0003: Standalone Inventory, UPI Bill QR Settings & Storage Meter
-- Safe to run on top of 0001 + 0002 (idempotent IF NOT EXISTS statements)
-- ============================================================================

-- 1. Business Settings additions (UPI QR + Worker Inventory permission + Quotas)
alter table public.business_settings
  add column if not exists worker_can_manage_inventory boolean not null default false,
  add column if not exists worker_portal_password_hash text,
  add column if not exists worker_portal_password_updated_at timestamptz,
  add column if not exists admin_portal_password_hash text,
  add column if not exists settings_recovery_password_hash text,
  add column if not exists settings_recovery_password_updated_at timestamptz,
  add column if not exists upi_id text default '',
  add column if not exists upi_payee_name text default 'Ayush Enterprise',
  add column if not exists supabase_db_quota_mb integer not null default 500,
  add column if not exists supabase_storage_quota_mb integer not null default 1024;

-- 2. Standalone Inventory Availability Table (NOT connected to sales/billing)
do $$
begin
  if not exists (select 1 from pg_type where typname = 'inventory_status') then
    create type inventory_status as enum ('high', 'medium', 'low');
  end if;
end $$;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  location text,
  status inventory_status not null default 'medium',
  notes text,
  updated_by uuid references public.profiles(id),
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_inventory_status on public.inventory_items(status);

alter table public.inventory_items enable row level security;

drop policy if exists "inventory_select_allowed" on public.inventory_items;
create policy "inventory_select_allowed" on public.inventory_items
  for select using (
    public.is_admin_or_owner()
    or exists (
      select 1 from public.business_settings where id = 1 and worker_can_manage_inventory = true
    )
  );

drop policy if exists "inventory_write_allowed" on public.inventory_items;
create policy "inventory_write_allowed" on public.inventory_items
  for all using (
    public.is_admin_or_owner()
    or exists (
      select 1 from public.business_settings where id = 1 and worker_can_manage_inventory = true
    )
  );

-- 3. Live Storage & Database Size RPC for Settings Meter (%)
create or replace function public.get_storage_usage()
returns jsonb language plpgsql security definer set search_path = public, storage as $$
declare
  v_db_bytes bigint;
  v_storage_bytes bigint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select pg_database_size(current_database()) into v_db_bytes;

  select coalesce(sum((metadata->>'size')::bigint), 0)
    into v_storage_bytes
    from storage.objects;

  return jsonb_build_object(
    'db_bytes', coalesce(v_db_bytes, 0),
    'storage_bytes', coalesce(v_storage_bytes, 0)
  );
end;
$$;

