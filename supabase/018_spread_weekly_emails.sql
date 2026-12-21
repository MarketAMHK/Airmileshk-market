-- AirMilesHK Marketplace — spread the weekly emails over the week (run AFTER 017)
-- Resend free plan = 100 emails a day. Instead of everything on Monday:
--   Broker weekly list: half on Sunday, half on Monday (09:00 HK).
--   Seller "still available?" check: half on Wednesday, half on Thursday (10:00 HK).
-- Each person always stays in the same half, so they still get exactly one email a week.
-- Nobody is emailed twice in a week: sellers asked in the last 6 days and brokers sent the list
-- in the last 5 days are skipped, so this week's Monday sends are not repeated.
-- The admin buttons ("Send now") still send to everyone at once.

drop function if exists public.send_listing_checks();
drop function if exists public.send_broker_digest();

create or replace function public.send_listing_checks(p_group int default null)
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

  -- This run handles only half of the sellers (p_group 0 or 1); the other half goes out the next day.
  if p_group is not null then
    delete from _chk where (email <> '' and (hashtext(email) & 1) <> p_group) or (email = '' and p_group <> 0);
    -- Never ask the same ad twice in one week (e.g. sellers already emailed on Monday 21 Dec).
    delete from _chk k where exists (select 1 from public.listing_checks c where c.listing_id = k.id and c.last_sent_at > now() - interval '6 days');
  end if;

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
        'subject', 'Weekly ad check' || case when p_group is null then '' else ' (part ' || (p_group + 1) || ' of 2)' end || ': ' || v_ads || ' ads emailed, ' || v_phone_only || ' to check on WhatsApp',
        'html', '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;color:#0B1F45">'
          || '<p><strong>This week''s "still available?" check went out.</strong></p>'
          || '<p>Emailed: ' || v_sellers || ' sellers, ' || v_ads || ' ads<br>Paused (no answer for 2 weeks): ' || v_paused
          || '<br>Phone-only sellers to check yourself: ' || v_phone_only || '</p>'
          || '<p><a href="https://market.airmileshk.com/admin.html#check" style="display:inline-block;background:#C49A3C;color:#0B1F45;font-weight:bold;text-decoration:none;padding:11px 22px;border-radius:6px">Open Seller check in Admin &rarr;</a></p></div>'),
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
  end if;

  return jsonb_build_object('sellers_emailed', v_sellers, 'ads_emailed', v_ads, 'paused', v_paused, 'phone_only', v_phone_only, 'email_enabled', v_key is not null);
end $$;

create or replace function public.send_broker_digest(p_group int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.alert_subscriptions; l public.listings; v_isnew boolean; v_batch jsonb := '[]'::jsonb; v_rows text; v_new int; v_all int;
  v_emails int := 0; v_total_ads int;
begin
  select count(*) into v_total_ads from public.listings where status = 'active' and sale_state <> 'sold';
  for s in select * from public.alert_subscriptions where active and weekly and confirmed_at is not null
             and (p_group is null or (hashtext(id::text) & 1) = p_group)
             and (p_group is null or last_digest_at is null or last_digest_at < now() - interval '5 days') loop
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

revoke execute on function public.send_listing_checks(int) from public, anon, authenticated;
revoke execute on function public.send_broker_digest(int) from public, anon, authenticated;

-- New schedule (times are UTC; Hong Kong is UTC+8).
select cron.unschedule(jobid) from cron.job
 where jobname in ('weekly-listing-check', 'weekly-broker-digest', 'broker-list-sun', 'broker-list-mon', 'seller-check-wed', 'seller-check-thu');
select cron.schedule('broker-list-sun',  '0 1 * * 0', 'select public.send_broker_digest(0)');   -- Sunday 09:00 HK
select cron.schedule('broker-list-mon',  '0 1 * * 1', 'select public.send_broker_digest(1)');   -- Monday 09:00 HK
select cron.schedule('seller-check-wed', '0 2 * * 3', 'select public.send_listing_checks(0)');  -- Wednesday 10:00 HK
select cron.schedule('seller-check-thu', '0 2 * * 4', 'select public.send_listing_checks(1)');  -- Thursday 10:00 HK

select jobname, schedule, command from cron.job order by jobname;
