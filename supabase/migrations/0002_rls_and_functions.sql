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
  select coalesce(public.current_user_role() in ('owner', 'office_admin'), false);
$$;

create or replace function public.can_access_finance()
returns boolean language sql stable security definer as $$
  select coalesce(public.current_user_role() in ('owner', 'office_admin', 'accounts'), false);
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
  for all using (public.current_user_role() = 'owner');

create policy "devices_select_self_or_admin" on public.devices
  for select using (user_id = auth.uid() or public.is_admin_or_owner());
create policy "devices_manage_self_or_owner" on public.devices
  for all using (user_id = auth.uid() or public.current_user_role() = 'owner');

-- ---------- SETTINGS & SEQUENCES ----------
create policy "settings_select_authenticated" on public.business_settings
  for select using (auth.uid() is not null);
create policy "settings_update_owner" on public.business_settings
  for update using (public.current_user_role() = 'owner');

create policy "sequences_select_authenticated" on public.document_sequences
  for select using (auth.uid() is not null);
create policy "sequences_update_staff" on public.document_sequences
  for update using (public.is_admin_or_owner() or public.current_user_role() = 'accounts');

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
  for select using (public.is_admin_or_owner() or public.current_user_role() = 'accounts');
create policy "audit_insert_authenticated" on public.audit_logs
  for insert with check (auth.uid() is not null);

-- ---------- AUTO-CREATE PROFILE ON SUPABASE AUTH SIGNUP ----------
-- First user to sign up automatically becomes 'owner'; subsequent users default to 'worker'
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_count integer;
  v_role user_role;
begin
  select count(*) into v_user_count from public.profiles;
  if v_user_count = 0 then
    v_role := 'owner';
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
