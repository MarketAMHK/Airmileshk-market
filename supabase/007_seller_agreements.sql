-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — seller agreements (run AFTER 006)
--  • Public page /agree (no login): the seller types their details and signature.
--  • Each signature is stored with date/time, IP address and terms version,
--    can never be edited, and is readable by admin only.
--  • ?ref=Q-XXXXXX in the link attaches it to that quote request.
--  • A copy is emailed to the seller (if email given) and to the admin.
--  • ID photo(s) go to the private storage bucket "seller-ids": anyone can
--    upload (insert only), only admin can view. Linked by the sign function.
-- ════════════════════════════════════════════════════════════════════

alter table public.quote_requests add column if not exists agreement_sent_at timestamptz;

create table if not exists public.seller_agreements (
  id             uuid primary key default gen_random_uuid(),
  quote_id       uuid references public.quote_requests(id) on delete set null,
  ref            text not null default '' check (length(ref) <= 20),
  full_name      text not null check (length(full_name) between 2 and 120),
  phone          text not null check (length(phone) between 7 and 40),
  email          text not null default '' check (length(email) <= 200),
  programme      text not null check (length(programme) between 2 and 80),
  account_number text not null check (length(account_number) between 2 and 60),
  quantity       bigint not null check (quantity > 0 and quantity < 1000000000),
  price_agreed   text not null check (length(price_agreed) between 1 and 60),
  signature      text not null check (length(signature) between 2 and 120),
  accepted       boolean not null check (accepted),
  terms_version  text not null,
  ip             text not null default '',
  user_agent     text not null default '',
  id_photo_paths text[] not null default '{}',
  created_at     timestamptz not null default now()
);
alter table public.seller_agreements add column if not exists id_photo_paths text[] not null default '{}';

-- ── Private bucket for ID photos ─────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seller-ids', 'seller-ids', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists seller_ids_upload on storage.objects;
create policy seller_ids_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'seller-ids' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[12]\.(jpg|jpeg|png|webp|heic|heif|pdf)$');
drop policy if exists seller_ids_admin_read on storage.objects;
create policy seller_ids_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'seller-ids' and public.is_admin());
create index if not exists seller_agreements_quote_idx on public.seller_agreements (quote_id);
create index if not exists seller_agreements_created_idx on public.seller_agreements (created_at desc);

alter table public.seller_agreements enable row level security;
drop policy if exists agreements_admin_read on public.seller_agreements;
create policy agreements_admin_read on public.seller_agreements for select to authenticated using (public.is_admin());
-- No insert/update/delete policies: rows are only created by sign_seller_agreement() and never changed.
revoke all on public.seller_agreements from anon;
revoke insert, update, delete on public.seller_agreements from authenticated;
grant select on public.seller_agreements to authenticated;

