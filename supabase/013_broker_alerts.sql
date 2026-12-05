-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — broker alerts + weekly digest (run AFTER 012)
--  • Brokers and buyers sign up on /brokers with an email (no account needed),
--    pick programmes, minimum balance and max price, then confirm by email.
--  • Instant alert: an email the moment a matching ad goes live.
--  • Weekly digest: every Monday 09:00 Hong Kong time, all matching available
--    ads, new ones first.
--  • Every email has a personal link to change settings or unsubscribe.
--  • Admin sees every subscriber (Admin → Brokers) and gets a bell + email
--    when someone confirms.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.alert_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  token         uuid not null unique default gen_random_uuid(),
  email         text not null check (length(email) <= 200),
  name          text not null default '' check (length(name) <= 120),
  company       text not null default '' check (length(company) <= 120),
  whatsapp      text not null default '' check (length(whatsapp) <= 40),
  role          text not null default 'broker' check (role in ('broker', 'buyer')),
  programmes    text[] not null default '{}',          -- empty = every programme
  min_balance   bigint not null default 0 check (min_balance >= 0),
  max_cpp       numeric check (max_cpp is null or (max_cpp > 0 and max_cpp < 100)),
  instant       boolean not null default true,
  weekly        boolean not null default true,
  confirmed_at  timestamptz,
  active        boolean not null default true,
  alerts_sent   int not null default 0,
  last_alert_at timestamptz,
  last_digest_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists alert_subscriptions_email on public.alert_subscriptions (lower(email));
alter table public.alert_subscriptions enable row level security;
drop policy if exists alert_subs_admin_read on public.alert_subscriptions;
create policy alert_subs_admin_read on public.alert_subscriptions for select to authenticated using (public.is_admin());
drop policy if exists alert_subs_admin_delete on public.alert_subscriptions;
create policy alert_subs_admin_delete on public.alert_subscriptions for delete to authenticated using (public.is_admin());
revoke all on public.alert_subscriptions from anon;
revoke insert, update on public.alert_subscriptions from authenticated;
grant select, delete on public.alert_subscriptions to authenticated;

create table if not exists public.alert_signup_log (email text not null, at timestamptz not null default now());
alter table public.alert_signup_log enable row level security;
revoke all on public.alert_signup_log from anon, authenticated;

-- An ad is alerted once, the first time it goes live. Existing ads count as already alerted.
alter table public.listings add column if not exists alerted_at timestamptz;
update public.listings set alerted_at = coalesce(alerted_at, created_at) where alerted_at is null;

create table if not exists public.broker_digest_runs (
  id bigserial primary key, ran_at timestamptz not null default now(), emails int not null default 0, ads int not null default 0
);
alter table public.broker_digest_runs enable row level security;
drop policy if exists broker_digest_runs_admin on public.broker_digest_runs;
create policy broker_digest_runs_admin on public.broker_digest_runs for select to authenticated using (public.is_admin());
revoke all on public.broker_digest_runs from anon;
revoke insert, update, delete on public.broker_digest_runs from authenticated;
grant select on public.broker_digest_runs to authenticated;

-- ── Email building blocks ────────────────────────────────────────────
create or replace function public.broker_email_html(p_title text, p_intro text, p_body text, p_token uuid)
returns text language sql immutable as $$
  select '<div style="background:#F7F8FC;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">'
    || '<div style="max-width:580px;margin:0 auto;background:#fff;border:1px solid #E4E9F0;border-radius:12px;overflow:hidden">'
    || '<div style="background:#0B1F45;padding:22px 28px"><img src="https://market.airmileshk.com/assets/logo-white.png" alt="AirMilesHK" width="120" style="display:block">'
    || '<div style="margin-top:8px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#E8C97A">Marketplace · Broker alerts</div></div>'
    || '<div style="padding:28px">'
    || '<h1 style="margin:0 0 10px;font-family:Georgia,serif;font-size:22px;color:#0B1F45">' || p_title || '</h1>'
    || case when coalesce(p_intro, '') <> '' then '<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4A5E78">' || p_intro || '</p>' else '' end
    || coalesce(p_body, '')
    || '<p style="margin:22px 0 0;font-size:12px;line-height:1.6;color:#8A9BB5">To buy, press "Make an offer" on the ad, or WhatsApp AirMilesHK at '
    || '<a href="https://wa.me/85294400450" style="color:#0B1F45">+852 9440 0450</a> with the ad link.<br>'
    || case when p_token is not null then
         '<a href="https://market.airmileshk.com/alerts?t=' || p_token || '" style="color:#0B1F45">Change my alerts</a> · '
         || '<a href="https://market.airmileshk.com/alerts?t=' || p_token || '&a=off" style="color:#8A9BB5">Unsubscribe</a>'
       else '' end
    || '</p></div></div></div>'
