(async function () {
  var ctx = await App.start({ page: 'browse' });
  var id = U.param('id') || (location.pathname.match(/\/listing\/([\w-]+)/) || [])[1], msg = U.$('#msg'), l;
  try { l = id ? await API.getListing(id) : null; } catch (e) { l = null; }
  if (!l) {
    U.$('#l-title').textContent = 'Listing not found';
    msg.innerHTML = '<div class="empty"><h3>This listing is no longer available</h3><p>It may have been sold, paused or removed.</p><a class="btn" href="index.html">Browse listings</a></div>';
    return;
  }
  var unit = l.programme_type === 'hotel' ? 'points' : 'miles';
  var mine = ctx.user && ctx.user.id === l.seller_id;
  document.title = l.programme + ' — ' + U.short(l.balance) + ' ' + unit + ' | AirMilesHK Marketplace';
  // SEO: description, canonical clean URL, keep inactive listings out of Google.
  var desc = U.num(l.balance) + ' ' + l.programme + ' ' + unit + (l.managed ? ' from a private seller, offered via the AirMilesHK Marketplace. ' : ' listed by a member on the AirMilesHK Marketplace. ') +
    (l.managed ? 'Price on request — make an offer. ' : l.price_mode !== 'fixed' ? 'Open to offers. ' : l.price_cpp ? 'Asking ' + U.cpp(l.price_cpp) + ' per ' + unit.replace(/s$/, '') + '. ' : 'Asking ' + U.usd(l.whole_price_usd) + ' for the whole account. ') +
    'Make an offer safely, with AirMilesHK holding payment until delivery.';
  function meta(attr, key, val) { var m = document.querySelector('meta[' + attr + '="' + key + '"]'); if (!m) { m = document.createElement('meta'); m.setAttribute(attr, key); document.head.appendChild(m); } m.setAttribute('content', val); }
  meta('name', 'description', desc); meta('property', 'og:title', document.title); meta('property', 'og:description', desc);
  var can = document.querySelector('link[rel=canonical]'); if (can) can.href = 'https://market.airmileshk.com' + U.listingUrl(l.id);
  if (l.status !== 'active') meta('name', 'robots', 'noindex');
  var purl = U.programmeUrl(l.programme);
  U.$('#l-type').innerHTML = purl ? '<a href="' + purl + '" style="color:inherit;text-decoration:none">' + U.esc(l.programme) + ' listings</a>' : U.esc(U.typeLabel[l.programme_type] || 'Listing');
  U.$('#l-title').innerHTML = U.esc(l.programme);
  U.$('#l-sub').textContent = (l.managed ? 'Private seller · via AirMilesHK' : 'Listed by ' + (l.seller ? l.seller.display_name : 'a member')) + ' · listed ' + U.ago(l.created_at) + (l.confirmed_at ? ' · ✓ confirmed available ' + U.ago(l.confirmed_at) : '') + (l.status !== 'active' ? ' · ' + (l.status === 'pending' ? 'AWAITING APPROVAL' : l.status.toUpperCase()) : '');
  U.$('#l-bal').innerHTML = U.num(l.balance) + '<small>' + unit + (l.managed ? ' available' : '') + '</small>';
  var p = U.priceLine(l); U.$('#l-price').textContent = p.v; U.$('#l-price-k').textContent = p.k;
  U.$('#l-chips').innerHTML = (l.sale_state && l.sale_state !== 'available' ? '<div class="chips" style="margin-bottom:8px">' + U.saleBadge(l) + '</div>' : '') + U.optionChips(l);
  if (l.sale_state === 'sold' || l.sale_state === 'under_offer') U.$('#l-sub').textContent += ' · ' + (l.sale_state === 'sold' ? 'SOLD' : 'UNDER OFFER');
  var kv = [
    ['Sells part of balance', l.sell_partial ? 'Yes' + (l.min_per_deal ? ' — min ' + U.num(l.min_per_deal) + ' per deal' : '') : 'No'],
    ['Sells whole account', l.sell_whole ? 'Yes' + (l.whole_price_usd ? ' — ' + U.usd(l.whole_price_usd) : '') : 'No'],
    [l.programme_type === 'hotel' ? 'Books stays for you' : 'Issues tickets for you', l.offers_booking ? 'Yes' : 'No'],
    ['Asking price', l.price_mode !== 'fixed' ? 'Open to offers' : l.price_cpp ? U.cpp(l.price_cpp) + ' per ' + unit.replace(/s$/, '') + ' (' + U.usd(l.price_cpp * 10) + ' / 1,000)' : U.usd(l.whole_price_usd) + ' for the whole account']
  ];
  if (l.managed) kv = [['Available', U.num(l.balance) + ' ' + unit], ['Price', 'Price on request / make an offer'], ['Seller', 'Private seller'], ['Handled by', 'AirMilesHK — payment held until delivery']];
  if (l.elite_status && !l.managed) kv.push(['Elite status', l.elite_status]);
  if (l.seller && !l.managed) kv.push(['Member since', U.date(l.seller.created_at)]);
  U.$('#l-kv').innerHTML = kv.map(function (r) { return '<dt>' + U.esc(r[0]) + '</dt><dd>' + U.esc(r[1]) + '</dd>'; }).join('');
  if (l.notes) U.$('#l-notes').textContent = l.notes; else U.$('#notes-card').style.display = 'none';
  U.$('#wrap').classList.remove('hide');

  /* ── admin only: who is really behind this ad, and approval ── */
  if (ctx.profile && ctx.profile.is_admin) {
    try {
      var who = await API.adminListingContact(l), q = who.quote, pr = who.profile || {};
      var c = q && (l.managed || !pr.email) ? { name: q.name, phone: q.phone, email: q.email, ref: 'Q-' + String(q.id).replace(/-/g, '').slice(0, 6).toUpperCase() }
                                             : { name: pr.full_name || pr.display_name, phone: pr.whatsapp, email: pr.email, ref: '' };
      var digits = String(c.phone || '').replace(/\D/g, '');
      var box = document.createElement('div'); box.className = 'card'; box.style.borderLeft = '4px solid var(--gold)';
      box.innerHTML = '<h3>Seller contact <span class="chip gold">Admin only</span></h3><dl class="kv">' +
        '<dt>Name</dt><dd>' + U.esc(c.name || '—') + '</dd>' +
        '<dt>Phone</dt><dd>' + (c.phone ? (digits.length >= 7 ? '<a class="lnk" target="_blank" rel="noopener" href="https://wa.me/' + digits + '">' + U.esc(c.phone) + '</a>' : U.esc(c.phone)) : '—') + '</dd>' +
        '<dt>Email</dt><dd>' + (c.email ? '<a class="lnk" href="mailto:' + U.esc(c.email) + '">' + U.esc(c.email) + '</a>' : '—') + '</dd>' +
        (c.ref ? '<dt>Quote</dt><dd>' + c.ref + '</dd>' : '') + '</dl>' +
        '<p class="f-hint" style="margin:8px 0 0">Buyers never see this box.</p>';
      U.$('#notes-card').parentNode.insertBefore(box, U.$('#owner-card'));

      /* Private-seller ad: AirMilesHK makes the seller an offer on WhatsApp (logged). */
      if (l.managed) {
        var so = document.createElement('div'); so.className = 'form-card mb'; so.id = 'seller-offer';
        so.innerHTML = '<h3>Offer to the seller <span class="chip gold">As AirMilesHK</span></h3>' +
          (digits.length < 7 ? '<p class="muted">No phone number on file for this seller, so an offer can\'t be sent. Add one in Admin → Quote requests.</p>' :
          '<div class="f-field"><label class="f-label" for="so-qty">How many ' + unit + '</label><input class="f-input" id="so-qty" inputmode="numeric" value="' + U.num(l.balance) + '"></div>' +
          '<div class="f-row"><div class="f-field"><label class="f-label" for="so-cpp">US¢ per ' + unit.replace(/s$/, '') + '</label><input class="f-input" id="so-cpp" inputmode="decimal" placeholder="e.g. 1.10"></div>' +
          '<div class="f-field"><label class="f-label" for="so-total">Total (US$)</label><input class="f-input" id="so-total" inputmode="decimal"></div></div>' +
          '<div class="f-field"><label class="f-label" for="so-msg">Extra line (optional)</label><input class="f-input" id="so-msg" maxlength="300" placeholder="e.g. Payment within 24 hours"></div>' +
          '<a class="btn wa block" id="so-send" target="_blank" rel="noopener" href="#">Send offer on WhatsApp →</a>' +
          '<p class="f-hint" style="margin-top:8px">Opens WhatsApp to ' + U.esc(c.name || 'the seller') + ' with the offer written. Each offer is saved below.</p>') +
          '<div id="so-hist"></div>';
        U.$('#offer-box').parentNode.insertBefore(so, U.$('#offer-box'));
        var soHist = async function () {
          try {
            var past = await API.adminSellerOffers(l.id);
            U.$('#so-hist').innerHTML = past.length ? '<div class="f-label mt" style="margin-top:14px">Offers sent</div>' + past.map(function (o) {
              return '<div style="font-size:.85rem;padding:6px 0;border-bottom:1px solid #eee">' + U.ago(o.created_at) + ' · ' + U.num(o.quantity) + ' ' + unit + ' · ' +
                (o.total_usd ? U.usd(o.total_usd) : '') + (o.price_cpp ? ' (' + U.cpp(o.price_cpp) + ')' : '') + (o.message ? '<div class="muted">' + U.esc(o.message) + '</div>' : '') + '</div>';
            }).join('') : '';
          } catch (e) {}
        };
        soHist();
        if (digits.length >= 7) {
          var sq = U.$('#so-qty'), sc = U.$('#so-cpp'), st = U.$('#so-total'), sm = U.$('#so-msg'), sb = U.$('#so-send'), last = 'cpp';
          var soCalc = function () {
            var n = U.parseNum(sq.value), cc = U.parseDec(sc.value), tt = U.parseDec(st.value);
            if (last === 'cpp' && n && cc) st.value = (Math.round(n * cc) / 100).toFixed(2);
            if (last === 'total' && n && tt) sc.value = (tt / n * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
            n = U.parseNum(sq.value); cc = U.parseDec(sc.value); tt = U.parseDec(st.value);
            var first = String(c.name || '').trim().split(/\s+/)[0] || 'there';
            var text = 'Hi ' + first + ', this is AirMilesHK about your ' + U.num(l.balance) + ' ' + l.programme + ' ' + unit + (c.ref ? ' (ref ' + c.ref + ')' : '') + '. ' +
              'We can offer ' + (tt ? U.usd(tt) : '…') + ' for ' + (n ? U.num(n) : '…') + ' ' + unit + (cc ? ' (' + U.cpp(cc) + ' per ' + unit.replace(/s$/, '') + ')' : '') + '. ' +
              (sm.value.trim() ? sm.value.trim() + ' ' : '') + 'Reply here to accept or send us your counter-offer.';
            sb.href = 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
            sb.classList.toggle('disabled', !(n && (tt || cc)));
          };
          sq.oninput = soCalc; sm.oninput = soCalc;
          sc.oninput = function () { last = 'cpp'; soCalc(); };
          st.oninput = function () { last = 'total'; soCalc(); };
          soCalc();
          sb.addEventListener('click', function (ev) {
            var n = U.parseNum(sq.value), cc = U.parseDec(sc.value), tt = U.parseDec(st.value);
            if (!(n && (tt || cc))) { ev.preventDefault(); U.toast('Enter the quantity and your price first.', true); return; }
            API.adminLogSellerOffer({ listing_id: l.id, quantity: n, total_usd: tt, price_cpp: cc, message: sm.value.trim() })
              .then(function () { U.toast('Offer saved'); soHist(); }).catch(function (e) { U.toast(e.message, true); });
          });
        }
      }
    } catch (e) { /* contact box is a convenience; never block the page */ }
    if (l.status === 'pending') {
      msg.innerHTML = '<div class="note mb"><strong>Awaiting your approval.</strong> Buyers can\'t see this ad yet. ' +
        '<span class="actions" style="display:inline-flex;margin-left:8px"><button class="btn sm" id="ap-yes">Approve</button><button class="btn danger sm" id="ap-no">Reject</button></span></div>';
      U.$('#ap-yes').onclick = async function () { try { await API.adminSetListingStatus(l.id, 'active'); location.reload(); } catch (e) { U.toast(e.message, true); } };
      U.$('#ap-no').onclick = async function () { if (!confirm('Reject this ad? It will never be shown to buyers.')) return; try { await API.adminSetListingStatus(l.id, 'removed'); location.href = '/admin.html'; } catch (e) { U.toast(e.message, true); } };
    }
  }
  if (U.param('saved')) msg.innerHTML = '<div class="note green mb">Your listing is saved' + (l.status === 'active' ? ' and live.' : '.') + '</div>';

  /* ── owner view ── */
  if (mine) {
    U.$('#offer-box').style.display = 'none';
    U.$('#owner-card').style.display = '';
    var acts = '<a class="btn dk sm" href="sell.html?id=' + encodeURIComponent(l.id) + '">Edit</a>' +
      (l.status === 'active' ? '<button class="btn ol sm" data-st="paused">Pause</button>' : '<button class="btn sm" data-st="active">' + (l.status === 'pending' ? 'Approve' : 'Make active') + '</button>') +
      '<button class="btn danger sm" data-st="removed">Remove</button>';
    var ss = l.sale_state || 'available';
    acts += '<div style="flex-basis:100%;height:0"></div>' +
      (ss !== 'under_offer' ? '<button class="btn ol sm" data-sale="under_offer">Mark under offer</button>' : '') +
      (ss !== 'sold' ? '<button class="btn ol sm" data-sale="sold">Mark sold</button>' : '') +
      (ss !== 'available' ? '<button class="btn ol sm" data-sale="available">Mark available again</button>' : '');
    U.$('#owner-actions').innerHTML = acts;
    U.$$('#owner-actions [data-sale]').forEach(function (b) {
      b.onclick = async function () {
        var v = b.dataset.sale;
        if (v === 'sold' && !confirm('Mark this listing as sold? It stays visible with a SOLD badge and takes no new offers.')) return;
        try { await API.setSaleState(l.id, v); location.reload(); } catch (e) { U.toast(e.message, true); }
      };
    });
    U.$$('#owner-actions [data-st]').forEach(function (b) {
      b.onclick = async function () {
        var st = b.dataset.st;
        if (st === 'removed' && !confirm('Remove this listing? Buyers will no longer see it.')) return;
        try { await API.setListingStatus(l.id, st); location.href = st === 'removed' ? '/account.html' : U.listingUrl(l.id); }
        catch (e) { U.toast(e.message, true); }
      };
    });
    return;
  }

  /* ── buyer view ── */
  if (!ctx.user) {
    var nxt = encodeURIComponent('listing/' + l.id);
    U.$('#ob-join').href = 'login.html?mode=signup&next=' + nxt; U.$('#ob-signin').href = 'login.html?next=' + nxt;
    U.$('#ob-guest').classList.remove('hide');
    return;
  }
  if (l.status !== 'active') { U.$('#offer-box').innerHTML = '<p class="muted">This listing is not taking offers right now.</p>'; return; }
  if (l.sale_state === 'sold') {
    var pu = U.programmeUrl(l.programme);
    U.$('#offer-box').innerHTML = '<h3>This one is sold</h3><p style="font-size:.9rem">The seller has sold these ' + unit + '.</p>' +
      '<a class="btn block" href="' + (pu || '/') + '">See other ' + U.esc(l.programme) + ' listings →</a>';
    return;
  }
  if (l.sale_state === 'under_offer') U.$('#ob-title').insertAdjacentHTML('afterend', '<div class="note gold mb" style="font-size:.85rem">This listing is <strong>under offer</strong>. You can still send a backup offer.</div>');

  var kinds = [];
  if (l.sell_partial) kinds.push(['purchase', 'Buy ' + unit]);
  if (l.sell_whole) kinds.push(['whole_account', 'Whole account']);
  if (l.offers_booking) kinds.push(['booking', l.programme_type === 'hotel' ? 'Book a stay' : l.programme_type === 'airline' ? 'Book a ticket' : 'Book for me']);
  U.$('#kinds').innerHTML = '<div class="seg">' + kinds.map(function (k, i) {
    return '<label><input type="radio" name="kind" value="' + k[0] + '"' + (i === 0 ? ' checked' : '') + '><span>' + k[1] + '</span></label>';
  }).join('') + '</div>';
  if (kinds.length === 1) U.$('#kind-field').classList.add('hide');
  U.$('#bdet').placeholder = l.programme_type === 'hotel'
    ? 'Hotel or city, check-in and check-out dates, rooms and guests…'
    : 'Route, dates (and flexibility), cabin, number of passengers…';
  U.$('#qty-hint').textContent = 'Available: ' + U.num(l.balance) + (l.min_per_deal ? ' · minimum ' + U.num(l.min_per_deal) : '');
  U.$('#of').classList.remove('hide');

  var qty = U.$('#qty'), ocpp = U.$('#ocpp'), ototal = U.$('#ototal'), lastEdited = 'cpp';
  if (l.price_cpp) ocpp.value = l.price_cpp;
  function kind() { return U.$('input[name=kind]:checked').value; }
  function q() { return kind() === 'whole_account' ? l.balance : U.parseNum(qty.value); }
  function recalc() {
    var n = q(), c = U.parseDec(ocpp.value), t = U.parseDec(ototal.value);
    if (lastEdited === 'cpp' && n && c) ototal.value = (Math.round(n * c) / 100).toFixed(2);
    if (lastEdited === 'total' && n && t) ocpp.value = (t / n * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }
  function syncKind() {
    var k = kind();
    U.$$('[data-k]').forEach(function (el) { el.classList.toggle('hide', el.dataset.k.split(' ').indexOf(k) < 0); });
    U.$('#ob-title').textContent = k === 'booking' ? (l.programme_type === 'hotel' ? 'Request a stay' : 'Request a ticket') : 'Make an offer';
    U.$('#of-send').textContent = k === 'booking' ? 'Send request →' : 'Send offer →';
    if (k === 'whole_account' && l.whole_price_usd && !ototal.value) { ototal.value = l.whole_price_usd; lastEdited = 'total'; }
    recalc();
  }
  U.$$('input[name=kind]').forEach(function (r) { r.onchange = syncKind; });
  qty.oninput = recalc;
  ocpp.oninput = function () { lastEdited = 'cpp'; recalc(); };
  ototal.oninput = function () { lastEdited = 'total'; recalc(); };
  syncKind();
  // Direct ads: the bid goes to the seller; AirMilesHK steps in once they agree.
  var house = U.houseFirst(l, l.seller && l.seller.display_name === 'AirMilesHK');
  var feeBox = U.$('#of-fee');
  function showFee() {
    if (house || !feeBox) return;
    var t = kind() === 'booking' ? U.parseDec(U.$('#btotal').value) : U.parseDec(ototal.value);
    feeBox.innerHTML = '<div class="note mb" style="font-size:.84rem;line-height:1.55"><strong>Free to bid.</strong> You and the seller agree the price on the deal page. ' +
      'Then you pay AirMilesHK a small fee (3%, minimum US$25) to unlock the seller\'s WhatsApp and email, and finish the deal directly with them.' +
      (t ? '<br>At ' + U.usd(t) + ' the unlock fee would be <strong>' + U.usd(U.fee(t)) + '</strong>.' : '') + '</div>';
  }
  if (!house) {
    U.$('#omsg-l').textContent = 'Message to the seller (optional, no phone numbers or emails)';
    U.$('#ob-title').insertAdjacentHTML('afterend', '<div class="muted mb" style="font-size:.84rem">Your offer goes straight to the seller. You see each other\'s nickname only, until you unlock contact details.</div>');
    [ototal, ocpp, qty, U.$('#btotal')].forEach(function (el) { if (el) el.addEventListener('input', function () { setTimeout(showFee, 0); }); });
    U.$$('input[name=kind]').forEach(function (r) { r.addEventListener('change', showFee); });
    showFee();
  }
  var waBox = U.$('#of-wa'); if (waBox) waBox.innerHTML = U.waFieldHtml('of-wanum', ctx.profile && ctx.profile.whatsapp);

  U.$('#of').onsubmit = async function (e) {
    e.preventDefault();
    var k = kind(), err = U.$('#of-msg'), p = { listing_id: l.id, kind: k, message: U.$('#omsg').value.trim() };
    if (k === 'booking') {
      p.booking_details = U.$('#bdet').value.trim(); p.quantity = U.parseNum(U.$('#bmiles').value); p.total_usd = U.parseDec(U.$('#btotal').value); p.price_cpp = null;
      if (!p.booking_details) { err.innerHTML = '<div class="note red mb">Describe what you need booked.</div>'; return; }
      if (!p.total_usd) { err.innerHTML = '<div class="note red mb">Enter your budget in US$.</div>'; return; }
    } else {
      p.quantity = q(); p.price_cpp = U.parseDec(ocpp.value); p.total_usd = U.parseDec(ototal.value);
      if (!p.quantity) { err.innerHTML = '<div class="note red mb">Enter how many ' + unit + ' you want.</div>'; return; }
      if (!p.total_usd && !p.price_cpp) { err.innerHTML = '<div class="note red mb">Enter your price.</div>'; return; }
    }
    if (!house && U.hasContact(p.message)) { err.innerHTML = '<div class="note red mb">' + U.CONTACT_MSG + '</div>'; return; }
    var wa = U.$('#of-wanum') ? U.$('#of-wanum').value.trim() : '';
    if (!U.waOk(wa)) { err.innerHTML = '<div class="note red mb">' + U.WA_BAD + '</div>'; U.$('#of-wanum').focus(); return; }
    var btn = U.$('#of-send'); U.btnBusy(btn, true, 'Sending…');
    try { if (!ctx.profile || ctx.profile.whatsapp !== wa) { await API.updateProfile({ whatsapp: wa }); if (ctx.profile) ctx.profile.whatsapp = wa; }
      var oid = await API.createOffer(p); location.href = 'deal.html?id=' + encodeURIComponent(oid) + '&sent=1'; }
    catch (ex) { err.innerHTML = '<div class="note red mb">' + U.esc(ex.message) + '</div>'; U.btnBusy(btn, false); }
  };
})();
