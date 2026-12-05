// Admin: one signed seller agreement — full record, ID photos, account login (reveal on demand),
// logged corrections, printable to PDF (the password is never printed).
(async function () {
  var ctx = await App.start({ page: 'admin', auth: 'admin' });
  if (!ctx || !ctx.profile || !ctx.profile.is_admin) return;
  var box = U.$('#doc'), id = U.param('id');
  var LABEL = { phone: 'Phone', email: 'Email', programme: 'Programme', account_number: 'Account / membership no.', login_username: 'Login email / username',
                quantity: 'Quantity agreed', price_agreed: 'Price agreed', account_password: 'Account password' };

  async function render() {
    var a;
    try { a = await API.adminGetAgreement(id); } catch (e) { box.innerHTML = '<div class="doc-body">Could not load: ' + U.esc(e.message) + '</div>'; return; }
    if (!a) { box.innerHTML = '<div class="doc-body">Agreement not found.</div>'; return; }
    var hk = new Date(a.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    document.title = 'Agreement — ' + a.full_name + ' — ' + a.programme + ' | AirMilesHK';
    var edited = {}; (a.corrections || []).forEach(function (c) { edited[c.field] = true; });
    function row(k, v, field) {
      return '<dt>' + U.esc(k) + '</dt><dd>' + (v === '' || v == null ? '—' : U.esc(v)) +
        (field && edited[field] ? ' <span class="chip gold" style="font-size:.6rem">corrected</span>' : '') +
        (field ? ' <button class="btn ol sm no-print" style="padding:2px 10px;margin-left:6px" data-edit="' + field + '">Edit</button>' : '') + '</dd>';
    }
    var pw = a.has_password
      ? '<span id="pw-val" class="pw-hidden">••••••••••</span> <button class="btn sm no-print" style="padding:2px 10px;margin-left:6px" id="pw-reveal">Reveal</button>' +
        '<button class="btn ol sm no-print" style="padding:2px 10px;margin-left:6px" data-edit="account_password">Edit</button>' +
        '<button class="btn danger sm no-print" style="padding:2px 10px;margin-left:6px" id="pw-del">Delete</button>'
      : (a.password_deleted_at ? '<span class="muted">Deleted ' + U.esc(U.date(a.password_deleted_at)) + '</span>' : '<span class="muted">Not provided</span>') +
        ' <button class="btn ol sm no-print" style="padding:2px 10px;margin-left:6px" data-edit="account_password">Add</button>';
    var photos = (a.photos || []).map(function (p, i) {
      var label = i === 0 ? 'Passport / ID' : 'Back of ID';
      if (!p.url) return '<div><div class="muted">' + label + ': could not load</div></div>';
      if (p.pdf || /\.(heic|heif)$/i.test(p.path || '')) return '<div><a class="lnk" href="' + p.url + '" target="_blank" rel="noopener">Open ' + label + ' (' + (p.pdf ? 'PDF' : 'HEIC') + ') →</a></div>';
      return '<div><div class="muted" style="font-size:.78rem;margin-bottom:4px">' + label + '</div><a href="' + p.url + '" target="_blank" rel="noopener"><img src="' + p.url + '" alt="' + label + '"></a></div>';
    }).join('');
    var corr = (a.corrections || []).map(function (c) {
      return '<tr><td>' + U.esc(new Date(c.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</td>' +
        '<td>' + U.esc(LABEL[c.field] || c.field) + '</td><td>' + U.esc(c.old_value || '—') + '</td><td>' + U.esc(c.new_value || '—') + '</td><td>' + U.esc(c.reason || '') + '</td></tr>';
    }).join('');
    box.innerHTML =
      '<div class="doc-head"><img src="/assets/logo-white.png" alt="AirMilesHK"><div class="t">Selling agreement<small>' + U.esc(a.terms_version) + '</small></div></div>' +
      '<div class="doc-body">' +
        '<h3>Seller</h3><dl>' + row('Full name (as on passport)', a.full_name) + row('Phone', a.phone, 'phone') + row('Email', a.email, 'email') + '</dl>' +
        '<h3>Sale agreed</h3><dl>' + row('Programme', a.programme, 'programme') + row('Account / membership no.', a.account_number, 'account_number') +
          row('Quantity agreed', U.num(a.quantity), 'quantity') + row('Price agreed', a.price_agreed, 'price_agreed') + row('Quote reference', a.ref) + '</dl>' +
        '<h3>Account login <span class="chip gold no-print" style="font-size:.6rem;letter-spacing:.08em">Private</span></h3><dl>' +
          row('Login email / username', a.login_username, 'login_username') +
          '<dt>Password</dt><dd>' + pw + '<div class="print-only muted" style="font-size:.78rem">Not included in printed copies.</div></dd></dl>' +
        '<h3>Signature</h3><dl>' + row('Signed on', hk + ' (Hong Kong time)') + row('Terms version', a.terms_version) + row('IP address', a.ip) + row('Device', a.user_agent) +
          '<dt>Typed signature</dt><dd><span class="sig">' + U.esc(a.signature) + '</span></dd>' +
          row('Accepted terms', a.accepted ? 'Yes — "I have read and accept the selling terms"' : 'No') + '</dl>' +
        '<h3>Identity document</h3>' + (photos ? '<div class="ids">' + photos + '</div>' : '<p class="muted">No ID photo on file.</p>') +
        (corr ? '<h3>Corrections after signing</h3><table class="tbl" style="font-size:.8rem;width:100%"><thead><tr><th>When (HK)</th><th>Detail</th><th>Was</th><th>Now</th><th>Reason</th></tr></thead><tbody>' + corr + '</tbody></table>' : '') +
        '<h3>Terms</h3><p class="terms">The seller accepted the AirMilesHK selling terms (' + U.esc(a.terms_version) + ') published at airmileshk.com/selling-to-us, including: account holder only; ID name matches the loyalty account; payment only to an account in the seller\'s own name; six-month term using only the quantity agreed; bookings completed within the term; programme closure risk and pro-rata return of payment for unredeemed miles; ID deleted 12 months after the agreement ends.</p>' +
      '</div>' +
      '<div class="doc-foot">Record ID ' + U.esc(a.id) + ' · Generated ' + new Date().toLocaleString('en-GB') + ' · AirMilesHK · market.airmileshk.com</div>';

    U.$$('#doc [data-edit]').forEach(function (b) {
      b.onclick = async function () {
        var f = b.dataset.edit, isPw = f === 'account_password';
        var cur = isPw ? '' : f === 'quantity' ? String(a.quantity) : (a[f] || '');
        var v = prompt((isPw ? 'New account password' : 'Correct ' + LABEL[f]) + ':', cur);
        if (v === null) return;
        if (!isPw && v.trim() === String(cur).trim()) return;
        var why = prompt('Reason for the change (optional, saved in the record):', isPw ? 'Seller sent new password' : 'Seller typed it wrong');
        if (why === null) return;
        try { await API.adminCorrectAgreement(a.id, f, v, why); U.toast('Saved'); render(); } catch (e) { U.toast(e.message, true); }
      };
    });
    var rv = U.$('#pw-reveal');
    if (rv) rv.onclick = async function () {
      if (rv.dataset.shown) { U.$('#pw-val').textContent = '••••••••••'; rv.textContent = 'Reveal'; delete rv.dataset.shown; return; }
      try { var p = await API.adminRevealPassword(a.id); U.$('#pw-val').textContent = p; rv.textContent = 'Hide'; rv.dataset.shown = '1'; }
      catch (e) { U.toast(e.message, true); }
    };
    var del = U.$('#pw-del');
    if (del) del.onclick = async function () {
      if (!confirm('Delete the saved account password for good? You can add a new one later.')) return;
      try { await API.adminDeletePassword(a.id); U.toast('Password deleted'); render(); } catch (e) { U.toast(e.message, true); }
    };
  }
  U.$('#pdf').onclick = function () { var v = U.$('#pw-val'); if (v) v.textContent = '••••••••••'; var r = U.$('#pw-reveal'); if (r) { r.textContent = 'Reveal'; delete r.dataset.shown; } window.print(); };
  render();
})();
