/* ══════════════════════════════════════════════════════════════
   AirMilesHK Marketplace — shared header, footer and helpers
   Header/footer markup mirrors airmileshk.com ("hk-header"/"hk-footer").
   ══════════════════════════════════════════════════════════════ */
(function () {
  var CFG = window.MARKET_CONFIG || {};
  var M = (CFG.MAIN_SITE || 'https://airmileshk.com').replace(/\/$/, '');
  var WA = CFG.WHATSAPP || '85294400450';

  /* ── helpers ── */
  var U = {
    esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    num: function (n) { return n == null || n === '' ? '—' : Number(n).toLocaleString('en-US'); },
    usd: function (n) { return n == null || n === '' ? '—' : 'US$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); },
    cpp: function (n) { return n == null || n === '' ? '—' : Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + '¢'; },
    short: function (n) { n = Number(n); if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 2 : 0).replace(/\.?0+$/, '') + 'M'; if (n >= 1e3) return Math.round(n / 1e3) + 'K'; return String(n); },
    date: function (s) { return s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; },
    ago: function (s) {
      var d = (Date.now() - new Date(s).getTime()) / 1000;
      if (d < 60) return 'just now'; if (d < 3600) return Math.floor(d / 60) + ' min ago';
      if (d < 86400) return Math.floor(d / 3600) + ' h ago'; if (d < 86400 * 30) return Math.floor(d / 86400) + ' d ago';
      return U.date(s);
    },
    param: function (k) { return new URLSearchParams(location.search).get(k); },
    $: function (sel, root) { return (root || document).querySelector(sel); },
    $$: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
    toast: function (msg, isErr) {
      var t = document.createElement('div'); t.className = 'toast' + (isErr ? ' err' : ''); t.textContent = msg;
      t.setAttribute('role', 'status'); document.body.appendChild(t);
      setTimeout(function () { t.remove(); }, isErr ? 6000 : 3200);
    },
    // Parse "100,000" / "100k" / "1.2m" into a whole number.
    parseNum: function (v) {
      v = String(v || '').trim().toLowerCase().replace(/[, _]/g, ''); if (!v) return null;
      var mult = /m$/.test(v) ? 1e6 : /k$/.test(v) ? 1e3 : 1; v = v.replace(/[km]$/, '');
      var n = parseFloat(v); return isNaN(n) ? null : Math.round(n * mult);
    },
    parseDec: function (v) { v = String(v || '').trim().replace(/[, $¢]/g, ''); if (!v) return null; var n = parseFloat(v); return isNaN(n) ? null : n; },
    typeLabel: { airline: 'Airline miles', hotel: 'Hotel points', bank: 'Card points', other: 'Other' },
    kindLabel: { purchase: 'Buy miles/points', whole_account: 'Whole account', booking: 'Ticket / stay request' },
    statusChip: function (s) {
      var m = { open: ['navy', 'Negotiating'], accepted: ['gold', 'Agreed'], declined: ['red', 'Declined'], withdrawn: ['grey', 'Withdrawn'], completed: ['green', 'Completed'], cancelled: ['grey', 'Cancelled'],
                active: ['green', 'Active'], pending: ['gold', 'Awaiting approval'], paused: ['grey', 'Paused'], removed: ['red', 'Removed'] };
      var x = m[s] || ['grey', s]; return '<span class="chip ' + x[0] + '">' + U.esc(x[1]) + '</span>';
    },
    optionChips: function (l) {
      // House listings (offered by AirMilesHK) show the badge only: programme + balance, nothing about the customer.
      if (l.managed) return '<div class="chips"><span class="chip gold">Private seller · via AirMilesHK</span></div>';
      var c = [];
      if (l.sell_whole) c.push('<span class="chip navy">Whole account</span>');
      if (l.sell_partial) c.push('<span class="chip navy">Partial' + (l.min_per_deal ? ' · min ' + U.short(l.min_per_deal) : '') + '</span>');
      if (l.offers_booking) c.push('<span class="chip gold">' + (l.programme_type === 'hotel' ? 'Books stays' : l.programme_type === 'airline' ? 'Issues tickets' : 'Books for you') + '</span>');
      if (l.elite_status) c.push('<span class="chip">' + U.esc(l.elite_status) + '</span>');
      return '<div class="chips">' + c.join('') + '</div>';
    },
    // Under offer / Sold
    saleBadge: function (l) {
      return l.sale_state === 'sold' ? '<span class="chip red">Sold</span>' : l.sale_state === 'under_offer' ? '<span class="chip gold">Under offer</span>' : '';
    },
    saleMatch: function (l, v) { var s = l.sale_state || 'available'; return !v || v === 'all' || s === v; },
    // Filter buttons: All · Available · Under offer · Sold (with counts).
    saleSeg: function (rows, current) {
      var n = { all: rows.length, available: 0, under_offer: 0, sold: 0 };
      rows.forEach(function (l) { n[l.sale_state || 'available']++; });
      return '<div class="seg sale-seg" role="radiogroup" aria-label="Show">' + [['all', 'All'], ['available', 'Available'], ['under_offer', 'Under offer'], ['sold', 'Sold']].map(function (o) {
        return '<label><input type="radio" name="sale" value="' + o[0] + '"' + (current === o[0] ? ' checked' : '') + '><span>' + o[1] + ' <small>' + n[o[0]] + '</small></span></label>';
      }).join('') + '</div>';
    },
    saleSort: function (a, b) { var r = { available: 0, under_offer: 1, sold: 2 }; return (r[a.sale_state || 'available'] || 0) - (r[b.sale_state || 'available'] || 0); },
    priceLine: function (l) {
      if (l.sale_state === 'sold') return { v: 'Sold', k: 'no longer available' };
      if (l.price_mode === 'fixed') {
        if (l.price_cpp) return { v: U.cpp(l.price_cpp), k: 'per mile/pt' };
        if (l.whole_price_usd) return { v: U.usd(l.whole_price_usd), k: 'whole account' };
      }
      if (l.managed) return { v: 'Price on request', k: 'make an offer' };
      return { v: 'Open to offers', k: 'make a bid' };
    },
    // Clean public URL for a listing (Netlify rewrites /listing/<id> to listing.html).
    listingUrl: function (id) { return '/listing/' + encodeURIComponent(id); },
    // Public programme page (e.g. /emirates) if one exists for this programme name.
    programmeUrl: function (name) { var s = (window.PROGRAMME_PAGES || {})[name]; return s ? '/' + s : null; },
    listingCard: function (l, user) {
      var p = U.priceLine(l), mine = user && user.id === l.seller_id;
      return '<a class="l-card' + (l.sale_state === 'sold' ? ' sold' : '') + '" href="' + U.listingUrl(l.id) + '">' +
        (l.sale_state && l.sale_state !== 'available' ? '<div class="chips" style="margin-bottom:-4px">' + U.saleBadge(l) + '</div>' : '') +
        '<div class="l-head"><div><div class="l-prog">' + U.esc(l.programme) + '</div><div class="l-type">' + U.esc(U.typeLabel[l.programme_type] || '') + '</div></div>' +
        '<div class="l-price"><div class="v">' + U.esc(p.v) + '</div><div class="k">' + U.esc(p.k) + '</div></div></div>' +
        '<div class="l-bal">' + U.num(l.balance) + '<small>' + (l.programme_type === 'hotel' ? 'points' : 'miles') + (l.managed ? ' available' : '') + '</small></div>' +
        U.optionChips(l) +
        '<div class="l-foot"><span>' + (l.managed ? 'Private seller · via AirMilesHK' : l.seller ? 'by ' + U.esc(l.seller.display_name) : '') + (mine ? ' · <strong>your listing</strong>' : '') + '</span><span>' + (l.confirmed_at ? '✓ confirmed ' + U.ago(l.confirmed_at) : U.ago(l.created_at)) + '</span></div>' +
      '</a>';
    },
    programmeOptions: function (selected) {
      var P = CFG.PROGRAMMES || {}, html = '<option value="">Choose a programme…</option>';
      [['airline', 'Airlines'], ['hotel', 'Hotels'], ['bank', 'Credit card points']].forEach(function (g) {
        html += '<optgroup label="' + g[1] + '">' + (P[g[0]] || []).map(function (p) {
          return '<option data-type="' + g[0] + '"' + (p === selected ? ' selected' : '') + '>' + U.esc(p) + '</option>';
        }).join('') + '</optgroup>';
      });
      return html + '<option value="__other" data-type="other">Other (type it in)</option>';
    },
    programmeType: function (name) {
      var P = CFG.PROGRAMMES || {};
      for (var t in P) if (P[t].indexOf(name) >= 0) return t;
      return null;
    },
    btnBusy: function (btn, busy, label) {
      if (busy) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; btn.disabled = true; }
      else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
    }
  };

  /* ── header (same structure & classes as airmileshk.com) ── */
  function header(page) {
    function cur(p) { return page === p ? ' aria-current="page"' : ''; }
    var mainLinks = [
      [M + '/', 'AirMilesHK.com home'], [M + '/airlines', 'Buy Miles'], [M + '/business-class-flights', 'Flights'],
      [M + '/hotel-status', 'Hotels &amp; Status'], [M + '/sell-miles', 'Sell Miles to AirMilesHK'], [M + '/blog', 'Blog'],
      [M + '/faq', 'FAQ'], [M + '/', 'Back to AirMilesHK.com →']
    ];
    return '' +
      '<header class="hk-header">' +
      '<div class="hk-nav-inner">' +
        '<a href="/" class="hk-logo" aria-label="AirMilesHK Marketplace — Home">' +
          '<img src="/assets/logo.png" alt="AirMilesHK" width="132" height="50">' +
          '<span class="mk-market-tag">Marketplace</span>' +
        '</a>' +
        '<nav aria-label="Main navigation"><ul class="hk-nav-links">' +
          '<li><a href="/"' + cur('browse') + '>Browse</a></li>' +
          '<li><a href="/sell-quote"' + cur('sell') + '>Sell Your Miles</a></li>' +
          '<li><a href="/account.html"' + cur('account') + '>My Deals</a></li>' +
          '<li><a href="/brokers"' + cur('brokers') + '>For Brokers</a></li>' +
          '<li><a href="/how-it-works">How It Works</a></li>' +
          '<li class="hk-dd"><a href="' + M + '/">AirMilesHK.com <span class="hk-caret">▾</span></a><div class="hk-dd-menu">' +
            mainLinks.map(function (l) { return '<a href="' + l[0] + '">' + l[1] + '</a>'; }).join('') +
          '</div></li>' +
          '<li class="nav-admin hide"><a href="/admin.html"' + cur('admin') + '>Admin</a></li>' +
        '</ul></nav>' +
        '<div class="hk-nav-user">' +
          '<span class="nav-out"><a href="/login.html" class="hk-nav-signin" style="font-size:.85rem;font-weight:500;color:#4A5E78;text-decoration:none;padding:8px 10px">Sign in</a></span>' +
          '<span class="nav-in hide"><span class="who"></span> <button type="button" class="btn sm ol nav-signout">Sign out</button></span>' +
          '<a href="/login.html?mode=signup" class="hk-cta nav-cta">Join Free →</a>' +
        '</div>' +
        '<a href="/account.html#notifications" class="nav-bell hide" aria-label="Notifications"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span class="bell-n hide"></span></a>' +
        '<button class="hk-burger" aria-label="Open menu" aria-expanded="false" aria-controls="hk-mobile-menu"><span></span><span></span><span></span></button>' +
      '</div>' +
      '<div class="hk-mobile" id="hk-mobile-menu">' +
        '<a href="/">Browse listings</a>' +
        '<a href="/sell-quote">Sell your miles: get our offer</a>' +
        '<a href="/sell.html">List on the marketplace</a>' +
        '<a href="/account.html">My deals &amp; account</a>' +
        '<a href="/brokers">Alerts for brokers &amp; buyers</a>' +
        '<a href="/how-it-works">How it works</a>' +
        '<a href="/admin.html" class="nav-admin hide">Admin</a>' +
        '<button class="hk-m-acc" type="button" aria-expanded="false">AirMilesHK.com <span class="hk-m-car">▾</span></button>' +
        '<div class="hk-m-sub">' + mainLinks.map(function (l, i) { return '<a href="' + l[0] + '"' + (i === mainLinks.length - 1 ? ' class="hk-m-all"' : '') + '>' + l[1] + '</a>'; }).join('') + '</div>' +
        '<a href="/login.html" class="nav-out">Sign in</a>' +
        '<a href="#" class="nav-in nav-signout hide">Sign out</a>' +
        '<a href="/login.html?mode=signup" class="hk-m-cta nav-cta">Join Free →</a>' +
      '</div>' +
      '</header><div class="hk-header-ph"></div>';
  }

  function footer() {
    return '' +
      '<footer class="hk-footer"><div class="hk-foot-inner"><div class="hk-foot-top">' +
        '<div class="hk-foot-brand"><img src="/assets/logo-white.png" alt="AirMilesHK logo" width="800" height="304" loading="lazy">' +
          '<p>The AirMilesHK members marketplace — miles and hotel points, bought and sold member to member, run by AirMilesHK. Independent miles broker since 2010, registered in Hong Kong and the United States.</p></div>' +
        '<div><h4>Marketplace</h4><ul>' +
          '<li><a href="/">Browse listings</a></li><li><a href="/sell-quote">Sell to AirMilesHK</a></li>' +
          '<li><a href="/sell.html">List your miles</a></li><li><a href="/account.html">My deals</a></li><li><a href="/brokers">Broker alerts</a></li><li><a href="/how-it-works">How it works</a></li><li><a href="/buy-sell-miles-safely">Trading safely</a></li>' +
          '<li><a href="/terms.html">Marketplace rules</a></li></ul></div>' +
        '<div><h4>Airlines</h4><ul>' +
          '<li><a href="' + M + '/cathay-pacific-asia-miles">Cathay Pacific Asia Miles</a></li>' +
          '<li><a href="' + M + '/emirates-skywards-miles">Emirates Skywards</a></li>' +
          '<li><a href="' + M + '/united-mileageplus">United MileagePlus</a></li>' +
          '<li><a href="' + M + '/air-france-klm-flying-blue">Flying Blue (AF/KLM)</a></li>' +
          '<li><a href="' + M + '/airlines">All airlines →</a></li></ul></div>' +
        '<div><h4>Hotels &amp; Status</h4><ul>' +
          '<li><a href="' + M + '/marriott-bonvoy-status">Marriott Bonvoy Status</a></li>' +
          '<li><a href="' + M + '/hilton-honors-status">Hilton Diamond Status</a></li>' +
          '<li><a href="' + M + '/star-alliance-gold">Star Alliance Gold</a></li>' +
          '<li><a href="' + M + '/hotel-status">All Hotel Services →</a></li></ul></div>' +
        '<div><h4>Company</h4><ul>' +
          '<li><a href="' + M + '/about">About Us</a></li>' +
          '<li><a href="' + M + '/faq">Full FAQ</a></li>' +
          '<li><a href="' + M + '/terms">Terms &amp; Conditions</a></li>' +
          '<li><a href="' + M + '/privacy">Privacy Policy</a></li>' +
          '<li><a href="https://www.trustpilot.com/review/airmiles.hk" target="_blank" rel="noopener">Trustpilot Reviews ↗</a></li></ul></div>' +
      '</div><div class="hk-foot-bottom">' +
        '<span class="hk-foot-copy">© ' + new Date().getFullYear() + ' AirMilesHK.com · All rights reserved · Hong Kong &amp; United States</span>' +
        '<p class="hk-foot-disc">Disclaimer: AirMilesHK.com and its operating companies are an independent service with no affiliation to any airline, hotel group or loyalty programme. Buying, selling or transferring miles, points or accounts may breach the terms and conditions of the programme concerned and can lead to forfeiture of the balance or closure of the account. Members list and trade at their own discretion and risk, and must read the <a href="/terms.html" style="color:#8A9BB5">marketplace rules</a> before making or accepting an offer.</p>' +
      '</div></div></footer>';
  }

  var WA_SVG = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path d="M16.04 3C9.4 3 4 8.36 4 14.96c0 2.64.87 5.09 2.34 7.07L4.5 28.5l6.65-1.78a12.1 12.1 0 0 0 4.89 1.03c6.63 0 12.03-5.36 12.03-11.96C28.07 8.36 22.67 3 16.04 3zm0 21.84c-1.6 0-3.16-.42-4.52-1.21l-.32-.19-3.95 1.06 1.07-3.83-.21-.34a9.86 9.86 0 0 1-1.52-5.27c0-5.46 4.47-9.9 9.97-9.9 5.49 0 9.96 4.44 9.96 9.9 0 5.46-4.47 9.9-9.96 9.9zm5.47-7.41c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.76-1.66-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51l-.57-.01c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.11 3.22 5.1 4.51.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35z"/></svg>';

  function wireChrome() {
    var b = document.querySelector('.hk-burger'), m = document.getElementById('hk-mobile-menu');
    function close() { b.setAttribute('aria-expanded', 'false'); m.classList.remove('open'); document.body.classList.remove('hk-menu-open'); }
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') === 'true';
      if (open) close(); else { b.setAttribute('aria-expanded', 'true'); m.classList.add('open'); document.body.classList.add('hk-menu-open'); }
    });
    m.addEventListener('click', function (e) { if (e.target.tagName === 'A') close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    U.$$('.hk-m-acc').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') === 'true'; btn.setAttribute('aria-expanded', open ? 'false' : 'true');
        var sub = btn.nextElementSibling; if (sub && sub.classList.contains('hk-m-sub')) sub.classList.toggle('open', !open);
      });
    });
    U.$$('.nav-signout').forEach(function (el) {
      el.addEventListener('click', async function (e) { e.preventDefault(); await API.signOut(); location.href = '/'; });
    });
  }

  function setUser(user, profile) {
    U.$$('.nav-out').forEach(function (el) { el.classList.toggle('hide', !!user); });
    U.$$('.nav-in').forEach(function (el) { el.classList.toggle('hide', !user); });
    U.$$('.nav-admin').forEach(function (el) { el.classList.toggle('hide', !(profile && profile.is_admin)); });
    U.$$('.nav-cta').forEach(function (el) {
      el.textContent = user ? 'List Your Miles →' : 'Join Free →';
      el.href = user ? '/sell.html' : '/login.html?mode=signup';
    });
    var who = U.$('.hk-nav-user .who'); if (who) who.textContent = profile ? profile.display_name : '';
    var bell = U.$('.nav-bell');
    if (bell) {
      bell.classList.toggle('hide', !user);
      if (user && API.unreadCount) API.unreadCount().then(U.setBell).catch(function () {});
    }
  }
  U.setBell = function (n) {
    var b = U.$('.bell-n'); if (!b) return;
    b.textContent = n > 99 ? '99+' : String(n); b.classList.toggle('hide', !n);
    var bell = U.$('.nav-bell'); if (bell) bell.setAttribute('aria-label', n ? n + ' unread notifications' : 'Notifications');
  };

  /* ── page start ── options: { page, auth: 'required' | 'admin' } ── */
  async function start(opts) {
    opts = opts || {};
    var h = document.getElementById('hk-header'), f = document.getElementById('hk-footer');
    if (h) h.outerHTML = header(opts.page);
    if (f) f.outerHTML = footer();
    var wa = document.createElement('a');
    wa.className = 'hk-wa-float'; wa.target = '_blank'; wa.rel = 'noopener'; wa.setAttribute('aria-label', 'Chat with us on WhatsApp');
    wa.href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent('Hello AirMilesHK! I have a question about the Marketplace.');
    wa.innerHTML = '<span class="hk-wa-tip">Chat with us — instant reply</span>' + WA_SVG;
    document.body.appendChild(wa);
    if (API.demo) {
      var bar = document.createElement('div'); bar.className = 'demo-bar';
      bar.innerHTML = 'DEMO MODE · data stays in this browser only · <a href="#" id="demo-reset">Reset</a>';
      document.body.appendChild(bar); document.body.style.paddingBottom = '34px';
      document.getElementById('demo-reset').onclick = function (e) { e.preventDefault(); API.resetDemo(); location.href = '/'; };
      U.$('.hk-wa-float').style.bottom = '52px';
    }
    wireChrome();

    var user = null, profile = null;
    try { user = await API.session(); profile = user ? await API.profile() : null; }
    catch (e) { console.error(e); }
    setUser(user, profile);

    if ((opts.auth === 'required' || opts.auth === 'admin') && !user) {
      location.replace('/login.html?next=' + encodeURIComponent(location.pathname.replace(/^\//, '') + location.search));
      return new Promise(function () {});
    }
    if (opts.auth === 'admin' && !(profile && profile.is_admin)) {
      var main = document.querySelector('main');
      if (main) main.innerHTML = '<section class="sec"><div class="W"><div class="empty"><h3>Admins only</h3><p>This page is only for the AirMilesHK team.</p><a class="btn" href="/">Back to marketplace</a></div></div></section>';
      return new Promise(function () {});
    }
    if (profile && profile.is_suspended) {
      var n = document.createElement('div'); n.className = 'W'; n.innerHTML = '<div class="note red mt">Your account is on hold. Please contact AirMilesHK on WhatsApp.</div>';
      var mm = document.querySelector('main'); if (mm) mm.prepend(n);
    }
    return { user: user, profile: profile };
  }

  // Direct bids (supabase/019): these ads send every offer to AirMilesHK only.
  U.houseFirst = function (l, sellerIsAdmin) { return !!(l && (l.managed || sellerIsAdmin || /(flying blue|air france|klm|marriott)/i.test(l.programme || ''))); };
  U.fee = function (total) { return Math.max(Math.round(Number(total || 0) * 3) / 100, 25); }; // unlock fee: 3%, minimum US$25 (supabase/020)
  // Same rules as public.has_contact() in supabase/020: blocks contact details in deal messages until unlocked.
  U.CONTACT_MSG = 'Please don\'t share phone numbers, emails, links or app names here. Contact details unlock once you agree a price.';
  U.hasContact = function (t) {
    var s = String(t || '').toLowerCase(), m, re = /\+?\d[\d\s().\-\/]{6,}\d/g;
    if (/[a-z0-9._%+-]+\s*(@|\(at\)|\[at\]|\{at\}|\s+at\s+)\s*[a-z0-9-]+\s*(\.|\(dot\)|\[dot\]|\s+dot\s+)\s*[a-z]{2,}/.test(s)) return true;
    if (/(gmail|yahoo|hotmail|outlook|icloud|proton|qq\.com|163\.com)/.test(s)) return true;
    if (/(whats\s*app|wa\.me|watsapp|whatsap|telegram|t\.me|wechat|we\s*chat|weixin|signal|viber|skype|line\s*id|instagram|insta\b|facebook|fb\.com|messenger|tiktok|snapchat|discord)/.test(s)) return true;
    if (/(^|\s)@[a-z0-9_.]{3,}/.test(s) || /(https?:\/\/|www\.|\.com\b|\.hk\b|\.net\b)/.test(s)) return true;
    while ((m = re.exec(s))) if (!/^\d{1,3}(,\d{3})+$/.test(m[0].trim()) && m[0].replace(/\D/g, '').length >= 8) return true;
    return (s.match(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g) || []).length >= 6;
  };
  U.RELEASE = { transfer: 'When the miles/points or account are transferred', ticket_issued: 'When the ticket is issued', departure: 'When the passenger departs', check_in: 'At hotel check-in', booking_made: 'When the booking is made' };
  U.releaseFor = function (kind) { return kind === 'booking' ? ['ticket_issued', 'departure', 'check_in', 'booking_made'] : ['transfer', 'ticket_issued', 'booking_made']; };
  // WhatsApp is how AirMilesHK reaches every buyer and seller.
  U.WA_NOTE = 'Deals are finished on WhatsApp. If this number is wrong or not on WhatsApp, we and the other member cannot reach you, and your offer or ad will be removed.';
  U.waOk = function (v) { var n = String(v || '').replace(/\D/g, ''); return /^\+?[\d\s().-]+$/.test(String(v || '').trim()) && n.length >= 8 && n.length <= 15; };
  U.WA_BAD = 'Enter your WhatsApp number with country code, e.g. +852 9123 4567.';
  U.waFieldHtml = function (id, val) {
    return '<div class="f-field"><label class="f-label" for="' + id + '">Your WhatsApp number *</label>' +
      '<input class="f-input" id="' + id + '" type="tel" autocomplete="tel" maxlength="40" placeholder="+852 9123 4567" value="' + U.esc(val || '') + '">' +
      '<div class="note gold" style="margin-top:6px;font-size:.82rem">' + U.WA_NOTE + '</div></div>';
  };
  window.U = U;
  window.App = { start: start };
})();
