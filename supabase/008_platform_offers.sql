-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — offers as the platform (run AFTER 007)
--  • Members see the admin as "AirMilesHK" (never the admin's own nickname),
--    so offers the admin makes on member ads come from "AirMilesHK".
--  • Private-seller ads: the admin sends an offer to the seller on WhatsApp;
--    each one is logged here (admin only) so there's a history per ad.
-- ════════════════════════════════════════════════════════════════════

create or replace view public.member_directory with (security_invoker = false) as
  select p.id, case when p.is_admin then 'AirMilesHK'::text else p.display_name end as display_name, p.created_at
  from public.profiles p
  where auth.uid() is not null
     or exists (select 1 from public.listings l where l.seller_id = p.id and l.status = 'active');
grant select on public.member_directory to anon, authenticated;

create table if not exists public.seller_offers (
  id          bigserial primary key,
  listing_id  uuid references public.listings(id) on delete set null,
  quote_id    uuid references public.quote_requests(id) on delete set null,
  quantity    bigint not null check (quantity > 0),
  total_usd   numeric(12,2) check (total_usd is null or total_usd > 0),
  price_cpp   numeric(8,3)  check (price_cpp is null or price_cpp > 0),
  message     text not null default '' check (length(message) <= 1000),
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists seller_offers_listing_idx on public.seller_offers (listing_id, created_at desc);
alter table public.seller_offers enable row level security;
drop policy if exists seller_offers_admin on public.seller_offers;
create policy seller_offers_admin on public.seller_offers for select to authenticated using (public.is_admin());
revoke all on public.seller_offers from anon;
revoke insert, update, delete on public.seller_offers from authenticated;
grant select on public.seller_offers to authenticated;

create or replace function public.admin_log_seller_offer(p_listing uuid, p_quantity bigint, p_total numeric, p_cpp numeric, p_message text)
returns bigint language plpgsql security definer set search_path = public as $$
declare l public.listings; v_id bigint;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select * into l from public.listings where id = p_listing;
  if not found then raise exception 'Listing not found.'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Enter the quantity.'; end if;
  if p_total is null and p_cpp is null then raise exception 'Enter your price.'; end if;
  insert into public.seller_offers (listing_id, quote_id, quantity, total_usd, price_cpp, message, created_by)
  values (l.id, l.quote_id, p_quantity, p_total, p_cpp, left(coalesce(p_message, ''), 1000), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.admin_log_seller_offer(uuid, bigint, numeric, numeric, text) from public, anon;
grant  execute on function public.admin_log_seller_offer(uuid, bigint, numeric, numeric, text) to authenticated;
