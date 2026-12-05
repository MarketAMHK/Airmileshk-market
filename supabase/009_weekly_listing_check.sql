-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — weekly "is it still available?" check (run AFTER 008)
--  • Every Monday 10:00 Hong Kong time, every seller with an email gets ONE email
--    listing their live ads, each with: Still available / Sold / No longer selling.
--    One tap, no login (personal secret link per ad).
--  • No answer to 2 reminders in a row → the ad is paused automatically.
--  • Sellers with a phone only can't be emailed: they appear in Admin → Seller check,
--    and the admin gets a weekly summary email.
--  • Editing an ad, or answering "Still available", stamps "confirmed" on it.
-- ════════════════════════════════════════════════════════════════════

alter table public.listings add column if not exists confirmed_at    timestamptz;
alter table public.listings add column if not exists check_reminders int not null default 0;
alter table public.listings add column if not exists check_paused    boolean not null default false;

-- Secret link per ad (never readable by the public).
create table if not exists public.listing_checks (
  listing_id   uuid primary key references public.listings(id) on delete cascade,
  token        uuid not null unique default gen_random_uuid(),
  last_sent_at timestamptz,
  last_answer  text,
  answered_at  timestamptz
);
alter table public.listing_checks enable row level security;
drop policy if exists listing_checks_admin on public.listing_checks;
create policy listing_checks_admin on public.listing_checks for select to authenticated using (public.is_admin());
revoke all on public.listing_checks from anon;
revoke insert, update, delete on public.listing_checks from authenticated;
grant select on public.listing_checks to authenticated;

-- A seller editing their own live ad counts as confirming it.
create or replace function public.listing_touch_confirmed()
returns trigger language plpgsql as $$
begin
  if new.status = 'active' and auth.uid() is not null and auth.uid() = new.seller_id then
    new.confirmed_at := now(); new.check_reminders := 0; new.check_paused := false;
  end if;
  return new;
end $$;
drop trigger if exists listings_touch_confirmed on public.listings;
create trigger listings_touch_confirmed before update of programme, balance, sell_whole, sell_partial, min_per_deal, offers_booking,
  price_mode, price_cpp, whole_price_usd, elite_status, notes, status on public.listings
  for each row execute function public.listing_touch_confirmed();

