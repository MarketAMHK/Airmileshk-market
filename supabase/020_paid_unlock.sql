-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — paid unlock of contact details (run AFTER 019)
--  • Direct deals (019): buyer and seller bid, counter and chat on the deal page.
--    Phone numbers, emails, app handles and numbers written as words are blocked
--    in every message until contact details are unlocked.
--  • Once they agree a price, the BUYER pays AirMilesHK an unlock fee
--    (3% of the agreed price, minimum US$25) through an Airwallex payment link.
--    When it is paid, both sides see each other's name, WhatsApp and email and
--    finish the deal directly. AirMilesHK never holds the deal money.
--  • AirMilesHK-first ads (Flying Blue, Marriott, managed ads) work as before.
--  • The Airwallex keys live only in Supabase Edge Function secrets.
-- ════════════════════════════════════════════════════════════════════

alter table public.offers add column if not exists unlock_fee_usd numeric(12,2);
alter table public.offers add column if not exists unlock_status text not null default 'none';
alter table public.offers drop constraint if exists offers_unlock_status_check;
alter table public.offers add constraint offers_unlock_status_check check (unlock_status in ('none', 'pending', 'paid', 'waived'));
alter table public.offers add column if not exists unlock_link_id text;
alter table public.offers add column if not exists unlock_url text;
alter table public.offers add column if not exists unlocked_at timestamptz;

create or replace function public.unlock_fee(p_total numeric)
returns numeric language sql immutable as $$
  select greatest(round(coalesce(p_total, 0) * 0.03, 2), 25)
$$;

-- True when a message looks like it carries contact details (same rules as U.hasContact in app.js).
create or replace function public.has_contact(p text)
returns boolean language plpgsql immutable as $$
declare
  s text := lower(coalesce(p, ''));
  m text;
  w int;
begin
  -- emails, also written as "name at gmail dot com"
  if s ~ '[a-z0-9._%+-]+\s*(@|\(at\)|\[at\]|\{at\}|\s+at\s+)\s*[a-z0-9-]+\s*(\.|\(dot\)|\[dot\]|\s+dot\s+)\s*[a-z]{2,}' then return true; end if;
  if s ~ '(gmail|yahoo|hotmail|outlook|icloud|proton|qq\.com|163\.com)' then return true; end if;
  -- chat apps and handles
  if s ~ '(whats\s*app|wa\.me|watsapp|whatsap|telegram|t\.me|wechat|we\s*chat|weixin|signal|viber|skype|line\s*id|instagram|insta\y|facebook|fb\.com|messenger|tiktok|snapchat|discord)' then return true; end if;
  if s ~ '(^|\s)@[a-z0-9_.]{3,}' then return true; end if;
  if s ~ '(https?://|www\.|\.com\y|\.hk\y|\.net\y)' then return true; end if;
  -- phone numbers: 8+ digits written with spaces, dots, dashes, brackets or a +
  for m in select (regexp_matches(s, '\+?\d[\d\s().\-/]{6,}\d', 'g'))[1] loop
    if trim(m) !~ '^\d{1,3}(,\d{3})+$' and length(regexp_replace(m, '\D', '', 'g')) >= 8 then return true; end if;
  end loop;
  -- numbers written as words ("nine one two three ...")
  select count(*) into w from regexp_matches(s, '\m(zero|oh|one|two|three|four|five|six|seven|eight|nine)\M', 'g');
  if w >= 6 then return true; end if;
  return false;
end $$;

create or replace function public.offer_unlocked(o public.offers)
returns boolean language sql stable as $$ select o.unlock_status in ('paid', 'waived') $$;

