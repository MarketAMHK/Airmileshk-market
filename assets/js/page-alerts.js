// Manage broker alerts from the personal link in every alert email (/alerts?t=…). Opening it also confirms the sign-up.
(async function () {
  await App.start({ page: 'brokers' });
  var box = U.$('#box'), t = (U.param('t') || '').trim(), act = U.param('a');
  function fail(m) { box.classList.add('done-card'); box.innerHTML = '<div class="big">Sorry</div><p>' + U.esc(m) + '</p><a class="btn ol mt" href="/brokers">Sign up again</a>'; }
  if (!/^[0-9a-f-]{36}$/i.test(t)) return fail('This link is incomplete. Please use the link in the email again.');

  if (act === 'off') {
    try { await API.alertUnsubscribe(t); } catch (e) { return fail(e.message); }
    box.classList.add('done-card');
    box.innerHTML = '<div class="big">Unsubscribed</div><p>You won\'t get any more alert emails.</p><button class="btn ol mt" id="resub">Changed your mind? Turn alerts back on</button>';
    U.$('#resub').onclick = function () { location.href = '/alerts?t=' + t; };
    return;
  }

  var p;
  try { p = await API.alertGet(t); } catch (e) { return fail(e.message); }
  function render(note) {
    box.classList.remove('done-card');
    box.innerHTML = (note || '') +
      (!p.active ? '<div class="note gold mb">Your alerts are switched off. Save below to turn them back on.</div>' : '') +
      '<div id="af"></div><div id="a-err"></div>' +
      '<button class="btn block mt" id="a-save">Save my alerts</button>' +
      (p.active ? '<p style="text-align:center;margin-top:14px"><button class="lnk" id="a-off" style="background:none;border:0;cursor:pointer;color:var(--t3)">Unsubscribe from all alerts</button></p>' : '');
    var af = U.$('#af'); af.innerHTML = AlertForm.html(p, false); AlertForm.bind(af);
    U.$('#a-save').onclick = async function () {
      var v = AlertForm.read(af), bad = AlertForm.check(v), err = U.$('#a-err');
      err.innerHTML = bad ? '<div class="note red mt">' + U.esc(bad) + '</div>' : '';
      if (bad) return;
      var btn = U.$('#a-save'); U.btnBusy(btn, true, 'Saving…');
      try { await API.alertUpdate(t, v); Object.assign(p, v, { active: true }); render('<div class="note green mb">Saved. Your alerts are on.</div>'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      catch (e) { err.innerHTML = '<div class="note red mt">' + U.esc(e.message) + '</div>'; U.btnBusy(btn, false); }
    };
    var off = U.$('#a-off');
    if (off) off.onclick = function () { if (confirm('Stop all alert emails?')) location.href = '/alerts?t=' + t + '&a=off'; };
  }
  render(p.just_confirmed ? '<div class="note green mb"><strong>You\'re confirmed.</strong> Alerts start now. You can fine-tune them below at any time.</div>' : '');
})();