-- ── Seller answers (public, via the secret link) ─────────────────────
create or replace function public.listing_check_info(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('programme', l.programme, 'programme_type', l.programme_type, 'balance', l.balance,
                            'status', l.status, 'check_paused', l.check_paused, 'last_answer', c.last_answer, 'answered_at', c.answered_at)
  from public.listing_checks c join public.listings l on l.id = c.listing_id where c.token = p_token
$$;

create or replace function public.listing_check_respond(p_token uuid, p_answer text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.listing_checks; l public.listings; a record; v_unit text;
begin
  if p_answer not in ('available', 'sold', 'not_selling') then raise exception 'Unknown answer.'; end if;
  select * into c from public.listing_checks where token = p_token;
  if not found then raise exception 'This link is no longer valid.'; end if;
  select * into l from public.listings where id = c.listing_id;
  if not found or l.status = 'removed' then raise exception 'This ad has already been removed.'; end if;
  v_unit := case when l.programme_type = 'hotel' then 'points' else 'miles' end;

  if p_answer = 'available' then
    if l.status = 'paused' and not l.check_paused then raise exception 'This ad is paused. Sign in to make it live again, or message us on WhatsApp.'; end if;
    update public.listings set confirmed_at = now(), check_reminders = 0, check_paused = false,
      status = case when status = 'paused' and check_paused then 'active' else status end where id = l.id;
  else
    update public.listings set status = 'removed', check_paused = false where id = l.id;
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'listing_closed',
        'Seller marked ' || l.programme || ' ' || to_char(l.balance, 'FM999,999,999') || ' ' || v_unit || ' as ' || case when p_answer = 'sold' then 'sold' else 'no longer selling' end,
        'The ad has been removed from the marketplace.', '/listing/' || l.id, null);
    end loop;
  end if;
  update public.listing_checks set last_answer = p_answer, answered_at = now() where listing_id = l.id;
  return jsonb_build_object('programme', l.programme, 'balance', l.balance, 'programme_type', l.programme_type, 'answer', p_answer);
end $$;

-- ── The weekly run ───────────────────────────────────────────────────
create or replace function public.send_listing_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_key text; v_admin text; r record; x record; v_batch jsonb := '[]'::jsonb; v_rows text; v_html text; v_unit text;
  v_paused int := 0; v_sellers int := 0; v_ads int := 0; v_phone_only int := 0; v_base text := 'https://market.airmileshk.com/check?t=';
  v_btn text := 'display:inline-block;margin:4px 6px 0 0;padding:9px 14px;border-radius:6px;font-size:13px;font-weight:bold;text-decoration:none;';
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  select email into v_admin from public.profiles where is_admin and coalesce(email, '') <> '' order by created_at limit 1;

  -- Who to ask about each live ad: the member's email, or the quote's email for private-seller ads.
  create temp table _chk on commit drop as
    select l.id, l.seller_id, l.managed, l.programme, l.programme_type, l.balance, l.check_reminders,
           lower(coalesce(nullif(case when l.managed then q.email else p.email end, ''), '')) as email,
           coalesce(nullif(case when l.managed then q.name else coalesce(nullif(p.full_name, ''), p.display_name) end, ''), '') as name
    from public.listings l
    left join public.quote_requests q on q.id = l.quote_id
    left join public.profiles p on p.id = l.seller_id
    where l.status = 'active'
      and greatest(l.created_at, coalesce(l.confirmed_at, l.created_at)) < now() - interval '6 days';

  -- 1. No answer to 2 reminders → pause.
  for r in select * from _chk where email <> '' and check_reminders >= 2 loop
    update public.listings set status = 'paused', check_paused = true where id = r.id;
    v_paused := v_paused + 1;
    if not r.managed then
      perform public.add_notification(r.seller_id, 'listing_paused', 'Your ' || r.programme || ' ad is paused',
        'You did not confirm it was still available. Open it and press "Make active" to put it back.', '/listing/' || r.id, null);
    end if;
  end loop;
  delete from _chk where email <> '' and check_reminders >= 2;
  select count(*) into v_phone_only from _chk where email = '';

  -- 2. One email per seller.
  insert into public.listing_checks (listing_id) select id from _chk where email <> '' on conflict (listing_id) do nothing;
  for r in select email, max(name) as name, count(*) as n from _chk where email <> '' group by email loop
    v_rows := '';
    for x in select k.*, c.token from _chk k join public.listing_checks c on c.listing_id = k.id where k.email = r.email order by k.programme loop
      v_unit := case when x.programme_type = 'hotel' then 'points' else 'miles' end;
      v_rows := v_rows || '<div style="border:1px solid #E4E9F0;border-radius:10px;padding:14px 16px;margin:0 0 12px">'
        || '<div style="font-size:16px;font-weight:bold;color:#0B1F45">' || public.html_escape(x.programme) || '</div>'
        || '<div style="font-size:14px;color:#4A5E78;margin:2px 0 8px">' || to_char(x.balance, 'FM999,999,999') || ' ' || v_unit || '</div>'
        || '<a href="' || v_base || x.token || '&a=available" style="' || v_btn || 'background:#C49A3C;color:#0B1F45">Still available</a>'
        || '<a href="' || v_base || x.token || '&a=sold" style="' || v_btn || 'background:#0B1F45;color:#fff">Sold</a>'
        || '<a href="' || v_base || x.token || '&a=not_selling" style="' || v_btn || 'background:#fff;color:#0B1F45;border:1px solid #0B1F45">No longer selling</a>'
        || '</div>';
    end loop;
    v_html :=
      '<div style="background:#F7F8FC;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">'
      || '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #E4E9F0;border-radius:12px;overflow:hidden">'
      || '<div style="background:#0B1F45;padding:22px 28px"><img src="https://market.airmileshk.com/assets/logo-white.png" alt="AirMilesHK" width="120" style="display:block">'
      || '<div style="margin-top:8px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#E8C97A">Marketplace</div></div>'
      || '<div style="padding:28px">'
      || '<p style="margin:0 0 6px;font-size:14px;color:#8A9BB5">Hi ' || public.html_escape(coalesce(nullif(split_part(r.name, ' ', 1), ''), 'there')) || ',</p>'
      || '<h1 style="margin:0 0 10px;font-family:Georgia,serif;font-size:22px;color:#0B1F45">Is this still available?</h1>'
      || '<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4A5E78">Buyers only see ads that are up to date. Tap one button for each — no login needed.</p>'
      || v_rows
      || '<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#8A9BB5">If we don''t hear from you for two weeks, the ad is paused automatically. Questions? WhatsApp <a href="https://wa.me/85294400450" style="color:#0B1F45">+852 9440 0450</a>.</p>'
      || '</div></div></div>';
    v_batch := v_batch || jsonb_build_array(jsonb_build_object('from', 'AirMilesHK Marketplace <noreply@market.airmileshk.com>',
      'to', jsonb_build_array(r.email), 'subject', case when r.n > 1 then 'Are your ads still available?' else 'Is your ad still available?' end, 'html', v_html));
    v_sellers := v_sellers + 1; v_ads := v_ads + r.n;
    if jsonb_array_length(v_batch) >= 100 then
      if v_key is not null then
        perform net.http_post(url := 'https://api.resend.com/emails/batch', body := v_batch,
          headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
      end if;
      v_batch := '[]'::jsonb;
    end if;
  end loop;
  if jsonb_array_length(v_batch) > 0 and v_key is not null then
    perform net.http_post(url := 'https://api.resend.com/emails/batch', body := v_batch,
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
  end if;
  update public.listings set check_reminders = check_reminders + 1 where id in (select id from _chk where email <> '');
  update public.listing_checks set last_sent_at = now() where listing_id in (select id from _chk where email <> '');

  -- 3. Summary to the admin.
  if v_key is not null and coalesce(v_admin, '') <> '' then
    perform net.http_post(url := 'https://api.resend.com/emails',
      body := jsonb_build_object('from', 'AirMilesHK Marketplace <noreply@market.airmileshk.com>', 'to', jsonb_build_array(v_admin),
        'subject', 'Weekly ad check: ' || v_ads || ' ads emailed, ' || v_phone_only || ' to check on WhatsApp',
        'html', '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;color:#0B1F45">'
          || '<p><strong>This week''s "still available?" check went out.</strong></p>'
          || '<p>Emailed: ' || v_sellers || ' sellers, ' || v_ads || ' ads<br>Paused (no answer for 2 weeks): ' || v_paused
          || '<br>Phone-only sellers to check yourself: ' || v_phone_only || '</p>'
          || '<p><a href="https://market.airmileshk.com/admin.html#check" style="display:inline-block;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:11px 22px;border-radius:6px">Open Seller check in Admin &rarr;</a></p></div>'),
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
  end if;

  return jsonb_build_object('sellers_emailed', v_sellers, 'ads_emailed', v_ads, 'paused', v_paused, 'phone_only', v_phone_only, 'email_enabled', v_key is not null);
end $$;

-- ── Admin helpers ────────────────────────────────────────────────────
create or replace function public.admin_confirm_listing(p_listing uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.listings set confirmed_at = now(), check_reminders = 0,
    status = case when status = 'paused' and check_paused then 'active' else status end, check_paused = false
  where id = p_listing;
end $$;

create or replace function public.admin_run_listing_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return public.send_listing_checks();
end $$;

revoke execute on function public.listing_check_info(uuid) from public;
revoke execute on function public.listing_check_respond(uuid, text) from public;
revoke execute on function public.send_listing_checks() from public, anon, authenticated;
revoke execute on function public.admin_confirm_listing(uuid) from public, anon;
revoke execute on function public.admin_run_listing_checks() from public, anon;
grant  execute on function public.listing_check_info(uuid) to anon, authenticated;
grant  execute on function public.listing_check_respond(uuid, text) to anon, authenticated;
grant  execute on function public.admin_confirm_listing(uuid) to authenticated;
grant  execute on function public.admin_run_listing_checks() to authenticated;

-- ── Every Monday 02:00 UTC = 10:00 Hong Kong ─────────────────────────
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'weekly-listing-check';
select cron.schedule('weekly-listing-check', '0 2 * * 1', 'select public.send_listing_checks()');