-- Chat on the deal page.
create table if not exists public.deal_messages (
  id         bigserial primary key,
  offer_id   uuid not null references public.offers(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists deal_messages_offer_idx on public.deal_messages (offer_id, id);
alter table public.deal_messages enable row level security;
revoke all on public.deal_messages from anon, authenticated;
grant select on public.deal_messages to authenticated;
drop policy if exists deal_messages_select on public.deal_messages;
create policy deal_messages_select on public.deal_messages for select to authenticated
  using (exists (select 1 from public.offers o where o.id = deal_messages.offer_id
                 and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or public.is_admin())));

create or replace function public.send_deal_message(p_offer uuid, p_body text)
returns bigint language plpgsql security definer set search_path = public as $$
declare o public.offers; l public.listings; v_id bigint; v_to uuid; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into o from public.offers where id = p_offer;
  if not found or (auth.uid() not in (o.buyer_id, o.seller_id) and not public.is_admin()) then raise exception 'Deal not found.'; end if;
  if public.offer_is_house(o) then raise exception 'Chat is only for deals between members.'; end if;
  if o.status not in ('open', 'accepted', 'completed') then raise exception 'This deal is closed.'; end if;
  if v_body = '' then raise exception 'Write a message first.'; end if;
  if not public.offer_unlocked(o) and public.has_contact(v_body) then
    raise exception 'Please don''t share phone numbers, emails, links or app names here. Contact details unlock once you agree a price.';
  end if;
  insert into public.deal_messages (offer_id, sender_id, body) values (o.id, auth.uid(), left(v_body, 2000)) returning id into v_id;
  -- Tell the other side, at most once per 30 minutes per deal (keeps the email count down).
  select * into l from public.listings where id = o.listing_id;
  for v_to in select unnest(array[o.buyer_id, o.seller_id]) loop
    if v_to <> auth.uid() and not exists (select 1 from public.notifications n where n.user_id = v_to and n.offer_id = o.id
                                            and n.kind = 'message' and n.created_at > now() - interval '30 minutes') then
      perform public.add_notification(v_to, 'message', 'New message about ' || coalesce(l.programme, 'your deal'),
        left(v_body, 200), '/deal.html?id=' || o.id, o.id);
    end if;
  end loop;
  return v_id;
end $$;
grant execute on function public.send_deal_message(uuid, text) to authenticated;

-- Contact details of the other side, once unlocked (admins always see both).
create or replace function public.get_deal_contacts(p_offer uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.offers; b public.profiles; s public.profiles;
begin
  select * into o from public.offers where id = p_offer;
  if not found then raise exception 'Deal not found.'; end if;
  select * into b from public.profiles where id = o.buyer_id;
  select * into s from public.profiles where id = o.seller_id;
  if public.is_admin() then
    return jsonb_build_object('buyer', jsonb_build_object('name', coalesce(nullif(b.full_name, ''), b.display_name), 'whatsapp', b.whatsapp, 'email', b.email),
                              'seller', jsonb_build_object('name', coalesce(nullif(s.full_name, ''), s.display_name), 'whatsapp', s.whatsapp, 'email', s.email));
  end if;
  if auth.uid() not in (o.buyer_id, o.seller_id) then raise exception 'Deal not found.'; end if;
  if public.offer_is_house(o) or not public.offer_unlocked(o) then return null; end if;
  if auth.uid() = o.buyer_id then
    return jsonb_build_object('seller', jsonb_build_object('name', coalesce(nullif(s.full_name, ''), s.display_name), 'whatsapp', s.whatsapp, 'email', s.email));
  end if;
  return jsonb_build_object('buyer', jsonb_build_object('name', coalesce(nullif(b.full_name, ''), b.display_name), 'whatsapp', b.whatsapp, 'email', b.email));
end $$;
grant execute on function public.get_deal_contacts(uuid) to authenticated;

-- Called only by the "unlock" Edge Function (service role).
create or replace function public.set_unlock_link(p_offer uuid, p_link text, p_url text)
returns void language sql security definer set search_path = public as $$
  update public.offers set unlock_link_id = p_link, unlock_url = p_url, unlock_status = 'pending'
   where id = p_offer and unlock_status in ('none', 'pending');
$$;
create or replace function public.mark_unlock_paid(p_offer uuid, p_status text default 'paid')
returns void language plpgsql security definer set search_path = public as $$
declare o public.offers; l public.listings; a record; v_fee text; v_ref text;
begin
  if p_status not in ('paid', 'waived') then raise exception 'Bad status.'; end if;
  update public.offers set unlock_status = p_status, unlocked_at = now()
   where id = p_offer and unlock_status not in ('paid', 'waived') returning * into o;
  if not found then return; end if;
  select * into l from public.listings where id = o.listing_id;
  v_fee := 'US$' || regexp_replace(to_char(coalesce(o.unlock_fee_usd, public.unlock_fee(o.total_usd)), 'FM999,999,990.00'), '\.00$', '');
  v_ref := public.offer_ref(o.id) || ' · ad ' || public.listing_ref(o.listing_id);
  perform public.add_notification(o.buyer_id, 'unlocked', 'Contact details unlocked: ' || coalesce(l.programme, 'your deal'),
    'Open the deal page to see the seller''s WhatsApp and email. ' || v_ref, '/deal.html?id=' || o.id, o.id);
  perform public.add_notification(o.seller_id, 'unlocked', 'The buyer unlocked your contact details: ' || coalesce(l.programme, 'your deal'),
    'The buyer will contact you directly. Open the deal page to see their details. Never transfer anything before you are paid. ' || v_ref, '/deal.html?id=' || o.id, o.id);
  if p_status = 'paid' then
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'admin_unlock', 'Unlock fee paid: ' || v_fee, v_ref || ' · ' || coalesce(l.programme, ''), '/deal.html?id=' || o.id, o.id);
    end loop;
  end if;
end $$;
revoke execute on function public.set_unlock_link(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.mark_unlock_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.set_unlock_link(uuid, text, text) to service_role;
grant execute on function public.mark_unlock_paid(uuid, text) to service_role;

-- Admin: mark an unlock as paid (e.g. paid another way) or waive it.
create or replace function public.admin_set_unlock(p_offer uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  perform public.mark_unlock_paid(p_offer, p_status);
end $$;
grant execute on function public.admin_set_unlock(uuid, text) to authenticated;

-- Accept / counter / decline / withdraw. Direct deals: messages are filtered and accepting sets the unlock fee.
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
  if not v_house and not v_mod and public.has_contact(p_message) then
    raise exception 'Please don''t share phone numbers, emails, links or app names here. Contact details unlock once you agree a price.';
  end if;
  v_other := case when v_me = o.buyer_id then o.seller_id else o.buyer_id end;

  if p_action = 'withdraw' then
    if v_me <> o.buyer_id then raise exception 'Only the buyer can withdraw an offer.'; end if;
    update public.offers set status = 'withdrawn', awaiting = null where id = o.id;

  elsif p_action in ('accept', 'decline', 'counter') then
    if not v_mod and o.awaiting is distinct from v_me then raise exception 'Waiting for the other side to respond.'; end if;
    if p_action = 'accept' then
      update public.offers
         set status = 'accepted', awaiting = null,
             unlock_fee_usd = case when v_house then null else public.unlock_fee(total_usd) end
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

-- The buyer's first message is filtered too.
create or replace function public.block_contact_in_offer_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare o public.offers;
begin
  if new.action = 'offer' and coalesce(new.message, '') <> '' then
    select * into o from public.offers where id = new.offer_id;
    if found and not public.offer_is_house(o) and public.has_contact(new.message) then
      raise exception 'Please don''t share phone numbers, emails, links or app names here. Contact details unlock once you agree a price.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists offer_events_block_contact on public.offer_events;
create trigger offer_events_block_contact before insert on public.offer_events
  for each row execute function public.block_contact_in_offer_message();

-- Alerts. AirMilesHK-first deals as before; direct deals between the two members.
create or replace function public.notify_on_offer_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.offers; l public.listings; a record; b public.profiles; s public.profiles;
  v_prog text; v_link text; v_amt text; v_what text; v_refs text; v_buyer text; v_by_buyer boolean; v_house boolean; v_fee text;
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
  v_fee := 'US$' || regexp_replace(to_char(coalesce(o.unlock_fee_usd, public.unlock_fee(o.total_usd)), 'FM999,999,990.00'), '\.00$', '');
  if new.action = 'accept' then
    perform public.add_notification(o.buyer_id, 'accept', 'Price agreed: ' || v_prog || ' for ' || v_amt,
      'Unlock the seller''s WhatsApp and email for ' || v_fee || ' on the deal page, then finish the deal directly with them. Ref ' || public.offer_ref(o.id) || '.', v_link, o.id);
    perform public.add_notification(o.seller_id, 'accept', 'Price agreed: ' || v_prog || ' for ' || v_amt,
      'The buyer can now unlock your contact details and contact you directly. Never transfer anything before you are paid. Ref ' || public.offer_ref(o.id) || '.', v_link, o.id);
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
  elsif new.action not in ('complete', 'cancel', 'reopen') then
    perform public.add_notification(o.buyer_id, new.action, 'Offer closed by AirMilesHK: ' || v_prog, coalesce(new.message, ''), v_link, o.id);
    perform public.add_notification(o.seller_id, new.action, 'Offer closed by AirMilesHK: ' || v_prog, coalesce(new.message, ''), v_link, o.id);
  end if;
  return new;
end $$;
revoke execute on function public.notify_on_offer_event() from public, anon, authenticated;

select 'paid unlock ready' as result,
       public.has_contact('call me on 9123 4567') as blocks_phone,
       public.has_contact('me at gmail dot com') as blocks_email,
       public.has_contact('nine one two three four five six') as blocks_words,
       (public.has_contact('Can you do 100,000 miles at 1.2 cents?') or public.has_contact('12,500,000 miles for US$9,000')) = false as allows_normal;
