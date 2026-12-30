// Admin. Home = one screen: every ad as a row, the ones that need you on top. Click a row to open
// everything for that ad in place: seller, every buyer offer, margin, seller history, notes, actions.
// Every buyer offer is made to AirMilesHK; Eran agrees his own (lower) price with the seller.
(async function () {
  var ctx = await App.start({ page: 'admin', auth: 'admin' });
  var d, tab = 'home', rowsForCsv = [], openAd = null, openOffer = null;
  var STATUS = {
    home: [['', 'Hide sold ads'], ['sold', 'Show sold ads too'], ['removed', 'Show sold and removed ads']],
    ads: [['live', 'Live (not sold)'], ['pending', 'Waiting approval'], ['under_offer', 'Under offer'], ['sold', 'Sold'], ['paused', 'Paused'], ['removed', 'Removed'], ['check', 'Phone-only: check due'], ['unsigned', 'Agreement sent, not signed'], ['', 'All ads, including sold']],
    agreements: [['', 'All agreements'], ['signed', 'Signed'], ['pending', 'Sent, not signed yet']],
    people: [['', 'All members'], ['seller', 'Sellers'], ['buyer', 'Buyers'], ['brokers', 'Broker alert subscribers'], ['suspended', 'Suspended'], ['admin', 'Admins']]
  };
  var OLD_TABS = { todo: ['home', ''], deals: ['home', ''], approve: ['home', ''], check: ['ads', 'check'], brokers: ['people', 'brokers'], listings: ['ads', ''], members: ['people', ''], quotes: ['ads', ''], activity: ['home', ''] };
  var SITE = 'https://market.airmileshk.com';
  var HIDE_KEY = 'amhk_admin_hidden', MARGIN_KEY = 'amhk_margin_v2';
  function hidden() { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}'); } catch (e) { return {}; } }
  function hide(k) { var h = hidden(); h[k] = Date.now(); localStorage.setItem(HIDE_KEY, JSON.stringify(h)); }
  function margin() { var m = parseFloat(localStorage.getItem(MARGIN_KEY)); return isNaN(m) ? 25 : m; }
  // supabase/019: offers made to AirMilesHK (seller_id is an admin) vs direct member deals.
  function isHouse(o) { return !!(d && d.pById[o.seller_id] && d.pById[o.seller_id].is_admin); }
  function sellerPrice(o) { return Math.floor(Number(o.total_usd || 0) * (1 - margin() / 100)); }
  function waLink(phone, text) { var n = String(phone || '').replace(/\D/g, ''); return n.length >= 7 ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text) : null; }
  function firstName(s) { s = String(s || '').trim(); return !s ? 'there' : s.length <= 20 ? s : s.split(/\s+/)[0]; }
  function money(n) { return 'US$' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function quoteRef(q) { return 'Q-' + String(q.id || '').replace(/-/g, '').slice(0, 6).toUpperCase(); }
  function listRef(l) { return 'AM-' + String(l.id || l).replace(/-/g, '').slice(0, 4).toUpperCase(); }   // same ref as the share list
  function offerRef(o) { return 'OF-' + String(o.id).replace(/-/g, '').slice(0, 4).toUpperCase(); }
  function unitOf(l) { return (l || {}).programme_type === 'hotel' ? 'points' : 'miles'; }

  // Who is really behind a listing: the quote's contact for private-seller ads, the member's profile otherwise.
  function contactOf(l) {
    var q = l.quote_id ? d.qById[l.quote_id] : null, p = d.pById[l.seller_id] || {};
    if (q && (l.managed || !p.email)) return { name: q.name || '', phone: q.phone || '', email: q.email || '', ref: quoteRef(q), wa: !!q.whatsapp_confirmed, src: q.source };
    return { name: p.full_name || p.display_name || '', phone: p.whatsapp || '', email: p.email || '', ref: '' };
  }
  function buyerOf(o) { var p = d.pById[o.buyer_id] || {}; return { name: p.full_name || p.display_name || '', nick: p.display_name || '', phone: p.whatsapp || '', email: p.email || '' }; }
  function contactHtml(c, opts) {
    var n = String(c.phone || '').replace(/\D/g, '');
    return '<strong>' + U.esc(c.name || '—') + '</strong>' + (c.nick && c.nick !== c.name ? ' <span class="muted">(' + U.esc(c.nick) + ')</span>' : '') +
      (c.ref ? ' <span class="muted" style="font-size:.72rem;font-family:JetBrains Mono,monospace">' + c.ref + '</span>' : '') +
      (c.phone ? '<div>' + (n.length >= 7 ? '<a target="_blank" rel="noopener" href="https://wa.me/' + n + '">' + U.esc(c.phone) + '</a>' : U.esc(c.phone)) + '</div>' : '') +
      (c.email ? '<div><a href="mailto:' + U.esc(c.email) + '">' + U.esc(c.email) + '</a></div>' : '') +
      (!c.phone && !c.email ? '<div class="muted">No contact details</div>' : '') +
      (opts && opts.waNote && c.phone && !c.email && c.src !== 'admin' ? '<div style="font-size:.74rem;margin-top:3px;color:' + (c.wa ? 'var(--t3)' : 'var(--red)') + '">' +
        (c.wa ? 'No email · seller says WhatsApp. Approve once their message arrives.' : 'No email, WhatsApp not confirmed. Check the number works first.') + '</div>' : '');
  }
  function agreeLink(q) {
    var link = SITE + '/agree?ref=' + quoteRef(q) + '&programme=' + encodeURIComponent(q.programme || '');
    return waLink(q.phone, 'Hi ' + firstName(q.name) + ', thanks for agreeing the sale of your ' + q.programme + ' with AirMilesHK. Please sign our selling agreement and add a photo of your passport or ID here (about 2 minutes): ' + link);
  }
  function agreeBtn(q) {
    if (!q) return '';
    var a = d.agrByQuote[q.id];
    if (a) return '<a class="chip green" href="/agreement.html?id=' + a.id + '" target="_blank" style="text-decoration:none">✓ Agreement signed</a>';
    var wa = agreeLink(q); if (!wa) return '';
    return '<a class="btn ol sm" target="_blank" rel="noopener" href="' + wa + '" data-agree="' + q.id + '">' + (q.agreement_sent_at ? 'Resend agreement' : 'Send agreement') + '</a>';
  }
  function approveBtns(l) {
    return '<button class="btn sm" data-l="' + l.id + '" data-st="active">Approve</button><button class="btn danger sm" data-l="' + l.id + '" data-st="removed" data-reject="1">Reject</button>';
  }
  // Latest offer AirMilesHK made to the seller of this ad (optionally only after a given time).
  function lastSellerOffer(listingId, after) {
    return d.sellerOffers.find(function (s) { return s.listing_id === listingId && (!after || s.created_at >= after); }) || null;
  }
  function priceText(x) { return x ? (x.total_usd ? money(x.total_usd) : '') + (x.price_cpp ? ' (' + U.cpp(x.price_cpp) + ')' : '') : '—'; }
  function card(cls, key, title, ref, when, body, actions) {
    return '<div class="tcard ' + (cls || '') + '"><div class="tt"><div><strong>' + title + '</strong>' + (ref ? '<span class="ref">' + ref + '</span>' : '') + '</div>' +
      '<span class="when">' + (when ? U.ago(when) : '') + (key ? ' · <a href="#" class="lnk" data-hide="' + key + '" style="color:var(--t3)">hide</a>' : '') + '</span></div>' +
      body + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
  }
  function whoGrid(cells) { return '<div class="who">' + cells.map(function (c) { return '<div><span class="k">' + c[0] + '</span>' + c[1] + '</div>'; }).join('') + '</div>'; }
  function adLine(l) {
    if (!l || !l.id) return '<span class="muted">Ad removed</span>';
    return '<a href="#ad=' + l.id + '" data-adfile="' + l.id + '"><strong>' + U.esc(l.programme || '?') + ' · ' + U.num(l.balance) + ' ' + unitOf(l) + '</strong></a> <span class="muted" style="font-family:JetBrains Mono,monospace;font-size:.72rem">' + listRef(l) + '</span>' +
      (openAd === l.id ? '' : ' <a href="#ad=' + l.id + '" data-adfile="' + l.id + '" class="lnk" style="font-size:.75rem;white-space:nowrap">Ad file →</a>');
  }
  var NOTE_KIND = { seller_yes: 'Seller agreed', seller_no: 'Seller said no', seller_counter: 'Seller wants', note: 'Note' };
  function notesFor(listingId) { return (d.adNotes || []).filter(function (n) { return n.listing_id === listingId; }); }
  // Latest thing the seller said about this buyer offer (logged by you).
  function sellerAnswer(o) {
    var n = (d.adNotes || []).find(function (x) { return x.offer_id === o.id && x.kind !== 'note'; });
    if (!n) return '';
    var col = n.kind === 'seller_yes' ? 'var(--green)' : n.kind === 'seller_no' ? 'var(--red)' : 'var(--navy)';
    return '<div style="font-size:.82rem;margin-top:6px;color:' + col + '"><strong>' + NOTE_KIND[n.kind] + (n.total_usd ? ' ' + money(n.total_usd) : '') + '</strong>' + (n.message ? ': ' + U.esc(n.message) : '') + ' <span class="muted">· ' + U.ago(n.created_at) + '</span></div>';
  }
  var VERBS = { offer: 'Offer', counter: 'Counter', accept: 'Accepted', decline: 'Declined', withdraw: 'Withdrawn', complete: 'Completed', cancel: 'Cancelled', reopen: 'Reopened' };
  function historyHtml(o, open) {
    var ev = d.events.filter(function (e) { return e.offer_id === o.id; }).slice().reverse();
    if (!ev.length) return '';
    return '<details class="tl"' + (open ? ' open' : '') + '><summary>Buyer history (' + ev.length + ')</summary><ol>' + ev.map(function (e) {
      return '<li>' + U.date(e.created_at) + ' · ' + (e.actor_id === o.buyer_id ? 'Buyer' : 'AirMilesHK') + ': ' + (VERBS[e.action] || e.action) + (e.total_usd ? ' ' + money(e.total_usd) : '') + (e.message ? ' — “' + U.esc(e.message) + '”' : '') + '</li>';
    }).join('') + '</ol></details>';
  }
  function offerStatus(o) { return o.status === 'open' ? (o.awaiting === o.buyer_id ? '<span class="chip">Waiting for buyer</span>' : '<span class="chip gold">Waiting for you</span>') : U.statusChip(o.status); }
  // Internal notes on one buyer offer (only admins see them).
  function noteBox(o) {
    var notes = (d.adNotes || []).filter(function (n) { return n.offer_id === o.id && n.kind === 'note'; });
    return '<div class="margin-box"><strong>Internal notes</strong> <span class="muted" style="font-size:.78rem">only you see these</span>' +
      notes.map(function (n) { return '<div style="font-size:.84rem;margin-top:6px">• ' + U.esc(n.message) + ' <span class="muted">· ' + U.ago(n.created_at) + '</span></div>'; }).join('') +
      '<div class="mrow" style="margin-top:8px"><input class="f-input" data-onote-in="' + o.id + '" placeholder="e.g. Spoke to buyer, will pay Friday" style="flex:1;min-width:200px;padding:7px 10px">' +
      '<button class="btn ol sm" data-onote="' + o.id + '">Save note</button></div></div>';
  }
  function quickNoteBtns(o) {
    return '<button class="btn ol sm" data-qnote="seller_yes" data-o="' + o.id + '">Seller agreed</button><button class="btn ol sm" data-qnote="seller_no" data-o="' + o.id + '">Seller said no</button>';
  }
  function pastOfferCard(o, l) {
    var so = lastSellerOffer(l.id, o.created_at);
    return card('check', '', U.esc(U.kindLabel[o.kind] || 'Offer') + ' · ' + money(o.total_usd) + ' ' + offerStatus(o), offerRef(o), o.updated_at,
      whoGrid([['Buyer offered', '<strong>' + money(o.total_usd) + '</strong>' + (o.quantity ? '<br>' + U.num(o.quantity) + ' ' + unitOf(l) : '')], ['Buyer', contactHtml(buyerOf(o))],
        ['Seller was offered', so ? priceText(so) + '<br><span class="muted">' + U.ago(so.created_at) + '</span>' : '<span class="muted">—</span>']]) + sellerAnswer(o) + historyHtml(o, false) +
        ((d.adNotes || []).some(function (n) { return n.offer_id === o.id && n.kind === 'note'; }) ? noteBox(o) : ''),
      '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Open</a>');
  }

  /* ── Ad file: one screen with the ad, the seller, every buyer offer and all communication ── */
  function adFile(l) {
    if (!l) return '<div class="todo-empty"><h3>Ad not found</h3><p><a href="#" class="lnk" data-adback>← Back</a></p></div>';
    var c = contactOf(l), q = l.quote_id ? d.qById[l.quote_id] : null, unit = unitOf(l), one = unit.replace(/s$/, '');
    var offers = d.offers.filter(function (o) { return o.listing_id === l.id; }).sort(function (a, b) {
      var w = function (o) { return o.status === 'accepted' ? 0 : o.status === 'open' && o.awaiting !== o.buyer_id ? 1 : o.status === 'open' ? 2 : 3; };
      return w(a) - w(b) || (a.updated_at < b.updated_at ? 1 : -1);
    });
    var asked = q ? (q.price_mode === 'fixed' ? (q.price_cpp ? U.cpp(q.price_cpp) + ' per ' + one : q.whole_price_usd ? money(q.whole_price_usd) + ' whole account' : 'Fixed price') : 'Open to offers') : U.priceLine(l).v;
    var opts = [l.sell_partial ? 'Partial' + (l.min_per_deal ? ' (min ' + U.short(l.min_per_deal) + ')' : '') : '', l.sell_whole ? 'Whole account' : '', l.offers_booking ? 'Books tickets / stays' : ''].filter(Boolean).join(', ');
    var waS = waLink(c.phone, 'Hi ' + firstName(c.name) + ', this is AirMilesHK about your ' + l.programme + ' (' + U.num(l.balance) + ' ' + unit + ', ref ' + listRef(l) + ').');
    var saleSel = l.status === 'active' ? '<select class="f-select" style="padding:5px 28px 5px 8px;font-size:.8rem;width:auto" data-salesel="' + l.id + '">' +
      [['available', 'Available'], ['under_offer', 'Under offer'], ['sold', 'Sold']].map(function (o) { return '<option value="' + o[0] + '"' + ((l.sale_state || 'available') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' : '';
    var stBtns = l.status === 'pending' ? approveBtns(l) : l.status === 'removed' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="active">Restore</button>'
      : (l.status === 'active' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="paused">Pause</button>' : l.status === 'paused' ? '<button class="btn sm" data-l="' + l.id + '" data-st="active">Make live</button>' : '') +
        '<button class="btn danger sm" data-l="' + l.id + '" data-st="removed">Remove</button>';

    var html = '';
    html += '<div class="tcard" style="border-left-color:var(--navy)"><div class="tt"><div><strong>The ad and the seller</strong> ' + U.statusChip(l.status) + '</div>' +
      '<span class="when">Listed ' + U.date(l.created_at) + (l.managed ? ' · Private seller' : ' · Member ad') + '</span></div>' +
      whoGrid([['Seller', contactHtml(c, { waNote: true })], ['Seller asked', U.esc(asked) + (l.elite_status ? '<br>Status: ' + U.esc(l.elite_status) : '') + (opts ? '<br><span class="muted">' + U.esc(opts) + '</span>' : '')],
        ['Still available?', (l.confirmed_at ? 'Confirmed ' + U.ago(l.confirmed_at) : '<span class="muted">Never confirmed</span>') + (saleSel ? '<div style="margin-top:6px">' + saleSel + '</div>' : '')]]) +
      ((q && q.notes) || l.notes ? '<div class="note mb" style="font-size:.82rem">Seller\'s notes: ' + U.esc((q && q.notes) || l.notes) + '</div>' : '') +
      '<div class="actions">' + (waS ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + waS + '">WhatsApp seller</a>' : '') +
        (c.email ? '<a class="btn ol sm" href="mailto:' + U.esc(c.email) + '?subject=' + encodeURIComponent('Your ' + l.programme + ' (' + listRef(l) + ')') + '">Email seller</a>' : '') +
        (d.checkDue.indexOf(l) >= 0 ? '<button class="btn sm" data-confirm="' + l.id + '">Still available</button>' : '') +
        (l.sale_state !== 'sold' ? '<button class="btn danger sm" data-sold="' + l.id + '">Sold</button>' : '') +
        agreeBtn(q) + '<a class="btn ol sm" href="' + U.listingUrl(l.id) + '" target="_blank">Public ad ↗</a>' + stBtns + '</div></div>';

    // Buyer offers
    html += '<div class="todo-group" style="margin-top:26px"><h3>Buyer offers · ' + offers.length + '</h3>';
    html += offers.length ? offers.map(function (o) {
      var it = { o: o, l: l };
      return o.status === 'accepted' ? dealCard(it) : o.status === 'open' && o.awaiting !== o.buyer_id ? '<div style="margin:14px 0 6px;font-weight:600;color:var(--navy)">' + offerRef(o) + ' · ' + money(o.total_usd) + ' ' + offerStatus(o) + '</div>' + offerCard(it) : pastOfferCard(o, l);
    }).join('') : '<div class="todo-empty" style="padding:18px">No offers on this ad yet.</div>';
    html += '</div>';

    // Seller: log + timeline
    var tl = [];
    tl.push({ at: l.created_at, t: 'Ad listed' + (q ? ' from the sell form (' + quoteRef(q) + (q.source === 'mainsite' ? ', airmileshk.com' : q.source === 'admin' ? ', added by you' : '') + ')' : ' by the member') });
    if (q && q.created_at && q.created_at < l.created_at) tl.push({ at: q.created_at, t: 'Seller asked for a quote: ' + U.esc(asked) });
    d.sellerOffers.filter(function (s) { return s.listing_id === l.id; }).forEach(function (s) {
      tl.push({ at: s.created_at, cls: 'gold', t: '<strong>You offered the seller ' + priceText(s) + '</strong>' + (s.quantity && s.quantity !== l.balance ? ' for ' + U.num(s.quantity) + ' ' + unit : '') + (s.message ? ' · ' + U.esc(s.message) : '') });
    });
    notesFor(l.id).forEach(function (n) {
      var o = n.offer_id ? d.oById[n.offer_id] : null;
      tl.push({ at: n.created_at, cls: n.kind, t: '<strong>' + NOTE_KIND[n.kind] + (n.total_usd ? ' ' + money(n.total_usd) : '') + '</strong>' + (o ? ' · about ' + offerRef(o) : '') + (n.message ? ': ' + U.esc(n.message) : '') +
        ' <a href="#" class="lnk muted" style="font-size:.72rem" data-delnote="' + n.id + '">delete</a>' });
    });
    var lc = (d.listingChecks || []).find(function (x) { return x.listing_id === l.id; });
    if (lc && lc.last_sent_at) tl.push({ at: lc.last_sent_at, t: 'Weekly "still available?" email sent' });
    if (lc && lc.answered_at) tl.push({ at: lc.answered_at, t: 'Seller answered the weekly email: <strong>' + U.esc(String(lc.last_answer || '').replace(/_/g, ' ')) + '</strong>' });
    else if (l.confirmed_at) tl.push({ at: l.confirmed_at, t: 'Marked still available' });
    if (q && q.agreement_sent_at) tl.push({ at: q.agreement_sent_at, t: 'Selling agreement sent' });
    var ag = q ? d.agrByQuote[q.id] : null;
    if (ag) tl.push({ at: ag.created_at, cls: 'seller_yes', t: '<strong>Agreement signed</strong>' + (ag.price_agreed ? ' · ' + U.esc(ag.price_agreed) : '') + ' · <a class="lnk" target="_blank" href="/agreement.html?id=' + ag.id + '">View / PDF</a>' });
    if (l.sale_state_at && l.sale_state) tl.push({ at: l.sale_state_at, t: 'Marked ' + U.esc(l.sale_state.replace('_', ' ')) });
    tl.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    var colour = { seller_yes: 'var(--green)', seller_no: 'var(--red)', seller_counter: 'var(--navy)', gold: 'var(--gold)' };

    html += '<div class="todo-group"><h3>Seller: everything so far</h3>' +
      '<div class="tcard" style="border-left-color:var(--navy)"><strong>Log what the seller said</strong>' +
        '<div class="f-row mt" style="gap:10px;align-items:end">' +
          '<div class="f-field" style="margin:0"><label class="f-label">What happened</label><select class="f-select" id="an-kind"><option value="seller_yes">Seller agreed</option><option value="seller_no">Seller said no</option><option value="seller_counter">Seller wants a different price</option><option value="note">Note / call / other</option></select></div>' +
          '<div class="f-field" style="margin:0"><label class="f-label">Price US$ (optional)</label><input class="f-input" id="an-total" inputmode="decimal" placeholder="e.g. 1,200"></div>' +
          '<div class="f-field" style="margin:0"><label class="f-label">About which offer</label><select class="f-select" id="an-offer"><option value="">Not about one offer</option>' +
            offers.map(function (o, i) { return '<option value="' + o.id + '"' + (i === 0 && o.status !== 'declined' ? ' selected' : '') + '>' + offerRef(o) + ' · ' + money(o.total_usd) + ' · ' + U.esc(buyerOf(o).name || 'buyer') + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="f-field" style="margin:10px 0 0"><textarea class="f-text" id="an-msg" maxlength="2000" style="min-height:56px" placeholder="What did they say? e.g. Happy at US$1,200, can transfer tomorrow."></textarea></div>' +
        '<div class="actions" style="margin-top:8px"><button class="btn sm" type="button" data-addnote="' + l.id + '">Save</button>' +
          (d.adNotesErr ? '<span class="muted" style="font-size:.78rem">Not switched on yet: run database update 016.</span>' : '') + '</div></div>' +
      '<ol style="list-style:none;padding:0;margin:14px 0 0">' + tl.map(function (x) {
        return '<li style="padding:9px 0 9px 14px;border-left:3px solid ' + (colour[x.cls] || 'var(--border2)') + ';margin-bottom:6px;font-size:.88rem;background:#fff;border-radius:0 8px 8px 0">' +
          '<span class="muted" style="font-size:.74rem;display:block">' + U.date(x.at) + ' · ' + U.ago(x.at) + '</span>' + x.t + '</li>';
      }).join('') + '</ol></div>';
    return html;
  }
  function openAdFile(id) {
    if (tab !== 'home') setTab('home');
    openOffer = null;
    if (STATUS.home && d && d.lById[id] && d.lById[id].status === 'removed') U.$('#status-filter').value = 'removed';
    openAd = id; history.replaceState(null, '', '#ad=' + id); render();
    var el = document.getElementById('ad-' + id); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' });
  }
  function closeAdFile() { openAd = null; history.replaceState(null, '', '#home'); render(); }

  /* ── Home: every ad as one row, the ones that need you first ── */
  function needsList() {
    var m = {}, order = { deals: 0, offers: 1, approve: 2, check: 3, agree: 4 };
    d.todo.forEach(function (it) {
      var l = it.l && it.l.id ? it.l : it.q ? d.listings.find(function (x) { return x.quote_id === it.q.id; }) || null : null;
      var key = l ? l.id : 'q:' + it.q.id;
      var e = m[key] || (m[key] = { key: key, l: l, n: { deals: 0, offers: 0, approve: 0, check: 0, agree: 0 }, at: '', pri: 9, items: [] });
      e.n[it.g]++; e.items.push(it); if ((it.at || '') > e.at) e.at = it.at || ''; e.pri = Math.min(e.pri, order[it.g]);
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.pri - b.pri || (a.at < b.at ? 1 : -1); });
  }
  function adRow(l, n) {
    var open = openAd === l.id, c = contactOf(l), unit = unitOf(l);
    var offers = d.offers.filter(function (o) { return o.listing_id === l.id; });
    var waiting = offers.filter(function (o) { return o.status === 'open' && o.awaiting !== o.buyer_id; });
    var best = waiting.slice().sort(function (a, b) { return Number(b.total_usd) - Number(a.total_usd); })[0];
    var badges = [];
    if (n) {
      if (n.deals) badges.push(['green', n.deals === 1 ? 'Deal agreed: arrange payment' : n.deals + ' deals to arrange']);
      if (n.offers) badges.push(['gold', n.offers + ' offer' + (n.offers === 1 ? '' : 's') + ' waiting for you']);
      if (n.approve) badges.push(['navy', 'New ad: approve?']);
      if (n.check) badges.push(['', 'Ask seller: still available?']);
      if (n.agree) badges.push(['', 'Agreement not signed']);
    }
    if (l.status !== 'active' && l.status !== 'pending') badges.push(['grey', l.status === 'paused' ? 'Paused' : 'Removed']);
    if (l.sale_state === 'sold') badges.push(['red', 'Sold']); else if (l.sale_state === 'under_offer') badges.push(['', 'Under offer']);
    var sub = '<span>Seller: <strong>' + U.esc(c.name || '—') + '</strong>' + (c.phone ? ' · ' + U.esc(c.phone) : c.email ? ' · ' + U.esc(c.email) : '') + '</span>';
    if (best) { var so = lastSellerOffer(l.id, best.created_at); sub += '<span>Best offer <strong>' + money(best.total_usd) + '</strong> from ' + U.esc(buyerOf(best).name || 'buyer') + (so ? ' · you offered seller ' + priceText(so) : ' · seller not asked yet') + '</span>'; }
    else if (offers.length) sub += '<span>' + offers.length + ' offer' + (offers.length === 1 ? '' : 's') + ' so far</span>';
    var quick = n && n.approve ? approveBtns(l) : '';
    return '<div class="arow' + (open ? ' open' : '') + '" id="ad-' + l.id + '">' +
      '<div class="arow-h" data-toggle="' + l.id + '"><div class="arow-t"><div><strong>' + U.esc(l.programme || '?') + ' · ' + U.num(l.balance) + ' ' + unit + '</strong><span class="ref">' + listRef(l) + '</span>' +
        badges.map(function (b) { return ' <span class="chip ' + b[0] + '">' + b[1] + '</span>'; }).join('') + '</div><div class="arow-s">' + sub + '</div></div>' +
        '<div class="arow-go">' + quick + '<span class="btn ' + (open ? 'ol' : '') + ' sm">' + (open ? 'Close' : 'Open') + '</span></div></div>' +
      (open ? '<div class="arow-body">' + adFile(l) + '</div>' : '') + '</div>';
  }
  function renderHome(hit, st) {
    var needs = needsList(), inNeeds = {};
    var html = '';
    needs = needs.filter(function (e) {
      if (e.l) inNeeds[e.l.id] = 1;
      var l = e.l || {}, c = e.l ? contactOf(l) : { name: e.items[0].q.name, phone: e.items[0].q.phone, email: e.items[0].q.email };
      var buyers = e.l ? d.offers.filter(function (o) { return o.listing_id === l.id; }).map(function (o) { var b = buyerOf(o); return b.name + ' ' + b.email + ' ' + b.phone + ' ' + offerRef(o); }).join(' ') : '';
      return hit(l.programme, e.items[0].q && e.items[0].q.programme, c.name, c.phone, c.email, e.l ? listRef(l) : '', buyers);
    });
    // 1. Buyer offers waiting for you, and agreed deals: one line each.
    var offs = d.offers.filter(function (o) {
      if (!(o.status === 'accepted' || (o.status === 'open' && isHouse(o) && o.awaiting !== o.buyer_id))) return false;
      var l = d.lById[o.listing_id] || {}, b = buyerOf(o), c = contactOf(l);
      if (l.sale_state === 'sold' && !st && o.status !== 'accepted') return false;
      return hit(l.programme, b.name, b.email, b.phone, c.name, c.phone, c.email, offerRef(o), listRef(l));
    }).sort(function (a, b) { return (a.status === 'accepted') - (b.status === 'accepted') || (a.updated_at < b.updated_at ? 1 : -1); });
    html += '<div class="todo-group"><h3>Buyer offers · ' + offs.length + '</h3>' + (offs.length ? offs.map(offerRow).join('')
      : '<div class="todo-empty" style="padding:18px">No buyer offers waiting for you.</div>') + '</div>';
    // Members bidding directly with each other: nothing to do until they agree.
    var direct = d.offers.filter(function (o) {
      if (o.status !== 'open' || isHouse(o)) return false;
      var l = d.lById[o.listing_id] || {}, b = buyerOf(o), c = contactOf(l);
      return hit(l.programme, b.name, b.email, b.phone, c.name, c.phone, c.email, offerRef(o), listRef(l));
    }).sort(function (a, b) { return a.updated_at < b.updated_at ? 1 : -1; });
    if (direct.length) html += '<div class="todo-group"><h3>Members negotiating directly · ' + direct.length + '</h3><div class="muted" style="font-size:.82rem;margin:-4px 0 8px">Buyer and seller are bidding with each other. You step in once they agree.</div>' + direct.map(offerRow).join('') + '</div>';
    // 2. Other things on ads (approve, still available?, agreements).
    needs = needs.filter(function (e) { return (e.n.approve || e.n.check || e.n.agree) && !(e.l && e.l.sale_state === 'sold' && !st && openAd !== e.l.id); });
    html += '<div class="todo-group"><h3>Ads to look at · ' + needs.length + '</h3>' + (needs.length ? needs.map(function (e) { return e.l ? adRow(e.l, { approve: e.n.approve, check: e.n.check, agree: e.n.agree }) : agreeCard(e.items[0]); }).join('')
      : '<div class="todo-empty" style="padding:18px">Nothing else to do.</div>') + '</div>';
    inNeeds = {}; needs.forEach(function (e) { if (e.l) inNeeds[e.l.id] = 1; });
    var others = d.listings.filter(function (l) {
      if (inNeeds[l.id]) return false;
      if (l.status === 'removed' && st !== 'removed' && openAd !== l.id) return false;
      if (l.sale_state === 'sold' && !st && openAd !== l.id) return false;
      var c = contactOf(l);
      return hit(l.programme, c.name, c.phone, c.email, listRef(l), d.offers.filter(function (o) { return o.listing_id === l.id; }).map(function (o) { var b = buyerOf(o); return b.name + ' ' + b.email + ' ' + offerRef(o); }).join(' '));
    }).sort(function (a, b) { return (a.sale_state === 'sold') - (b.sale_state === 'sold') || (a.created_at < b.created_at ? 1 : -1); });
    html += '<div class="todo-group"><h3>All other ads · ' + others.length + '</h3>' + others.map(function (l) { return adRow(l, null); }).join('') + '</div>';
    U.$('#cards').innerHTML = html;
    rowsForCsv = [['ad', 'programme', 'balance', 'status', 'sale_state', 'seller', 'phone', 'email', 'offers']].concat(d.listings.map(function (l) {
      var c = contactOf(l); return [listRef(l), l.programme, l.balance, l.status, l.sale_state || 'available', c.name, c.phone, c.email, d.offers.filter(function (o) { return o.listing_id === l.id; }).length];
    }));
  }

  async function load() {
    try { d = await API.adminData(); }
    catch (e) { U.$('#tbl tbody').innerHTML = '<tr><td><div class="note red">' + U.esc(e.message) + '</div></td></tr>'; return; }
    try { var br = await API.adminAlertSubscribers(); d.brokers = br.subs || []; d.brokersErr = ''; }
    catch (e) { d.brokers = []; d.brokersErr = e.message; }
    d.pById = {}; d.profiles.forEach(function (p) { d.pById[p.id] = p; });
    d.lById = {}; d.listings.forEach(function (l) { d.lById[l.id] = l; });
    d.oById = {}; d.offers.forEach(function (o) { d.oById[o.id] = o; });
    d.quotes = d.quotes || []; d.events = d.events || []; d.waLog = d.waLog || [];
    d.qById = {}; d.quotes.forEach(function (q) { d.qById[q.id] = q; });
    d.sellerOffers = d.sellerOffers || [];   // newest first
    d.agreements = d.agreements || []; d.agrByQuote = {};
    d.agreements.slice().reverse().forEach(function (a) { if (a.quote_id) d.agrByQuote[a.quote_id] = a; });
    var weekAgo = Date.now() - 7 * 864e5;
    d.checkDue = d.listings.filter(function (l) { return l.status === 'active' && (l.sale_state || 'available') !== 'sold' && !contactOf(l).email && new Date(l.confirmed_at || l.created_at).getTime() < weekAgo; });
    d.agrPending = d.quotes.filter(function (q) { return q.agreement_sent_at && !d.agrByQuote[q.id]; });
    d.todo = buildTodo();
    var live = d.listings.filter(function (l) { return l.status === 'active'; }).length;
    var yours = d.offers.filter(function (o) { return o.status === 'open' && isHouse(o) && o.awaiting !== o.buyer_id; }).length;
    var agreed = d.offers.filter(function (o) { return o.status === 'accepted'; }).length;
    var done = d.offers.filter(function (o) { return o.status === 'completed'; });
    U.$('#stats').innerHTML = [
      [yours, 'Offers waiting for you'], [agreed, 'Deals to arrange'], [live, 'Live ads'],
      [U.usd(done.reduce(function (s, o) { return s + Number(o.total_usd || 0); }, 0)), 'Completed sales']
    ].map(function (s) { return '<div class="stat"><div class="v">' + s[0] + '</div><div class="k">' + s[1] + '</div></div>'; }).join('');
    var nNeed = needsList().length;
    U.$('#c-home').textContent = nNeed || ''; U.$('#c-home').classList.toggle('hot', nNeed > 0);
    U.$('#c-ads').textContent = live; U.$('#c-people').textContent = d.profiles.length;
    U.$('#c-agreements').textContent = d.agreements.length + (d.agrPending.length ? ' +' + d.agrPending.length : '');
    render();
  }

  /* ── To do: one list of everything waiting for Eran ── */
  function buildTodo() {
    var h = hidden(), items = [];
    d.offers.forEach(function (o) {
      var l = d.lById[o.listing_id] || {};
      if (o.status === 'accepted') items.push({ g: 'deals', at: o.updated_at, o: o, l: l });
      else if (o.status === 'open' && isHouse(o) && o.awaiting !== o.buyer_id) items.push({ g: 'offers', at: o.updated_at, o: o, l: l });
    });
    d.listings.forEach(function (l) { if (l.status === 'pending') items.push({ g: 'approve', at: l.created_at, l: l }); });
    d.checkDue.forEach(function (l) { var k = 'check:' + l.id + ':' + (l.confirmed_at || l.created_at); if (!h[k]) items.push({ g: 'check', at: l.confirmed_at || l.created_at, l: l, key: k }); });
    d.agrPending.forEach(function (q) {
      var k = 'agree:' + q.id + ':' + q.agreement_sent_at;
      if (!h[k] && Date.now() - new Date(q.agreement_sent_at).getTime() > 2 * 864e5) items.push({ g: 'agree', at: q.agreement_sent_at, q: q, key: k });
    });
    return items;
  }
  // Ready-made WhatsApp text to the buyer for one offer.
  function buyerText(o, l) {
    var b = buyerOf(o), unit = unitOf(l);
    return 'Hi ' + firstName(b.name) + ', this is AirMilesHK about your offer ' + offerRef(o) + ': ' + money(o.total_usd) +
      (o.quantity ? ' for ' + U.num(o.quantity) + ' ' + l.programme + ' ' + unit : ' for the ' + l.programme + ' account') +
      '. We are checking with the seller now and will come back to you shortly.';
  }
  // What happened with this seller before: our earlier prices and their answers (newest first).
  function sellerHistory(l) {
    var items = [];
    d.sellerOffers.filter(function (s) { return s.listing_id === l.id; }).forEach(function (s) {
      items.push({ at: s.created_at, c: 'var(--gold)', t: 'You offered ' + priceText(s) + (s.message ? ' <span class="muted">(' + U.esc(s.message) + ')</span>' : '') });
    });
    notesFor(l.id).forEach(function (n) {
      if (n.kind === 'note' && !/SOLD/.test(n.message)) return;
      var c = n.kind === 'seller_yes' ? 'var(--green)' : n.kind === 'seller_no' ? 'var(--red)' : 'var(--navy)';
      items.push({ at: n.created_at, c: c, t: '<strong>' + (NOTE_KIND[n.kind] || 'Note') + (n.total_usd ? ' ' + money(n.total_usd) : '') + '</strong>' + (n.message ? ': ' + U.esc(n.message) : '') });
    });
    if (!items.length) return '<div class="muted" style="font-size:.82rem">No earlier offers to this seller.</div>';
    items.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    return '<ul style="list-style:none;padding:0;margin:0">' + items.slice(0, 8).map(function (x) {
      return '<li style="font-size:.82rem;padding:3px 0 3px 10px;border-left:3px solid ' + x.c + ';margin-bottom:4px">' + x.t + ' <span class="muted">· ' + U.date(x.at) + '</span></li>';
    }).join('') + '</ul>';
  }
  function waNum(phone) { var n = String(phone || '').replace(/\D/g, ''); return n.length >= 7 ? n : ''; }
  function personBox(label, c, waAttr, waHref, waLabel, mailAttr, mailHref) {
    var n = waNum(c.phone);
    return '<div class="pbox"><span class="k">' + label + '</span><strong>' + U.esc(c.name || '—') + '</strong>' +
      (n ? '<a class="pnum" ' + (waAttr || '') + ' href="' + (waHref || '#') + '"' + (waHref ? ' target="_blank" rel="noopener"' : '') + '>' + U.esc(c.phone) + '</a>' : '<div class="muted">No WhatsApp number</div>') +
      (c.email ? '<div style="font-size:.8rem"><a href="mailto:' + U.esc(c.email) + '">' + U.esc(c.email) + '</a></div>' : '') +
      (n ? '<a class="btn wa sm" style="margin-top:8px" ' + (waAttr || '') + ' href="' + (waHref || '#') + '"' + (waHref ? ' target="_blank" rel="noopener"' : '') + '>' + waLabel + '</a>' : '') +
      (!n && c.email ? '<a class="btn ol sm" style="margin-top:8px" ' + (mailAttr || '') + ' href="' + (mailHref || '#') + '">Email ' + label.toLowerCase() + '</a>' : '') + '</div>';
  }
  function offerCard(it) {
    var o = it.o, l = it.l, b = buyerOf(o), s = contactOf(l), unit = unitOf(l), one = unit.replace(/s$/, ''), so = lastSellerOffer(l.id, o.created_at);
    var last = d.events.filter(function (e) { return e.offer_id === o.id && e.actor_id === o.buyer_id; })[0];
    var qty = o.quantity || l.balance, m = margin();
    var sellTotal = Math.floor(Number(o.total_usd || 0) * (1 - m / 100)), sellCpp = qty ? Math.floor(sellTotal / qty * 100 * 1000) / 1000 : null;
    var body =
      '<div class="pgrid">' +
        personBox('Buyer', b, '', waLink(b.phone, buyerText(o, l)), 'WhatsApp buyer', '', 'mailto:' + encodeURIComponent(b.email || '') + '?subject=' + encodeURIComponent('Your offer ' + offerRef(o)) + '&body=' + encodeURIComponent(buyerText(o, l))) +
        personBox('Seller', s, 'data-sendwa="' + o.id + '"', '', 'WhatsApp seller the offer', 'data-sendmail="' + o.id + '"', '') +
      '</div>' +
      (!waNum(s.phone) && l.quote_id && d.qById[l.quote_id] ? '<div class="actions mb"><button class="btn ol sm" data-qphone="' + l.quote_id + '">Add seller WhatsApp</button></div>' : '') +
      (last && last.message ? '<div class="note mb" style="font-size:.82rem">Buyer wrote: “' + U.esc(last.message) + '”</div>' : '') +
      (o.booking_details ? '<div class="note mb" style="font-size:.82rem">Booking request: ' + U.esc(o.booking_details) + '</div>' : '') +
      '<div class="margin-box" data-mbox="' + o.id + '"><div class="mrow"><strong>Buyer pays ' + money(o.total_usd) + '</strong>' + (o.price_cpp ? ' <span class="muted">(' + U.cpp(o.price_cpp) + ' per ' + one + ')</span>' : '') +
        ' · your cut <input type="number" step="0.5" min="0" max="90" value="' + m + '" data-m> % → offer the seller US$ <input inputmode="decimal" value="' + sellTotal + '" data-st> ' +
        (qty ? '<span class="muted" data-sc>' + (sellCpp ? U.cpp(sellCpp) + ' per ' + one : '') + '</span>' : '') + ' <span class="muted" data-mm>You keep ' + money(Number(o.total_usd || 0) - sellTotal) + '</span></div>' +
        '<div style="font-size:.78rem;color:var(--t3);margin-top:6px">The green seller button opens WhatsApp with this price already written in.</div>' +
        (so ? '<div style="margin-top:6px;font-size:.82rem">Already offered to seller: <strong>' + priceText(so) + '</strong> · ' + U.ago(so.created_at) + '</div>' : '') + sellerAnswer(o) +
        '<div class="actions" style="margin-top:10px"><span class="muted" style="font-size:.8rem">Seller replied?</span>' + quickNoteBtns(o) +
          '<button class="btn danger sm" data-sold="' + l.id + '">Account is sold</button></div></div>' +
      '<div class="margin-box"><strong>This seller before</strong><div style="margin-top:6px">' + sellerHistory(l) + '</div></div>' +
      historyHtml(o, false) + noteBox(o);
    var acts = '<span class="muted" style="font-size:.8rem;align-self:center">Seller said yes? Answer the buyer:</span>' +
      '<button class="btn sm" data-respond="accept" data-o="' + o.id + '">Accept ' + money(o.total_usd) + '</button>' +
      '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Counter</a>' +
      '<button class="btn danger sm" data-respond="decline" data-o="' + o.id + '">Decline</button>';
    return '<div class="tcard" style="margin-top:0">' + body + '<div class="actions">' + acts + '</div></div>';
  }
  // Did the latest alert reach each member? (email sent / opened on the site) + chat count.
  function reachHtml(o) {
    var ns = (d.notifs || []).filter(function (n) { return n.offer_id === o.id; });
    function one(who, uid) {
      var n = ns.find(function (x) { return x.user_id === uid; });   // newest first
      if (!uid || !n) return '';
      var t = n.read_at ? '<span style="color:var(--green,#1a7f4b)">✓ seen ' + U.ago(n.read_at) + '</span>'
        : n.emailed_at ? 'emailed ' + U.ago(n.emailed_at) + ', <strong>not seen yet</strong>'
        : '<strong style="color:#b42318">not emailed</strong>';
      return '<span>' + who + ': ' + t + '</span>';
    }
    var chat = (d.dealMsgs || []).filter(function (m) { return m.offer_id === o.id; }).length;
    return one('Buyer', o.buyer_id) + one('Seller', isHouse(o) ? null : o.seller_id) + (chat ? '<span>' + chat + ' chat message' + (chat > 1 ? 's' : '') + '</span>' : '');
  }
  // One line per buyer offer on Home; click to open the offer in place.
  function offerRow(o) {
    var l = d.lById[o.listing_id] || {}, b = buyerOf(o), s = contactOf(l), unit = unitOf(l), open = openOffer === o.id;
    var last = d.events.filter(function (e) { return e.offer_id === o.id && e.actor_id === o.buyer_id; })[0];
    var house = isHouse(o);
    var unl = o.unlock_status === 'paid' ? 'Unlock fee paid' : o.unlock_status === 'waived' ? 'Unlock waived' : o.unlock_status === 'pending' ? 'Buyer opened payment' : 'Unlock not paid yet';
    var badge = o.status === 'accepted' ? (house ? ['green', 'Deal agreed: arrange payment'] : [o.unlock_status === 'paid' || o.unlock_status === 'waived' ? 'green' : 'gold', 'Member deal agreed · ' + unl]) : !house ? ['grey', o.awaiting === o.buyer_id ? 'Direct: waiting for buyer' : 'Direct: waiting for seller'] : last && last.action === 'counter' ? ['gold', 'Buyer countered'] : ['gold', 'New offer'];
    var so = lastSellerOffer(l.id, o.created_at), ans = (d.adNotes || []).find(function (x) { return x.offer_id === o.id && x.kind !== 'note'; });
    var step = !house ? (o.status === 'accepted' ? 'Unlock fee ' + money(Number(o.unlock_fee_usd) || U.fee(o.total_usd)) : '')
      : o.status === 'accepted' ? '' : ans ? NOTE_KIND[ans.kind] + (ans.total_usd ? ' ' + money(ans.total_usd) : '') : so ? 'Seller asked ' + U.ago(so.created_at) + ', no answer yet' : 'Seller not asked yet';
    return '<div class="arow' + (open ? ' open' : '') + '" id="of-' + o.id + '">' +
      '<div class="arow-h" data-otoggle="' + o.id + '"><div class="arow-t"><div><span class="chip ' + badge[0] + '">' + badge[1] + '</span> <strong>' + U.esc(b.name || 'Buyer') + ' offers ' + money(o.total_usd) + '</strong> for ' +
        (o.quantity ? U.num(o.quantity) + ' ' : '') + U.esc(l.programme || '?') + ' ' + (o.kind === 'whole_account' ? 'account' : unit) + '<span class="ref">' + offerRef(o) + '</span></div>' +
        '<div class="arow-s"><span>Seller: <strong>' + U.esc(s.name || '—') + '</strong>' + (s.phone ? ' · ' + U.esc(s.phone) : '') + '</span>' + (step ? '<span>' + step + '</span>' : '') + '<span>' + U.ago(o.updated_at) + '</span>' + reachHtml(o) + '</div></div>' +
        '<div class="arow-go">' + (house && o.status !== 'accepted' && waNum(s.phone) && l.sale_state !== 'sold' ? '<a class="btn wa sm" href="#" data-sendwa="' + o.id + '" title="Opens WhatsApp with the message ready">WhatsApp seller ' + money(sellerPrice(o)) + '</a> ' : '') +
          (o.status === 'open' ? '<button class="btn danger sm" data-respond="decline" data-o="' + o.id + '">Decline</button> ' : '') +
          '<span class="btn ' + (open ? 'ol' : '') + ' sm">' + (open ? 'Close' : 'Open') + '</span></div></div>' +
      (open ? '<div class="arow-body">' + (o.status === 'accepted' ? dealCard({ o: o, l: l }) : house ? offerCard({ o: o, l: l }) : directCard(o, l)) +
        '<div style="margin-top:8px;font-size:.8rem"><a href="#ad=' + l.id + '" data-adfile="' + l.id + '" class="lnk">Open the full ad file for ' + listRef(l) + ' →</a></div></div>' : '') + '</div>';
  }
  // An open direct deal: just who and the history (the members answer on the deal page).
  function directCard(o, l) {
    var b = buyerOf(o), s = contactOf(l);
    return '<div class="tcard" style="margin-top:0">' + whoGrid([['Buyer', contactHtml(b)], ['Seller', contactHtml(s)]]) + historyHtml(o, false) + noteBox(o) +
      '<div class="actions"><a class="btn ol sm" href="/deal.html?id=' + o.id + '">Open deal page</a></div></div>';
  }
  function dealCard(it) {
    var o = it.o, l = it.l, b = buyerOf(o), s = contactOf(l), unit = unitOf(l), so = lastSellerOffer(l.id, o.created_at);
    if (!isHouse(o)) {
      var fee = Number(o.unlock_fee_usd) || U.fee(o.total_usd), paidU = o.unlock_status === 'paid' || o.unlock_status === 'waived', unl = o.unlock_status === 'paid' ? 'Paid' : o.unlock_status === 'waived' ? 'Unlocked free' : o.unlock_status === 'pending' ? 'Buyer opened the payment page' : 'Not paid yet';
      var wB = waLink(b.phone, 'Hi ' + firstName(b.name) + ', your price for ' + l.programme + ' (deal ' + offerRef(o) + ') is agreed. To get the seller\'s WhatsApp and email, tap "Unlock contact details" (' + money(fee) + ') on your deal page: ' + location.origin + '/deal.html?id=' + o.id);
      var bodyD = whoGrid([
        ['Agreed price (between members)', '<strong>' + money(o.total_usd) + '</strong>'],
        ['Unlock fee (buyer pays you)', '<strong>' + money(fee) + '</strong><br><span class="muted">' + U.esc(unl) + (o.unlocked_at ? ' · ' + U.ago(o.unlocked_at) : '') + '</span>'],
        ['Buyer', contactHtml(b)], ['Seller', contactHtml(s)]
      ]) + historyHtml(o, false) + noteBox(o);
      var actsD = (!paidU && wB ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + wB + '">WhatsApp buyer: unlock reminder</a>' : '') +
        (!paidU ? '<button class="btn sm" data-unlock="paid" data-o="' + o.id + '">Mark fee paid</button><button class="btn ol sm" data-unlock="waived" data-o="' + o.id + '">Unlock free</button>' : '') +
        '<button class="btn sm" data-dealst="completed" data-o="' + o.id + '">Mark completed</button>' +
        '<button class="btn danger sm" data-dealst="cancelled" data-o="' + o.id + '">Cancel deal</button>' +
        '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Open</a>';
      return card('money', '', 'Member deal agreed: ' + U.esc(l.programme || '?') + ' · ' + money(o.total_usd), offerRef(o), o.updated_at, bodyD, actsD);
    }
    var q = l.quote_id ? d.qById[l.quote_id] : null;
    var waB = waLink(b.phone, 'Hi ' + firstName(b.name) + ', your AirMilesHK Marketplace deal ' + offerRef(o) + ' is agreed: ' + (o.quantity ? U.num(o.quantity) + ' ' + l.programme + ' ' + unit + ' for ' : l.programme + ' for ') + money(o.total_usd) + '. Here is how to pay: ');
    var waS = waLink(s.phone, 'Hi ' + firstName(s.name) + ', good news: AirMilesHK has a buyer for your ' + l.programme + '. As agreed, we pay you ' + (so ? priceText(so) : '[amount]') + (o.quantity ? ' for ' + U.num(o.quantity) + ' ' + unit : '') + '. Next step: ');
    var body = whoGrid([
      ['Buyer pays you', '<strong>' + money(o.total_usd) + '</strong>' + (o.quantity ? '<br>' + U.num(o.quantity) + ' ' + unit : '')],
      ['You pay the seller', so ? '<strong>' + priceText(so) + '</strong><br><span class="muted">You keep ' + (so.total_usd ? money(Number(o.total_usd) - Number(so.total_usd)) : '—') + '</span>' : '<span class="muted">No seller offer logged</span>'],
      ['Buyer', contactHtml(b)]
    ]) + historyHtml(o, false) + noteBox(o);
    var acts = (waB ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + waB + '">WhatsApp buyer: payment</a>' : '<span class="chip grey">Buyer has no WhatsApp</span>') +
      (waS ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + waS + '">WhatsApp seller</a>' : '') + agreeBtn(q) +
      '<button class="btn sm" data-dealst="completed" data-o="' + o.id + '">Mark completed</button>' +
      '<button class="btn danger sm" data-dealst="cancelled" data-o="' + o.id + '">Cancel deal</button>' +
      '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Open</a>';
    return card('money', '', 'Deal agreed, arrange payment: ' + U.esc(l.programme || '?') + ' · ' + money(o.total_usd), offerRef(o), o.updated_at, body, acts);
  }
  function agreeCard(it) {
    var q = it.q;
    return card('check', it.key, 'Agreement not signed yet: ' + U.esc(q.name || '—') + ' · ' + U.esc(q.programme), quoteRef(q), q.agreement_sent_at,
      whoGrid([['Seller', contactHtml({ name: q.name, phone: q.phone, email: q.email })], ['Sent', U.ago(q.agreement_sent_at)]]), agreeBtn(q));
  }

  function render() {
    if (!d) return;
    var q = U.$('#search').value.trim().toLowerCase(), st = U.$('#status-filter').value, head, body, rows;
    function hit() { return !q || Array.prototype.join.call(arguments, ' ').toLowerCase().indexOf(q) >= 0; }
    U.$('#cards').classList.toggle('hide', tab !== 'home'); U.$('#tbl-wrap').classList.toggle('hide', tab === 'home');
    if (tab === 'home') { renderHome(hit, st); wire([]); return; }

    if (tab === 'agreements') {
      var signedRows = st === 'pending' ? [] : d.agreements.filter(function (a) { return hit(a.full_name, a.phone, a.email, a.programme, a.ref, a.account_number); })
        .map(function (a) { return { at: a.created_at, a: a }; });
      var pendRows = st === 'signed' ? [] : d.agrPending.filter(function (x) { return hit(x.name, x.phone, x.email, x.programme, quoteRef(x)); })
        .map(function (x) { return { at: x.agreement_sent_at, q: x }; });
      rows = signedRows.concat(pendRows).sort(function (x, y) { return x.at < y.at ? 1 : -1; });
      head = ['Date', 'Name', 'Programme', 'Ref', 'Quantity', 'Price agreed', 'Status', ''];
      body = rows.map(function (r) {
        if (r.a) { var a = r.a;
          return '<tr><td>' + U.date(a.created_at) + '<div class="muted" style="font-size:.72rem">' + new Date(a.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '</div></td>' +
            '<td><strong>' + U.esc(a.full_name) + '</strong><div class="muted" style="font-size:.78rem">' + U.esc(a.phone) + '</div></td><td>' + U.esc(a.programme) + '</td>' +
            '<td style="font-family:JetBrains Mono,monospace;font-size:.78rem">' + U.esc(a.ref || '—') + '</td><td>' + U.num(a.quantity) + '</td><td>' + U.esc(a.price_agreed) + '</td>' +
            '<td><span class="chip green">Signed</span></td><td><a class="btn ol sm" href="/agreement.html?id=' + a.id + '" target="_blank">View / PDF →</a></td></tr>'; }
        var x = r.q;
        return '<tr><td>' + U.date(x.agreement_sent_at) + '</td><td><strong>' + U.esc(x.name || '—') + '</strong><div class="muted" style="font-size:.78rem">' + U.esc(x.phone || '') + '</div></td><td>' + U.esc(x.programme) + '</td>' +
          '<td style="font-family:JetBrains Mono,monospace;font-size:.78rem">' + quoteRef(x) + '</td><td>' + U.num(x.balance) + '<div class="muted" style="font-size:.72rem">balance</div></td><td>—</td>' +
          '<td><span class="chip gold">Not signed</span></td><td>' + agreeBtn(x) + '</td></tr>';
      });
      if (!rows.length) body = ['<tr><td colspan="8" class="muted" style="text-align:center;padding:30px">No agreements yet.</td></tr>'];
      rowsForCsv = [['type', 'date', 'name', 'phone', 'email', 'programme', 'account_number', 'ref', 'quantity', 'price_agreed', 'status']].concat(rows.map(function (r) {
        return r.a ? ['agreement', r.a.created_at, r.a.full_name, r.a.phone, r.a.email, r.a.programme, r.a.account_number, r.a.ref, r.a.quantity, r.a.price_agreed, 'signed']
                   : ['quote', r.q.agreement_sent_at, r.q.name, r.q.phone, r.q.email, r.q.programme, '', quoteRef(r.q), '', '', 'pending'];
      }));
    } else if (tab === 'ads') {
      var wk = Date.now() - 7 * 864e5;
      rows = d.listings.filter(function (l) {
        var c = contactOf(l), ss = l.sale_state || 'available', qq = l.quote_id ? d.qById[l.quote_id] : null;
        if (st === 'live' && (l.status !== 'active' || ss === 'sold')) return false;
        if ((st === 'under_offer' || st === 'sold') && !(l.status === 'active' && ss === st)) return false;
        if (['pending', 'paused', 'removed'].indexOf(st) >= 0 && l.status !== st) return false;
        if (st === 'check' && d.checkDue.indexOf(l) < 0) return false;
        if (st === 'unsigned' && !(qq && qq.agreement_sent_at && !d.agrByQuote[qq.id])) return false;
        return hit(l.programme, c.name, c.phone, c.email, c.ref, listRef(l), l.notes);
      }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
      head = ['Ad', 'Buyer offers', 'Seller asked', 'Seller (private)', 'Status', 'Confirmed', 'Agreement / our offer', st === 'check' ? '<button class="btn ol sm" type="button" id="run-check" title="Normally runs by itself every Monday 10:00 HK time">Send check emails now</button>' : ''];
      body = rows.map(function (l) {
        var qq = l.quote_id ? d.qById[l.quote_id] : null, unit = unitOf(l), so = lastSellerOffer(l.id);
        var asked = l.managed && qq ? (qq.price_mode === 'fixed' ? (qq.price_cpp ? U.cpp(qq.price_cpp) : qq.whole_price_usd ? money(qq.whole_price_usd) + ' whole' : 'Fixed') : 'Open to offers') : U.priceLine(l).v;
        var opts = [l.sell_partial ? 'Partial' + (l.min_per_deal ? ' (min ' + U.short(l.min_per_deal) + ')' : '') : '', l.sell_whole ? 'Whole' : '', l.offers_booking ? 'Books' : ''].filter(Boolean).join(', ');
        var stHtml = U.statusChip(l.status) + (l.status === 'active' ? '<div style="margin-top:6px"><select class="f-select" style="padding:5px 28px 5px 8px;font-size:.78rem;min-width:120px" data-salesel="' + l.id + '">' +
          [['available', 'Available'], ['under_offer', 'Under offer'], ['sold', 'Sold']].map(function (o) { return '<option value="' + o[0] + '"' + ((l.sale_state || 'available') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' : '');
        var c = contactOf(l), wa = waLink(c.phone, 'Hi ' + firstName(c.name) + ', this is AirMilesHK about your ' + l.programme + ' (' + U.num(l.balance) + ' ' + unit + ').');
        var lo = d.offers.filter(function (o) { return o.listing_id === l.id; });
        var loWait = lo.filter(function (o) { return (o.status === 'open' && o.awaiting !== o.buyer_id) || o.status === 'accepted'; }).length;
        var offCell = lo.length ? '<a href="#ad=' + l.id + '" data-adfile="' + l.id + '" class="chip' + (loWait ? ' gold' : '') + '" style="text-decoration:none">' + lo.length + ' offer' + (lo.length === 1 ? '' : 's') + (loWait ? ' · ' + loWait + ' for you' : '') + '</a>' : '<span class="muted">—</span>';
        var acts = '<a class="btn sm" href="#ad=' + l.id + '" data-adfile="' + l.id + '">Open ad file</a>' + (l.status === 'pending' ? approveBtns(l) : l.status === 'removed' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="active">Restore</button>'
            : (l.status === 'active' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="paused">Pause</button>' : l.status === 'paused' ? '<button class="btn sm" data-l="' + l.id + '" data-st="active">Make live</button>' : '') +
              '<button class="btn danger sm" data-l="' + l.id + '" data-st="removed">Remove</button>') +
          (d.checkDue.indexOf(l) >= 0 ? '<button class="btn sm" data-confirm="' + l.id + '">Still available</button>' : '') +
          (wa ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') +
          (qq && !qq.phone ? '<button class="btn ol sm" data-qphone="' + qq.id + '">Add phone</button>' : '') +
          (l.managed && qq && l.status !== 'removed' ? '<button class="btn ol sm" data-convert="' + qq.id + '" title="Move this ad to the customer\'s own member account">Switch to member</button>' : '');
        return '<tr><td>' + adLine(l) + '<div class="muted" style="font-size:.75rem">' + U.date(l.created_at) + (l.managed ? ' · Private seller' : ' · Member ad') +
            (qq && qq.source === 'mainsite' ? ' · airmileshk.com' : qq && qq.source === 'admin' ? ' · added by you' : '') + (opts ? ' · ' + U.esc(opts) : '') + '</div></td>' +
          '<td>' + offCell + '</td><td style="font-size:.82rem">' + U.esc(asked) + '</td><td style="font-size:.82rem">' + contactHtml(c, { waNote: l.status === 'pending' }) + '</td><td>' + stHtml + '</td>' +
          '<td style="font-size:.82rem">' + (l.confirmed_at ? U.ago(l.confirmed_at) : '<span class="muted">Never</span>') + (c.email && l.status === 'active' ? '<div class="muted" style="font-size:.72rem">Emailed weekly' + (l.check_reminders ? ' · ' + l.check_reminders + ' unanswered' : '') + '</div>' : '') + '</td>' +
          '<td style="font-size:.82rem">' + agreeBtn(qq) + (so ? '<div class="muted" style="margin-top:4px">Our offer: ' + priceText(so) + ' · ' + U.ago(so.created_at) + '</div>' : '') + '</td>' +
          '<td><div class="actions">' + acts + '</div></td></tr>';
      });
      rowsForCsv = [['ad', 'created', 'programme', 'balance', 'status', 'sale_state', 'private_seller', 'contact_name', 'contact_phone', 'contact_email', 'quote_ref', 'confirmed_at']].concat(rows.map(function (l) {
        var c = contactOf(l); return [listRef(l), l.created_at, l.programme, l.balance, l.status, l.sale_state || 'available', !!l.managed, c.name, c.phone, c.email, c.ref, l.confirmed_at];
      }));

    } else if (st === 'brokers') {
      rows = d.brokers.filter(function (s) { return hit(s.email, s.name, s.company, s.whatsapp, (s.programmes || []).join(' ')); });
      head = ['Signed up', 'Name / company', 'Contact', 'Wants', 'Gets', 'Sent', '<button class="btn ol sm" type="button" id="run-digest" title="Normally goes out by itself every Monday 09:00 HK time">Send weekly list now</button>'];
      body = rows.map(function (s) {
        var wa = String(s.whatsapp || '').replace(/\D/g, '');
        var wants = [(s.programmes || []).length ? (s.programmes.length > 4 ? s.programmes.slice(0, 4).join(', ') + ' +' + (s.programmes.length - 4) : s.programmes.join(', ')) : 'All programmes',
          s.min_balance ? 'min ' + U.short(s.min_balance) : '', s.max_cpp ? 'max ' + U.cpp(s.max_cpp) : ''].filter(Boolean).join(' · ');
        var state = !s.confirmed_at ? '<span class="chip">Not confirmed</span>' : !s.active ? '<span class="chip red">Unsubscribed</span>' : '';
        return '<tr><td>' + U.date(s.created_at) + '</td>' +
          '<td><strong>' + U.esc(s.name || '—') + '</strong> <span class="chip ' + (s.role === 'buyer' ? 'navy' : 'gold') + '">' + (s.role === 'buyer' ? 'Buyer' : 'Broker') + '</span>' + (s.company ? '<div class="muted">' + U.esc(s.company) + '</div>' : '') + '</td>' +
          '<td style="font-size:.82rem"><a href="mailto:' + U.esc(s.email) + '">' + U.esc(s.email) + '</a>' + (s.whatsapp ? '<div>' + (wa.length >= 7 ? '<a target="_blank" rel="noopener" href="https://wa.me/' + wa + '">' + U.esc(s.whatsapp) + '</a>' : U.esc(s.whatsapp)) + '</div>' : '') + '</td>' +
          '<td style="font-size:.82rem">' + U.esc(wants) + '</td><td style="font-size:.82rem">' + (state || [s.instant ? 'Instant' : '', s.weekly ? 'Weekly' : ''].filter(Boolean).join(' + ')) + '</td>' +
          '<td style="font-size:.82rem">' + (s.alerts_sent || 0) + ' alerts' + (s.last_digest_at ? '<div class="muted">List ' + U.ago(s.last_digest_at) + '</div>' : '') + '</td>' +
          '<td><button class="btn danger sm" data-delsub="' + s.id + '">Delete</button></td></tr>';
      });
      if (d.brokersErr) body = ['<tr><td colspan="7"><div class="note gold">Broker alerts are not switched on yet (' + U.esc(d.brokersErr) + ').</div></td></tr>'];
      rowsForCsv = [['email', 'name', 'company', 'whatsapp', 'role', 'programmes', 'min_balance', 'max_cpp', 'instant', 'weekly', 'confirmed_at', 'active', 'alerts_sent', 'created_at']].concat(rows.map(function (s) {
        return [s.email, s.name, s.company, s.whatsapp, s.role, (s.programmes || []).join('; '), s.min_balance, s.max_cpp, s.instant, s.weekly, s.confirmed_at, s.active, s.alerts_sent, s.created_at];
      }));

    } else {
      rows = d.profiles.filter(function (p) {
        if (st === 'suspended' && !p.is_suspended) return false;
        if (st === 'admin' && !p.is_admin) return false;
        if ((st === 'seller' || st === 'buyer') && p.role !== st && p.role !== 'both') return false;
        return hit(p.full_name, p.display_name, p.email, p.whatsapp, p.country);
      });
      head = ['Joined', 'Name', 'Contact', 'Country', 'Role', 'Ads', 'Offers made', ''];
      body = rows.map(function (p) {
        var nl = d.listings.filter(function (l) { return l.seller_id === p.id && l.status !== 'removed' && !l.managed; }).length;
        var nd = d.offers.filter(function (o) { return o.buyer_id === p.id; }).length;
        return '<tr><td>' + U.date(p.created_at) + '</td><td><strong>' + U.esc(p.full_name || p.display_name) + '</strong><div class="muted">' + U.esc(p.display_name) + '</div>' +
          (p.is_admin ? ' <span class="chip gold">Admin</span>' : '') + (p.is_suspended ? ' <span class="chip red">Suspended</span>' : '') + '</td>' +
          '<td style="font-size:.82rem">' + contactHtml({ name: '', phone: p.whatsapp, email: p.email }).replace('<strong>—</strong>', '') + '</td><td>' + U.esc(p.country) + '</td><td>' + U.esc(p.role) + '</td><td>' + nl + '</td><td>' + nd + '</td>' +
          '<td>' + (p.id === ctx.user.id ? '' : '<button class="btn ' + (p.is_suspended ? 'ol' : 'danger') + ' sm" data-u="' + p.id + '" data-v="' + (!p.is_suspended) + '">' + (p.is_suspended ? 'Unsuspend' : 'Suspend') + '</button>') + '</td></tr>';
      });
      rowsForCsv = [['id', 'joined', 'display_name', 'full_name', 'email', 'whatsapp', 'country', 'role', 'is_admin', 'is_suspended']].concat(rows.map(function (p) {
        return [p.id, p.created_at, p.display_name, p.full_name, p.email, p.whatsapp, p.country, p.role, p.is_admin, p.is_suspended];
      }));
    }
    U.$('#tbl thead').innerHTML = '<tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>';
    U.$('#tbl tbody').innerHTML = body.length ? body.join('') : '<tr><td colspan="' + head.length + '" class="muted" style="text-align:center;padding:28px">Nothing here.</td></tr>';
    wire(rows);
  }

  /* ── Buttons ── */
  function sellerOfferFrom(oid) {
    var o = d.oById[oid], l = d.lById[o.listing_id] || {}, box = U.$('[data-mbox="' + oid + '"]');
    var total = box ? U.parseDec(U.$('[data-st]', box).value) : sellerPrice(o), qty = o.quantity || l.balance;
    var cpp = total && qty ? Math.round(total / qty * 100 * 1000) / 1000 : null;
    return { o: o, l: l, total: total, qty: qty, cpp: cpp, unit: unitOf(l), c: contactOf(l) };
  }
  function sellerText(x) {
    var what = x.o.kind === 'whole_account' || !x.o.quantity ? 'your ' + x.l.programme + ' account (' + U.num(x.l.balance) + ' ' + x.unit + ')' : U.num(x.o.quantity) + ' ' + x.l.programme + ' ' + x.unit;
    return 'Hi ' + firstName(x.c.name) + ', this is AirMilesHK. Is ' + what + ' still available? ' +
      'We have a buyer. Would you take ' + money(x.total) + (x.cpp ? ' (' + U.cpp(x.cpp) + ' per ' + x.unit.replace(/s$/, '') + ')' : '') + '? ' +
      'We pay you once the transfer is done. Ref ' + listRef(x.l) + '.';
  }
  async function logSellerOffer(x, how) {
    try { await API.adminLogSellerOffer({ listing_id: x.l.id, quantity: x.qty || x.l.balance, total_usd: x.total, price_cpp: x.cpp, message: how + ' · for ' + offerRef(x.o) }); }
    catch (e) { U.toast('Offer sent, but not saved: ' + e.message, true); }
  }
  function wire(rows) {
    var root = tab === 'home' ? U.$('#cards') : U.$('#tbl');
    function $$(s) { return U.$$(s, root); }
    $$('[data-adfile]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); openAdFile(a.dataset.adfile); }; });
    $$('[data-otoggle]').forEach(function (h) {
      h.onclick = function (e) {
        if (e.target.closest('a,button,select,input,textarea')) return;
        openOffer = openOffer === h.dataset.otoggle ? null : h.dataset.otoggle; openAd = null;
        history.replaceState(null, '', openOffer ? '#offer=' + openOffer : '#home'); render();
        var el = openOffer && document.getElementById('of-' + openOffer); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' });
      };
    });
    $$('[data-toggle]').forEach(function (h) {
      h.onclick = function (e) { if (e.target.closest('a,button,select,input,textarea')) return; if (openAd === h.dataset.toggle) closeAdFile(); else openAdFile(h.dataset.toggle); };
    });
    $$('[data-sold]').forEach(function (b) {
      b.onclick = async function () {
        var l = d.lById[b.dataset.sold], n = d.offers.filter(function (o) { return o.listing_id === l.id && o.status === 'open'; }).length;
        if (!confirm('Mark ' + l.programme + ' ' + U.num(l.balance) + ' as SOLD?' + (n ? '\n\n' + n + ' open offer' + (n === 1 ? '' : 's') + ' will be declined and each buyer is told the account has been sold.' : ''))) return;
        U.btnBusy(b, true, '…');
        try { var k = await API.adminMarkSold(l.id, ''); U.toast('Marked sold' + (k ? ' · ' + k + ' offer' + (k === 1 ? '' : 's') + ' declined' : '')); load(); }
        catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
      };
    });
    $$('[data-onote]').forEach(function (b) {
      b.onclick = async function () {
        var o = d.oById[b.dataset.onote], inp = U.$('[data-onote-in="' + o.id + '"]', root), msg = inp ? inp.value.trim() : '';
        if (!msg) return U.toast('Write the note first.', true);
        U.btnBusy(b, true, '…');
        try { await API.adminAddAdNote({ listing_id: o.listing_id, kind: 'note', offer_id: o.id, message: msg }); U.toast('Note saved'); load(); }
        catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
      };
    });
    $$('[data-qnote]').forEach(function (b) {
      b.onclick = async function () {
        var o = d.oById[b.dataset.o], kind = b.dataset.qnote, box = U.$('[data-mbox="' + o.id + '"]'), so = lastSellerOffer(o.listing_id, o.created_at);
        var amt = kind === 'seller_yes' ? (so && so.total_usd ? Number(so.total_usd) : box ? U.parseDec(U.$('[data-st]', box).value) : null) : null;
        var msg = prompt((kind === 'seller_yes' ? 'Seller agreed' + (amt ? ' to ' + money(amt) : '') : 'Seller said no') + ' for ' + offerRef(o) + '. Anything to add? (optional)', '');
        if (msg === null) return;
        try { await API.adminAddAdNote({ listing_id: o.listing_id, kind: kind, total_usd: amt, offer_id: o.id, message: msg }); U.toast('Saved'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
    $$('[data-addnote]').forEach(function (b) {
      b.onclick = async function () {
        var p = { listing_id: b.dataset.addnote, kind: U.$('#an-kind').value, total_usd: U.parseDec(U.$('#an-total').value) || null, offer_id: U.$('#an-offer').value || null, message: U.$('#an-msg').value };
        U.btnBusy(b, true, 'Saving…');
        try { await API.adminAddAdNote(p); U.toast('Saved'); load(); } catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
      };
    });
    $$('[data-delnote]').forEach(function (a) {
      a.onclick = async function (e) { e.preventDefault(); if (!confirm('Delete this note?')) return; try { await API.adminDeleteAdNote(Number(a.dataset.delnote)); load(); } catch (x) { U.toast(x.message, true); } };
    });
    // Margin calculator: margin % ↔ price to the seller.
    $$('[data-mbox]').forEach(function (box) {
      var o = d.oById[box.dataset.mbox], l = d.lById[o.listing_id] || {}, qty = o.quantity || l.balance, unit = unitOf(l), bt = Number(o.total_usd || 0);
      var mi = U.$('[data-m]', box), ti = U.$('[data-st]', box), sc = U.$('[data-sc]', box), mm = U.$('[data-mm]', box);
      function show(t) { if (sc && qty && t) sc.textContent = U.cpp(Math.floor(t / qty * 100 * 1000) / 1000) + ' per ' + unit.replace(/s$/, ''); mm.textContent = 'You keep ' + money(bt - (t || 0)); }
      mi.oninput = function () { var m = parseFloat(mi.value); if (isNaN(m)) return; localStorage.setItem(MARGIN_KEY, m); var t = Math.floor(bt * (1 - m / 100)); ti.value = t; show(t); };
      ti.oninput = function () { var t = U.parseDec(ti.value); if (!t) return; mi.value = Math.round((1 - t / bt) * 1000) / 10; show(t); };
    });
    $$('[data-sendwa]').forEach(function (a) {
      a.onclick = async function (e) {
        e.preventDefault(); var x = sellerOfferFrom(a.dataset.sendwa); if (!x.total) return U.toast('Enter the price for the seller.', true);
        var url = waLink(x.c.phone, sellerText(x)); if (!url) return U.toast('The seller has no valid phone number.', true);
        window.open(url, '_blank', 'noopener'); await logSellerOffer(x, 'WhatsApp'); U.toast('Offer to seller saved'); load();
      };
    });
    $$('[data-sendmail]').forEach(function (a) {
      a.onclick = async function (e) {
        e.preventDefault(); var x = sellerOfferFrom(a.dataset.sendmail); if (!x.total) return U.toast('Enter the price for the seller.', true);
        location.href = 'mailto:' + encodeURIComponent(x.c.email) + '?subject=' + encodeURIComponent('AirMilesHK offer for your ' + x.l.programme) + '&body=' + encodeURIComponent(sellerText(x));
        await logSellerOffer(x, 'Email'); load();
      };
    });
    $$('[data-respond]').forEach(function (b) {
      b.onclick = async function () {
        var o = d.oById[b.dataset.o], act = b.dataset.respond;
        if (act === 'accept' && !confirm('Accept the buyer\'s ' + money(o.total_usd) + ' for ' + offerRef(o) + '?\n\nOnly do this once the seller has agreed your price. The buyer is told the deal is agreed.')) return;
        if (act === 'decline' && !confirm('Decline ' + offerRef(o) + '? The buyer is told.')) return;
        U.btnBusy(b, true, '…');
        try { await API.respondOffer({ offer_id: o.id, action: act, message: '' }); U.toast(act === 'accept' ? 'Accepted: now arrange payment' : 'Declined'); load(); }
        catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
      };
    });
    $$('[data-dealst]').forEach(function (b) {
      b.onclick = async function () {
        var o = d.oById[b.dataset.o], v = b.dataset.dealst;
        var note = prompt(v === 'completed' ? 'Mark ' + offerRef(o) + ' as completed (paid and delivered). Optional note:' : 'Cancel ' + offerRef(o) + '? Optional reason (the buyer sees it):', '');
        if (note === null) return;
        try { await API.adminUpdateOffer(o.id, v, note); if (v === 'completed') { var l = d.lById[o.listing_id]; if (l && o.kind === 'whole_account') await API.setSaleState(l.id, 'sold').catch(function () {}); } U.toast(v === 'completed' ? 'Deal completed' : 'Deal cancelled'); load(); }
        catch (e) { U.toast(e.message, true); }
      };
    });
    $$('[data-unlock]').forEach(function (b) {
      b.onclick = async function () {
        var o = d.oById[b.dataset.o], v = b.dataset.unlock;
        if (!confirm(v === 'paid' ? 'Mark the unlock fee for ' + offerRef(o) + ' as paid? Both sides will see each other\'s contact details.' : 'Unlock ' + offerRef(o) + ' for free? Both sides will see each other\'s contact details.')) return;
        try { await API.adminSetUnlock(o.id, v); U.toast('Contact details unlocked'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
    $$('[data-hide]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); hide(a.dataset.hide); d.todo = buildTodo(); render(); }; });
    $$('a[data-agree]').forEach(function (a) {
      a.addEventListener('click', function () { API.adminMarkAgreementSent(a.dataset.agree).then(function () { var q = d.qById[a.dataset.agree]; if (q) q.agreement_sent_at = new Date().toISOString(); }).catch(function () {}); });
    });
    $$('select[data-salesel]').forEach(function (s) {
      s.onchange = async function () {
        try { await API.setSaleState(s.dataset.salesel, s.value); U.toast(s.value === 'sold' ? 'Marked as sold' : s.value === 'under_offer' ? 'Marked under offer' : 'Marked available'); load(); }
        catch (e) { U.toast(e.message, true); }
      };
    });
    $$('[data-sale]').forEach(function (b) {
      b.onclick = async function () { try { await API.setSaleState(b.dataset.sale, b.dataset.v); U.toast('Marked as sold'); load(); } catch (e) { U.toast(e.message, true); } };
    });
    $$('[data-confirm]').forEach(function (b) {
      b.onclick = async function () { try { await API.adminConfirmListing(b.dataset.confirm); U.toast('Marked as still available'); load(); } catch (e) { U.toast(e.message, true); } };
    });
    $$('[data-delsub]').forEach(function (b) {
      b.onclick = async function () {
        if (!confirm('Delete this subscriber? They stop getting alerts and their settings are erased.')) return;
        try { await API.adminDeleteSubscriber(b.dataset.delsub); U.toast('Deleted'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
    var rd = U.$('#run-digest');
    if (rd) rd.onclick = async function () {
      if (!confirm('Email the weekly list to every active subscriber now?\n\nIt also goes out by itself every Monday at 09:00 Hong Kong time.')) return;
      U.btnBusy(rd, true, 'Sending…');
      try { var r = await API.adminSendBrokerDigest(); alert('Done.\n\nEmails sent: ' + r.emails + '\nAvailable ads on the marketplace: ' + r.available_ads + (r.demo ? '\n\n(Demo mode: no emails were actually sent.)' : '')); load(); }
      catch (e) { U.toast(e.message, true); U.btnBusy(rd, false); }
    };
    var rc = U.$('#run-check');
    if (rc) rc.onclick = async function () {
      if (!confirm('Send the "still available?" email to every seller with an email now?\n\nIt also goes out by itself every Monday at 10:00 Hong Kong time, so only do this if you need it today.')) return;
      U.btnBusy(rc, true, 'Sending…');
      try {
        var r = await API.adminRunListingChecks();
        alert('Done.\n\nEmailed: ' + r.sellers_emailed + ' sellers (' + r.ads_emailed + ' ads)\nPaused for no answer: ' + r.paused + '\nPhone-only ads to check here: ' + r.phone_only +
          (r.email_enabled ? '' : '\n\n(Demo mode: no emails were actually sent.)'));
        load();
      } catch (e) { U.toast(e.message, true); U.btnBusy(rc, false); }
    };
    var all = U.$('#approve-all');
    if (all) all.onclick = async function () {
      var ids = rows.map(function (l) { return l.id; }), done = 0;
      if (!confirm('Approve all ' + ids.length + ' ads? They go live for buyers straight away.')) return;
      U.btnBusy(all, true, 'Approving…');
      for (var i = 0; i < ids.length; i++) { try { await API.adminSetListingStatus(ids[i], 'active'); done++; } catch (e) { U.toast(e.message, true); break; } }
      U.toast('Approved ' + done + ' ad' + (done === 1 ? '' : 's')); load();
    };
    $$('[data-l]').forEach(function (b) {
      b.onclick = async function () {
        if (b.dataset.st === 'removed' && b.dataset.closed) { if (!confirm('Remove this ad as no longer selling?')) return; } else
        if (b.dataset.st === 'removed' && !confirm(b.dataset.reject ? 'Reject this ad? It will never be shown to buyers.' : 'Remove this ad from the marketplace?')) return;
        var wasPending = (d.lById[b.dataset.l] || {}).status === 'pending';
        try { await API.adminSetListingStatus(b.dataset.l, b.dataset.st); U.toast(b.dataset.reject ? 'Ad rejected' : wasPending ? 'Approved: the ad is live' : 'Ad updated'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
    // Switch a private-seller ad to the customer's own member ad.
    $$('[data-convert]').forEach(function (b) {
      b.onclick = async function () {
        var q = d.qById[b.dataset.convert]; if (!q) return;
        var email = q.email;
        if (!email) { email = (prompt('Customer\'s email for ' + quoteRef(q) + '. They will get a sign-in link to manage the ad:', '') || '').trim(); if (!email) return; }
        var hasAccount = d.profiles.some(function (p) { return (p.email || '').toLowerCase() === email.toLowerCase(); });
        if (!confirm('Move the ' + q.programme + ' ad to ' + email + '\'s own member account?\n\n' +
          (hasAccount ? 'They already have an account; the ad moves there.' : 'We will email them a sign-in link to create their account and manage the ad.') + '\nBuyer offers still come to you.')) return;
        U.btnBusy(b, true, 'Switching…');
        try {
          if (email !== q.email) await API.adminSetQuoteEmail(q.id, email);
          if (!hasAccount) await API.quoteSignup(email, { full_name: q.name || '', display_name: (String(q.name || '').split(/\s+/)[0] || 'Member').slice(0, 40), whatsapp: q.phone || '', role: 'seller' });
          await API.adminConvertHouseListing(q.id);
          U.toast('Switched to a member ad'); load();
        } catch (e) { U.toast(e.message, true); U.btnBusy(b, false); }
      };
    });
    $$('[data-qphone]').forEach(function (b) {
      b.onclick = async function () {
        var q = d.qById[b.dataset.qphone]; if (!q) return;
        var phone = prompt('Seller\'s WhatsApp number for ' + quoteRef(q) + ' (with country code, e.g. +852 9123 4567):', ''); if (!phone) return;
        var name = q.name ? q.name : (prompt('Seller\'s name (optional):', '') || '');
        try { await API.adminUpdateQuoteContact(q.id, name, phone); U.toast('Saved'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
    $$('[data-u]').forEach(function (b) {
      b.onclick = async function () {
        var v = b.dataset.v === 'true';
        if (!confirm(v ? 'Suspend this member? They will not be able to list or make offers.' : 'Unsuspend this member?')) return;
        try { await API.adminSetSuspended(b.dataset.u, v); U.toast('Member updated'); load(); } catch (e) { U.toast(e.message, true); }
      };
    });
  }

  function setTab(t, filter) {
    tab = t; openAd = null; history.replaceState(null, '', '#' + t);

    U.$$('#tabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'); });
    U.$('#status-filter').innerHTML = STATUS[t].map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('');
    if (filter != null) U.$('#status-filter').value = filter;
    render();
  }

  /* ── Create ad (admin-posted, "Listed via AirMilesHK") ── */
  var af = { prog: U.$('#ad-prog'), other: U.$('#ad-other'), ptype: U.$('#ad-ptype'), bal: U.$('#ad-bal'), partial: U.$('#ad-partial'), min: U.$('#ad-min'),
             whole: U.$('#ad-whole'), book: U.$('#ad-book'), mode: U.$('#ad-mode'), cpp: U.$('#ad-cpp'), wp: U.$('#ad-wp'), elite: U.$('#ad-elite'),
             notes: U.$('#ad-notes'), sname: U.$('#ad-sname'), sphone: U.$('#ad-sphone') };
  af.prog.innerHTML = U.programmeOptions();
  function adSync() {
    U.$('#ad-other-row').classList.toggle('hide', af.prog.value !== '__other');
    U.$('#ad-price-row').classList.toggle('hide', af.mode.value !== 'fixed');
    af.min.classList.toggle('hide', !af.partial.checked);
  }
  U.$$('#ad-form input, #ad-form select').forEach(function (i) { i.addEventListener('change', adSync); });
  adSync();
  U.$('#new-ad-btn').onclick = function () { U.$('#ad-form').classList.toggle('hide'); af.prog.focus(); };
  U.$('#ad-close').onclick = function () { U.$('#ad-form').classList.add('hide'); };
  U.$('#ad-form').onsubmit = async function (e) {
    e.preventDefault();
    var msg = U.$('#ad-msg'), opt = af.prog.selectedOptions[0];
    var programme = af.prog.value === '__other' ? af.other.value.trim() : af.prog.value;
    var p = {
      programme: programme, programme_type: af.prog.value === '__other' ? af.ptype.value : (opt && opt.dataset.type) || 'other',
      balance: U.parseNum(af.bal.value), sell_partial: af.partial.checked, min_per_deal: af.partial.checked ? U.parseNum(af.min.value) : null,
      sell_whole: af.whole.checked, offers_booking: af.book.checked, price_mode: af.mode.value,
      price_cpp: af.mode.value === 'fixed' ? U.parseDec(af.cpp.value) : null, whole_price_usd: af.mode.value === 'fixed' ? U.parseDec(af.wp.value) : null,
      elite_status: af.elite.value.trim(), notes: af.notes.value.trim(), seller_name: af.sname.value.trim(), seller_phone: af.sphone.value.trim()
    };
    if (!programme) { msg.innerHTML = '<div class="note red mb">Choose a programme.</div>'; return; }
    if (!p.balance) { msg.innerHTML = '<div class="note red mb">Enter the balance.</div>'; return; }
    var btn = U.$('#ad-save'); U.btnBusy(btn, true, 'Publishing…');
    try {
      var id = await API.adminCreateListing(p);
      msg.innerHTML = '<div class="note green mb">Published: ' + U.esc(programme) + ' — ' + U.num(p.balance) + '. <a class="lnk" href="' + U.listingUrl(id) + '" target="_blank">View ad ↗</a></div>';
      if (U.$('#ad-keep').checked) { af.bal.value = ''; af.sname.value = ''; af.sphone.value = ''; af.bal.focus(); }
      else { U.$('#ad-form').reset(); af.prog.innerHTML = U.programmeOptions(); adSync(); }
      load();
    } catch (x) { msg.innerHTML = '<div class="note red mb">' + U.esc(x.message) + '</div>'; }
    U.btnBusy(btn, false);
  };


  U.$$('#tabs button').forEach(function (b) { b.onclick = function () { setTab(b.dataset.tab); }; });
  U.$('#search').oninput = render;
  U.$('#status-filter').onchange = render;
  U.$('#csv').onclick = function () {
    var csv = rowsForCsv.map(function (r) { return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'airmileshk-market-' + tab + '-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click();
  };
  var start = location.hash.replace('#', ''), mapped = OLD_TABS[start];
  var startAd = start.indexOf('ad=') === 0 ? start.slice(3) : null;
  if (start.indexOf('offer=') === 0) openOffer = start.slice(6);
  if (STATUS[start]) setTab(start); else if (mapped) setTab(mapped[0], mapped[1]); else setTab('home');
  await load();
  if (startAd) openAdFile(startAd);
})();
