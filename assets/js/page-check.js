// Weekly "still available?" answer page, opened from the seller's email (no login).
(async function () {
  await App.start({ page: 'sell' });
  var box = U.$('#box'), t = (U.param('t') || '').trim(), want = U.param('a');
  var WA = 'https://wa.me/' + String((window.MARKET_CONFIG || {}).WHATSAPP || '85294400450').replace(/\D/g, '');
  function fail(m) { box.innerHTML = '<div class="big">Sorry</div><p>' + U.esc(m) + '</p><a class="btn wa block mt" href="' + WA + '">Message us on WhatsApp</a>'; }
  if (!/^[0-9a-f-]{36}$/i.test(t)) return fail('This link is incomplete. Please use the button in the email again.');
  var info;
  try { info = await API.listingCheckInfo(t); } catch (e) { return fail(e.message); }
  if (!info) return fail('This link is no longer valid.');
  var unit = info.programme_type === 'hotel' ? 'points' : 'miles';
  var head = '<div class="ck-ad">' + U.esc(info.programme) + '</div><div class="ck-bal">' + U.num(info.balance) + ' ' + unit + '</div>';
  if (info.status === 'removed') { box.innerHTML = head + '<div class="big">Already closed</div><p>This ad is no longer on the marketplace. Nothing else to do.</p>'; return; }

  async function answer(a) {
    box.innerHTML = head + '<p>Saving…</p>';
    try { await API.listingCheckRespond(t, a); } catch (e) { return fail(e.message); }
    box.innerHTML = head + (a === 'available'
      ? '<div class="big">Thank you</div><p>Your ad stays live and now shows as confirmed. We\'ll check again next week.</p><a class="btn ol block mt" href="/">See the marketplace</a>'
      : '<div class="big">Done</div><p>' + (a === 'sold' ? 'Congratulations on the sale. Your ad now shows as Sold.' : 'Your ad has been removed from the marketplace.') + '</p>' +
        '<p>Have more miles or points to sell?</p><a class="btn block mt" href="/sell-quote">Get a free quote →</a>');
  }
  function choose(sel) {
    box.innerHTML = head + '<p style="margin-bottom:14px">' + (sel ? 'Please confirm:' : 'Choose one:') + '</p>' +
      (!sel || sel === 'available' ? '<button class="btn block mb" data-a="available">Still available</button>' : '') +
      (!sel || sel === 'sold' ? '<button class="btn dk block mb" data-a="sold">' + (sel ? 'Yes, it\'s sold' : 'Sold') + '</button>' : '') +
      (!sel || sel === 'not_selling' ? '<button class="btn ol block mb" data-a="not_selling">' + (sel ? 'Yes, I\'m no longer selling — remove the ad' : 'No longer selling') + '</button>' : '') +
      (sel ? '<button class="btn ol block" data-a="">Choose something else</button>' : '');
    U.$$('#box [data-a]').forEach(function (b) { b.onclick = function () { b.dataset.a ? answer(b.dataset.a) : choose(null); }; });
  }
  // "Still available" is harmless, so it saves straight away; removing an ad needs one more tap.
  if (want === 'available') answer('available');
  else if (want === 'sold' || want === 'not_selling') choose(want);
  else choose(null);
})();