$$;

create or replace function public.broker_listing_row(l public.listings, p_new boolean)
returns text language sql stable as $$
  select '<a href="https://market.airmileshk.com/listing/' || l.id || '" style="display:block;text-decoration:none;border:1px solid #E4E9F0;border-radius:10px;padding:13px 16px;margin:0 0 10px">'
    || '<div style="font-size:15px;font-weight:bold;color:#0B1F45">' || public.html_escape(l.programme)
    || case when p_new then ' <span style="font-size:10px;letter-spacing:1px;background:#C49A3C;color:#0B1F45;border-radius:4px;padding:2px 6px;vertical-align:middle">NEW</span>' else '' end
    || case when l.sale_state = 'under_offer' then ' <span style="font-size:10px;letter-spacing:1px;background:#FBF6EC;color:#8A6A1F;border:1px solid #E8D8A0;border-radius:4px;padding:1px 6px;vertical-align:middle">UNDER OFFER</span>' else '' end
    || '</div>'
    || '<div style="font-size:14px;color:#4A5E78;margin-top:3px">'
    || to_char(l.balance, 'FM999,999,999') || ' ' || case when l.programme_type = 'hotel' then 'points' else 'miles' end
    || ' · ' || case
         when l.price_mode = 'fixed' and l.price_cpp is not null then to_char(l.price_cpp, 'FM990.00') || '¢ per ' || case when l.programme_type = 'hotel' then 'point' else 'mile' end
         when l.price_mode = 'fixed' and l.whole_price_usd is not null then 'US$' || to_char(l.whole_price_usd, 'FM999,999,990') || ' whole account'
         else 'Open to offers' end
    || case when l.sell_whole and not l.sell_partial then ' · whole account' when l.offers_booking and not (l.sell_whole or l.sell_partial) then ' · booking service' else '' end
    || '</div></a>'
$$;

create or replace function public.alert_matches(s public.alert_subscriptions, l public.listings)
returns boolean language sql immutable as $$
  select (cardinality(s.programmes) = 0 or l.programme = any(s.programmes))
     and l.balance >= s.min_balance
     and (s.max_cpp is null or l.price_cpp is null or l.price_mode <> 'fixed' or l.price_cpp <= s.max_cpp)
$$;

