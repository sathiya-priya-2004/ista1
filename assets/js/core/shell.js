/* ISTA — app shell behaviour */
(function () {
  'use strict';
  var pageFns = [];
  var allowed = null;

  /** Pages register with App.page(async fn). Runs after auth guard. */
  window.App = {
    page: function (fn) { pageFns.push(fn); if (allowed === true) run(fn); }
  };
  var ready = null;
  function run(fn) { (ready || (ready = Promise.resolve().then(function () { return window.Seed && Seed.migrate ? Seed.migrate() : null; }).catch(function () {}).then(function () { return Auth.can('records.all') ? null : Auth.loadOwners(); }))).then(fn).catch(UI.fail); }

  function boot() {
    if (APP.page === 'login') { allowed = true; pageFns.forEach(run); return; }
    allowed = Auth.guardPage();
    var u = Auth.user();
    if (!u) return;
    var ini = U.initials(u.name), role = (Auth.ROLES[u.role] || {}).label || u.role;
    ['uAvatar', 'uAvatar2'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = ini; });
    ['uName', 'uName2'].forEach(function (id) { var e = document.getElementById(id); if (e) e.textContent = u.name; });
    var r1 = document.getElementById('uRole'); if (r1) r1.textContent = role.toUpperCase();
    var r2 = document.getElementById('uRole2'); if (r2) r2.textContent = role + ' · @' + u.username;
    // Hide nav entries the role cannot use (cosmetic: the server enforces the same permissions on every request)
    U.qsa('[data-perm]').forEach(function (el) { if (!Auth.can(el.dataset.perm)) el.remove(); });
    U.qsa('.nav-group').forEach(function (g) { if (!g.querySelector('.nav-drop a')) g.remove(); });
    U.qsa('.mobile-nav-divider').forEach(function (d) {
      var n = d.nextElementSibling; if (!n || n.classList.contains('mobile-nav-divider')) d.remove();
    });
    if (!allowed) { UI.denied(); return; }
    pageFns.forEach(run);
    initSearch(); initBell();
    if (u.mustChangePassword && APP.page !== 'settings') {
      var p = document.getElementById('page');
      if (p) p.insertAdjacentHTML('afterbegin', '<div class="alert-strip warn no-print"><span class="as-ico">🔑</span><div class="as-body"><strong>You are using the default admin password.</strong> Change it in Settings → Users before real data goes in.</div><a class="btn-secondary btn-sm" href="' + U.url('settings.php', { tab: 'users' }) + '">Change now</a></div>');
    }
  }

  /* ── Menus ─────────────────────────────────── */
  window.toggleUserMenu = function (ev) { ev.stopPropagation(); var m = document.getElementById('userMenu'); if (m) m.hidden = !m.hidden; closeGroups(); };
  window.toggleNavGroup = function (btn, ev) {
    ev.stopPropagation();
    var drop = btn.nextElementSibling, open = drop.hidden;
    closeGroups(); drop.hidden = !open; btn.setAttribute('aria-expanded', open);
  };
  function closeGroups() { U.qsa('.nav-drop').forEach(function (d) { d.hidden = true; }); U.qsa('.nav-group > .nav-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); }); }
  window.toggleMobileNav = function () {
    var d = document.getElementById('mobileNavDrawer'), b = document.getElementById('mobileNavBackdrop');
    if (!d || !b) return;
    var open = !d.classList.contains('open');
    d.hidden = false; b.hidden = false; void d.offsetWidth;
    d.classList.toggle('open', open); b.classList.toggle('open', open);
    document.body.style.overflow = open ? 'hidden' : '';
    if (!open) setTimeout(function () { d.hidden = true; b.hidden = true; }, 220);
  };
  window.closeMobileNav = function () {
    var d = document.getElementById('mobileNavDrawer'), b = document.getElementById('mobileNavBackdrop');
    if (!d || !b) return;
    d.classList.remove('open'); b.classList.remove('open'); document.body.style.overflow = '';
    setTimeout(function () { d.hidden = true; b.hidden = true; }, 220);
  };
  document.addEventListener('click', function (ev) {
    var m = document.getElementById('userMenu'); if (m && !m.hidden && !ev.target.closest('.user-wrap')) m.hidden = true;
    if (!ev.target.closest('.nav-group')) closeGroups();
    var bm = document.getElementById('bellMenu'); if (bm && !bm.hidden && !ev.target.closest('.bell-wrap')) bm.hidden = true;
    var sr = document.getElementById('searchResults'); if (sr && !sr.hidden && !ev.target.closest('.topsearch')) sr.hidden = true;
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { var m = document.getElementById('userMenu'); if (m) m.hidden = true; closeGroups(); window.closeMobileNav(); }
    if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) { var g = document.getElementById('globalSearch'); if (g) { ev.preventDefault(); g.focus(); } }
  });

  /* ── Global search: company, contact, phone, ENQ/QTN/SO numbers ─── */
  function initSearch() {
    var inp = document.getElementById('globalSearch'), box = document.getElementById('searchResults');
    if (!inp) return;
    var sel = -1;
    var go = U.debounce(function () {
      var q = inp.value.trim().toLowerCase(), qd = q.replace(/\D/g, '');
      if (q.length < 2) { box.hidden = true; return; }
      DB.snapshot().then(function (s) {
        var groups = [];
        function add(title, items) { if (items.length) groups.push({ title: title, items: items.slice(0, 6) }); }
        var cmap = {}; s.leads.forEach(function (l) { cmap[l.id] = { name: l.companyName }; }); s.companies.forEach(function (c) { cmap[c.id] = c; });
        add('Hotels & contacts', s.companies.filter(function (c) {
          if (c.name.toLowerCase().indexOf(q) >= 0 || (c.code || '').toLowerCase().indexOf(q) >= 0) return true;
          var phones = (c.phones || []).map(function (p) { return p.number; });
          var names = [];
          (c.contacts || []).forEach(function (ct) { names.push(ct.name.toLowerCase()); (ct.phones || []).forEach(function (p) { phones.push(p.number); }); });
          if (names.some(function (n) { return n.indexOf(q) >= 0; })) return true;
          return qd.length >= 4 && phones.some(function (p) { return String(p).replace(/\D/g, '').indexOf(qd) >= 0; });
        }).map(function (c) { return { href: U.url('company.php', { id: c.id }), t: c.name, s: c.code + ' · ' + c.type }; }));
        add('Customers', s.leads.filter(function (l) { return (l.companyName + ' ' + l.contactName + ' ' + l.leadNo).toLowerCase().indexOf(q) >= 0 || (qd.length >= 4 && (l.phones || []).some(function (p) { return String(p.number).replace(/\D/g, '').indexOf(qd) >= 0; })); })
          .map(function (l) { return { href: U.url('customer-form.php', { id: l.id }), t: l.companyName, s: l.leadNo + ' · ' + l.status }; }));
        add('Enquiries', s.enquiries.filter(function (e) { return (e.enqNo || '').toLowerCase().indexOf(q) >= 0; }).map(function (e) { return { href: U.url('enquiry.php', { id: e.id }), t: e.enqNo, s: (cmap[Svc.custKey(e)] || {}).name }; }));
        add('Quotations', s.quotations.filter(function (x) { return (x.quoteNo || '').toLowerCase().indexOf(q) >= 0; }).map(function (x) { return { href: U.url('quotation.php', { id: x.id }), t: x.quoteNo, s: (cmap[Svc.custKey(x)] || {}).name + ' · ' + x.status }; }));
        add('Orders', s.orders.filter(function (x) { return (x.orderNo || '').toLowerCase().indexOf(q) >= 0 || (x.poRef || '').toLowerCase().indexOf(q) >= 0; }).map(function (x) { return { href: U.url('order.php', { id: x.id }), t: x.orderNo, s: (cmap[Svc.custKey(x)] || {}).name + ' · ' + x.status }; }));
        add('Dispatches / LR', s.dispatches.filter(function (x) { return (x.dspNo + ' ' + x.lrNo).toLowerCase().indexOf(q) >= 0; }).map(function (x) { return { href: U.url('dispatch.php', { tab: 'list', open: x.id }), t: x.dspNo, s: 'LR ' + (x.lrNo || '—') + ' · ' + x.status }; }));
        sel = -1;
        box.innerHTML = groups.length ? groups.map(function (g) {
          return '<div class="sr-group">' + U.esc(g.title) + '</div>' + g.items.map(function (i) { return '<a class="sr-item" href="' + i.href + '">' + U.esc(i.t) + '<small>' + U.esc(i.s || '') + '</small></a>'; }).join('');
        }).join('') : '<div class="sr-item muted">No matches for “' + U.esc(inp.value) + '”</div>';
        box.hidden = false;
      });
    }, 150);
    inp.addEventListener('input', go);
    inp.addEventListener('focus', function () { if (inp.value.trim().length >= 2) go(); });
    inp.addEventListener('keydown', function (e) {
      var items = U.qsa('a.sr-item', box);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!items.length) return;
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach(function (a, i) { a.classList.toggle('sel', i === sel); });
      } else if (e.key === 'Enter' && items.length) { location.href = (items[sel] || items[0]).href; }
    });
  }

  /* ── Notifications bell ──────────────────────────────────────────────
   * Notifications are derived from the live records every time (so they can never be duplicated, never go stale and clear themselves
   * once the problem is fixed). Each has a stable key; the keys a user has opened are stored per user in MySQL (api/notifications.php). */
  function initBell() {
    var btn = document.getElementById('bellBtn'), menu = document.getElementById('bellMenu'), cnt = document.getElementById('bellCount');
    if (!btn) return;
    var items = [], reads = {}, loading = false;

    function build(s, cfg) {
      var today = U.today(), out = [];
      var cmap = {}; s.leads.forEach(function (l) { cmap[l.id] = { name: l.companyName }; }); s.companies.forEach(function (c) { cmap[c.id] = c; });
      var cname = function (r) { return (cmap[Svc.custKey(r)] || {}).name || ''; };
      var short = function (no) { return String(no || '').split('/').pop(); };
      Auth.scope(s.followUps.filter(function (f) { return f.status === 'Open' && f.dueDate <= today; }), 'ownerId', cfg).sort(U.by('dueDate')).forEach(function (f) {
        out.push({ key: 'fu:' + f.id + ':' + f.dueDate, ico: '📞', t: 'Follow-up ' + (f.dueDate < today ? 'overdue' : 'due today') + ' · ' + cname(f), s: U.fmtDate(f.dueDate) + (f.note ? ' · ' + f.note : ''), href: U.url('calls.php', { tab: 'followups' }) });
      });
      if (Auth.can('production.view')) {
        var batchesBy = {}; s.batches.forEach(function (b) { (batchesBy[b.orderId] = batchesBy[b.orderId] || []).push(b); });
        s.orders.filter(function (o) { return !o.manualStatus && ['Confirmed', 'Batch', 'Production', 'Packing'].indexOf(o.status) >= 0 && Svc.unbatched(o, batchesBy[o.id] || []).some(function (r) { return r.remaining > 0; }); }).forEach(function (o) {
          out.push({ key: 'ord:' + o.id + ':' + (batchesBy[o.id] || []).length, ico: '📦', t: 'Order needs a production batch · ' + short(o.orderNo), s: cname(o) + ' · confirmed ' + U.fmtDate(o.confirmedAt),
            href: Auth.can('production.edit') ? U.url('production.php', { neworder: o.id }) : U.url('order.php', { id: o.id }) });
        });
      }
      if (Auth.can('quotations.view')) Auth.scope(s.quotations, 'ownerId', cfg).filter(function (q) { return q.status === 'Sent' || q.status === 'Revised'; }).forEach(function (q) {
        var rev = q.revisions.filter(function (x) { return x.sentAt; }).pop(); if (!rev) return;
        var exp = U.addDays(U.ymd(rev.sentAt), U.n(rev.validityDays) || 15);
        if (exp <= U.addDays(today, 2)) out.push({ key: 'qte:' + q.id + ':' + exp, ico: '🧾', t: 'Quotation ' + (exp < today ? 'expired' : 'expiring') + ' · ' + q.quoteNo, s: 'Valid till ' + U.fmtDate(exp), href: U.url('quotation.php', { id: q.id }) });
      });
      return out;
    }

    function draw(err) {
      var unread = items.filter(function (i) { return !reads[i.key]; });
      cnt.hidden = !unread.length; cnt.textContent = unread.length > 99 ? '99+' : unread.length;
      var sorted = unread.concat(items.filter(function (i) { return reads[i.key]; }));
      menu.innerHTML = '<div class="bm-head" style="display:flex;align-items:center"><span>Notifications (' + unread.length + ' unread)</span>' + (unread.length ? '<button type="button" class="btn-ghost btn-xs" data-markall style="margin-left:auto">Mark all as read</button>' : '') + '</div>' +
        (err ? '<div class="empty-state" style="padding:18px"><strong>Could not load notifications</strong><p>' + U.esc(err) + '</p><button type="button" class="btn-secondary btn-sm" data-retry>Try again</button></div>'
          : sorted.length ? sorted.slice(0, 40).map(function (i) {
            var rd = !!reads[i.key];
            return '<a href="' + U.esc(i.href) + '" data-nk="' + U.esc(i.key) + '" style="' + (rd ? 'opacity:.62' : 'font-weight:600') + '">' + (rd ? '' : '<span style="color:var(--orange);margin-right:4px">●</span>') + i.ico + ' ' + U.esc(i.t) + '<small>' + U.esc(i.s) + '</small></a>';
          }).join('') : '<div class="empty-state" style="padding:24px;"><strong>All clear ✓</strong><p>Nothing overdue, blocked or waiting.</p></div>');
    }

    function refresh() {
      if (loading) return; loading = true;
      Promise.all([DB.snapshot(), DB.settings(), Api.get('notifications.php', { action: 'reads' }).then(function (r) { return r.data; }, function () { return []; })]).then(function (r) {
        reads = {}; (r[2] || []).forEach(function (k) { reads[k] = true; });
        items = build(r[0], r[1]); draw();
      }).catch(function (e) { draw((e && e.message) || 'Please try again.'); }).then(function () { loading = false; });
    }
    function mark(keys, unread) {
      keys.forEach(function (k) { if (unread) delete reads[k]; else reads[k] = true; });
      draw();
      return Api.post('notifications.php', { action: unread ? 'unread' : 'read', keys: keys }).catch(function (e) { UI.toast('Could not save the read state: ' + e.message, 'warn'); });
    }
    menu.addEventListener('click', function (e) {
      if (e.target.closest('[data-retry]')) { e.stopPropagation(); refresh(); return; }
      if (e.target.closest('[data-markall]')) { e.stopPropagation(); mark(items.filter(function (i) { return !reads[i.key]; }).map(function (i) { return i.key; })); return; }
      var a = e.target.closest('a[data-nk]');
      if (a) {   // open the related record; remember it as read first (the request is sent before the page changes)
        e.preventDefault();
        var href = a.getAttribute('href'), k = a.dataset.nk;
        if (reads[k]) { location.href = href; return; }
        mark([k]).then(function () { location.href = href; });
      }
    });
    btn.onclick = function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; if (!menu.hidden) refresh(); };
    window.addEventListener('ista:change', U.debounce(refresh, 600));
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
