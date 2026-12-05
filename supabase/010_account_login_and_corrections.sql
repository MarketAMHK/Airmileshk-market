-- ════════════════════════════════════════════════════════════════════
--  AirMilesHK Marketplace — account login on agreements + admin corrections (run AFTER 009)
--  • /agree also asks for the loyalty account login (username, optional) and password.
--  • The password is encrypted with a key kept in Supabase Vault (generated here,
--    never shown to anyone). Admin sees it only by pressing Reveal; every reveal is logged.
--    Never emailed, never in PDFs or CSVs. Deleted automatically 7 months after signing.
--  • Admin can correct details (phone, email, programme, account number, login, password,
--    quantity, price). Every change is logged with old/new value, who and when.
--    The signed name and signature can never be changed.
-- ════════════════════════════════════════════════════════════════════

alter table public.seller_agreements add column if not exists login_username      text not null default '';
alter table public.seller_agreements add column if not exists password_enc        bytea;
alter table public.seller_agreements add column if not exists has_password        boolean not null default false;
alter table public.seller_agreements add column if not exists password_deleted_at timestamptz;

-- Admin can read every column except the encrypted password.
revoke select on public.seller_agreements from authenticated;
grant select (id, quote_id, ref, full_name, phone, email, programme, account_number, quantity, price_agreed, signature, accepted,
              terms_version, ip, user_agent, id_photo_paths, created_at, login_username, has_password, password_deleted_at)
  on public.seller_agreements to authenticated;

-- Encryption key (random, created once inside the database).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'account_pw_key', 'Encrypts seller loyalty-account passwords')
where not exists (select 1 from vault.secrets where name = 'account_pw_key');

