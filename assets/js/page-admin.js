// Admin: 4 tabs. To do (everything waiting for you), Deals (every buyer offer), Ads (every ad), People.
// Every buyer offer is made to AirMilesHK; Eran agrees his own (lower) price with the seller.
(async function () {
  var ctx = await App.start({ page: 'admin', auth: 'admin' });
  var d, tab = 'todo', rowsForCsv = [];
  var STATUS = {
    todo: [['', 'Everything'], ['deals', 'Deals to arrange'], ['offers', 'New offers'], ['approve', 'Ads to approve'], ['check', 'Sellers to check'], ['agree', 'Agreements not signed']],
    deals: [['', 'All deals'], ['yours', 'Waiting for you'], ['open', 'Waiting for buyer'], ['accepted', 'Agreed: arrange payment'], ['completed', 'Completed'], ['closed', 'Declined / withdrawn / cancelled']],
    ads: [['live', 'Live'], ['pending', 'Waiting approval'], ['under_offer', 'Under offer'], ['sold', 'Sold'], ['paused', 'Paused'], ['removed', 'Removed'], ['check', 'Phone-only: check due'], ['unsigned', 'Agreement sent, not signed'], ['', 'All ads']],
    agreements: [['', 'All agreements'], ['signed', 'Signed'], ['pending', 'Sent, not signed yet']],
    people: [['', 'All members'], ['seller', 'Sellers'], ['buyer', 'Buyers'], ['brokers', 'Broker alert subscribers'], ['suspended', 'Suspended'], ['admin', 'Admins']]
  };
  var OLD_TABS = { approve: ['todo', 'approve'], check: ['ads', 'check'], brokers: ['people', 'brokers'], listings: ['ads', ''], members: ['people', ''], agreements: ['agreements', ''], quotes: ['ads', ''], activity: ['deals', ''] };
  var SITE = 'https://market.airmileshk.com';
  var HIDE_KEY = 'amhk_admin_hidden', MARGIN_KEY = 'amhk_margin';
  function hidden() { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}'); } catch (e) { return {}; } }
  function hide(k) { var h = hidden(); h[k] = Date.now(); localStorage.setItem(HIDE_KEY, JSON.stringify(h)); }
  function margin() { var m = parseFloat(localStorage.getItem(MARGIN_KEY)); return isNaN(m) ? 15 : m; }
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
    return '<a href="' + U.listingUrl(l.id) + '" target="_blank">' + U.esc(l.programme || '?') + ' · ' + U.num(l.balance) + ' ' + unitOf(l) + '</a> <span class="muted" style="font-family:JetBrains Mono,monospace;font-size:.72rem">' + listRef(l) + '</span>';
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
    var yours = d.offers.filter(function (o) { return o.status === 'open' && o.awaiting !== o.buyer_id; }).length;
    var agreed = d.offers.filter(function (o) { return o.status === 'accepted'; }).length;
    var done = d.offers.filter(function (o) { return o.status === 'completed'; });
    U.$('#stats').innerHTML = [
      [d.todo.length, 'Things to do'], [yours, 'Offers waiting for you'], [agreed, 'Deals to arrange'], [live, 'Live ads'],
      [U.usd(done.reduce(function (s, o) { return s + Number(o.total_usd || 0); }, 0)), 'Completed sales']
    ].map(function (s) { return '<div class="stat"><div class="v">' + s[0] + '</div><div class="k">' + s[1] + '</div></div>'; }).join('');
    U.$('#c-todo').textContent = d.todo.length; U.$('#c-todo').classList.toggle('hot', d.todo.length > 0);
    U.$('#c-deals').textContent = yours + agreed || d.offers.length; U.$('#c-deals').classList.toggle('hot', yours + agreed > 0);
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
      else if (o.status === 'open' && o.awaiting !== o.buyer_id) items.push({ g: 'offers', at: o.updated_at, o: o, l: l });
    });
    d.listings.forEach(function (l) { if (l.status === 'pending') items.push({ g: 'approve', at: l.created_at, l: l }); });
    d.checkDue.forEach(function (l) { var k = 'check:' + l.id + ':' + (l.confirmed_at || l.created_at); if (!h[k]) items.push({ g: 'check', at: l.confirmed_at || l.created_at, l: l, key: k }); });
    d.agrPending.forEach(function (q) {
      var k = 'agree:' + q.id + ':' + q.agreement_sent_at;
      if (!h[k] && Date.now() - new Date(q.agreement_sent_at).getTime() > 2 * 864e5) items.push({ g: 'agree', at: q.agreement_sent_at, q: q, key: k });
    });
    return items;
  }
  function offerCard(it) {
    var o = it.o, l = it.l, b = buyerOf(o), s = contactOf(l), unit = unitOf(l), so = lastSellerOffer(l.id, o.created_at);
    var last = d.events.filter(function (e) { return e.offer_id === o.id; })[0];
    var countered = last && last.action === 'counter' && last.actor_id === o.buyer_id;
    var qty = o.quantity || l.balance, m = margin();
    var sellTotal = Math.floor(Number(o.total_usd || 0) * (1 - m / 100)), sellCpp = qty ? Math.floor(sellTotal / qty * 100 * 1000) / 1000 : null;
    var body = whoGrid([
      ['Buyer offers', '<strong>' + money(o.total_usd) + '</strong>' + (o.price_cpp ? ' · ' + U.cpp(o.price_cpp) + ' per ' + unit.replace(/s$/, '') : '') + (o.quantity ? '<br>' + U.num(o.quantity) + ' ' + unit : '') + (o.kind !== 'purchase' ? '<br>' + U.esc(U.kindLabel[o.kind] || o.kind) : '')],
      ['Ad', adLine(l) + (l.managed ? '<br><span class="muted">Private seller</span>' : '')],
      ['Buyer', contactHtml(b)],
      ['Seller', contactHtml(s)]
    ]) + (last && last.message ? '<div class="note mb" style="font-size:.82rem">Buyer wrote: “' + U.esc(last.message) + '”</div>' : '') +
      (o.booking_details ? '<div class="note mb" style="font-size:.82rem">Booking request: ' + U.esc(o.booking_details) + '</div>' : '') +
      '<div class="margin-box" data-mbox="' + o.id + '"><div class="mrow"><strong>1. Offer the seller</strong> Your margin <input type="number" step="0.5" min="0" max="90" value="' + m + '" data-m> % →' +
        ' pay seller US$ <input inputmode="decimal" value="' + sellTotal + '" data-st> ' + (qty ? '<span class="muted" data-sc>' + (sellCpp ? U.cpp(sellCpp) + ' per ' + unit.replace(/s$/, '') : '') + '</span>' : '') +
        ' <span class="muted" data-mm>You keep ' + money(Number(o.total_usd || 0) - sellTotal) + '</span></div>' +
        '<div class="actions" style="margin-top:8px">' + (s.phone ? '<a class="btn wa sm" href="#" data-sendwa="' + o.id + '">WhatsApp seller this offer</a>' : '') +
          (s.email ? '<a class="btn ol sm" href="#" data-sendmail="' + o.id + '">Email seller this offer</a>' : '') +
          (!s.phone && !s.email ? '<span class="muted">No seller contact. Add one in Ads.</span>' : '') + '</div>' +
        (so ? '<div class="muted" style="margin-top:6px;font-size:.8rem">Offered to seller: <strong>' + priceText(so) + '</strong> · ' + U.ago(so.created_at) + '</div>' : '') + '</div>' +
      '<div class="margin-box"><strong>2. When the seller says yes</strong>, answer the buyer:</div>';
    var acts = '<button class="btn sm" data-respond="accept" data-o="' + o.id + '">Accept buyer ' + money(o.total_usd) + '</button>' +
      '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Counter the buyer</a>' +
      '<button class="btn danger sm" data-respond="decline" data-o="' + o.id + '">Decline</button>';
    return card('', '', (countered ? 'Buyer countered' : 'New offer') + ': ' + U.esc(l.programme || '?') + ' · ' + money(o.total_usd), offerRef(o), o.updated_at, body, acts);
  }
  function dealCard(it) {
    var o = it.o, l = it.l, b = buyerOf(o), s = contactOf(l), unit = unitOf(l), so = lastSellerOffer(l.id, o.created_at);
    var q = l.quote_id ? d.qById[l.quote_id] : null;
    var waB = waLink(b.phone, 'Hi ' + firstName(b.name) + ', your AirMilesHK Marketplace deal ' + offerRef(o) + ' is agreed: ' + (o.quantity ? U.num(o.quantity) + ' ' + l.programme + ' ' + unit + ' for ' : l.programme + ' for ') + money(o.total_usd) + '. Here is how to pay: ');
    var waS = waLink(s.phone, 'Hi ' + firstName(s.name) + ', good news: AirMilesHK has a buyer for your ' + l.programme + '. As agreed, we pay you ' + (so ? priceText(so) : '[amount]') + (o.quantity ? ' for ' + U.num(o.quantity) + ' ' + unit : '') + '. Next step: ');
    var body = whoGrid([
      ['Buyer pays you', '<strong>' + money(o.total_usd) + '</strong>' + (o.quantity ? '<br>' + U.num(o.quantity) + ' ' + unit : '')],
      ['You pay the seller', so ? '<strong>' + priceText(so) + '</strong><br><span class="muted">You keep ' + (so.total_usd ? money(Number(o.total_usd) - Number(so.total_usd)) : '—') + '</span>' : '<span class="muted">No seller offer logged</span>'],
      ['Buyer', contactHtml(b)],
      ['Seller', contactHtml(s)],
      ['Ad', adLine(l)]
    ]);
    var acts = (waB ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + waB + '">WhatsApp buyer: payment</a>' : '<span class="chip grey">Buyer has no WhatsApp</span>') +
      (waS ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + waS + '">WhatsApp seller</a>' : '') + agreeBtn(q) +
      '<button class="btn sm" data-dealst="completed" data-o="' + o.id + '">Mark completed</button>' +
      '<button class="btn danger sm" data-dealst="cancelled" data-o="' + o.id + '">Cancel deal</button>' +
      '<a class="btn ol sm" href="/deal.html?id=' + o.id + '">Open</a>';
    return card('money', '', 'Deal agreed, arrange payment: ' + U.esc(l.programme || '?') + ' · ' + money(o.total_usd), offerRef(o), o.updated_at, body, acts);
  }
  function approveCard(it) {
    var l = it.l, q = l.quote_id ? d.qById[l.quote_id] : null, unit = unitOf(l);
    var asked = !q ? '—' : (q.price_mode === 'fixed' ? (q.price_cpp ? U.cpp(q.price_cpp) + ' per ' + unit.replace(/s$/, '') : q.whole_price_usd ? money(q.whole_price_usd) + ' whole account' : 'Fixed price') : 'Open to offers');
    return card('', '', 'Approve ad: ' + U.esc(l.programme) + ' · ' + U.num(l.balance) + ' ' + unit, listRef(l), l.created_at,
      whoGrid([['Seller asked', U.esc(asked) + (q && q.notes ? '<br><span class="muted">' + U.esc(q.notes) + '</span>' : '')], ['Seller', contactHtml(contactOf(l), { waNote: true })]]),
      approveBtns(l) + '<a class="btn ol sm" href="' + U.listingUrl(l.id) + '" target="_blank">View ad</a>');
  }
  function checkCard(it) {
    var l = it.l, c = contactOf(l), unit = unitOf(l);
    var wa = waLink(c.phone, 'Hi ' + firstName(c.name) + ', this is AirMilesHK. Is your ' + U.num(l.balance) + ' ' + l.programme + ' ' + unit + ' still available for sale' + (c.ref ? ' (ref ' + c.ref + ')' : '') + '? Please reply: still available / sold / no longer selling. Thank you!');
    return card('check', it.key, 'Still available? ' + U.esc(l.programme) + ' · ' + U.num(l.balance) + ' ' + unit, listRef(l), null,
      whoGrid([['Seller (phone only)', contactHtml(c)], ['Last confirmed', l.confirmed_at ? U.ago(l.confirmed_at) : 'Never · listed ' + U.ago(l.created_at)]]),
      (wa ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + wa + '">Ask on WhatsApp</a>' : '') +
      '<button class="btn sm" data-confirm="' + l.id + '">Still available</button>' +
      '<button class="btn ol sm" data-sale="' + l.id + '" data-v="sold">Sold</button>' +
      '<button class="btn danger sm" data-l="' + l.id + '" data-st="removed" data-closed="1">Not selling</button>');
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
    U.$('#cards').classList.toggle('hide', tab !== 'todo'); U.$('#tbl-wrap').classList.toggle('hide', tab === 'todo');

    if (tab === 'todo') {
      var groups = [['deals', 'Deals to arrange: collect payment, pay the seller', dealCard], ['offers', 'New offers: offer the seller, then answer the buyer', offerCard],
        ['approve', 'Ads waiting for approval', approveCard], ['check', 'Phone-only sellers: still available?', checkCard], ['agree', 'Agreements sent but not signed (2+ days)', agreeCard]];
      var html = '';
      groups.forEach(function (g) {
        if (st && st !== g[0]) return;
        var list = d.todo.filter(function (it) {
          if (it.g !== g[0]) return false;
          var l = it.l || {}, c = it.l ? contactOf(l) : { name: it.q.name, phone: it.q.phone, email: it.q.email }, b = it.o ? buyerOf(it.o) : {};
          return hit(l.programme, it.q && it.q.programme, c.name, c.phone, c.email, b.name, b.email, b.phone, it.o ? offerRef(it.o) : '', it.l ? listRef(l) : '');
        }).sort(function (a, b) { return a.at < b.at ? 1 : -1; });
        if (!list.length) return;
        html += '<div class="todo-group"><h3>' + g[1] + ' · ' + list.length + (g[0] === 'approve' && list.length > 1 ? ' <button class="btn sm" type="button" id="approve-all" style="margin-left:8px">Approve all ' + list.length + '</button>' : '') + '</h3>' +
          list.map(g[2]).join('') + '</div>';
        if (g[0] === 'approve') rows = list.map(function (it) { return it.l; });
      });
      U.$('#cards').innerHTML = html || '<div class="todo-empty"><h3>All done 🎉</h3><p>Nothing is waiting for you right now.</p></div>';
      rowsForCsv = [['type', 'when', 'programme', 'ref']].concat(d.todo.map(function (it) { return [it.g, it.at, (it.l || it.q || {}).programme, it.o ? offerRef(it.o) : it.l ? listRef(it.l) : quoteRef(it.q)]; }));
      wire(rows || []);
      return;
    }

    if (tab === 'deals') {
      rows = d.offers.filter(function (o) {
        if (st === 'yours' && !(o.status === 'open' && o.awaiting !== o.buyer_id)) return false;
        if (st === 'open' && !(o.status === 'open' && o.awaiting === o.buyer_id)) return false;
        if ((st === 'accepted' || st === 'completed') && o.status !== st) return false;
        if (st === 'closed' && ['declined', 'withdrawn', 'cancelled'].indexOf(o.status) < 0) return false;
        var l = d.lById[o.listing_id] || {}, b = buyerOf(o), s = contactOf(l);
        return hit(offerRef(o), listRef(l), l.programme, b.name, b.nick, b.email, b.phone, s.name, s.phone, s.email);
      });
      head = ['Offer', 'Ad', 'Buyer', 'Seller', 'Buyer pays', 'Seller gets', 'Status', ''];
      body = rows.map(function (o) {
        var l = d.lById[o.listing_id] || {}, so = lastSellerOffer(l.id, o.created_at), unit = unitOf(l);
        var stLabel = o.status === 'open' ? (o.awaiting === o.buyer_id ? '<span class="chip">Waiting for buyer</span>' : '<span class="chip gold">Waiting for you</span>') : U.statusChip(o.status);
        var ev = d.events.filter(function (e) { return e.offer_id === o.id; }).slice().reverse();
        var verbs = { offer: 'Offer', counter: 'Counter', accept: 'Accepted', decline: 'Declined', withdraw: 'Withdrawn', complete: 'Completed', cancel: 'Cancelled', reopen: 'Reopened' };
        var tl = ev.length ? '<details class="tl"><summary>History (' + ev.length + ')</summary><ol>' + ev.map(function (e) {
          return '<li>' + U.date(e.created_at) + ' · ' + (e.actor_id === o.buyer_id ? 'Buyer' : 'AirMilesHK') + ': ' + (verbs[e.action] || e.action) + (e.total_usd ? ' ' + money(e.total_usd) : '') + (e.message ? ' — “' + U.esc(e.message) + '”' : '') + '</li>';
        }).join('') + '</ol></details>' : '';
        return '<tr><td><strong style="font-family:JetBrains Mono,monospace">' + offerRef(o) + '</strong><div class="muted" style="font-size:.75rem">' + U.date(o.created_at) + '</div>' + tl + '</td>' +
          '<td>' + adLine(l) + (o.quantity ? '<div class="muted" style="font-size:.78rem">Wants ' + U.num(o.quantity) + ' ' + unit + '</div>' : '') + '</td>' +
          '<td style="font-size:.82rem">' + contactHtml(buyerOf(o)) + '</td><td style="font-size:.82rem">' + contactHtml(contactOf(l)) + '</td>' +
          '<td><strong>' + money(o.total_usd) + '</strong>' + (o.price_cpp ? '<div class="muted" style="font-size:.75rem">' + U.cpp(o.price_cpp) + '</div>' : '') + '</td>' +
          '<td>' + (so ? priceText(so) + (so.total_usd ? '<div class="muted" style="font-size:.75rem">margin ' + money(Number(o.total_usd) - Number(so.total_usd)) + '</div>' : '') : '<span class="muted">—</span>') + '</td>' +
          '<td>' + stLabel + '</td><td><a href="/deal.html?id=' + o.id + '">Open →</a></td></tr>';
      });
      rowsForCsv = [['offer', 'created', 'status', 'ad', 'programme', 'quantity', 'buyer', 'buyer_email', 'buyer_whatsapp', 'seller', 'seller_phone', 'seller_email', 'buyer_total', 'seller_total']].concat(rows.map(function (o) {
        var l = d.lById[o.listing_id] || {}, b = buyerOf(o), s = contactOf(l), so = lastSellerOffer(l.id, o.created_at);
        return [offerRef(o), o.created_at, o.status, listRef(l), l.programme, o.quantity, b.name, b.email, b.phone, s.name, s.phone, s.email, o.total_usd, so ? so.total_usd : ''];
      }));

    } else if (tab === 'agreements') {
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
        if (st === 'live' && l.status !== 'active') return false;
        if ((st === 'under_offer' || st === 'sold') && !(l.status === 'active' && ss === st)) return false;
        if (['pending', 'paused', 'removed'].indexOf(st) >= 0 && l.status !== st) return false;
        if (st === 'check' && d.checkDue.indexOf(l) < 0) return false;
        if (st === 'unsigned' && !(qq && qq.agreement_sent_at && !d.agrByQuote[qq.id])) return false;
        return hit(l.programme, c.name, c.phone, c.email, c.ref, listRef(l), l.notes);
      }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
      head = ['Ad', 'Seller asked', 'Seller (private)', 'Status', 'Confirmed', 'Agreement / our offer', st === 'check' ? '<button class="btn ol sm" type="button" id="run-check" title="Normally runs by itself every Monday 10:00 HK time">Send check emails now</button>' : ''];
      body = rows.map(function (l) {
        var qq = l.quote_id ? d.qById[l.quote_id] : null, unit = unitOf(l), so = lastSellerOffer(l.id);
        var asked = l.managed && qq ? (qq.price_mode === 'fixed' ? (qq.price_cpp ? U.cpp(qq.price_cpp) : qq.whole_price_usd ? money(qq.whole_price_usd) + ' whole' : 'Fixed') : 'Open to offers') : U.priceLine(l).v;
        var opts = [l.sell_partial ? 'Partial' + (l.min_per_deal ? ' (min ' + U.short(l.min_per_deal) + ')' : '') : '', l.sell_whole ? 'Whole' : '', l.offers_booking ? 'Books' : ''].filter(Boolean).join(', ');
        var stHtml = U.statusChip(l.status) + (l.status === 'active' ? '<div style="margin-top:6px"><select class="f-select" style="padding:5px 28px 5px 8px;font-size:.78rem;min-width:120px" data-salesel="' + l.id + '">' +
          [['available', 'Available'], ['under_offer', 'Under offer'], ['sold', 'Sold']].map(function (o) { return '<option value="' + o[0] + '"' + ((l.sale_state || 'available') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' : '');
        var c = contactOf(l), wa = waLink(c.phone, 'Hi ' + firstName(c.name) + ', this is AirMilesHK about your ' + l.programme + ' (' + U.num(l.balance) + ' ' + unit + ').');
        var acts = (l.status === 'pending' ? approveBtns(l) : l.status === 'removed' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="active">Restore</button>'
            : (l.status === 'active' ? '<button class="btn ol sm" data-l="' + l.id + '" data-st="paused">Pause</button>' : l.status === 'paused' ? '<button class="btn sm" data-l="' + l.id + '" data-st="active">Make live</button>' : '') +
              '<button class="btn danger sm" data-l="' + l.id + '" data-st="removed">Remove</button>') +
          (d.checkDue.indexOf(l) >= 0 ? '<button class="btn sm" data-confirm="' + l.id + '">Still available</button>' : '') +
          (wa ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + wa + '">WhatsApp</a>' : '') +
          (qq && !qq.phone ? '<button class="btn ol sm" data-qphone="' + qq.id + '">Add phone</button>' : '') +
          (l.managed && qq && l.status !== 'removed' ? '<button class="btn ol sm" data-convert="' + qq.id + '" title="Move this ad to the customer\'s own member account">Switch to member</button>' : '');
        return '<tr><td>' + adLine(l) + '<div class="muted" style="font-size:.75rem">' + U.date(l.created_at) + (l.managed ? ' · Private seller' : ' · Member ad') +
            (qq && qq.source === 'mainsite' ? ' · airmileshk.com' : qq && qq.source === 'admin' ? ' · added by you' : '') + (opts ? ' · ' + U.esc(opts) : '') + '</div></td>' +
          '<td style="font-size:.82rem">' + U.esc(asked) + '</td><td style="font-size:.82rem">' + contactHtml(c, { waNote: l.status === 'pending' }) + '</td><td>' + stHtml + '</td>' +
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
    var total = U.parseDec(U.$('[data-st]', box).value), qty = o.quantity || l.balance;
    var cpp = total && qty ? Math.round(total / qty * 100 * 1000) / 1000 : null;
    return { o: o, l: l, total: total, qty: qty, cpp: cpp, unit: unitOf(l), c: contactOf(l) };
  }
  function sellerText(x) {
    return 'Hi ' + firstName(x.c.name) + ', this is AirMilesHK. We have a buyer for your ' + x.l.programme + '. We can pay you ' + money(x.total) +
      (x.o.quantity ? ' for ' + U.num(x.o.quantity) + ' ' + x.unit : ' for your ' + U.num(x.l.balance) + ' ' + x.unit) + (x.cpp ? ' (' + U.cpp(x.cpp) + ' per ' + x.unit.replace(/s$/, '') + ')' : '') +
      '. Payment to you in your own name once the transfer is done. Shall we go ahead? (ref ' + listRef(x.l) + ')';
  }
  async function logSellerOffer(x, how) {
    try { await API.adminLogSellerOffer({ listing_id: x.l.id, quantity: x.o.quantity || null, total_usd: x.total, price_cpp: x.cpp, message: how + ' · for ' + offerRef(x.o) }); }
    catch (e) { U.toast('Offer sent, but not saved: ' + e.message, true); }
  }
  function wire(rows) {
    var root = tab === 'todo' ? U.$('#cards') : U.$('#tbl');
    function $$(s) { return U.$$(s, root); }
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
    $$('[data-hide]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); hide(a.dataset.hide); d.todo = buildTodo(); U.$('#c-todo').textContent = d.todo.length; render(); }; });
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
    tab = t;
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
  if (STATUS[start]) setTab(start); else if (mapped) setTab(mapped[0], mapped[1]); else setTab('todo');
  load();
})();
