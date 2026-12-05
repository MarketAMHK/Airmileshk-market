-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — "Under offer" and "Sold" (run AFTER 010)
--  • Each live ad has a sale state: available / under_offer / sold.
--  • Seller (own ad) or admin (any ad) sets it with one button.
--  • Sold ads stay visible with a SOLD badge (shows buyers that things sell),
--    but take no new offers. Under-offer ads still accept backup offers.
--  • Weekly check: "Sold" now marks the ad Sold (instead of deleting it),
--    and sold ads are no longer emailed.
-- ════════════════════════════════════════════════════════════════════

alter table public.listings add column if not exists sale_state    text not null default 'available';
alter table public.listings add column if not exists sale_state_at timestamptz;
alter table public.listings drop constraint if exists listings_sale_state_check;
alter table public.listings add constraint listings_sale_state_check check (sale_state in ('available', 'under_offer', 'sold'));

-- No new offers on a sold ad.
create or replace function public.block_offers_on_sold()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.listings where id = new.listing_id and sale_state = 'sold') then
    raise exception 'This listing has been sold.';
  end if;
  return new;
end $$;
drop trigger if exists offers_block_sold on public.offers;
create trigger offers_block_sold before insert on public.offers for each row execute function public.block_offers_on_sold();

-- Seller (own ad) or admin sets the state.
create or replace function public.set_sale_state(p_listing uuid, p_state text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.listings;
begin
  if p_state not in ('available', 'under_offer', 'sold') then raise exception 'Unknown state.'; end if;
  select * into l from public.listings where id = p_listing;
  if not found then raise exception 'Listing not found.'; end if;
  if not (public.is_admin() or (l.seller_id = auth.uid() and public.is_active_member())) then raise exception 'Only the seller can change this.'; end if;
  if l.status = 'removed' then raise exception 'This listing has been removed.'; end if;
  update public.listings set sale_state = p_state, sale_state_at = now(),
    confirmed_at = case when p_state <> 'sold' then now() else confirmed_at end,
    check_reminders = 0, check_paused = false,
    status = case when status = 'paused' and p_state <> 'available' then 'active' else status end
  where id = l.id;
end $$;
revoke execute on function public.set_sale_state(uuid, text) from public, anon;
grant  execute on function public.set_sale_state(uuid, text) to authenticated;

-- Weekly check: 'Sold' marks the ad Sold; sold ads are not emailed.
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
  elsif p_answer = 'sold' then
    update public.listings set sale_state = 'sold', sale_state_at = now(), check_paused = false,
      status = case when status = 'paused' then 'active' else status end where id = l.id;
    for a in select id from public.profiles where is_admin loop
      perform public.add_notification(a.id, 'listing_closed',
        'Seller marked ' || l.programme || ' ' || to_char(l.balance, 'FM999,999,999') || ' ' || v_unit || ' as sold',
        'The ad now shows as Sold on the marketplace.', '/listing/' || l.id, null);
    end loop;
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
    where l.status = 'active' and l.sale_state <> 'sold'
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

revoke execute on function public.listing_check_respond(uuid, text) from public;
grant  execute on function public.listing_check_respond(uuid, text) to anon, authenticated;
revoke execute on function public.send_listing_checks() from public, anon, authenticated;
