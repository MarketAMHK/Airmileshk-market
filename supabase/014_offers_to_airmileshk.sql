-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — every offer goes to AirMilesHK (run AFTER 013)
--  • Buyers' offers are made to AirMilesHK, never to the ad's seller.
--    AirMilesHK then agrees its own price with the seller (with margin).
--  • Sellers never see buyers' offers or prices (they are not a party to the deal).
--  • Any admin can accept / counter / decline on AirMilesHK's behalf.
--  • Open offers already sent to member sellers move to AirMilesHK.
--  • Every alert carries the offer number (OF-xxxx) and the ad number (AM-xxxx).
-- ════════════════════════════════════════════════════════════════════

create or replace function public.platform_admin()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where is_admin order by created_at limit 1
$$;
revoke execute on function public.platform_admin() from public, anon, authenticated;

create or replace function public.offer_ref(p uuid) returns text language sql immutable as $$
  select 'OF-' || upper(left(replace(p::text, '-', ''), 4))
$$;
create or replace function public.listing_ref(p uuid) returns text language sql immutable as $$
  select 'AM-' || upper(left(replace(p::text, '-', ''), 4))
$$;

-- Buyer sends an offer or a ticket/stay request → to AirMilesHK.
create or replace function public.create_offer(
  p_listing uuid, p_kind text, p_quantity bigint, p_price_cpp numeric,
  p_total_usd numeric, p_message text, p_booking_details text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  l public.listings;
  v_total numeric;
  v_id uuid;
  v_house uuid := public.platform_admin();
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if not public.is_active_member() then raise exception 'Your account cannot send offers right now.'; end if;
  if v_house is null then raise exception 'The marketplace is not ready yet. Please message us on WhatsApp.'; end if;
  if auth.uid() = v_house then raise exception 'Admins cannot make offers.'; end if;

  select * into l from public.listings where id = p_listing;
  if not found or l.status <> 'active' then raise exception 'This listing is no longer available.'; end if;
  if l.sale_state = 'sold' then raise exception 'This listing has been sold.'; end if;
  if l.seller_id = auth.uid() then raise exception 'You cannot make an offer on your own listing.'; end if;

  if p_kind = 'purchase' then
    if not l.sell_partial then raise exception 'This seller is not selling partial amounts.'; end if;
    if p_quantity is null or p_quantity <= 0 then raise exception 'Enter how many miles/points you want.'; end if;
    if p_quantity > l.balance then raise exception 'That is more than the seller has.'; end if;
    if l.min_per_deal is not null and p_quantity < l.min_per_deal then
      raise exception 'The minimum for this listing is % per deal.', l.min_per_deal; end if;
  elsif p_kind = 'whole_account' then
    if not l.sell_whole then raise exception 'This seller is not selling the whole account.'; end if;
    p_quantity := l.balance;
  elsif p_kind = 'booking' then
    if not l.offers_booking then raise exception 'This seller does not issue tickets or book stays.'; end if;
    if coalesce(trim(p_booking_details), '') = '' then raise exception 'Describe the ticket or stay you need.'; end if;
  else
    raise exception 'Unknown offer type.';
  end if;

  if p_price_cpp is not null and (p_price_cpp <= 0 or p_price_cpp >= 100) then raise exception 'Price per mile looks wrong.'; end if;
  v_total := coalesce(p_total_usd, case when p_quantity is not null and p_price_cpp is not null
                                        then round(p_quantity * p_price_cpp / 100, 2) end);
  if v_total is null or v_total <= 0 then raise exception 'Enter your offer price.'; end if;

  insert into public.offers (listing_id, buyer_id, seller_id, kind, quantity, price_cpp, total_usd, booking_details, awaiting)
  values (l.id, auth.uid(), v_house, p_kind, p_quantity, p_price_cpp, v_total,
          left(coalesce(p_booking_details, ''), 2000), v_house)
  returning id into v_id;

  insert into public.offer_events (offer_id, actor_id, action, quantity, price_cpp, total_usd, message)
  values (v_id, auth.uid(), 'offer', p_quantity, p_price_cpp, v_total, left(coalesce(p_message, ''), 2000));

  return v_id;
exception when unique_violation then
  raise exception 'You already have an open offer on this listing — open it from My Deals.';
end $$;

-- Accept / counter / decline (whoever's turn it is) or withdraw (buyer). Any admin acts for AirMilesHK.
create or replace function public.respond_offer(
  p_offer uuid, p_action text, p_quantity bigint, p_price_cpp numeric, p_total_usd numeric, p_message text
) returns void language plpgsql security definer set search_path = public as $$
declare
  o public.offers;
  l public.listings;
  v_me uuid;
  v_other uuid;
  v_total numeric;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into o from public.offers where id = p_offer for update;
  if not found then raise exception 'Deal not found.'; end if;
  v_me := case when auth.uid() = o.buyer_id then o.buyer_id
               when auth.uid() = o.seller_id or public.is_admin() then o.seller_id end;
  if v_me is null then raise exception 'Deal not found.'; end if;
  if o.status <> 'open' then raise exception 'This deal is already %.', o.status; end if;
  v_other := case when v_me = o.buyer_id then o.seller_id else o.buyer_id end;

  if p_action = 'withdraw' then
    if v_me <> o.buyer_id then raise exception 'Only the buyer can withdraw an offer.'; end if;
    update public.offers set status = 'withdrawn', awaiting = null where id = o.id;

  elsif p_action in ('accept', 'decline', 'counter') then
    if o.awaiting is distinct from v_me then raise exception 'Waiting for the other side to respond.'; end if;
    if p_action = 'accept' then
      update public.offers set status = 'accepted', awaiting = null where id = o.id;
    elsif p_action = 'decline' then
      update public.offers set status = 'declined', awaiting = null where id = o.id;
    else
      select * into l from public.listings where id = o.listing_id;
      if o.kind = 'whole_account' then p_quantity := o.quantity; end if;
      if o.kind = 'purchase' then
        if p_quantity is null or p_quantity <= 0 then raise exception 'Enter a quantity.'; end if;
        if p_quantity > l.balance then raise exception 'That is more than the listed balance.'; end if;
      end if;
      if p_price_cpp is not null and (p_price_cpp <= 0 or p_price_cpp >= 100) then raise exception 'Price per mile looks wrong.'; end if;
      v_total := coalesce(p_total_usd, case when p_quantity is not null and p_price_cpp is not null
                                            then round(p_quantity * p_price_cpp / 100, 2) end);
      if v_total is null or v_total <= 0 then raise exception 'Enter a price.'; end if;
      update public.offers
        set quantity = coalesce(p_quantity, quantity), price_cpp = p_price_cpp, total_usd = v_total, awaiting = v_other
        where id = o.id;
      p_total_usd := v_total;
    end if;
  else
    raise exception 'Unknown action.';
  end if;

  insert into public.offer_events (offer_id, actor_id, action, quantity, price_cpp, total_usd, message)
  values (o.id, auth.uid(), p_action,
          case when p_action = 'counter' then coalesce(p_quantity, o.quantity) end,
          case when p_action = 'counter' then p_price_cpp end,
          case when p_action = 'counter' then p_total_usd end,
          left(coalesce(p_message, ''), 2000));
end $$;

-- Alerts: buyer's moves go to every admin; AirMilesHK's moves go to the buyer. The ad's seller is never told.
create or replace function public.notify_on_offer_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.offers; l public.listings; a record; b public.profiles;
  v_prog text; v_link text; v_amt text; v_what text; v_refs text; v_buyer text; v_by_buyer boolean;
begin
  select * into o from public.offers where id = new.offer_id;
  if not found then return new; end if;
  select * into l from public.listings where id = o.listing_id;
  select * into b from public.profiles where id = o.buyer_id;
  v_prog := coalesce(l.programme, 'listing');
  v_link := '/deal.html?id=' || o.id;
  v_amt  := 'US$' || regexp_replace(to_char(coalesce(new.total_usd, o.total_usd, 0), 'FM999,999,990.00'), '\.00$', '');
  v_what := case when o.kind = 'booking' then 'booking request (budget ' || v_amt || ')' else 'offer of ' || v_amt end;
  v_refs := public.offer_ref(o.id) || ' · ad ' || public.listing_ref(o.listing_id);
  v_buyer := coalesce(nullif(b.full_name, ''), b.display_name, 'buyer');
  v_by_buyer := new.actor_id = o.buyer_id;

  if v_by_buyer then
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'admin_' || new.action,
        case new.action
          when 'offer' then 'New ' || v_what || ' on ' || v_prog || ' ' || to_char(coalesce(o.quantity, l.balance), 'FM999,999,999')
          when 'counter' then 'Buyer countered: ' || v_amt || ' on ' || v_prog
          when 'accept' then 'Buyer accepted your price: ' || v_prog || ' for ' || v_amt
          when 'decline' then 'Buyer declined your counter on ' || v_prog
          when 'withdraw' then 'Buyer withdrew offer on ' || v_prog
          else 'Deal update on ' || v_prog end,
        v_refs || ' · from ' || v_buyer || case when coalesce(new.message, '') <> '' then ' · "' || left(new.message, 300) || '"' else '' end,
        v_link, o.id);
    end loop;
  elsif new.action in ('counter', 'accept', 'decline') then
    perform public.add_notification(o.buyer_id, new.action,
      case new.action
        when 'counter' then 'AirMilesHK counter-offer: ' || v_amt || ' for ' || v_prog
        when 'accept' then 'Deal agreed: ' || v_prog || ' for ' || v_amt
        else 'Offer declined on ' || v_prog end,
      case new.action when 'accept' then 'AirMilesHK will contact you on WhatsApp to arrange payment and delivery. Ref ' || public.offer_ref(o.id) || '.'
        else coalesce(new.message, '') end,
      v_link, o.id);
  elsif new.action in ('complete', 'cancel', 'reopen') then
    perform public.add_notification(o.buyer_id, 'deal_' || new.action,
      case new.action when 'complete' then 'Deal completed: ' when 'cancel' then 'Deal cancelled: ' else 'Deal back to agreed: ' end || v_prog,
      coalesce(new.message, ''), v_link, o.id);
  end if;
  return new;
end $$;
revoke execute on function public.notify_on_offer_event() from public, anon, authenticated;

-- Move offers still being negotiated with member sellers to AirMilesHK.
update public.offers o
   set seller_id = public.platform_admin(),
       awaiting  = case when o.awaiting = o.seller_id then public.platform_admin() else o.awaiting end
 where o.status = 'open' and o.seller_id is distinct from public.platform_admin() and public.platform_admin() is not null;
