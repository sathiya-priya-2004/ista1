/* ISTA — Team Calling (admin only): how many calls each employee has logged, per day, with one employee's calls in detail.
 * Data comes from api/team.php (read-only, admin-only, filtered by the call's own time in the server timezone).
 * Connected / unsuccessful is decided here with Svc.isConnected() — the server only returns counts per outcome.
 * Duration is what the caller typed in; these are CRM entries, not phone-system call records.
 * Live refresh: a cheap "anything new?" check every 8 s while this page is visible, a full refresh when something changed,
 * when the clock hour changes, when the tab comes back, and at least every 60 s (that one also picks up edited / deleted calls). */
App.page(async function () {
  var root = U.qs('#teamRoot'), esc = U.esc;
  var POLL_MS = 8000, FULL_MS = 60000;
  var qp = new URLSearchParams(location.search);
  var st = { date: /^\d{4}-\d{2}-\d{2}$/.test(qp.get('date') || '') ? qp.get('date') : null, user: qp.get('user') || null, sortKey: 'calls', sortDir: -1,
    ov: null, det: null, token: null, hourKey: null, lastFull: 0, busy: false, err: '', prevCalls: {} };

  var LABEL = 'Manually logged duration';
  var style = document.createElement('style');
  style.textContent = '@keyframes tcFlash{from{background:#fff6d6}to{background:transparent}}.tc-flash td{animation:tcFlash 2.5s ease-out}' +
    '.tc-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px}.tc-tools .muted{font-size:12px}.tc-note{font-size:12px;color:var(--text-mid);margin:12px 0 0}' +
    '.tc-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px}@media(max-width:800px){.tc-cards{grid-template-columns:repeat(2,1fr)}}' +
    '.tc-table th.sortable{cursor:pointer}.tc-table tbody tr[data-emp]{cursor:pointer}.tc-wrap{white-space:pre-wrap;min-width:180px}';
  document.head.appendChild(style);

  function dur(sec) { return sec > 0 ? Svc.fmtDuration(sec) : '0m 00s'; }
  function clock(iso) {
    var d = new Date(iso); if (isNaN(d)) return '—';
    var h = d.getHours(), ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return h + ':' + U.pad(d.getMinutes()) + ':' + U.pad(d.getSeconds()) + ' ' + ap;
  }
  function split(byOutcome) {   // connected vs unsuccessful, using the shared grouping in Svc
    var c = 0, u = 0; Object.keys(byOutcome || {}).forEach(function (o) { if (Svc.isConnected(o)) c += byOutcome[o]; else u += byOutcome[o]; });
    return { connected: c, unsuccessful: u };
  }
  function url(params) { return U.url('team.php', params); }
  function sync() { var p = {}; if (st.user) p.user = st.user; if (st.date && !(st.ov && st.ov.ranges.isToday)) p.date = st.date; history.replaceState(null, '', url(p)); }

  function card(label, value, sub, ico) {
    return '<div class="kpi-card"><div class="kpi-row"><div class="kpi-label">' + label + '</div><div class="kpi-icon" style="background:#F2F3F5">' + ico + '</div></div>' +
      '<div class="kpi-value-big num">' + value + '</div><div class="kpi-delta"><span class="delta-sub">' + sub + '</span></div></div>';
  }
  function toolbar() {
    var r = (st.det || st.ov || {}).ranges || {};
    return '<div class="tc-tools"><label style="display:flex;align-items:center;gap:6px;font-size:13px">Date <input type="date" id="tcDate" value="' + esc(r.date || st.date || '') + '"></label>' +
      '<button type="button" class="btn-secondary btn-sm" id="tcToday">Today</button>' +
      '<span class="muted" id="tcStamp">' + (st.err ? '⚠ ' + esc(st.err) : (st.lastFull ? 'Updated ' + clock(new Date(st.lastFull).toISOString()) + (r.isToday ? ' · refreshes automatically' : '') : '')) + ' · ' + esc(r.timezone || '') + '</span></div>';
  }
  var NOTE = '<p class="tc-note">“' + LABEL + '” is the time the employee typed in when saving the call. These are CRM call entries logged by employees — not phone-system call records.</p>';

  function overviewHtml() {
    var o = st.ov, rows = o.employees.map(function (e) { var s = split(e.byOutcome); return Object.assign({}, e, s); });
    var oth = Object.assign({}, o.other, split(o.other.byOutcome));
    var tot = { calls: 0, connected: 0, unsuccessful: 0, durationSec: 0 };
    rows.concat([oth]).forEach(function (e) { tot.calls += e.calls; tot.connected += e.connected; tot.unsuccessful += e.unsuccessful; tot.durationSec += e.durationSec; });
    var r = o.ranges, td = r.isToday;
    rows.sort(function (a, b) { var x = a[st.sortKey], y = b[st.sortKey]; if (typeof x === 'string' || typeof y === 'string') { x = x || ''; y = y || ''; return st.sortDir * (x < y ? -1 : x > y ? 1 : 0); } return st.sortDir * ((x || 0) - (y || 0)); });
    var h = '<div class="tc-cards">' +
      card('Total calls ' + (td ? 'today' : 'on ' + U.fmtDate(r.date)), tot.calls, 'All employees', '📞') +
      card('Current hour', td ? o.hourCalls : '—', td ? esc(r.hour) : 'Only for today', '🕒') +
      card('Previous hour', td ? o.prevHourCalls : '—', td ? esc(r.prevHour) : 'Only for today', '🕘') +
      card('Connected calls', tot.connected, 'Interested, call back, details sent, quotation, negotiation, order, not interested', '✅') +
      card('Unsuccessful calls', tot.unsuccessful, 'No answer, busy / switched off, wrong number', '✖') +
      card(LABEL, dur(tot.durationSec), 'Typed in by callers', '⏱') + '</div>';
    var cols = [['name', 'Employee'], ['calls', 'Total calls'], ['connected', 'Connected'], ['unsuccessful', 'Unsuccessful'], ['durationSec', LABEL], ['lastCallAt', 'Last recorded call']];
    h += '<div class="table-wrap"><table class="data-table tc-table"><thead><tr>' + cols.map(function (c) {
      return '<th class="sortable" data-sort="' + c[0] + '">' + c[1] + (st.sortKey === c[0] ? (st.sortDir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('') + '</tr></thead><tbody>';
    h += rows.length ? rows.map(function (e) {
      var changed = st.prevCalls[e.id] != null && st.prevCalls[e.id] !== e.calls;
      return '<tr data-emp="' + esc(e.id) + '"' + (changed ? ' class="tc-flash"' : '') + '><td><strong>' + esc(e.name) + '</strong></td><td>' + e.calls + '</td><td>' + e.connected + '</td><td>' + e.unsuccessful +
        '</td><td>' + dur(e.durationSec) + '</td><td>' + (e.lastCallAt ? U.fmtDT(e.lastCallAt) : '<span class="muted">No calls</span>') + '</td></tr>'; }).join('')
      : '<tr><td colspan="6" class="muted">No employees with call access were found.</td></tr>';
    if (oth.calls) h += '<tr><td class="muted">Other / unassigned users</td><td>' + oth.calls + '</td><td>' + oth.connected + '</td><td>' + oth.unsuccessful + '</td><td>' + dur(oth.durationSec) + '</td><td>' + (oth.lastCallAt ? U.fmtDT(oth.lastCallAt) : '—') + '</td></tr>';
    h += '</tbody></table></div>';
    st.prevCalls = {}; rows.forEach(function (e) { st.prevCalls[e.id] = e.calls; });
    return h + NOTE;
  }

  function detailHtml() {
    var d = st.det, e = d.employee, calls = d.calls, s = { c: 0, u: 0, sec: 0 };
    calls.forEach(function (c) { if (Svc.isConnected(c.outcome)) s.c++; else s.u++; s.sec += Number(c.durationSec) || 0; });
    var h = '<div style="margin-bottom:12px"><button type="button" class="btn-secondary btn-sm" id="tcBack">← All employees</button></div>' +
      '<div class="section-head"><div><h2>' + esc(e.name) + '</h2><p>Calls on ' + esc(U.fmtDate(d.ranges.date)) + '</p></div></div>' +
      '<div class="tc-cards">' + card('Total calls', calls.length, esc(e.name), '📞') + card('Connected', s.c, 'Connected outcomes', '✅') + card('Unsuccessful', s.u, 'Not connected', '✖') + card(LABEL, dur(s.sec), 'Typed in by the caller', '⏱') + '</div>';
    h += '<div class="table-wrap"><table class="data-table"><thead><tr><th>Call time</th><th>Customer</th><th>Outcome</th><th>' + LABEL + '</th><th>Interest</th><th>Customer response</th><th>Discussion summary</th><th>Remarks</th><th>Follow-up</th></tr></thead><tbody>';
    h += calls.length ? calls.map(function (c) {
      var link = c.customer ? '<a href="' + (c.customerType === 'lead' ? U.url('customer-form.php', { id: c.customerId }) : U.url('company.php', { id: c.customerId })) + '">' + esc(c.customer) + '</a>' : '—';
      var resp = [c.customerResponse, c.responseNote].filter(Boolean).map(esc).join(' — ');
      var fu = c.nextFollowUp ? esc(U.fmtDate(c.nextFollowUp)) + (c.nextFollowUpTime ? ' ' + esc(c.nextFollowUpTime) : '') : '—';
      return '<tr><td>' + clock(c.callAt) + '</td><td>' + link + '</td><td>' + esc(c.outcome || '—') + ' ' + (Svc.isConnected(c.outcome) ? '' : '<span class="tag">Unsuccessful</span>') + '</td><td>' + (c.durationSec > 0 ? dur(c.durationSec) : '—') + '</td><td>' + esc(c.interest || '—') +
        '</td><td class="tc-wrap">' + (resp || '—') + '</td><td class="tc-wrap">' + (c.notes ? esc(c.notes) : '—') + '</td><td class="tc-wrap">' + (c.remarks ? esc(c.remarks) : '—') + '</td><td>' + fu + '</td></tr>'; }).join('')
      : '<tr><td colspan="9" class="muted">No calls logged on this date.</td></tr>';
    return h + '</tbody></table></div>' + NOTE;
  }

  function render() {
    var body = st.user ? (st.det ? detailHtml() : '<p class="muted">Loading…</p>') : (st.ov ? overviewHtml() : '<p class="muted">Loading…</p>');
    root.innerHTML = toolbar() + body;
  }

  async function load() {
    if (st.busy) return; st.busy = true;
    try {
      var p = { action: st.user ? 'employee' : 'overview' }; if (st.date) p.date = st.date; if (st.user) p.user = st.user;
      var r = (await Api.get('team.php', p)).data;
      if (st.user) { st.det = r; } else { st.ov = r; }
      st.token = r.token; st.hourKey = (r.ranges || {}).hourKey || st.hourKey; st.lastFull = Date.now(); st.err = '';
      if (!st.date) st.date = r.ranges.date;
    } catch (e) {
      if (e.status === 404 && st.user) { st.user = null; st.det = null; st.busy = false; sync(); return load(); }
      st.err = (e.message || 'Could not refresh') + ' — showing the last data';
    }
    st.busy = false; sync(); render();
  }

  async function tick() {
    if (document.hidden || st.busy) return;
    var isToday = (st.user ? st.det : st.ov) && (st.user ? st.det : st.ov).ranges.isToday;
    if (!isToday) return;   // a past day does not change
    try {
      var p = (await Api.get('team.php', { action: 'ping' })).data;
      if (p.token !== st.token || p.hourKey !== st.hourKey || Date.now() - st.lastFull >= FULL_MS) { await load(); st.hourKey = p.hourKey; }
    } catch (e) { st.err = (e.message || 'Could not refresh') + ' — showing the last data'; render(); }
  }

  root.addEventListener('click', function (e) {
    var th = e.target.closest('[data-sort]'), tr = e.target.closest('tr[data-emp]');
    if (th) { var k = th.dataset.sort; st.sortDir = st.sortKey === k ? -st.sortDir : (k === 'name' ? 1 : -1); st.sortKey = k; render(); return; }
    if (tr) { st.user = tr.dataset.emp; st.det = null; st.token = null; sync(); render(); load(); return; }
    if (e.target.closest('#tcBack')) { st.user = null; st.det = null; sync(); render(); load(); return; }
    if (e.target.closest('#tcToday')) { st.date = null; st.ov = st.user ? st.ov : null; st.det = st.user ? null : st.det; render(); load(); return; }
  });
  root.addEventListener('change', function (e) {
    if (e.target.id === 'tcDate' && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { st.date = e.target.value; if (st.user) st.det = null; else st.ov = null; render(); load(); }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });

  render(); await load();
  setInterval(tick, POLL_MS);
});