-- ── Sign (public) ────────────────────────────────────────────────────
create or replace function public.sign_seller_agreement(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_version constant text := 'Version 1.0, 1 August 2026';
  v_name  text := left(regexp_replace(trim(coalesce(p->>'full_name', '')), '\s+', ' ', 'g'), 120);
  v_sig   text := left(regexp_replace(trim(coalesce(p->>'signature', '')), '\s+', ' ', 'g'), 120);
  v_phone text := left(trim(coalesce(p->>'phone', '')), 40);
  v_digits text := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g');
  v_email text := lower(left(trim(coalesce(p->>'email', '')), 200));
  v_prog  text := left(trim(coalesce(p->>'programme', '')), 80);
  v_acct  text := left(trim(coalesce(p->>'account_number', '')), 60);
  v_price text := left(trim(coalesce(p->>'price_agreed', '')), 60);
  v_ref   text := upper(left(trim(coalesce(p->>'ref', '')), 20));
  v_qty   bigint;
  v_photos text[] := '{}'; v_path text;
  v_hdr   json; v_ip text := ''; v_ua text := '';
  v_quote uuid; v_id uuid; v_at timestamptz;
  v_key text; v_admin text; v_html text; v_rows text;
begin
  if coalesce(p->>'website', '') <> '' then raise exception 'Something went wrong. Please try again.'; end if;
  begin v_qty := nullif(regexp_replace(coalesce(p->>'quantity', ''), '[^0-9]', '', 'g'), '')::bigint;
  exception when others then raise exception 'Please check the quantity.'; end;

  if length(v_name) < 2 then raise exception 'Enter your full name exactly as on your passport.'; end if;
  if length(v_digits) < 7 then raise exception 'Enter your phone number with country code.'; end if;
  if v_email <> '' and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'That email address looks wrong.'; end if;
  if length(v_prog) < 2 then raise exception 'Enter the programme.'; end if;
  if length(v_acct) < 2 then raise exception 'Enter your account / membership number.'; end if;
  if v_qty is null or v_qty <= 0 or v_qty >= 1000000000 then raise exception 'Enter the quantity agreed.'; end if;
  if length(v_price) < 1 then raise exception 'Enter the price agreed.'; end if;
  if lower(v_sig) <> lower(v_name) then raise exception 'Your signature must be your full name, typed exactly as above.'; end if;
  if coalesce((p->>'accepted')::boolean, false) is not true then raise exception 'Please tick the box to accept the selling terms.'; end if;

  -- ID photo(s): must have just been uploaded to the private bucket, and not used before.
  if jsonb_typeof(p->'id_photo_paths') = 'array' then
    select coalesce(array_agg(x), '{}') into v_photos from (select jsonb_array_elements_text(p->'id_photo_paths') x limit 2) s;
  end if;
  if coalesce(array_length(v_photos, 1), 0) = 0 then raise exception 'Please add a photo of your passport or ID.'; end if;
  foreach v_path in array v_photos loop
    if not exists (select 1 from storage.objects where bucket_id = 'seller-ids' and name = v_path and created_at > now() - interval '3 hours') then
      raise exception 'Your ID photo did not upload. Please add it again.';
    end if;
    if exists (select 1 from public.seller_agreements where v_path = any(id_photo_paths)) then
      raise exception 'Please add your ID photo again.';
    end if;
  end loop;

  -- Abuse limits.
  if (select count(*) from public.seller_agreements where regexp_replace(phone, '\D', '', 'g') = v_digits and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have already signed several times. Please message us on WhatsApp.';
  end if;
  if (select count(*) from public.seller_agreements where created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Too many requests right now. Please try again in a minute.';
  end if;

  -- Who signed: IP and browser, from the request headers.
  begin
    v_hdr := current_setting('request.headers', true)::json;
    v_ip := coalesce(nullif(v_hdr->>'cf-connecting-ip', ''), nullif(trim(split_part(coalesce(v_hdr->>'x-forwarded-for', ''), ',', 1)), ''), nullif(v_hdr->>'x-real-ip', ''), '');
    v_ua := left(coalesce(v_hdr->>'user-agent', ''), 300);
  exception when others then v_ip := ''; v_ua := '';
  end;

  -- Attach to the quote request from the link (?ref=Q-XXXXXX).
  if v_ref ~ '^Q-[0-9A-F]{6}$' then
    select id into v_quote from public.quote_requests
      where upper(left(replace(id::text, '-', ''), 6)) = substr(v_ref, 3) order by created_at desc limit 1;
  else v_ref := '';
  end if;

  insert into public.seller_agreements (quote_id, ref, full_name, phone, email, programme, account_number, quantity, price_agreed,
    signature, accepted, terms_version, ip, user_agent, id_photo_paths)
  values (v_quote, v_ref, v_name, v_phone, v_email, v_prog, v_acct, v_qty, v_price, v_sig, true, c_version, v_ip, v_ua, v_photos)
  returning id, created_at into v_id, v_at;

  -- Email a copy to the seller and to the admin (never blocks the signature).
  begin
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
    select email into v_admin from public.profiles where is_admin and coalesce(email, '') <> '' order by created_at limit 1;
    if v_key is not null then
      v_rows :=
           '<tr><td style="padding:6px 0;color:#8A9BB5">Full name</td><td style="padding:6px 0;text-align:right">' || public.html_escape(v_name) || '</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Programme</td><td style="padding:6px 0;text-align:right">' || public.html_escape(v_prog) || '</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Account number</td><td style="padding:6px 0;text-align:right">' || public.html_escape(v_acct) || '</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Quantity agreed</td><td style="padding:6px 0;text-align:right">' || to_char(v_qty, 'FM999,999,999,999') || '</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Price agreed</td><td style="padding:6px 0;text-align:right">' || public.html_escape(v_price) || '</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Signed</td><td style="padding:6px 0;text-align:right">' || to_char(v_at at time zone 'Asia/Hong_Kong', 'DD Mon YYYY, HH24:MI') || ' (Hong Kong time)</td></tr>'
        || '<tr><td style="padding:6px 0;color:#8A9BB5">Terms</td><td style="padding:6px 0;text-align:right">' || c_version || '</td></tr>'
        || case when v_ref <> '' then '<tr><td style="padding:6px 0;color:#8A9BB5">Reference</td><td style="padding:6px 0;text-align:right">' || v_ref || '</td></tr>' else '' end;
      v_html :=
        '<div style="background:#F7F8FC;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">'
        || '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #E4E9F0;border-radius:12px;overflow:hidden">'
        || '<div style="background:#0B1F45;padding:22px 28px"><img src="https://market.airmileshk.com/assets/logo-white.png" alt="AirMilesHK" width="120" style="display:block"></div>'
        || '<div style="padding:28px">'
        || '<h1 style="margin:0 0 10px;font-family:Georgia,serif;font-size:22px;color:#0B1F45">Selling agreement signed</h1>'
        || '<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4A5E78">This is your copy of the AirMilesHK selling agreement you signed online. Keep it for your records.</p>'
        || '<table style="width:100%;border-collapse:collapse;font-size:14px;color:#0B1F45">' || v_rows || '</table>'
        || '<p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#4A5E78">Signed by typing the name <strong>' || public.html_escape(v_sig) || '</strong> and accepting the '
        || '<a href="https://airmileshk.com/selling-to-us" style="color:#0B1F45">AirMilesHK selling terms</a> (' || c_version || ').</p>'
        || '<p style="margin:22px 0 0;font-size:12px;color:#8A9BB5">Questions? WhatsApp <a href="https://wa.me/85294400450" style="color:#0B1F45">+852 9440 0450</a>.</p>'
        || '</div></div></div>';
      if v_email <> '' then
        perform net.http_post(url := 'https://api.resend.com/emails',
          body := jsonb_build_object('from', 'AirMilesHK <noreply@market.airmileshk.com>', 'to', jsonb_build_array(v_email),
                                     'subject', 'Your AirMilesHK selling agreement (' || v_prog || ')', 'html', v_html),
          headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
      end if;
      if coalesce(v_admin, '') <> '' then
        perform net.http_post(url := 'https://api.resend.com/emails',
          body := jsonb_build_object('from', 'AirMilesHK Marketplace <noreply@market.airmileshk.com>', 'to', jsonb_build_array(v_admin),
                                     'subject', 'Agreement signed: ' || v_name || ' · ' || v_prog || case when v_ref <> '' then ' · ' || v_ref else '' end,
                                     'html', replace(v_html, 'This is your copy of the AirMilesHK selling agreement you signed online. Keep it for your records.',
                                       'A seller has signed the selling agreement. Phone: ' || public.html_escape(v_phone) || case when v_email <> '' then ' · Email: ' || public.html_escape(v_email) else '' end
                                       || ' · IP: ' || public.html_escape(v_ip) || '. ID photo and full record in Admin → Agreements.')),
          headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
      end if;
    end if;
  exception when others then null;
  end;

  return jsonb_build_object('id', v_id, 'signed_at', v_at, 'ref', v_ref, 'attached', v_quote is not null, 'terms_version', c_version);
end $$;

-- ── Admin: mark "agreement sent on WhatsApp" for a quote request ─────
create or replace function public.admin_mark_agreement_sent(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.quote_requests set agreement_sent_at = coalesce(agreement_sent_at, now()) where id = p_quote;
end $$;

revoke execute on function public.sign_seller_agreement(jsonb) from public;
grant  execute on function public.sign_seller_agreement(jsonb) to anon, authenticated;
revoke execute on function public.admin_mark_agreement_sent(uuid) from public, anon;
grant  execute on function public.admin_mark_agreement_sent(uuid) to authenticated;
