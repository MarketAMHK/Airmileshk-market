-- AirMilesHK Marketplace — Ad file: log what the seller said (run AFTER 015)
-- One place per ad for: seller agreed / said no / countered / any note or call.
-- Admin-only. Shown in Admin → Ads → "Open ad file".

create table if not exists public.ad_notes (
  id          bigserial primary key,
  listing_id  uuid not null references public.listings(id) on delete cascade,
  offer_id    uuid references public.offers(id) on delete set null,
  kind        text not null default 'note' check (kind in ('note', 'seller_yes', 'seller_no', 'seller_counter')),
  total_usd   numeric(12,2) check (total_usd is null or total_usd > 0),
  message     text not null default '' check (length(message) <= 2000),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists ad_notes_listing_idx on public.ad_notes (listing_id, created_at desc);
alter table public.ad_notes enable row level security;
revoke all on public.ad_notes from anon, authenticated;
grant select on public.ad_notes to authenticated;
drop policy if exists ad_notes_admin on public.ad_notes;
create policy ad_notes_admin on public.ad_notes for select to authenticated using (public.is_admin());

create or replace function public.admin_add_ad_note(p_listing uuid, p_kind text, p_total numeric, p_offer uuid, p_message text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if not exists (select 1 from public.listings where id = p_listing) then raise exception 'Ad not found.'; end if;
  if coalesce(p_kind, '') not in ('note', 'seller_yes', 'seller_no', 'seller_counter') then raise exception 'Unknown note type.'; end if;
  if p_kind = 'seller_counter' and p_total is null then raise exception 'Enter the seller''s price.'; end if;
  if p_kind = 'note' and coalesce(trim(p_message), '') = '' then raise exception 'Write the note.'; end if;
  if p_offer is not null and not exists (select 1 from public.offers where id = p_offer and listing_id = p_listing) then p_offer := null; end if;
  insert into public.ad_notes (listing_id, offer_id, kind, total_usd, message, created_by)
  values (p_listing, p_offer, p_kind, p_total, left(coalesce(trim(p_message), ''), 2000), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.admin_add_ad_note(uuid, text, numeric, uuid, text) from public, anon;
grant  execute on function public.admin_add_ad_note(uuid, text, numeric, uuid, text) to authenticated;

create or replace function public.admin_delete_ad_note(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  delete from public.ad_notes where id = p_id;
end $$;
revoke execute on function public.admin_delete_ad_note(bigint) from public, anon;
grant  execute on function public.admin_delete_ad_note(bigint) to authenticated;

select 'ad_notes ready' as info;
