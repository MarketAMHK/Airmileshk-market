// Shared alert-preferences form, used by /brokers (sign up) and /alerts (manage from the email link).
window.AlertForm = (function () {
  var GROUPS = [['airline', 'Airline miles'], ['hotel', 'Hotel points'], ['bank', 'Credit card points']];
  function esc(s) { return U.esc(s == null ? '' : String(s)); }

  function html(p, withEmail) {
    p = p || {};
    var sel = p.programmes || [], P = (window.MARKET_CONFIG || {}).PROGRAMMES || {};
    var role = p.role === 'buyer' ? 'buyer' : 'broker';
    return '' +
      '<span class="f-label">I am</span>' +
      '<div class="seg mb" role="radiogroup">' +
        '<label><input type="radio" name="af-role" value="broker"' + (role === 'broker' ? ' checked' : '') + '><span>A broker / reseller</span></label>' +
        '<label><input type="radio" name="af-role" value="buyer"' + (role === 'buyer' ? ' checked' : '') + '><span>Buying for myself</span></label>' +
      '</div>' +
      '<div class="f-row">' +
        '<div class="f-field"><label class="f-label" for="af-name">Name</label><input class="f-input" id="af-name" maxlength="120" autocomplete="name" value="' + esc(p.name) + '"></div>' +
        '<div class="f-field"><label class="f-label" for="af-company">Company (optional)</label><input class="f-input" id="af-company" maxlength="120" autocomplete="organization" value="' + esc(p.company) + '"></div>' +
      '</div>' +
      '<div class="f-row">' +
        (withEmail ? '<div class="f-field"><label class="f-label" for="af-email">Email *</label><input class="f-input" id="af-email" type="email" maxlength="200" autocomplete="email" required></div>'
                   : '<div class="f-field"><span class="f-label">Email</span><div style="padding:11px 0;color:var(--t2)">' + esc(p.email) + '</div></div>') +
        '<div class="f-field"><label class="f-label" for="af-wa">WhatsApp (optional)</label><input class="f-input" id="af-wa" type="tel" maxlength="40" autocomplete="tel" placeholder="+852 9123 4567" value="' + esc(p.whatsapp) + '"></div>' +
      '</div>' +

      '<h3 class="mt">What should we alert you about?</h3>' +
      '<p class="f-hint" style="margin:-4px 0 12px">Tick the programmes you buy. Leave all unticked to hear about every programme.</p>' +
      GROUPS.map(function (g) {
        var list = P[g[0]] || [];
        return '<div class="af-group" data-g="' + g[0] + '"><div class="af-gh"><span>' + g[1] + '</span><button type="button" class="lnk af-all" data-g="' + g[0] + '">Tick all</button></div>' +
          '<div class="af-progs">' + list.map(function (n) {
            return '<label class="af-p' + (sel.indexOf(n) >= 0 ? ' on' : '') + '"><input type="checkbox" value="' + esc(n) + '"' + (sel.indexOf(n) >= 0 ? ' checked' : '') + '>' + esc(n) + '</label>';
          }).join('') + '</div></div>';
      }).join('') +
      '<div class="f-row mt">' +
        '<div class="f-field"><label class="f-label" for="af-min">Minimum balance (optional)</label><input class="f-input" id="af-min" inputmode="numeric" placeholder="e.g. 200k" value="' + (p.min_balance ? U.num(p.min_balance) : '') + '"><div class="f-hint">Only ads with at least this many miles or points.</div></div>' +
        '<div class="f-field"><label class="f-label" for="af-cpp">Max price, US cents per mile (optional)</label><input class="f-input" id="af-cpp" inputmode="decimal" placeholder="e.g. 1.4" value="' + (p.max_cpp != null ? esc(p.max_cpp) : '') + '"><div class="f-hint">Ads "open to offers" are always included.</div></div>' +
      '</div>' +
      '<span class="f-label mt" style="margin-top:14px">How often</span>' +
      '<label class="f-check' + (p.instant !== false ? ' on' : '') + '"><input type="checkbox" id="af-instant"' + (p.instant !== false ? ' checked' : '') + '><span><span class="t">Instant alerts</span><span class="d" style="display:block">An email the moment a matching ad goes live, so you can offer first.</span></span></label>' +
      '<label class="f-check' + (p.weekly !== false ? ' on' : '') + '"><input type="checkbox" id="af-weekly"' + (p.weekly !== false ? ' checked' : '') + '><span><span class="t">Weekly list (Mondays)</span><span class="d" style="display:block">Every available account that matches, new ones first.</span></span></label>';
  }

  function bind(root) {
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.closest('.af-p')) t.closest('.af-p').classList.toggle('on', t.checked);
      if (t.closest('.f-check')) t.closest('.f-check').classList.toggle('on', t.checked);
    });
    U.$$('.af-all', root).forEach(function (b) {
      b.onclick = function () {
        var boxes = U.$$('.af-group[data-g="' + b.dataset.g + '"] input', root), all = boxes.every(function (x) { return x.checked; });
        boxes.forEach(function (x) { x.checked = !all; x.closest('.af-p').classList.toggle('on', !all); });
        b.textContent = all ? 'Tick all' : 'Untick all';
      };
    });
  }

  function read(root) {
    var cpp = U.$('#af-cpp', root).value.trim();
    return {
      role: (U.$('input[name=af-role]:checked', root) || {}).value || 'broker',
      name: U.$('#af-name', root).value.trim(), company: U.$('#af-company', root).value.trim(), whatsapp: U.$('#af-wa', root).value.trim(),
      email: U.$('#af-email', root) ? U.$('#af-email', root).value.trim() : undefined,
      programmes: U.$$('.af-progs input:checked', root).map(function (x) { return x.value; }),
      min_balance: U.parseNum(U.$('#af-min', root).value) || 0,
      max_cpp: cpp ? U.parseDec(cpp) : null,
      instant: U.$('#af-instant', root).checked, weekly: U.$('#af-weekly', root).checked
    };
  }

  function check(p) {
    if (p.email !== undefined && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return 'Please enter a valid email address.';
    if (p.max_cpp != null && !(p.max_cpp > 0 && p.max_cpp < 100)) return 'Max price should be in US cents per mile, e.g. 1.4.';
    if (!p.instant && !p.weekly) return 'Choose instant alerts, the weekly list, or both.';
    return '';
  }

  return { html: html, bind: bind, read: read, check: check };
})();
