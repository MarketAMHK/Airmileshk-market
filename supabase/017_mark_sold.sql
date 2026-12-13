-- AirMilesHK Marketplace — "Account sold" in one click (run AFTER 016)
-- Marks the ad as sold, declines every open buyer offer on it (each buyer is told),
-- and writes a note in the ad file.

create or replace function public.admin_mark_sold(p_listing uuid, p_message text)
returns int language plpgsql security definer set search_path = public as $$
declare o record; n int := 0; v_msg text;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if not exists (select 1 from public.listings where id = p_listing) then raise exception 'Ad not found.'; end if;
  v_msg := coalesce(nullif(trim(p_message), ''), 'Sorry, this account has just been sold. Thank you for your offer.');

  update public.listings set sale_state = 'sold', sale_state_at = now() where id = p_listing;

  for o in select id from public.offers where listing_id = p_listing and status = 'open' for update loop
    update public.offers set status = 'declined', awaiting = null where id = o.id;
    insert into public.offer_events (offer_id, actor_id, action, message) values (o.id, auth.uid(), 'decline', left(v_msg, 2000));
    n := n + 1;
  end loop;

  insert into public.ad_notes (listing_id, kind, message, created_by)
  values (p_listing, 'note', 'Marked SOLD' || case when n > 0 then ' · ' || n || ' open offer' || case when n = 1 then '' else 's' end || ' declined' else '' end, auth.uid());
  return n;
end $$;
revoke execute on function public.admin_mark_sold(uuid, text) from public, anon;
grant  execute on function public.admin_mark_sold(uuid, text) to authenticated;

select 'admin_mark_sold ready' as info;