create or replace function public.resend_post(p_body jsonb, p_batch boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if v_key is null then return; end if;
  perform net.http_post(url := case when p_batch then 'https://api.resend.com/emails/batch' else 'https://api.resend.com/emails' end,
    body := p_body, headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
end $$;

create or replace function public.broker_mail(p_to text, p_subject text, p_html text, p_token uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object('from', 'AirMilesHK Marketplace <noreply@market.airmileshk.com>', 'to', jsonb_build_array(p_to),
    'subject', p_subject, 'html', p_html)
    || case when p_token is not null then jsonb_build_object('headers', jsonb_build_object(
         'List-Unsubscribe', '<https://market.airmileshk.com/alerts?t=' || p_token || '&a=off>')) else '{}'::jsonb end
$$;

-- ── Public: sign up, confirm/manage, unsubscribe (via the secret link) ─
create or replace function public.alert_clean_programmes(p jsonb)
returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct left(trim(x), 80)) filter (where length(trim(x)) >= 2), '{}')
  from (select jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x limit 60) t
$$;

create or replace function public.alert_subscribe(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(left(trim(coalesce(p->>'email', '')), 200));
  v_name text := left(trim(coalesce(p->>'name', '')), 120);
  v_company text := left(trim(coalesce(p->>'company', '')), 120);
  v_wa text := left(trim(coalesce(p->>'whatsapp', '')), 40);
  v_role text := case when p->>'role' = 'buyer' then 'buyer' else 'broker' end;
  v_progs text[] := public.alert_clean_programmes(p->'programmes');
  v_min bigint; v_cpp numeric;
  v_instant boolean := coalesce((p->>'instant')::boolean, true);
  v_weekly boolean := coalesce((p->>'weekly')::boolean, true);
  s public.alert_subscriptions; v_link text;
begin
  if coalesce(p->>'website', '') <> '' then raise exception 'Something went wrong. Please try again.'; end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Please enter a valid email address.'; end if;
  begin
    v_min := coalesce(nullif(regexp_replace(coalesce(p->>'min_balance', ''), '[^0-9]', '', 'g'), '')::bigint, 0);
    v_cpp := nullif(p->>'max_cpp', '')::numeric;
  exception when others then raise exception 'Please check the numbers you entered.';
  end;
  if v_cpp is not null and (v_cpp <= 0 or v_cpp >= 100) then raise exception 'Max price should be in US cents per mile, e.g. 1.4.'; end if;
  if not (v_instant or v_weekly) then raise exception 'Choose instant alerts, the weekly list, or both.'; end if;

  if (select count(*) from public.alert_signup_log where email = v_email and at > now() - interval '1 hour') >= 3
     or (select count(*) from public.alert_signup_log where at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many sign-ups right now. Please try again later.';
  end if;
  insert into public.alert_signup_log (email) values (v_email);
  delete from public.alert_signup_log where at < now() - interval '2 days';

  select * into s from public.alert_subscriptions where lower(email) = v_email;
  if found and s.confirmed_at is not null then
    -- Already confirmed: don't let anyone change someone else's settings. Email them their link instead.
    perform public.resend_post(public.broker_mail(s.email, 'Your AirMilesHK alert settings',
      public.broker_email_html('Your alert settings', 'Someone (hopefully you) asked to update the alerts for this email. Use the button to change them.',
        '<a href="https://market.airmileshk.com/alerts?t=' || s.token || '" style="display:inline-block;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:6px">Change my alerts &rarr;</a>', s.token), s.token));
    return jsonb_build_object('ok', true);
  end if;

  if found then
    update public.alert_subscriptions set name = v_name, company = v_company, whatsapp = v_wa, role = v_role, programmes = v_progs,
      min_balance = v_min, max_cpp = v_cpp, instant = v_instant, weekly = v_weekly, active = true, updated_at = now()
    where id = s.id returning * into s;
  else
    insert into public.alert_subscriptions (email, name, company, whatsapp, role, programmes, min_balance, max_cpp, instant, weekly)
    values (v_email, v_name, v_company, v_wa, v_role, v_progs, v_min, v_cpp, v_instant, v_weekly) returning * into s;
  end if;

  v_link := 'https://market.airmileshk.com/alerts?t=' || s.token;
  perform public.resend_post(public.broker_mail(s.email, 'Confirm your AirMilesHK alerts',
    public.broker_email_html('One click to confirm', 'Press the button to start getting AirMilesHK Marketplace alerts for miles and points accounts.',
      '<a href="' || v_link || '" style="display:inline-block;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:6px">Confirm my alerts &rarr;</a>'
      || '<p style="margin:16px 0 0;font-size:12px;color:#8A9BB5">Didn''t ask for this? Just ignore this email.</p>', null), null));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.alert_get(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.alert_subscriptions; v_new boolean := false; a record;
begin
  select * into s from public.alert_subscriptions where token = p_token;
  if not found then raise exception 'This link is no longer valid.'; end if;
  if s.confirmed_at is null then
    update public.alert_subscriptions set confirmed_at = now(), active = true where id = s.id returning * into s;
    v_new := true;
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'broker_signup',
        'New ' || s.role || ' alert sign-up: ' || coalesce(nullif(s.name, ''), s.email) || case when s.company <> '' then ' (' || s.company || ')' else '' end,
        s.email || case when s.whatsapp <> '' then ' · ' || s.whatsapp else '' end || ' · ' ||
          case when cardinality(s.programmes) = 0 then 'all programmes' else array_to_string(s.programmes, ', ') end,
        '/admin.html#brokers', null);
    end loop;
  end if;
  return jsonb_build_object('email', s.email, 'name', s.name, 'company', s.company, 'whatsapp', s.whatsapp, 'role', s.role,
    'programmes', to_jsonb(s.programmes), 'min_balance', s.min_balance, 'max_cpp', s.max_cpp, 'instant', s.instant, 'weekly', s.weekly,
    'active', s.active, 'just_confirmed', v_new);
end $$;

create or replace function public.alert_update(p_token uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_min bigint; v_cpp numeric; v_instant boolean := coalesce((p->>'instant')::boolean, true); v_weekly boolean := coalesce((p->>'weekly')::boolean, true);
begin
  begin
    v_min := coalesce(nullif(regexp_replace(coalesce(p->>'min_balance', ''), '[^0-9]', '', 'g'), '')::bigint, 0);
    v_cpp := nullif(p->>'max_cpp', '')::numeric;
  exception when others then raise exception 'Please check the numbers you entered.';
  end;
  if v_cpp is not null and (v_cpp <= 0 or v_cpp >= 100) then raise exception 'Max price should be in US cents per mile, e.g. 1.4.'; end if;
  if not (v_instant or v_weekly) then raise exception 'Choose instant alerts, the weekly list, or both. To stop everything, press Unsubscribe.'; end if;
  update public.alert_subscriptions set
    name = left(trim(coalesce(p->>'name', name)), 120), company = left(trim(coalesce(p->>'company', company)), 120),
    whatsapp = left(trim(coalesce(p->>'whatsapp', whatsapp)), 40), role = case when p->>'role' = 'buyer' then 'buyer' else 'broker' end,
    programmes = public.alert_clean_programmes(p->'programmes'), min_balance = v_min, max_cpp = v_cpp,
    instant = v_instant, weekly = v_weekly, active = true, confirmed_at = coalesce(confirmed_at, now()), updated_at = now()
  where token = p_token;
  if not found then raise exception 'This link is no longer valid.'; end if;
end $$;

create or replace function public.alert_unsubscribe(p_token uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.alert_subscriptions set active = false, updated_at = now() where token = p_token;
  if not found then raise exception 'This link is no longer valid.'; end if;
end $$;

-- ── Instant alert when an ad goes live ───────────────────────────────
create or replace function public.send_listing_alert(p_listing uuid)
returns int language plpgsql security definer set search_path = public as $$
declare l public.listings; s public.alert_subscriptions; v_batch jsonb := '[]'::jsonb; v_n int := 0; v_unit text;
begin
  select * into l from public.listings where id = p_listing;
  if not found or l.status <> 'active' or l.sale_state = 'sold' then return 0; end if;
  v_unit := case when l.programme_type = 'hotel' then 'points' else 'miles' end;
  for s in select * from public.alert_subscriptions
           where active and instant and confirmed_at is not null loop
    continue when not public.alert_matches(s, l);
    v_batch := v_batch || jsonb_build_array(public.broker_mail(s.email,
      'New: ' || l.programme || ' ' || to_char(l.balance, 'FM999,999,999') || ' ' || v_unit,
      public.broker_email_html('New on the marketplace', 'A new ad matching your alert just went live.',
        public.broker_listing_row(l, true)
        || '<a href="https://market.airmileshk.com/listing/' || l.id || '" style="display:inline-block;margin-top:6px;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:6px">See the ad &amp; make an offer &rarr;</a>',
        s.token), s.token));
    update public.alert_subscriptions set alerts_sent = alerts_sent + 1, last_alert_at = now() where id = s.id;
    v_n := v_n + 1;
    if jsonb_array_length(v_batch) >= 100 then perform public.resend_post(v_batch, true); v_batch := '[]'::jsonb; end if;
  end loop;
  if jsonb_array_length(v_batch) > 0 then perform public.resend_post(v_batch, true); end if;
  return v_n;
end $$;

create or replace function public.listing_alert_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'active' and new.alerted_at is null then
    update public.listings set alerted_at = now() where id = new.id;
    begin
      perform public.send_listing_alert(new.id);
    exception when others then
      raise warning 'Broker alert failed for %: %', new.id, sqlerrm;   -- never block the ad itself
    end;
  end if;
  return null;
end $$;
drop trigger if exists listings_broker_alert on public.listings;
create trigger listings_broker_alert after insert or update of status on public.listings
  for each row when (new.status = 'active' and new.alerted_at is null)
  execute function public.listing_alert_trigger();

-- ── Weekly digest ────────────────────────────────────────────────────
create or replace function public.send_broker_digest()
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.alert_subscriptions; l public.listings; v_isnew boolean; v_batch jsonb := '[]'::jsonb; v_rows text; v_new int; v_all int;
  v_emails int := 0; v_total_ads int;
begin
  select count(*) into v_total_ads from public.listings where status = 'active' and sale_state <> 'sold';
  for s in select * from public.alert_subscriptions where active and weekly and confirmed_at is not null loop
    v_rows := ''; v_new := 0; v_all := 0;
    for l in select * from public.listings x
             where x.status = 'active' and x.sale_state <> 'sold'
             order by (x.created_at > now() - interval '7 days') desc, x.balance desc loop
      continue when not public.alert_matches(s, l);
      v_isnew := l.created_at > now() - interval '7 days';
      v_all := v_all + 1;
      if v_isnew then v_new := v_new + 1; end if;
      if v_all <= 30 then v_rows := v_rows || public.broker_listing_row(l, v_isnew); end if;
    end loop;
    continue when v_all = 0;
    v_batch := v_batch || jsonb_build_array(public.broker_mail(s.email,
      case when v_new > 0 then v_new || ' new account' || case when v_new = 1 then '' else 's' end || ' this week · AirMilesHK Marketplace'
           else 'This week''s available accounts · AirMilesHK Marketplace' end,
      public.broker_email_html('This week on the marketplace',
        'Hi ' || public.html_escape(coalesce(nullif(split_part(s.name, ' ', 1), ''), 'there')) || ', here ' || case when v_all = 1 then 'is the 1 available ad' else 'are the ' || v_all || ' available ads' end
          || ' matching your alert' || case when v_new > 0 then ', ' || v_new || ' new this week' else '' end || '.',
        v_rows
        || case when v_all > 30 then '<p style="font-size:13px;color:#4A5E78">…and ' || (v_all - 30) || ' more.</p>' else '' end
        || '<a href="https://market.airmileshk.com/" style="display:inline-block;margin-top:6px;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:6px">See all on the marketplace &rarr;</a>',
        s.token), s.token));
    update public.alert_subscriptions set last_digest_at = now() where id = s.id;
    v_emails := v_emails + 1;
    if jsonb_array_length(v_batch) >= 100 then perform public.resend_post(v_batch, true); v_batch := '[]'::jsonb; end if;
  end loop;
  if jsonb_array_length(v_batch) > 0 then perform public.resend_post(v_batch, true); end if;
  insert into public.broker_digest_runs (emails, ads) values (v_emails, v_total_ads);
  return jsonb_build_object('emails', v_emails, 'available_ads', v_total_ads);
end $$;

create or replace function public.admin_send_broker_digest()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return public.send_broker_digest();
end $$;

revoke execute on function public.alert_subscribe(jsonb) from public;
revoke execute on function public.alert_get(uuid) from public;
revoke execute on function public.alert_update(uuid, jsonb) from public;
revoke execute on function public.alert_unsubscribe(uuid) from public;
revoke execute on function public.send_listing_alert(uuid) from public, anon, authenticated;
revoke execute on function public.send_broker_digest() from public, anon, authenticated;
revoke execute on function public.resend_post(jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.listing_alert_trigger() from public, anon, authenticated;
revoke execute on function public.admin_send_broker_digest() from public, anon;
grant  execute on function public.alert_subscribe(jsonb) to anon, authenticated;
grant  execute on function public.alert_get(uuid) to anon, authenticated;
grant  execute on function public.alert_update(uuid, jsonb) to anon, authenticated;
grant  execute on function public.alert_unsubscribe(uuid) to anon, authenticated;
grant  execute on function public.admin_send_broker_digest() to authenticated;

-- ── Every Monday 01:00 UTC = 09:00 Hong Kong ─────────────────────────
select cron.unschedule(jobid) from cron.job where jobname = 'weekly-broker-digest';
select cron.schedule('weekly-broker-digest', '0 1 * * 1', 'select public.send_broker_digest()');
