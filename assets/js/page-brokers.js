// Public broker / buyer alert sign-up (/brokers). No account needed; confirmed by email.
(async function () {
  await App.start({ page: 'brokers' });
  var form = U.$('#bf'), af = U.$('#af'), err = U.$('#b-err');
  af.innerHTML = AlertForm.html({}, true);
  AlertForm.bind(af);
  var pre = (U.param('programme') || '').toLowerCase();   // e.g. /brokers?programme=emirates from a programme page
  if (pre) {
    var pages = window.PROGRAMME_PAGES || {};
    U.$$('.af-progs input', af).forEach(function (x) { if (pages[x.value] === pre || x.value.toLowerCase() === pre) { x.checked = true; x.closest('.af-p').classList.add('on'); } });
  }
  function say(t) { err.innerHTML = t ? '<div class="note red mt">' + t + '</div>' : ''; if (t) err.scrollIntoView({ block: 'center' }); }

  form.onsubmit = async function (e) {
    e.preventDefault(); say('');
    var p = AlertForm.read(af), bad = AlertForm.check(p);
    if (bad) return say(U.esc(bad));
    p.website = U.$('#b-website').value;
    var btn = U.$('#b-send'); U.btnBusy(btn, true, 'Sending…');
    try {
      var res = await API.alertSubscribe(p) || {};
      form.outerHTML = '<div class="form-card done-card"><div class="big">Check your email</div>' +
        '<p>We sent a confirmation link to <strong>' + U.esc(p.email) + '</strong>. Press it to start your alerts.</p>' +
        '<p class="f-hint">Nothing there in a few minutes? Check spam, or WhatsApp us.</p>' +
        (res.demo_link ? '<p class="note gold">Demo mode: <a class="lnk" href="' + res.demo_link + '">open the confirm link</a></p>' : '') +
        '<a class="btn ol mt" href="/">Browse the marketplace</a></div>';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (x) { say(U.esc(x.message)); U.btnBusy(btn, false); }
  };
})();
