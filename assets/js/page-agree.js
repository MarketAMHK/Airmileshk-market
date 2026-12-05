// Public seller agreement: the seller signs online; stored with time, IP and terms version.
(async function () {
  var CFG = window.MARKET_CONFIG || {};
  await App.start({ page: 'sell' });
  var f = { name: U.$('#a-name'), cc: U.$('#a-cc'), num: U.$('#a-num'), email: U.$('#a-email'), prog: U.$('#a-prog'), acct: U.$('#a-acct'),
            qty: U.$('#a-qty'), price: U.$('#a-price'), sig: U.$('#a-sig'), ok: U.$('#a-ok'), hp: U.$('#a-website') };
  var CODES = [['+852', 'Hong Kong'], ['+853', 'Macau'], ['+86', 'China'], ['+886', 'Taiwan'], ['+65', 'Singapore'], ['+60', 'Malaysia'],
    ['+66', 'Thailand'], ['+63', 'Philippines'], ['+62', 'Indonesia'], ['+84', 'Vietnam'], ['+81', 'Japan'], ['+82', 'Korea'], ['+91', 'India'],
    ['+971', 'UAE'], ['+972', 'Israel'], ['+966', 'Saudi Arabia'], ['+974', 'Qatar'], ['+44', 'UK'], ['+1', 'USA / Canada'], ['+61', 'Australia'],
    ['+64', 'New Zealand'], ['+49', 'Germany'], ['+33', 'France'], ['+41', 'Switzerland'], ['+31', 'Netherlands'], ['', 'Other (type full number)']];
  f.cc.innerHTML = CODES.map(function (c) { return '<option value="' + c[0] + '">' + (c[0] ? c[0] + ' ' : '') + c[1] + '</option>'; }).join('');

  // Programme suggestions.
  var names = {}, P = CFG.PROGRAMMES || {};
  Object.keys(P).forEach(function (k) { (P[k] || []).forEach(function (n) { names[typeof n === 'string' ? n : n.name] = 1; }); });
  Object.keys(window.PROGRAMME_PAGES || {}).forEach(function (n) { names[n] = 1; });
  U.$('#prog-list').innerHTML = Object.keys(names).filter(Boolean).sort().map(function (n) { return '<option value="' + U.esc(n) + '">'; }).join('');

  // From the link Eran sends: ?ref=Q-XXXXXX&programme=...&qty=...&price=...
  var ref = (U.param('ref') || '').trim().toUpperCase();
  if (!/^Q-[0-9A-F]{6}$/.test(ref)) ref = '';
  if (U.param('programme')) f.prog.value = U.param('programme').slice(0, 80);
  if (U.param('qty')) f.qty.value = U.param('qty').slice(0, 20);
  if (U.param('price')) f.price.value = U.param('price').slice(0, 60);

  U.$('#a-pw-show').onclick = function () { var p = U.$('#a-pw'), show = p.type === 'password'; p.type = show ? 'text' : 'password'; this.textContent = show ? 'Hide' : 'Show'; };
  var err = U.$('#a-err');
  function say(t) { err.innerHTML = t ? '<div class="note red mt">' + U.esc(t) + '</div>' : ''; if (t) err.scrollIntoView({ block: 'center' }); }
  function norm(s) { return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase(); }

  U.$('#af').onsubmit = async function (e) {
    e.preventDefault(); say('');
    var phone = (f.cc.value ? f.cc.value + ' ' : '') + f.num.value.trim();
    if (norm(f.name.value).length < 2) return say('Enter your full name exactly as on your passport.');
    if (phone.replace(/\D/g, '').length < 7) return say('Enter your phone number with country code.');
    if (f.email.value.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) return say('That email address looks wrong.');
    if (f.prog.value.trim().length < 2) return say('Enter the programme.');
    if (f.acct.value.trim().length < 2) return say('Enter your account / membership number.');
    if (!U.$('#a-pw').value.trim()) return say('Enter your account password.');
    if (!U.parseNum(f.qty.value)) return say('Enter the quantity agreed.');
    if (!f.price.value.trim()) return say('Enter the price agreed.');
    if (norm(f.sig.value) !== norm(f.name.value)) return say('Your signature must be your full name, typed exactly as above.');
    var files = [U.$('#a-id1').files[0], U.$('#a-id2').files[0]].filter(Boolean);
    if (!U.$('#a-id1').files[0]) return say('Please add a photo of your passport or ID.');
    for (var i = 0; i < files.length; i++) {
      if (files[i].size > 10 * 1024 * 1024) return say('Your ID photo is over 10 MB. Please take a smaller photo.');
      if (!/^image\/|application\/pdf/.test(files[i].type || 'image/')) return say('Your ID must be a photo (JPG or PNG) or a PDF.');
    }
    if (!f.ok.checked) return say('Please tick the box to accept the selling terms.');
    var btn = U.$('#a-send'); U.btnBusy(btn, true, 'Uploading ID & signing…');
    try {
      var res = await API.signAgreement({ ref: ref, full_name: f.name.value, phone: phone, email: f.email.value, programme: f.prog.value,
        account_number: f.acct.value, login_username: U.$('#a-login').value, account_password: U.$('#a-pw').value, quantity: String(U.parseNum(f.qty.value)), price_agreed: f.price.value, signature: f.sig.value,
        accepted: true, website: f.hp.value }, files);
      var when = new Date(res.signed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      var wa = 'https://wa.me/' + String(CFG.WHATSAPP || '85294400450').replace(/\D/g, '') + '?text=' +
        encodeURIComponent('Hi AirMilesHK, I have signed the selling agreement for ' + f.prog.value.trim() + (ref ? ' (' + ref + ')' : '') + '.');
      U.$('#agree-wrap').innerHTML = '<div class="form-card done-card"><div class="big">Thank you, it\'s signed</div>' +
        '<p>Your agreement was recorded on ' + U.esc(when) + ' under ' + U.esc(res.terms_version) + '.' +
        (f.email.value.trim() ? ' A copy is on its way to ' + U.esc(f.email.value.trim()) + '.' : '') + '</p>' +
        '<p>Please go back to WhatsApp so we can continue with your sale.</p>' +
        '<a class="btn wa block mt" href="' + wa + '">Return to WhatsApp →</a></div>';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (x) { say(x.message); U.btnBusy(btn, false); }
  };
})();
