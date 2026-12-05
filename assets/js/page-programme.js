// Public programme page (e.g. /emirates): shows live listings for one programme, no login needed.
(async function () {
  var ctx = await App.start({ page: 'browse' });
  var name = document.body.getAttribute('data-programme'), unit = document.body.getAttribute('data-unit') || 'miles';
  var res = U.$('#results'), count = U.$('#count');
  // "Alert me" box for buyers and brokers, under the listings.
  var slug = (window.PROGRAMME_PAGES || {})[name] || '';
  var alertBox = document.createElement('div');
  alertBox.className = 'note gold mt'; alertBox.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between';
  alertBox.innerHTML = '<span><strong>Buying ' + U.esc(name) + '?</strong> Get an email the moment a new ad is listed, plus a weekly list. Free.</span>' +
    '<a class="btn sm" href="/brokers' + (slug ? '?programme=' + encodeURIComponent(slug) : '') + '">Alert me →</a>';
  res.parentNode.insertBefore(alertBox, res.nextSibling);
  var rows;
  try { rows = (await API.listListings()).filter(function (l) { return l.programme === name; }); }
  catch (e) { res.innerHTML = '<div class="note red" style="grid-column:1/-1">Could not load listings: ' + U.esc(e.message) + '</div>'; return; }
  if (!rows.length) {
    count.textContent = '0 live listings';
    res.innerHTML = '<div class="empty" style="grid-column:1/-1"><h3>No ' + U.esc(name) + ' listings right now</h3>' +
      '<p>New listings appear here as soon as members post them. Have ' + U.esc(name) + ' ' + unit + '? List them free in two minutes.</p>' +
      '<a class="btn" href="/sell.html">List your ' + unit + ' →</a> <a class="btn ol" href="/">Browse all listings</a></div>';
    return;
  }
  // Under offer / Sold filter buttons.
  var sale = 'all', box = document.createElement('div'); box.className = 'mb'; box.id = 'sale-box';
  res.parentNode.insertBefore(box, res);
  function render() {
    box.innerHTML = U.saleSeg(rows, sale);
    U.$$('#sale-box input').forEach(function (r) { r.onchange = function () { sale = r.value; render(); }; });
    var shown = rows.filter(function (l) { return U.saleMatch(l, sale); }).sort(function (a, b) { return U.saleSort(a, b) || (a.created_at < b.created_at ? 1 : -1); });
    var avail = rows.filter(function (l) { return (l.sale_state || 'available') !== 'sold'; }).length;
    count.textContent = avail + ' available listing' + (avail === 1 ? '' : 's');
    res.innerHTML = shown.length ? shown.map(function (l) { return U.listingCard(l, ctx.user); }).join('') :
      '<div class="empty" style="grid-column:1/-1"><h3>Nothing here right now</h3><p>Try another filter.</p></div>';
  }
  render();
})();
