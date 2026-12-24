/* ISTA — Calls & follow-up history of one customer / hotel.
 *   CallHist.open(key)                 modal with the whole history (key = customer id: a customer's or a hotel's)
 *   CallHist.mount(el, key, {canLog})  the same as a card (used on the customer page)
 * Shows the next follow-up first (Today's / Overdue / Tomorrow…), then every call with its notes, outcome, classification and next follow-up, then every follow-up and what became of it. */
var CallHist = (function () {
  'use strict';
  var H = {}, esc = U.esc;

  H.load = function (key) {
    return Promise.all([
      DB.list('calls', function (c) { return Svc.custKey(c) === key; }),
      DB.list('followUps', function (f) { return Svc.custKey(f) === key; }),
      DB.list('enquiries', function (e) { return Svc.custKey(e) === key; }),
      UI.lookups()
    ]).then(function (r) { return { calls: r[0].sort(U.by('callAt', 'desc')), fus: r[1], enqs: r[2], L: r[3] }; });
  };

  H.html = function (d) {
    var L = d.L, t = U.today(), open = d.fus.filter(function (f) { return f.status === 'Open'; }).sort(U.by('dueDate')), nxt = open[0], enqNo = {};
    d.enqs.forEach(function (e) { enqNo[e.id] = e.enqNo; });
    var h = '';
    if (nxt) {
      var kind = nxt.dueDate < t ? 'Overdue follow-up' : nxt.dueDate === t ? "Today's follow-up" : 'Next follow-up';
      h += '<div class="alert-strip ' + (nxt.dueDate < t ? 'bad' : nxt.dueDate === t ? 'warn' : 'info') + '" style="margin:0 0 12px"><span class="as-ico">⏰</span><div class="as-body"><strong>' + kind + ' · ' + U.fmtDate(nxt.dueDate) + ' (' + U.relDay(nxt.dueDate) + ')</strong>' +
        (nxt.note ? '<br><span style="white-space:pre-wrap">' + esc(nxt.note) + '</span>' : '') + ' <span class="muted">— ' + UI.userName(L, nxt.ownerId) + '</span></div></div>';
    } else h += '<p class="muted" style="font-size:12.5px;margin:0 0 12px">No follow-up is scheduled.</p>';

    h += '<h4 style="margin:0 0 8px;font-size:13px">Calls <span class="kanban-count">' + d.calls.length + '</span></h4>';
    h += d.calls.length ? '<div class="timeline">' + d.calls.map(function (c) {
      return '<div class="tl-item k-call"><div class="tl-when">' + U.fmtDT(c.callAt) + ' · ' + esc((L.userMap[c.ownerId] || {}).name || 'Unknown') + '</div>' +
        '<div class="tl-what"><strong>' + esc(c.outcome || 'Call') + '</strong> ' + UI.badge(c.pipeline) + (c.quoteSubStatus ? ' <span class="tag">' + esc(c.quoteSubStatus) + '</span>' : '') + (enqNo[c.enquiryId] ? ' <span class="mono" style="font-size:11.5px">' + esc(enqNo[c.enquiryId]) + '</span>' : '') + '</div>' +
        (c.durationSec > 0 || c.interest || c.customerResponse ? '<div class="tl-who">' + [c.durationSec > 0 ? '⏱ ' + Svc.fmtDuration(c.durationSec) + ' <span class="muted">(entered manually)</span>' : '', c.interest ? 'Interest: <strong>' + esc(c.interest) + '</strong>' : '', c.customerResponse ? 'Response: <strong>' + esc(c.customerResponse) + '</strong>' : ''].filter(Boolean).join(' · ') + '</div>' : '') +
        (UI.clean(c.notes) ? '<div class="tl-who" style="white-space:pre-wrap;color:var(--text)">' + esc(c.notes) + '</div>' : '<div class="tl-who muted">No notes</div>') +
        (UI.clean(c.responseNote) ? '<div class="tl-who">Customer said: ' + esc(c.responseNote) + '</div>' : '') + (UI.clean(c.remarks) ? '<div class="tl-who">Remarks: ' + esc(c.remarks) + '</div>' : '') +
        (c.nextFollowUp ? '<div class="tl-who">⏰ Next follow-up: <strong>' + U.fmtDate(c.nextFollowUp) + (c.nextFollowUpTime ? ' ' + esc(c.nextFollowUpTime) : '') + '</strong>' + (UI.clean(c.followUpNote) ? ' — ' + esc(c.followUpNote) : '') + '</div>' : '') + '</div>';
    }).join('') + '</div>' : '<p class="muted" style="font-size:12.5px;margin:0 0 12px">No calls logged yet.</p>';

    var fus = d.fus.slice().sort(U.by('dueDate', 'desc'));
    h += '<h4 style="margin:14px 0 8px;font-size:13px">Follow-ups <span class="kanban-count">' + fus.length + '</span></h4>';
    h += fus.length ? '<div class="timeline">' + fus.map(function (f) {
      var late = f.status === 'Open' && f.dueDate < t;
      return '<div class="tl-item k-call"><div class="tl-when">' + U.fmtDate(f.dueDate) + ' · ' + UI.badge(late ? 'Overdue' : f.status === 'Open' ? (f.dueDate === t ? 'Due today' : 'Open') : f.status) + (f.doneAt ? ' <span class="muted">' + U.fmtDate(f.doneAt) + '</span>' : '') + '</div>' +
        '<div class="tl-what">' + (UI.clean(f.note) ? '<span style="white-space:pre-wrap">' + esc(f.note) + '</span>' : '<span class="muted">No note</span>') + '</div><div class="tl-who">' + esc((L.userMap[f.ownerId] || {}).name || '') + '</div></div>';
    }).join('') + '</div>' : '<p class="muted" style="font-size:12.5px;margin:0">No follow-ups yet.</p>';
    return h;
  };

  H.open = function (key) {
    return H.load(key).then(function (d) {
      var co = d.L.companyMap[key] || {};
      UI.modal({ title: 'Call & follow-up history', size: 'lg', sub: esc(co.name || ''), body: H.html(d),
        actions: [{ label: 'Close' }].concat(Auth.can('calls.create') ? [{ label: '📞 Log call', cls: 'btn-primary', onClick: function () { location.href = U.url('calls.php', { log: 1, company: key }); return false; } }] : []) });
    });
  };

  H.mount = function (el, key, o) {
    o = o || {};
    el.innerHTML = '<div class="card" style="margin:0 0 14px"><div class="card-title"><h3>Calls &amp; follow-ups</h3>' + (o.canLog ? '<a class="btn-secondary btn-xs" href="' + U.url('calls.php', { log: 1, company: key }) + '">📞 Log call</a>' : '') + '</div><div data-hist-body><p class="muted" style="font-size:12.5px;margin:0">Loading…</p></div></div>';
    return H.load(key).then(function (d) { el.querySelector('[data-hist-body]').innerHTML = H.html(d); });
  };

  return H;
})();
