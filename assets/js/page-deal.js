(async function () {
  var ctx = await App.start({ page: 'account', auth: 'required' });
  var CFG = window.MARKET_CONFIG || {};
  var id = U.param('id'), me = ctx.user.id, isAdmin = ctx.profile && ctx.profile.is_admin;
  var msg = U.$('#msg'), o;

  async function load() {
    try { o = await API.getOffer(id); } catch (e) { o = null; }
    if (!o) {
      U.$('#d-title').textContent = 'Deal not found';
      msg.innerHTML = '<div class="empty"><h3>We could not find that deal</h3><p>It may belong to another account.</p><a class="btn" href="account.html">My deals</a></div>';
      U.$('#wrap').classList.add('hide'); return;
    }
    render();
  }

  function render() {
    var l = o.listing || {}, unit = l.programme_type === 'hotel' ? 'points' : 'miles';
    // AirMilesHK-first offers: any admin answers for AirMilesHK. Direct offers (supabase/019): the ad's seller answers.
    var house = !!(o.seller && o.seller.display_name === 'AirMilesHK');
    var role = me === o.buyer_id ? 'buyer' : (me === o.seller_id || (isAdmin && house)) ? 'seller' : 'admin';
    var side = role === 'seller' ? o.seller_id : me;
    var other = role === 'seller' ? o.buyer : o.seller;
    var sellerNick = o.seller ? o.seller.display_name : 'the seller';
    var nm = function (uid) { return uid === me || (role === 'seller' && uid === o.seller_id) ? (house ? 'You (AirMilesHK)' : 'You') : (o.names[uid] ? o.names[uid].display_name : 'AirMilesHK'); };
    if (role === 'buyer' && house) nm = function (uid) { return uid === me ? 'You' : 'AirMilesHK'; };
    var ref = 'OF-' + o.id.replace(/-/g, '').slice(0, 4).toUpperCase();
    var fee = Number(o.unlock_fee_usd) || U.fee(o.total_usd), unlocked = o.unlock_status === 'paid' || o.unlock_status === 'waived';
    dealHouse = house; dealRole = role; dealNm = nm;

    U.$('#d-ey').textContent = (U.kindLabel[o.kind] || 'Deal') + ' · ' + ref;
    U.$('#d-title').innerHTML = U.esc(l.programme || 'Deal');
    U.$('#d-sub').textContent = role === 'admin' ? (o.buyer ? o.buyer.display_name : '?') + ' → ' + sellerNick + (house ? '' : ' (direct deal)')
      : (role === 'seller' ? 'Offer from ' + (other ? other.display_name : 'a member') : house ? 'Your offer to AirMilesHK' : 'Your offer to ' + sellerNick) + ' · started ' + U.date(o.created_at);
    U.$('#d-status').innerHTML = U.statusChip(o.status);

    var terms = [];
    if (o.kind !== 'booking' || o.quantity) terms.push([o.kind === 'booking' ? 'Est. ' + unit + ' needed' : 'Quantity', U.num(o.quantity) + ' ' + unit]);
    if (o.price_cpp) terms.push(['Price per ' + unit.replace(/s$/, ''), U.cpp(o.price_cpp)]);
    terms.push([o.kind === 'booking' ? 'Budget' : 'Total', U.usd(o.total_usd)]);
    if (!house) {
      terms.push(['Unlock fee (buyer pays)', U.usd(fee) + ' · 3%, min US$25']);
      terms.push(['Contact details', unlocked ? 'Unlocked' : o.unlock_status === 'pending' ? 'Waiting for the unlock payment' : 'Locked until the price is agreed and the buyer unlocks']);
    }
    terms.push(['Listing', '<a class="lnk" href="' + U.listingUrl(o.listing_id) + '">' + U.esc(l.programme || 'View') + ' — ' + U.num(l.balance) + '</a>']);
    U.$('#d-terms').innerHTML = terms.map(function (r) { return '<dt>' + U.esc(r[0]) + '</dt><dd>' + (r[0] === 'Listing' ? r[1] : U.esc(r[1])) + '</dd>'; }).join('');
    U.$('#d-booking').classList.toggle('hide', !o.booking_details);
    U.$('#d-booking-text').textContent = o.booking_details || '';

    var verbs = { offer: 'made an offer', counter: 'countered', accept: 'accepted', decline: 'declined', withdraw: 'withdrew the offer', complete: 'marked the deal completed', cancel: 'cancelled the deal', reopen: 'set the deal back to agreed' };
    U.$('#d-timeline').innerHTML = o.events.slice().reverse().map(function (e) {
      var terms = e.total_usd ? ' — ' + (e.quantity ? U.num(e.quantity) + ' at ' : '') + (e.price_cpp ? U.cpp(e.price_cpp) + ' / ' : '') + U.usd(e.total_usd) : '';
      return '<li><span class="who">' + U.esc(nm(e.actor_id)) + '</span><span class="when">' + U.ago(e.created_at) + '</span>' +
        '<div class="what">' + U.esc(verbs[e.action] || e.action) + U.esc(terms) + '</div>' +
        (e.message ? '<div class="msg">' + U.esc(e.message) + '</div>' : '') + '</li>';
    }).join('');

    /* action box */
    var box = U.$('#act-box'), myTurn = o.status === 'open' && o.awaiting === side;
    var waText = encodeURIComponent('Hello AirMilesHK, about Marketplace deal ' + ref + ' (' + (l.programme || '') + ').');
    var waBtn = '<a class="btn dk block mt" target="_blank" rel="noopener" href="https://wa.me/' + (CFG.WHATSAPP || '85294400450') + '?text=' + waText + '">WhatsApp AirMilesHK about ' + ref + '</a>';
    if (role === 'admin') { box.innerHTML = '<h3>Viewing as admin</h3><p style="font-size:.88rem;margin:0">Status: ' + U.esc(o.status) + (o.awaiting ? ' — waiting for ' + U.esc(nm(o.awaiting)) : '') + '</p>'; }
    else if (!house && unlocked && (o.status === 'accepted' || o.status === 'completed')) {
      box.innerHTML = '<h3>Contact details unlocked</h3><div id="d-contacts"><p class="muted">Loading…</p></div>' +
        '<div class="note gold mt" style="font-size:.84rem"><strong>Finish the deal directly.</strong> AirMilesHK is not part of the payment. Sellers: never transfer before you are paid. Buyers: pay only for what you can check. Ref ' + ref + '.</div>';
      API.dealContacts(o.id).then(function (c) {
        var p = c && (c.seller || c.buyer), n = p && String(p.whatsapp || '').replace(/\D/g, '');
        U.$('#d-contacts').innerHTML = !p ? '<p class="muted">Not available.</p>' :
          '<div class="pbox"><span class="k">' + (c.seller ? 'Seller' : 'Buyer') + '</span><strong>' + U.esc(p.name || '—') + '</strong>' +
          (n && n.length >= 7 ? '<a class="btn wa block mt" target="_blank" rel="noopener" href="https://wa.me/' + n + '?text=' + encodeURIComponent('Hi, this is about our AirMilesHK Marketplace deal ' + ref + ' (' + (l.programme || '') + ').') + '">WhatsApp ' + U.esc(p.whatsapp) + '</a>' : '') +
          (p.email ? '<p class="mt" style="margin-bottom:0"><a class="lnk" href="mailto:' + U.esc(p.email) + '">' + U.esc(p.email) + '</a></p>' : '') + '</div>';
      }).catch(function (e) { U.$('#d-contacts').innerHTML = '<p class="muted">' + U.esc(e.message) + '</p>'; });
    }
    else if (o.status === 'accepted' && !house) {
      box.innerHTML = role === 'buyer'
        ? '<h3>Price agreed 🎉</h3><p style="font-size:.9rem">Unlock the seller\'s WhatsApp and email for <strong>' + U.usd(fee) + '</strong> (3% of the price, minimum US$25), then finish the deal directly with them. You pay by card on a secure Airwallex page.</p>' +
          '<button class="btn block" id="unlock-btn">Unlock contact details · ' + U.usd(fee) + '</button>' +
          (o.unlock_status === 'pending' ? '<p class="mt" style="font-size:.82rem;text-align:center;margin-bottom:0">Already paid? <a href="#" class="lnk" id="unlock-check">Check my payment</a></p>' : '')
        : '<h3>Price agreed 🎉</h3><p style="font-size:.9rem">The buyer can now unlock your contact details and will contact you directly. You will get an email when they do.</p><div class="note gold" style="font-size:.84rem">Never transfer anything before you are paid.</div>';
      wireUnlock();
    }
    else if (o.status === 'accepted') {
      box.innerHTML = '<h3>Deal agreed 🎉</h3><p style="font-size:.9rem">AirMilesHK will contact you both on WhatsApp to arrange the next step.</p>' +
        '<div class="note gold">' + (role === 'buyer' ? '<strong>Buyer:</strong> pay AirMilesHK only — never send money to anyone else. Ref ' + ref + '.'
          : '<strong>Next:</strong> collect payment from the buyer, then agree the price with the seller and ask them to deliver. Use <a class="lnk" href="/admin.html#ad=' + o.listing_id + '">the ad file in Admin</a>.') + '</div>' + (role === 'buyer' ? waBtn : '');
    } else if (o.status === 'completed') {
      box.innerHTML = '<h3>Completed</h3><p style="font-size:.9rem;margin:0">This deal is complete. Thank you for trading on the AirMilesHK Marketplace.</p>';
    } else if (o.status !== 'open') {
      box.innerHTML = '<h3>Deal closed</h3><p style="font-size:.9rem">This deal was ' + U.esc(o.status) + '.</p>' + (role === 'buyer' ? '<a class="btn ol block" href="' + U.listingUrl(o.listing_id) + '">Back to the listing</a>' : '');
    } else if (myTurn) {
      var canQty = o.kind === 'purchase';
      var relPick = role === 'seller' && !house ? '<div class="note mb" style="font-size:.84rem">If you accept, the price is agreed and the buyer can unlock your contact details to finish the deal with you directly.</div>' : '';
      var buyerFee = role === 'buyer' && !house ? '<div class="note mb" style="font-size:.84rem">If you accept, you then pay ' + U.usd(fee) + ' to unlock the seller\'s WhatsApp and email.</div>' : '';
      box.innerHTML = '<h3>Your move</h3><p style="font-size:.88rem">' + (role === 'seller' ? 'The buyer is waiting for your answer.' : house ? 'AirMilesHK sent a counter-offer.' : 'The seller sent a counter-offer.') + ' Accept, counter or decline.</p>' + relPick + buyerFee +
        '<div class="f-field"><label class="f-label" for="r-msg">Message (optional)</label><textarea class="f-text" id="r-msg" maxlength="2000" style="min-height:64px"></textarea></div>' +
        '<div class="actions"><button class="btn" data-act="accept">Accept ' + U.usd(o.total_usd) + '</button><button class="btn ol" id="show-counter">Counter</button><button class="btn danger" data-act="decline">Decline</button></div>' +
        '<form id="cf" class="hide mt" novalidate><div class="f-row">' +
          (canQty ? '<div class="f-field"><label class="f-label" for="c-qty">Quantity</label><input class="f-input" id="c-qty" inputmode="numeric" value="' + U.num(o.quantity) + '"></div>' : '') +
          (o.kind !== 'booking' ? '<div class="f-field"><label class="f-label" for="c-cpp">US¢ per mile</label><input class="f-input" id="c-cpp" inputmode="decimal" value="' + (o.price_cpp || '') + '"></div>' : '') +
          '<div class="f-field"><label class="f-label" for="c-total">Total (US$)</label><input class="f-input" id="c-total" inputmode="decimal" value="' + (o.total_usd || '') + '"></div>' +
        '</div><button class="btn dk block" type="submit">Send counter-offer</button></form>' +
        (role === 'buyer' ? '<p class="mt" style="font-size:.82rem;text-align:center;margin-bottom:0"><a href="#" class="lnk" data-act="withdraw">Withdraw my offer</a></p>' : '');
      wireCounter();
    } else {
      box.innerHTML = '<h3>Waiting for ' + U.esc(role === 'buyer' ? (house ? 'AirMilesHK' : sellerNick) : other ? other.display_name : 'the buyer') + '</h3><p style="font-size:.88rem">' + (role === 'buyer' ? (house ? 'We are checking with the seller. Our answer will appear here, and we email you.' : 'The seller has your offer. Their answer will appear here, and we email you.') : 'The buyer has your counter-offer. Their answer will appear here.') + '</p>' +
        (role === 'buyer' ? '<button class="btn ol block" data-act="withdraw">Withdraw my offer</button>' : '');
    }
    renderChat();
    if (!chatTimer) chatTimer = setInterval(function () { if (!document.hidden && !dealHouse && !(document.activeElement && document.activeElement.id === 'chat-in')) renderChat(); }, 20000);
    if (!dealHouse && o.unlock_status === 'pending' && role !== 'admin' && !payTimer) {
      checkPaid(false);
      payTimer = setInterval(function () { if (!document.hidden && o.unlock_status === 'pending') checkPaid(false); }, 15000);
    }
    U.$$('#act-box [data-act]').forEach(function (b) {
      b.onclick = function (e) { e.preventDefault(); act(b.dataset.act, b); };
    });
  }

  var dealHouse = true, dealRole = '', dealNm = null, chatTimer = null, payTimer = null;
  function wireUnlock() {
    var b = U.$('#unlock-btn'), c = U.$('#unlock-check');
    if (b) b.onclick = async function () {
      U.btnBusy(b, true, 'Opening payment…');
      try {
        var r = await API.startUnlock(o.id);
        if (r.paid) { U.toast('Contact details unlocked'); await load(); return; }
        if (r.url) { location.href = r.url; return; }
        throw new Error('Could not start the payment. Please try again.');
      } catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
    };
    if (c) c.onclick = async function (e) { e.preventDefault(); await checkPaid(true); };
  }
  async function checkPaid(say) {
    try { var r = await API.verifyUnlock(o.id); if (r.paid) { U.toast('Payment received: contact details unlocked'); await load(); return true; } if (say) U.toast('Payment not received yet. It can take a minute.'); }
    catch (e) { if (say) U.toast(e.message, true); }
    return false;
  }
  // Chat between buyer and seller (direct deals only).
  async function renderChat() {
    var el = U.$('#d-chat');
    if (!el) return;
    if (dealHouse || ['open', 'accepted', 'completed'].indexOf(o.status) < 0 && !o.events.length) { el.innerHTML = ''; return; }
    var msgs = [];
    try { msgs = await API.dealMessages(o.id); } catch (e) { el.innerHTML = ''; return; }
    var canSend = dealRole !== 'admin' && ['open', 'accepted', 'completed'].indexOf(o.status) >= 0;
    var unlocked = o.unlock_status === 'paid' || o.unlock_status === 'waived';
    var keep = U.$('#chat-in') ? U.$('#chat-in').value : '';
    el.innerHTML = '<div class="card"><h3>Messages</h3>' +
      (msgs.length ? '<ol class="timeline">' + msgs.map(function (m) {
        return '<li><span class="who">' + U.esc(dealNm(m.sender_id)) + '</span><span class="when">' + U.ago(m.created_at) + '</span><div class="msg" style="white-space:pre-wrap">' + U.esc(m.body) + '</div></li>';
      }).join('') + '</ol>' : '<p class="muted" style="font-size:.88rem">No messages yet. Ask about the account, dates or delivery.</p>') +
      (canSend ? '<form id="chat-f" class="mt" novalidate><textarea class="f-text" id="chat-in" maxlength="2000" style="min-height:64px" placeholder="Write a message…"></textarea>' +
        (unlocked ? '' : '<div class="f-hint">No phone numbers, emails, links or app names until contact details are unlocked.</div>') +
        '<div id="chat-err"></div><button class="btn dk sm mt" type="submit">Send message</button></form>' : '') + '</div>';
    if (U.$('#chat-in')) U.$('#chat-in').value = keep;
    var f = U.$('#chat-f');
    if (f) f.onsubmit = async function (e) {
      e.preventDefault();
      var t = U.$('#chat-in').value.trim(), btn = f.querySelector('[type=submit]');
      if (!t) return;
      if (!unlocked && U.hasContact(t)) { U.$('#chat-err').innerHTML = '<div class="note red mt" style="font-size:.84rem">' + U.CONTACT_MSG + '</div>'; return; }
      U.btnBusy(btn, true, 'Sending…');
      try { await API.sendDealMessage(o.id, t); U.$('#chat-in').value = ''; await renderChat(); }
      catch (ex) { U.$('#chat-err').innerHTML = '<div class="note red mt" style="font-size:.84rem">' + U.esc(ex.message) + '</div>'; U.btnBusy(btn, false); }
    };
  }
  function wireCounter() {
    var qty = U.$('#c-qty'), cpp = U.$('#c-cpp'), tot = U.$('#c-total');
    U.$('#show-counter').onclick = function () { U.$('#cf').classList.toggle('hide'); };
    function n() { return qty ? U.parseNum(qty.value) : o.quantity; }
    if (cpp) cpp.oninput = function () { var c = U.parseDec(cpp.value); if (c && n()) tot.value = (Math.round(n() * c) / 100).toFixed(2); };
    if (qty) qty.oninput = function () { var c = cpp && U.parseDec(cpp.value); if (c && n()) tot.value = (Math.round(n() * c) / 100).toFixed(2); };
    tot.oninput = function () { var t = U.parseDec(tot.value); if (cpp && t && n()) cpp.value = (t / n() * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, ''); };
    U.$('#cf').onsubmit = function (e) {
      e.preventDefault();
      act('counter', this.querySelector('[type=submit]'), { quantity: n(), price_cpp: cpp ? U.parseDec(cpp.value) : null, total_usd: U.parseDec(tot.value) });
    };
  }

  async function act(action, btn, extra) {
    var labels = { accept: 'Accept this deal? AirMilesHK will then contact you both.', decline: 'Decline this offer?', withdraw: 'Withdraw your offer?' };
    if (!dealHouse && U.hasContact((U.$('#r-msg') || {}).value)) { U.toast(U.CONTACT_MSG, true); return; }
    if (!dealHouse) labels.accept = 'Accept this price? The buyer can then unlock contact details and finish the deal with you directly.';
    if (labels[action] && !confirm(labels[action])) return;
    var p = Object.assign({ offer_id: o.id, action: action, quantity: null, price_cpp: null, total_usd: null, message: (U.$('#r-msg') || {}).value || '' }, extra || {});
    U.btnBusy(btn, true);
    try { await API.respondOffer(p); U.toast({ accept: 'Deal agreed', decline: 'Offer declined', withdraw: 'Offer withdrawn', counter: 'Counter-offer sent' }[action]); await load(); }
    catch (e) { U.toast(e.message, true); U.btnBusy(btn, false); }
  }

  await load();
  if (!o) return;
  U.$('#wrap').classList.remove('hide');
  if (U.param('sent')) msg.innerHTML = o.seller && o.seller.display_name === 'AirMilesHK'
    ? '<div class="note green mb"><strong>Sent to AirMilesHK.</strong> We check with the seller and accept, counter or decline, usually within hours. Our answer appears here and in My Deals, and we email you.</div>'
    : '<div class="note green mb"><strong>Sent to the seller.</strong> They can accept, counter or decline. Their answer appears here and in My Deals, and we email you.</div>';

  if (isAdmin) {
    U.$('#admin-box').classList.remove('hide');
    try {
      var d = await API.adminData();
      var who = function (uid) { var p = d.profiles.find(function (x) { return x.id === uid; }); return p ? U.esc(p.full_name || p.display_name) + ' · ' + U.esc(p.email || '') + (p.whatsapp ? ' · <a class="lnk" target="_blank" rel="noopener" href="https://wa.me/' + p.whatsapp.replace(/\D/g, '') + '">' + U.esc(p.whatsapp) + '</a>' : '') : '?'; };
      U.$('#a-buyer').innerHTML = who(o.buyer_id);
      // The real seller of the ad (private-seller contact or the member), not AirMilesHK.
      var l = d.listings.find(function (x) { return x.id === o.listing_id; }) || {};
      var q = l.quote_id ? (d.quotes || []).find(function (x) { return x.id === l.quote_id; }) : null;
      var sp = d.profiles.find(function (x) { return x.id === l.seller_id; }) || {};
      var sName = q && (l.managed || !sp.email) ? q.name : (sp.full_name || sp.display_name), sPhone = q && (l.managed || !sp.email) ? q.phone : sp.whatsapp, sMail = q && (l.managed || !sp.email) ? q.email : sp.email;
      var n = String(sPhone || '').replace(/\D/g, '');
      U.$('#a-seller').innerHTML = U.esc(sName || '—') + (sMail ? ' · ' + U.esc(sMail) : '') + (sPhone ? ' · ' + (n.length >= 7 ? '<a class="lnk" target="_blank" rel="noopener" href="https://wa.me/' + n + '">' + U.esc(sPhone) + '</a>' : U.esc(sPhone)) : '');
    } catch (e) { /* ignore */ }
    U.$('#a-adfile').href = '/admin.html#ad=' + o.listing_id;
    U.$('#a-sold').onclick = async function () {
      var b = this;
      if (!confirm('Mark this account as SOLD?\n\nEvery open offer on this ad is declined and each buyer is told it has been sold.')) return;
      U.btnBusy(b, true);
      try { var n2 = await API.adminMarkSold(o.listing_id, U.$('#a-note').value.trim()); U.$('#a-note').value = ''; U.toast('Marked sold' + (n2 ? ' · ' + n2 + ' offer' + (n2 === 1 ? '' : 's') + ' declined' : '')); await load(); }
      catch (e) { U.toast(e.message, true); }
      U.btnBusy(b, false);
    };
    U.$$('[data-admin]').forEach(function (b) {
      b.onclick = async function () {
        if (!confirm('Set this deal to "' + b.dataset.admin + '"?')) return;
        U.btnBusy(b, true);
        try { await API.adminUpdateOffer(o.id, b.dataset.admin, U.$('#a-note').value.trim()); U.$('#a-note').value = ''; U.toast('Deal updated'); await load(); }
        catch (e) { U.toast(e.message, true); }
        U.btnBusy(b, false);
      };
    });
  }
})();
