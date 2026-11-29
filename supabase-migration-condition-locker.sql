-- ==============================================================================
-- InspectNow Migration: Move-In / Move-Out Photo Condition Locker
-- Run this script in your Supabase SQL Editor (https://supabase.com/dashboard)
-- Safe to re-run (idempotent).
-- ==============================================================================

-- 1. Add report_type column (routine, move_in, move_out, pre_purchase)
alter table public.inspections
  add column if not exists report_type text not null default 'routine';

-- Add check constraint for valid report_type values
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'inspections_report_type_check'
  ) then
    alter table public.inspections
      add constraint inspections_report_type_check
      check (report_type in ('routine', 'move_in', 'move_out', 'pre_purchase'));
  end if;
end $$;

-- 2. Add linked_move_in_id nullable FK referencing another inspection
alter table public.inspections
  add column if not exists linked_move_in_id text
  references public.inspections(id) on delete set null;

-- 3. Add dual-party digital sign-off & report lock columns
alter table public.inspections
  add column if not exists landlord_signature_url text,
  add column if not exists tenant_signature_url text,
  add column if not exists signed_at timestamp with time zone,
  add column if not exists is_locked boolean not null default false;

-- 4. Backfill report_type from existing report_json payloads
update public.inspections
set report_type = case
  when report_json->>'inspectionType' = 'move-in' then 'move_in'
  when report_json->>'inspectionType' = 'move-out' then 'move_out'
  when report_json->>'inspectionType' = 'pre-purchase' then 'pre_purchase'
  else 'routine'
end
where report_type = 'routine'
  and report_json->>'inspectionType' is not null;

-- 5. Add indexes for Move-In lookup and locked-report filtering
create index if not exists idx_inspections_report_type on public.inspections(report_type);
create index if not exists idx_inspections_linked_move_in_id on public.inspections(linked_move_in_id);
create index if not exists idx_inspections_is_locked on public.inspections(is_locked);

