-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — bids go straight to the seller (run AFTER 018)
--  • Ordinary member ads: the buyer's bid goes to the ad's seller at once.
--    Buyer and seller bid / counter on the site. No phone numbers or emails
--    are shown to either side, only nicknames.
--  • Once they agree, AirMilesHK steps in: it buys from the seller and sells
--    to the buyer. The buyer pays the agreed price + AirMilesHK fee
--    (10%, minimum US$100) + bank fees. The seller is paid the agreed price
--    when the agreed moment happens (release_on).
--  • "AirMilesHK first" ads keep the old way (every offer to AirMilesHK only):
--    Flying Blue (Air France/KLM), Marriott Bonvoy, AirMilesHK-managed ads,
--    and ads owned by an admin.
--  • Offers already open stay with AirMilesHK (nothing is moved).
-- ════════════════════════════════════════════════════════════════════

alter table public.offers add column if not exists release_on text
  check (release_on is null or release_on in ('transfer', 'ticket_issued', 'departure', 'check_in', 'booking_made'));
alter table public.offers add column if not exists fee_usd numeric(12,2);

-- Which ads send every offer to AirMilesHK only.
create or replace function public.house_first(l public.listings)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(l.managed, false)
      or coalesce(l.programme, '') ~* '(flying blue|air france|klm|marriott)'
      or exists (select 1 from public.profiles p where p.id = l.seller_id and p.is_admin)
$$;
revoke execute on function public.house_first(public.listings) from public, anon;

create or replace function public.airmileshk_fee(p_total numeric)
returns numeric language sql immutable as $$
  select greatest(round(coalesce(p_total, 0) * 0.10, 2), 100)
$$;

create or replace function public.offer_is_house(o public.offers)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = o.seller_id and p.is_admin)
$$;
revoke execute on function public.offer_is_house(public.offers) from public, anon, authenticated;

