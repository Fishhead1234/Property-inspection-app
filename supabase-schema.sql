-- ==============================================================================
-- InspectNow Property Inspection App - Supabase Database Schema
-- Run this script in your Supabase SQL Editor (https://supabase.com/dashboard)
-- ==============================================================================

-- 1. Create the inspections table
create table if not exists public.inspections (
  id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  user_email text,
  property_address text not null default 'Untitled Property',
  report_type text not null default 'routine' check (report_type in ('routine', 'move_in', 'move_out', 'pre_purchase', 'open_home')),
  linked_move_in_id text references public.inspections(id) on delete set null,
  landlord_signature_url text,
  tenant_signature_url text,
  signed_at timestamp with time zone,
  is_locked boolean not null default false,
  property_pack_url text,
  report_json jsonb not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Add performance indexes for rapid querying
create index if not exists idx_inspections_user_id on public.inspections(user_id);
create index if not exists idx_inspections_updated_at on public.inspections(updated_at desc);
create index if not exists idx_inspections_report_type on public.inspections(report_type);
create index if not exists idx_inspections_linked_move_in_id on public.inspections(linked_move_in_id);
create index if not exists idx_inspections_is_locked on public.inspections(is_locked);

-- 3. Enable Row Level Security (RLS)
alter table public.inspections enable row level security;

-- 4. Set RLS Policies:
-- Option A: Team / Multi-Inspector Shared Workspace:
-- All authenticated users in your team can view, edit, and create reports
create policy "Authenticated users can select all inspections"
  on public.inspections for select
  to authenticated
  using (true);

create policy "Authenticated users can insert inspections"
  on public.inspections for insert
  to authenticated
  with check (auth.uid() = user_id or user_id is null);

create policy "Authenticated users can update inspections"
  on public.inspections for update
  to authenticated
  using (true)
  with check (true);

create policy "Authenticated users can delete inspections"
  on public.inspections for delete
  to authenticated
  using (true);

-- 5. Policies for anonymous/shared link access using publishable API key:
-- This allows anyone with your app link to sync inspections without being forced to create an account
create policy "Allow anon select"
  on public.inspections for select
  to anon
  using (true);

create policy "Allow anon insert"
  on public.inspections for insert
  to anon
  with check (true);

create policy "Allow anon update"
  on public.inspections for update
  to anon
  using (true)
  with check (true);

create policy "Allow anon delete"
  on public.inspections for delete
  to anon
  using (true);
