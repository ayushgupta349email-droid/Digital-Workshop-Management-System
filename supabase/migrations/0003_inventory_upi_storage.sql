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