-- Buyer sends an offer or a ticket/stay request.
create or replace function public.create_offer(
  p_listing uuid, p_kind text, p_quantity bigint, p_price_cpp numeric,
  p_total_usd numeric, p_message text, p_booking_details text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  l public.listings;
  v_total numeric;
  v_id uuid;
  v_house uuid := public.platform_admin();
  v_to uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if not public.is_active_member() then raise exception 'Your account cannot send offers right now.'; end if;
  if v_house is null then raise exception 'The marketplace is not ready yet. Please message us on WhatsApp.'; end if;
  if public.is_admin() then raise exception 'Admins cannot make offers.'; end if;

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

  v_to := case when public.house_first(l) then v_house else l.seller_id end;

  insert into public.offers (listing_id, buyer_id, seller_id, kind, quantity, price_cpp, total_usd, booking_details, awaiting)
  values (l.id, auth.uid(), v_to, p_kind, p_quantity, p_price_cpp, v_total,
          left(coalesce(p_booking_details, ''), 2000), v_to)
  returning id into v_id;

  insert into public.offer_events (offer_id, actor_id, action, quantity, price_cpp, total_usd, message)
  values (v_id, auth.uid(), 'offer', p_quantity, p_price_cpp, v_total, left(coalesce(p_message, ''), 2000));

  return v_id;
exception when unique_violation then
  raise exception 'You already have an open offer on this listing — open it from My Deals.';
end $$;

-- Seller chooses when they are paid (direct deals only), while the deal is open.
create or replace function public.set_release_on(p_offer uuid, p_release text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.offers;
begin
  select * into o from public.offers where id = p_offer for update;
  if not found or auth.uid() is distinct from o.seller_id then raise exception 'Deal not found.'; end if;
  if public.offer_is_house(o) then raise exception 'AirMilesHK agrees the payment terms on this deal.'; end if;
  if o.status <> 'open' then raise exception 'This deal is already %.', o.status; end if;
  if p_release not in ('transfer', 'ticket_issued', 'departure', 'check_in', 'booking_made') then raise exception 'Choose when you want to be paid.'; end if;
  update public.offers set release_on = p_release where id = o.id;
end $$;
grant execute on function public.set_release_on(uuid, text) to authenticated;

-- Accept / counter / decline (whoever's turn it is) or withdraw (buyer).
-- AirMilesHK-first offers: any admin answers for AirMilesHK.
-- Direct offers: only the ad's seller answers; an admin may only decline (moderation).
create or replace function public.respond_offer(
  p_offer uuid, p_action text, p_quantity bigint, p_price_cpp numeric, p_total_usd numeric, p_message text
) returns void language plpgsql security definer set search_path = public as $$
declare
  o public.offers;
  l public.listings;
  v_me uuid;
  v_other uuid;
  v_total numeric;
  v_house boolean;
  v_mod boolean := false;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into o from public.offers where id = p_offer for update;
  if not found then raise exception 'Deal not found.'; end if;
  v_house := public.offer_is_house(o);
  if auth.uid() = o.buyer_id then v_me := o.buyer_id;
  elsif auth.uid() = o.seller_id then v_me := o.seller_id;
  elsif public.is_admin() and v_house then v_me := o.seller_id;
  elsif public.is_admin() and p_action = 'decline' then v_me := o.seller_id; v_mod := true;
  end if;
  if v_me is null then raise exception 'Deal not found.'; end if;
  if o.status <> 'open' then raise exception 'This deal is already %.', o.status; end if;
  v_other := case when v_me = o.buyer_id then o.seller_id else o.buyer_id end;

  if p_action = 'withdraw' then
    if v_me <> o.buyer_id then raise exception 'Only the buyer can withdraw an offer.'; end if;
    update public.offers set status = 'withdrawn', awaiting = null where id = o.id;

  elsif p_action in ('accept', 'decline', 'counter') then
    if not v_mod and o.awaiting is distinct from v_me then raise exception 'Waiting for the other side to respond.'; end if;
    if p_action = 'accept' then
      update public.offers
         set status = 'accepted', awaiting = null,
             release_on = case when v_house then release_on
                               else coalesce(release_on, case when kind = 'booking' then 'ticket_issued' else 'transfer' end) end,
             fee_usd = case when v_house then fee_usd else public.airmileshk_fee(total_usd) end
       where id = o.id;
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

-- Alerts.
--  AirMilesHK-first: buyer's moves → every admin; AirMilesHK's moves → buyer (as before).
--  Direct: buyer's moves → the seller; seller's moves → the buyer; an agreed deal → both + every admin.
create or replace function public.notify_on_offer_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.offers; l public.listings; a record; b public.profiles; s public.profiles;
  v_prog text; v_link text; v_amt text; v_what text; v_refs text; v_buyer text; v_by_buyer boolean; v_house boolean;
  v_when text; v_fee text;
begin
  select * into o from public.offers where id = new.offer_id;
  if not found then return new; end if;
  select * into l from public.listings where id = o.listing_id;
  select * into b from public.profiles where id = o.buyer_id;
  select * into s from public.profiles where id = o.seller_id;
  v_house := coalesce(s.is_admin, false);
  v_prog := coalesce(l.programme, 'listing');
  v_link := '/deal.html?id=' || o.id;
  v_amt  := 'US$' || regexp_replace(to_char(coalesce(new.total_usd, o.total_usd, 0), 'FM999,999,990.00'), '\.00$', '');
  v_what := case when o.kind = 'booking' then 'booking request (budget ' || v_amt || ')' else 'offer of ' || v_amt end;
  v_refs := public.offer_ref(o.id) || ' · ad ' || public.listing_ref(o.listing_id);
  v_buyer := coalesce(nullif(b.full_name, ''), b.display_name, 'buyer');
  v_by_buyer := new.actor_id = o.buyer_id;

  if v_house then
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
  end if;

  -- Direct deal between two members.
  v_when := case o.release_on when 'ticket_issued' then 'when the ticket is issued' when 'departure' then 'when the passenger departs'
                              when 'check_in' then 'at check-in' when 'booking_made' then 'when the booking is made'
                              else 'when the miles/points or account are transferred' end;
  v_fee := 'US$' || regexp_replace(to_char(coalesce(o.fee_usd, public.airmileshk_fee(o.total_usd)), 'FM999,999,990.00'), '\.00$', '');

  if new.action = 'accept' then
    perform public.add_notification(o.seller_id, 'accept', 'Deal agreed: ' || v_prog || ' for ' || v_amt,
      'AirMilesHK now buys from you at ' || v_amt || ' and pays you ' || v_when || '. We will contact you on WhatsApp. Ref ' || public.offer_ref(o.id) || '.', v_link, o.id);
    perform public.add_notification(o.buyer_id, 'accept', 'Deal agreed: ' || v_prog || ' for ' || v_amt,
      'You pay AirMilesHK ' || v_amt || ' + AirMilesHK fee ' || v_fee || ' + any bank fees. Pay AirMilesHK only. We will contact you on WhatsApp. Ref ' || public.offer_ref(o.id) || '.', v_link, o.id);
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'admin_accept', 'Member deal agreed: ' || v_prog || ' for ' || v_amt,
        v_refs || ' · buyer pays ' || v_amt || ' + fee ' || v_fee || ' · seller paid ' || v_when || '. Arrange payment now.', v_link, o.id);
    end loop;
  elsif new.action in ('complete', 'cancel', 'reopen') then
    perform public.add_notification(o.buyer_id, 'deal_' || new.action,
      case new.action when 'complete' then 'Deal completed: ' when 'cancel' then 'Deal cancelled: ' else 'Deal back to agreed: ' end || v_prog, coalesce(new.message, ''), v_link, o.id);
    perform public.add_notification(o.seller_id, 'deal_' || new.action,
      case new.action when 'complete' then 'Deal completed: ' when 'cancel' then 'Deal cancelled: ' else 'Deal back to agreed: ' end || v_prog, coalesce(new.message, ''), v_link, o.id);
  elsif v_by_buyer then
    perform public.add_notification(o.seller_id, new.action,
      case new.action
        when 'offer' then 'New ' || v_what || ' on your ' || v_prog || ' ad'
        when 'counter' then 'Buyer countered: ' || v_amt || ' on ' || v_prog
        when 'decline' then 'Buyer declined your counter on ' || v_prog
        when 'withdraw' then 'Buyer withdrew their offer on ' || v_prog
        else 'Deal update on ' || v_prog end,
      v_refs || case when coalesce(new.message, '') <> '' then ' · "' || left(new.message, 300) || '"' else '' end || ' · Answer on the deal page.', v_link, o.id);
  elsif new.actor_id = o.seller_id then
    perform public.add_notification(o.buyer_id, new.action,
      case new.action when 'counter' then 'Seller counter-offer: ' || v_amt || ' for ' || v_prog
                      when 'decline' then 'Offer declined on ' || v_prog else 'Deal update on ' || v_prog end,
      coalesce(new.message, ''), v_link, o.id);
  else
    -- An admin declined a direct deal (moderation): tell both sides.
    perform public.add_notification(o.buyer_id, new.action, 'Offer closed by AirMilesHK: ' || v_prog, coalesce(new.message, ''), v_link, o.id);
    perform public.add_notification(o.seller_id, new.action, 'Offer closed by AirMilesHK: ' || v_prog, coalesce(new.message, ''), v_link, o.id);
  end if;
  return new;
end $$;
revoke execute on function public.notify_on_offer_event() from public, anon, authenticated;

select 'direct bids ready' as result,
       (select count(*) from public.listings x where x.status = 'active' and public.house_first(x)) as airmileshk_first_ads,
       (select count(*) from public.listings x where x.status = 'active' and not public.house_first(x)) as direct_ads;
