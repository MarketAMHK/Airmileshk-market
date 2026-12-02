// Admin: one signed seller agreement, full record + ID photos, printable to PDF.
(async function () {
  var ctx = await App.start({ page: 'admin', auth: 'admin' });
  if (!ctx || !ctx.profile || !ctx.profile.is_admin) return;
  var box = U.$('#doc'), a;
  try { a = await API.adminGetAgreement(U.param('id')); } catch (e) { box.innerHTML = '<div class="doc-body">Could not load: ' + U.esc(e.message) + '</div>'; return; }
  if (!a) { box.innerHTML = '<div class="doc-body">Agreement not found.</div>'; return; }
  var when = new Date(a.created_at), hk = when.toLocaleString('en-GB', { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  document.title = 'Agreement — ' + a.full_name + ' — ' + a.programme + ' | AirMilesHK';
  function row(k, v) { return '<dt>' + U.esc(k) + '</dt><dd>' + (v === '' || v == null ? '—' : U.esc(v)) + '</dd>'; }
  var photos = (a.photos || []).map(function (p, i) {
    var label = i === 0 ? 'Passport / ID' : 'Back of ID';
    if (!p.url) return '<div><div class="muted">' + label + ': could not load</div></div>';
    if (p.pdf || /\.(heic|heif)$/i.test(p.path || '')) return '<div><a class="lnk" href="' + p.url + '" target="_blank" rel="noopener">Open ' + label + ' (' + (p.pdf ? 'PDF' : 'HEIC') + ') →</a></div>';
    return '<div><div class="muted" style="font-size:.78rem;margin-bottom:4px">' + label + '</div><a href="' + p.url + '" target="_blank" rel="noopener"><img src="' + p.url + '" alt="' + label + '"></a></div>';
  }).join('');
  box.innerHTML =
    '<div class="doc-head"><img src="/assets/logo-white.png" alt="AirMilesHK"><div class="t">Selling agreement<small>' + U.esc(a.terms_version) + '</small></div></div>' +
    '<div class="doc-body">' +
      '<h3>Seller</h3><dl>' + row('Full name (as on passport)', a.full_name) + row('Phone', a.phone) + row('Email', a.email) + '</dl>' +
      '<h3>Sale agreed</h3><dl>' + row('Programme', a.programme) + row('Account / membership no.', a.account_number) + row('Quantity agreed', U.num(a.quantity)) + row('Price agreed', a.price_agreed) + row('Quote reference', a.ref) + '</dl>' +
      '<h3>Signature</h3><dl>' + row('Signed on', hk + ' (Hong Kong time)') + row('Terms version', a.terms_version) + row('IP address', a.ip) + row('Device', a.user_agent) +
        '<dt>Typed signature</dt><dd><span class="sig">' + U.esc(a.signature) + '</span></dd>' +
        row('Accepted terms', a.accepted ? 'Yes — "I have read and accept the selling terms"' : 'No') + '</dl>' +
      '<h3>Identity document</h3>' + (photos ? '<div class="ids">' + photos + '</div>' : '<p class="muted">No ID photo on file.</p>') +
      '<h3>Terms</h3><p class="terms">The seller accepted the AirMilesHK selling terms (' + U.esc(a.terms_version) + ') published at airmileshk.com/selling-to-us, including: account holder only; ID name matches the loyalty account; payment only to an account in the seller\'s own name; six-month term using only the quantity agreed; bookings completed within the term; programme closure risk and pro-rata return of payment for unredeemed miles; ID deleted 12 months after the agreement ends.</p>' +
    '</div>' +
    '<div class="doc-foot">Record ID ' + U.esc(a.id) + ' · Generated ' + new Date().toLocaleString('en-GB') + ' · AirMilesHK · market.airmileshk.com</div>';
  U.$('#pdf').onclick = function () { window.print(); };
})();
