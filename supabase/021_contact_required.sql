-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — WhatsApp AND email required (run AFTER 020)
--  • Members can't post an ad, put one back live, or make an offer
--    without a valid email and WhatsApp number on their profile.
--  • The marketplace sell form ("form") needs both too. Quotes from the
--    main airmileshk.com site ('mainsite') are unchanged.
--  • Admins can read every notification (to see "Emailed · Seen") and
--    every deal message.
-- ════════════════════════════════════════════════════════════════════

create or replace function public.contact_ok(p_email text, p_phone text)
returns boolean language sql immutable as $$
  select coalesce(p_email, '') ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     and length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) between 8 and 15
$$;

create or replace function public.member_contact_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.contact_ok(email, whatsapp) from public.profiles where id = p_user), false)
$$;

-- Ads: checked when a member posts one or puts one back live (admins skip).
create or replace function public.listings_need_contact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active')
     and not public.member_contact_ok(new.seller_id) then
    raise exception 'Add your WhatsApp number (with country code) and a valid email in My account before posting an ad.';
  end if;
  return new;
end $$;
drop trigger if exists listings_need_contact on public.listings;
create trigger listings_need_contact before insert or update of status on public.listings
  for each row execute function public.listings_need_contact();

-- Offers: the buyer needs both too (admins skip).
create or replace function public.offers_need_contact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if not public.member_contact_ok(new.buyer_id) then
    raise exception 'Add your WhatsApp number (with country code) and a valid email in My account before making an offer.';
  end if;
  return new;
end $$;
drop trigger if exists offers_need_contact on public.offers;
create trigger offers_need_contact before insert on public.offers
  for each row execute function public.offers_need_contact();

-- Marketplace sell form: both needed.
create or replace function public.quotes_need_contact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'form' and not public.contact_ok(new.email, new.phone) then
    raise exception 'Enter your WhatsApp number with country code and a valid email. We need both to reach you about offers.';
  end if;
  return new;
end $$;
drop trigger if exists quotes_need_contact on public.quote_requests;
create trigger quotes_need_contact before insert on public.quote_requests
  for each row execute function public.quotes_need_contact();

-- Admin can see delivery status of every notification, and every chat.
drop policy if exists notifications_admin on public.notifications;
create policy notifications_admin on public.notifications for select to authenticated using (public.is_admin());
drop policy if exists deal_messages_admin on public.deal_messages;
create policy deal_messages_admin on public.deal_messages for select to authenticated using (public.is_admin());

revoke execute on function public.listings_need_contact() from public, anon, authenticated;
revoke execute on function public.offers_need_contact() from public, anon, authenticated;
revoke execute on function public.quotes_need_contact() from public, anon, authenticated;

-- Report: live member ads whose seller is missing WhatsApp or email (not changed).
select 'contact rules ready' as result,
  (select count(*) from public.listings l join public.profiles p on p.id = l.seller_id
    where l.status = 'active' and not p.is_admin and not public.contact_ok(p.email, p.whatsapp)) as live_ads_missing_contact,
  public.contact_ok('a@b.com', '+852 9123 4567') as ok_both,
  public.contact_ok('', '+852 9123 4567') as ok_no_email;
