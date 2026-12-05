/* Admin: branded list of everything for sale, to send to brokers/customers (image, WhatsApp text, PDF).
   Never includes seller names or contact details. */
(async function () {
  var ctx = await App.start({ page: 'admin', auth: 'admin' });
  if (!ctx || !ctx.profile || !ctx.profile.is_admin) return;
  var CFG = window.MARKET_CONFIG || {};
  var WA = String(CFG.WHATSAPP || '85294400450').replace(/\D/g, '');
  var WA_PRETTY = WA.indexOf('852') === 0 ? '+852 ' + WA.slice(3, 7) + ' ' + WA.slice(7) : '+' + WA;
  var SITE = 'market.airmileshk.com';
  var GROUPS = [['airline', 'Airline miles'], ['hotel', 'Hotel points'], ['bank', 'Card points & other']];
  var all = [];
  try { all = await API.listListings({}); } catch (e) { U.$('#sheet').innerHTML = '<div class="sheet-empty">Could not load listings: ' + U.esc(e.message) + '</div>'; return; }

  function grp(l) { return l.programme_type === 'airline' || l.programme_type === 'hotel' ? l.programme_type : 'bank'; }
  function unit(l) { return l.programme_type === 'hotel' ? 'points' : l.programme_type === 'airline' ? 'miles' : 'points'; }
  function ref(l) { return 'AM-' + String(l.id).replace(/-/g, '').slice(0, 4).toUpperCase(); }
  function opts(l) {
    if (l.managed) return 'Partial or whole · ask us';
    return [l.sell_partial ? 'Partial' + (l.min_per_deal ? ' (min ' + U.short(l.min_per_deal) + ')' : '') : '', l.sell_whole ? 'Whole account' : '',
      l.offers_booking ? (l.programme_type === 'hotel' ? 'Stays booked for you' : 'Tickets issued for you') : ''].filter(Boolean).join(' · ');
  }
  function price(l, show) {
    if (!show || l.managed || l.price_mode !== 'fixed') return 'Price on request';
    if (l.price_cpp) return U.cpp(l.price_cpp) + ' per ' + unit(l).replace(/s$/, '');
    if (l.whole_price_usd) return U.usd(l.whole_price_usd) + ' whole account';
    return 'Price on request';
  }
  function today() { return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); }

  function state() {
    var types = U.$$('[data-type]').filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.type; });
    var whole = U.$('#sl-whole').checked, show = U.$('#sl-prices').checked;
    var rows = all.filter(function (l) { return l.sale_state !== 'sold' && types.indexOf(grp(l)) >= 0 && (!whole || l.sell_whole || l.managed); });
    var groups = GROUPS.map(function (g) {
      return { key: g[0], label: g[1], rows: rows.filter(function (l) { return grp(l) === g[0]; }).sort(function (a, b) { return a.programme.localeCompare(b.programme) || b.balance - a.balance; }) };
    }).filter(function (g) { return g.rows.length; });
    return { title: U.$('#sl-title').value.trim() || 'Miles & Points Available', show: show, groups: groups, count: rows.length };
  }

  function render() {
    var s = state();
    U.$('#sl-count').textContent = s.count + ' listing' + (s.count === 1 ? '' : 's') + ' in this list.';
    var body = s.groups.map(function (g) {
      return '<div class="sheet-sec"><h3>' + U.esc(g.label) + '</h3>' + g.rows.map(function (l) {
        return '<div class="sheet-row"><div><div class="p">' + U.esc(l.programme) + '</div><div class="o">' + U.esc(opts(l)) + '</div></div>' +
          '<div class="r"><div class="b">' + U.num(l.balance) + ' ' + unit(l) + '</div><div class="pr">' + U.esc(price(l, s.show)) + '</div><div class="ref">Ref ' + ref(l) + '</div></div></div>';
      }).join('') + '</div>';
    }).join('');
    U.$('#sheet').innerHTML = '<div class="sheet-head"><img src="/assets/logo-white.png" alt="AirMilesHK"><h2>' + U.esc(s.title) + '</h2><div class="dt">Updated ' + today() + '</div></div>' +
      (body || '<div class="sheet-empty">Nothing matches these filters.</div>') +
      '<div class="sheet-foot">To buy or reserve, WhatsApp <strong>' + WA_PRETTY + '</strong><div class="u">' + SITE + ' · Payment held by AirMilesHK until delivery</div></div>';
  }

  /* ── WhatsApp text ── */
  function waText() {
    var s = state(), out = ['✈️ *AirMilesHK — ' + s.title + '*', '_Updated ' + today() + '_', ''];
    s.groups.forEach(function (g) {
      out.push('*' + g.label + '*');
      g.rows.forEach(function (l) { out.push('• ' + l.programme + ' — ' + U.num(l.balance) + ' ' + unit(l) + ' · ' + price(l, s.show) + ' · Ref ' + ref(l)); });
      out.push('');
    });
    out.push('To buy or reserve, reply here or WhatsApp ' + WA_PRETTY + '.', 'Payment is held by AirMilesHK until delivery.', 'https://' + SITE);
    return out.join('\n');
  }
  U.$('#sl-copy').onclick = async function () {
    var t = waText();
    try { await navigator.clipboard.writeText(t); U.toast('Copied. Paste it into WhatsApp.'); }
    catch (e) { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); U.toast('Copied. Paste it into WhatsApp.'); }
  };

  /* ── Image (PNG), drawn on a canvas so it looks the same everywhere ── */
  function loadImg(src) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = src; }); }
  function fit(c, text, max) { if (c.measureText(text).width <= max) return text; while (text.length > 1 && c.measureText(text + '…').width > max) text = text.slice(0, -1); return text + '…'; }
  async function drawPng() {
    var s = state(), W = 1080, PAD = 64, ROW = 104, SEC = 78, HEAD = 330, FOOT = 170;
    var H = HEAD + 30 + s.groups.reduce(function (h, g) { return h + SEC + g.rows.length * ROW; }, 0) + (s.groups.length ? 20 : 120) + FOOT;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H; var c = cv.getContext('2d');
    try { await document.fonts.ready; } catch (e) {}
    var NAVY = '#0B1F45', GOLD = '#C49A3C', GREY = '#6b7280';
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    c.fillStyle = NAVY; c.fillRect(0, 0, W, HEAD);
    try { var logo = await loadImg('/assets/logo-white.png'); var lw = 300, lh = lw * logo.height / logo.width; c.drawImage(logo, (W - lw) / 2, 40, lw, lh); } catch (e) {}
    c.textAlign = 'center'; c.fillStyle = GOLD; c.font = '600 64px "Cormorant Garamond", Georgia, serif'; c.fillText(fit(c, s.title, W - 2 * PAD), W / 2, 248);
    c.fillStyle = 'rgba(255,255,255,.75)'; c.font = '500 22px Inter, Arial, sans-serif'; c.fillText(('Updated ' + today()).toUpperCase().split('').join(String.fromCharCode(8202)), W / 2, 292);
    var y = HEAD + 30;
    if (!s.groups.length) { c.fillStyle = GREY; c.font = '400 28px Inter, Arial, sans-serif'; c.fillText('Nothing matches these filters.', W / 2, y + 70); y += 120; }
    s.groups.forEach(function (g) {
      c.textAlign = 'left'; c.fillStyle = GOLD; c.font = '500 22px "JetBrains Mono", monospace'; c.fillText(g.label.toUpperCase(), PAD, y + 44);
      c.fillStyle = '#e5e7eb'; c.fillRect(PAD, y + 60, W - 2 * PAD, 2); y += SEC;
      g.rows.forEach(function (l, i) {
        if (i % 2) { c.fillStyle = '#f8f7f3'; c.fillRect(PAD - 20, y, W - 2 * PAD + 40, ROW); }
        var right = U.num(l.balance) + ' ' + unit(l);
        c.textAlign = 'right'; c.fillStyle = NAVY; c.font = '600 32px Inter, Arial, sans-serif'; c.fillText(right, W - PAD, y + 44);
        var rw = c.measureText(right).width;
        c.fillStyle = GREY; c.font = '400 21px Inter, Arial, sans-serif'; c.fillText(price(l, s.show) + '  ·  Ref ' + ref(l), W - PAD, y + 80);
        c.textAlign = 'left'; c.fillStyle = NAVY; c.font = '600 32px Inter, Arial, sans-serif'; c.fillText(fit(c, l.programme, W - 2 * PAD - rw - 40), PAD, y + 44);
        c.fillStyle = GREY; c.font = '400 21px Inter, Arial, sans-serif'; c.fillText(fit(c, opts(l), W - 2 * PAD - 360), PAD, y + 80);
        y += ROW;
      });
    });
    c.fillStyle = NAVY; c.fillRect(0, H - FOOT, W, FOOT); c.textAlign = 'center';
    c.fillStyle = '#fff'; c.font = '400 30px Inter, Arial, sans-serif';
    var a = 'To buy or reserve, WhatsApp ', b = WA_PRETTY, aw = c.measureText(a).width; c.font = '600 30px Inter, Arial, sans-serif'; var bw = c.measureText(b).width;
    var x0 = (W - aw - bw) / 2; c.textAlign = 'left'; c.font = '400 30px Inter, Arial, sans-serif'; c.fillText(a, x0, H - FOOT + 72);
    c.fillStyle = GOLD; c.font = '600 30px Inter, Arial, sans-serif'; c.fillText(b, x0 + aw, H - FOOT + 72);
    c.textAlign = 'center'; c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '400 22px Inter, Arial, sans-serif'; c.fillText(SITE + '  ·  Payment held by AirMilesHK until delivery', W / 2, H - FOOT + 118);
    return cv;
  }
  U.$('#sl-png').onclick = async function () {
    var btn = this; U.btnBusy(btn, true, 'Making image…');
    try {
      var cv = await drawPng();
      var blob = await new Promise(function (ok) { cv.toBlob(ok, 'image/png'); });
      var name = 'AirMilesHK-list-' + new Date().toISOString().slice(0, 10) + '.png';
      var file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await navigator.share({ files: [file], title: 'AirMilesHK list' }).catch(function () {});
      } else {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      }
    } catch (e) { U.toast(e.message || 'Could not make the image.', true); }
    U.btnBusy(btn, false);
  };
  U.$('#sl-print').onclick = function () { window.print(); };

  U.$$('.sl-controls input').forEach(function (i) { i.addEventListener(i.type === 'text' ? 'input' : 'change', render); });
  render();
})();
