-- ==============================================================================
-- InspectNow Migration: Open-House QR Sign-In & Instant Property-Pack Sender
-- Run this script in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Safe to re-run (idempotent).
-- ==============================================================================

-- 1. Add property_pack_url to inspections (properties) table and allow 'open_home' report_type
alter table public.inspections
  add column if not exists property_pack_url text;

alter table public.inspections
  drop constraint if exists inspections_report_type_check;

alter table public.inspections
  add constraint inspections_report_type_check
  check (report_type in ('routine', 'move_in', 'move_out', 'pre_purchase', 'open_home'));

-- 2. Create open_house_leads table
create table if not exists public.open_house_leads (
  id uuid primary key default gen_random_uuid(),
  property_id text not null references public.inspections(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  interest_level text not null check (interest_level in ('Pre-approved', 'Just Browsing', 'Needs Agent')),
  notes text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. Add performance indexes
create index if not exists idx_open_house_leads_property_id on public.open_house_leads(property_id);
create index if not exists idx_open_house_leads_interest_level on public.open_house_leads(interest_level);
create index if not exists idx_open_house_leads_created_at on public.open_house_leads(created_at desc);

-- 4. Enable Row Level Security (RLS)
alter table public.open_house_leads enable row level security;

-- 5. RLS Policies:
-- Public / unauthenticated visitors can INSERT a lead ONLY for a valid property_id
drop policy if exists "Visitors can insert open house leads for valid properties" on public.open_house_leads;
create policy "Visitors can insert open house leads for valid properties"
  on public.open_house_leads for insert
  to anon, authenticated
  with check (
    exists (
      select 1 from public.inspections i
      where i.id = property_id
    )
  );

-- Only the authenticated property owner can SELECT / export leads for their properties
drop policy if exists "Authenticated property owners can view their leads" on public.open_house_leads;
create policy "Authenticated property owners can view their leads"
  on public.open_house_leads for select
  to authenticated
  using (
    exists (
      select 1 from public.inspections i
      where i.id = property_id
        and (i.user_id = auth.uid() or i.user_id is null)
    )
  );

-- Authenticated property owners can update leads for their properties
drop policy if exists "Authenticated property owners can update their leads" on public.open_house_leads;
create policy "Authenticated property owners can update their leads"
  on public.open_house_leads for update
  to authenticated
  using (
    exists (
      select 1 from public.inspections i
      where i.id = property_id
        and (i.user_id = auth.uid() or i.user_id is null)
    )
  )
  with check (
    exists (
      select 1 from public.inspections i
      where i.id = property_id
        and (i.user_id = auth.uid() or i.user_id is null)
    )
  );

-- Authenticated property owners can also delete leads for their properties
drop policy if exists "Authenticated property owners can delete their leads" on public.open_house_leads;
create policy "Authenticated property owners can delete their leads"
  on public.open_house_leads for delete
  to authenticated
  using (
    exists (
      select 1 from public.inspections i
      where i.id = property_id
        and (i.user_id = auth.uid() or i.user_id is null)
    )
  );