create table if not exists public.agreement_corrections (
  id           bigserial primary key,
  agreement_id uuid not null references public.seller_agreements(id) on delete cascade,
  field        text not null,
  old_value    text not null default '',
  new_value    text not null default '',
  reason       text not null default '',
  admin_id     uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
create table if not exists public.agreement_password_views (
  id           bigserial primary key,
  agreement_id uuid not null references public.seller_agreements(id) on delete cascade,
  admin_id     uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
alter table public.agreement_corrections enable row level security;
alter table public.agreement_password_views enable row level security;
drop policy if exists agreement_corrections_admin on public.agreement_corrections;
create policy agreement_corrections_admin on public.agreement_corrections for select to authenticated using (public.is_admin());
drop policy if exists agreement_password_views_admin on public.agreement_password_views;
create policy agreement_password_views_admin on public.agreement_password_views for select to authenticated using (public.is_admin());
revoke all on public.agreement_corrections, public.agreement_password_views from anon;
revoke insert, update, delete on public.agreement_corrections, public.agreement_password_views from authenticated;
grant select on public.agreement_corrections, public.agreement_password_views to authenticated;

-- ── Sign (public): now also takes login + password ─────────────────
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
  v_login text := left(trim(coalesce(p->>'login_username', '')), 200);
  v_pw    text := left(coalesce(p->>'account_password', ''), 200);
  v_pwkey text;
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
  if length(trim(v_pw)) < 1 then raise exception 'Enter your account password.'; end if;
  select decrypted_secret into v_pwkey from vault.decrypted_secrets where name = 'account_pw_key' limit 1;
  if v_pwkey is null then raise exception 'Signing is not available right now. Please message us on WhatsApp.'; end if;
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
    signature, accepted, terms_version, ip, user_agent, id_photo_paths, login_username, password_enc, has_password)
  values (v_quote, v_ref, v_name, v_phone, v_email, v_prog, v_acct, v_qty, v_price, v_sig, true, c_version, v_ip, v_ua, v_photos,
    v_login, extensions.pgp_sym_encrypt(v_pw, v_pwkey), true)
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

-- ── Admin: reveal / delete the password ──────────────────────────────
create or replace function public.admin_reveal_account_password(p_agreement uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_key text; v_enc bytea;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select password_enc into v_enc from public.seller_agreements where id = p_agreement;
  if v_enc is null then raise exception 'No password on file (it may have been deleted).'; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'account_pw_key' limit 1;
  insert into public.agreement_password_views (agreement_id, admin_id) values (p_agreement, auth.uid());
  return extensions.pgp_sym_decrypt(v_enc, v_key);
end $$;

create or replace function public.admin_delete_account_password(p_agreement uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.seller_agreements set password_enc = null, has_password = false, password_deleted_at = now() where id = p_agreement;
  insert into public.agreement_corrections (agreement_id, field, old_value, new_value, reason, admin_id)
  values (p_agreement, 'account_password', '(hidden)', '(deleted)', 'Password deleted', auth.uid());
end $$;

-- ── Admin: correct a detail (logged) ─────────────────────────────────
create or replace function public.admin_correct_agreement(p_agreement uuid, p_field text, p_value text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.seller_agreements; v text := trim(coalesce(p_value, '')); v_old text; v_new text; v_key text; v_qty bigint;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select * into a from public.seller_agreements where id = p_agreement;
  if not found then raise exception 'Agreement not found.'; end if;
  v_new := v;
  if p_field = 'phone' then
    if length(regexp_replace(v, '\D', '', 'g')) < 7 then raise exception 'Enter the phone number with country code.'; end if;
    v_old := a.phone; v_new := left(v, 40); update public.seller_agreements set phone = v_new where id = a.id;
  elsif p_field = 'email' then
    v := lower(v);
    if v <> '' and v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'That email address looks wrong.'; end if;
    v_old := a.email; v_new := left(v, 200); update public.seller_agreements set email = v_new where id = a.id;
  elsif p_field = 'programme' then
    if length(v) < 2 then raise exception 'Enter the programme.'; end if;
    v_old := a.programme; v_new := left(v, 80); update public.seller_agreements set programme = v_new where id = a.id;
  elsif p_field = 'account_number' then
    if length(v) < 2 then raise exception 'Enter the account number.'; end if;
    v_old := a.account_number; v_new := left(v, 60); update public.seller_agreements set account_number = v_new where id = a.id;
  elsif p_field = 'login_username' then
    v_old := a.login_username; v_new := left(v, 200); update public.seller_agreements set login_username = v_new where id = a.id;
  elsif p_field = 'quantity' then
    begin v_qty := nullif(regexp_replace(v, '[^0-9]', '', 'g'), '')::bigint; exception when others then v_qty := null; end;
    if v_qty is null or v_qty <= 0 or v_qty >= 1000000000 then raise exception 'Enter the quantity.'; end if;
    v_old := a.quantity::text; v_new := v_qty::text; update public.seller_agreements set quantity = v_qty where id = a.id;
  elsif p_field = 'price_agreed' then
    if length(v) < 1 then raise exception 'Enter the price.'; end if;
    v_old := a.price_agreed; v_new := left(v, 60); update public.seller_agreements set price_agreed = v_new where id = a.id;
  elsif p_field = 'account_password' then
    if length(coalesce(p_value, '')) < 1 then raise exception 'Enter the password.'; end if;
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'account_pw_key' limit 1;
    update public.seller_agreements set password_enc = extensions.pgp_sym_encrypt(left(p_value, 200), v_key), has_password = true, password_deleted_at = null where id = a.id;
    v_old := '(hidden)'; v_new := '(hidden)';
  else
    raise exception 'This detail cannot be changed. The signed name and signature are locked.';
  end if;
  if coalesce(v_old, '') = coalesce(v_new, '') and p_field <> 'account_password' then return; end if;
  insert into public.agreement_corrections (agreement_id, field, old_value, new_value, reason, admin_id)
  values (a.id, p_field, coalesce(v_old, ''), coalesce(v_new, ''), left(coalesce(p_reason, ''), 300), auth.uid());
end $$;

revoke execute on function public.admin_reveal_account_password(uuid) from public, anon;
revoke execute on function public.admin_delete_account_password(uuid) from public, anon;
revoke execute on function public.admin_correct_agreement(uuid, text, text, text) from public, anon;
grant  execute on function public.admin_reveal_account_password(uuid) to authenticated;
grant  execute on function public.admin_delete_account_password(uuid) to authenticated;
grant  execute on function public.admin_correct_agreement(uuid, text, text, text) to authenticated;
revoke execute on function public.sign_seller_agreement(jsonb) from public;
grant  execute on function public.sign_seller_agreement(jsonb) to anon, authenticated;

-- ── Daily: delete passwords 7 months after signing ───────────────────
select cron.unschedule(jobid) from cron.job where jobname = 'delete-old-account-passwords';
select cron.schedule('delete-old-account-passwords', '0 3 * * *',
  'update public.seller_agreements set password_enc = null, has_password = false, password_deleted_at = now() where password_enc is not null and created_at < now() - interval ''7 months''');
