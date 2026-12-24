/* ISTA — Overview dashboard */
App.page(async function () {
  var root = U.qs('#dash');
  U.qs('.page-header').style.display = 'none';
  var me = Auth.user(), cfg = await DB.settings();
  var L = await UI.lookups();
  var period = sessionStorage.getItem('ista.dash.period') || 'fy', from = sessionStorage.getItem('ista.dash.from') || '', to = sessionStorage.getItem('ista.dash.to') || '';

  function range() {
    var t = U.today(), d = new Date();
    if (period === 'mtd') return [U.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t, 'This month'];
    if (period === '30') return [U.addDays(t, -29), t, 'Last 30 days'];
    if (period === '90') return [U.addDays(t, -89), t, 'Last 90 days'];
    if (period === 'fy') { var fy = U.fy(); return [fy.slice(0, 4) + '-04-01', t, 'FY ' + fy]; }
    if (period === 'custom' && from && to) return [from, to, U.fmtDate(from) + ' – ' + U.fmtDate(to)];
    return ['0000-00-00', '9999-12-31', 'All time'];
  }

  async function render() {
    var s = await DB.snapshot();
    var R = range(), inR = function (iso) { var d = String(iso || '').slice(0, 10); return d >= R[0] && d <= R[1]; };
    var scope = function (rows) { return Auth.scope(rows, 'ownerId', cfg); };
    var leads = Auth.scope(s.leads, 'ownerId', cfg, true), hotels = scope(s.companies), enqs = scope(s.enquiries.filter(function (e) { return !e.isDraft; })), quotes = scope(s.quotations), orders = scope(s.orders);
    var orderIds = {}; orders.forEach(function (o) { orderIds[o.id] = 1; });
    var batches = s.batches.filter(function (b) { return orderIds[b.orderId]; }), dsp = s.dispatches.filter(function (d) { return orderIds[d.orderId]; });
    var fus = scope(s.followUps.filter(function (f) { return f.status === 'Open'; }));
    var today = U.today();
    var overdue = fus.filter(function (f) { return f.dueDate < today; }), dueToday = fus.filter(function (f) { return f.dueDate === today; });
    var activeEnq = enqs.filter(function (e) { return ['Converted to Order', 'Closed', 'Cancelled'].indexOf(e.status) < 0; });
    var pendingQ = quotes.filter(function (q) { return ['Draft', 'Sent', 'Revised'].indexOf(q.status) >= 0; });
    var qVal = function (q) { var r = Svc.latestRev(q); return Svc.calcQuote(r, false).total; };
    var canc = {}; orders.forEach(function (o) { if (o.status === 'Cancelled') canc[o.id] = true; });
    var ordP = orders.filter(function (o) { return o.status !== 'Cancelled' && inR(o.confirmedAt || o.createdAt); });
    var inProd = orders.filter(function (o) { return ['Batch', 'Production', 'Packing'].indexOf(o.status) >= 0; });
    var packedDone = orders.filter(function (o) { return o.status === 'Packing Complete'; });
    var h = '';

    var hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    h += '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:16px;">' +
      '<div class="greeting-row" style="margin:0;"><h1 class="greeting"><span class="greet-orange" style="color:var(--brand)">' + greet + ',</span> ' + U.esc(me.name.split(' ')[0]) + '.</h1>' +
      '<p class="greet-sub">' + new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) + ' · Here\'s how the order book is moving.</p></div>' +
      '<div class="page-actions">' + (Auth.can('leads.create') ? '<a class="btn-primary" href="' + U.url('customer-form.php') + '">+ Add Customer</a>' : '') + (Auth.can('calls.create') ? '<a class="btn-secondary" href="' + U.url('calls.php', { log: 1 }) + '">📞 Log call</a>' : '') + '</div></div>';

    // Period filter
    h += '<div class="period-filter"><span class="period-filter-lbl">Period</span><div class="period-filter-pills">' +
      [['mtd', 'This month'], ['30', '30 days'], ['90', '90 days'], ['fy', 'This FY'], ['all', 'All time']].map(function (p) {
        return '<a href="#" class="pill-link ' + (period === p[0] ? 'active' : '') + '" data-period="' + p[0] + '">' + p[1] + '</a>';
      }).join('') + '</div><div class="period-custom ' + (period === 'custom' ? 'active' : '') + '"><span class="period-custom-lbl">Custom</span>' +
      '<input type="date" class="pill-select" id="pfFrom" value="' + U.esc(from) + '" aria-label="From"><input type="date" class="pill-select" id="pfTo" value="' + U.esc(to) + '" aria-label="To"></div>' +
      '<span class="muted" style="margin-left:auto;font-size:12px;">Showing <strong style="color:var(--navy)">' + R[2] + '</strong>' + (Auth.can('records.all') ? '' : ' · your records') + '</span></div>';

    // KPI cards
    function kpi(label, val, sub, ico, bg, col, href, anchor) {
      return '<a class="kpi-card kpi-link' + (anchor ? ' anchor' : '') + '" href="' + href + '" style="text-decoration:none;"><div class="kpi-row"><div class="kpi-label">' + label + '</div><div class="kpi-icon" style="background:' + bg + ';color:' + col + ';">' + ico + '</div></div>' +
        '<div class="kpi-value-big num" style="color:' + col + '">' + val + '</div><div class="kpi-delta"><span class="delta-sub">' + sub + '</span></div><div class="kpi-link-arrow">→</div></a>';
    }
    // Customers = the Customers list: customers already converted to a hotel are counted under Total Hotels, not here
    var custs = leads.filter(function (l) { return l.status !== 'Converted'; });
    var newLeads = custs.filter(function (l) { return inR(l.createdAt); }).length;
    h += '<div class="kpi-grid-8">' +
      kpi('Total Customers', U.fmtNum(custs.length), newLeads + ' new · ' + R[2], '👥', '#FDF2F2', 'var(--brand-dark)', U.url('leads.php')) +
      kpi('Total Hotels', U.fmtNum(hotels.length), hotels.filter(function (c) { return inR(c.createdAt); }).length + ' new · ' + R[2], '🏨', '#EEF3FE', 'var(--info)', U.url('companies.php')) +
      kpi('Active Enquiries', activeEnq.length, U.fmtNum(U.sum(activeEnq, function (e) { return U.sum(e.items, 'qty'); })) + ' pcs requested', '📝', '#EEF3FE', 'var(--info)', U.url('enquiries.php')) +
      kpi('Pending Quotations', pendingQ.length, U.inr(U.sum(pendingQ, qVal), true) + ' open · not yet accepted', '🧾', '#F3EEFE', 'var(--violet)', U.url('quotations.php', { st: 'open' })) +
      kpi('Orders Confirmed', ordP.length, U.inr(U.sum(ordP, function (o) { return o.totals.total; }), true) + ' · ' + R[2], '📦', '', '#fff', U.url('orders.php'), true) +
      kpi('In Production', inProd.length, batches.filter(function (b) { return !canc[b.orderId] && b.stage !== 'packed'; }).length + ' batches on the floor', '🏭', '#FDF4E3', 'var(--warning)', U.url('production.php')) +
      kpi('Delivery Completed', packedDone.length, U.fmtNum(U.sum(packedDone, function (o) { return Svc.orderQty(o); })) + ' pcs', '✓', '#E8F5EC', 'var(--success)', U.url('orders.php', { st: 'Packing Complete' })) +
      kpi('Overdue Follow-ups', overdue.length, dueToday.length + ' due today', '⏰', overdue.length ? '#FDECEA' : '#F2F3F5', overdue.length ? 'var(--danger)' : 'var(--text-mid)', U.url('calls.php', { tab: 'followups' })) +
      '</div>';

    // Alert banner
    var late = orders.filter(function (o) { return o.expectedDelivery && o.expectedDelivery < today && ['Delivered', 'Cancelled', 'Dispatched', 'Packing Complete'].indexOf(o.status) < 0; });
    if (overdue.length || late.length) {
      h += '<div class="leads-banner"><div class="lb-left"><div class="lb-icon">!</div><div><strong>Needs attention</strong><p>' +
        [overdue.length ? '<strong class="num">' + overdue.length + '</strong> overdue follow-up' + (overdue.length > 1 ? 's' : '') : '',
         late.length ? '<strong class="num">' + late.length + '</strong> order' + (late.length > 1 ? 's' : '') + ' past expected delivery' : ''].filter(Boolean).join(' · ') +
        '</p></div></div><div class="lb-actions">' + (overdue.length ? '<a class="btn-secondary" href="' + U.url('calls.php', { tab: 'followups' }) + '">Follow-ups →</a>' : '') +
        (late.length ? '<a class="btn-secondary" href="' + U.url('orders.php', { late: 1 }) + '">Late orders →</a>' : '') + '</div></div>';
    }

    // Pipeline matrix
    var pcol = { 'Quotation Status': '#6D28D9', 'Future': '#1D4ED8', 'Current': '#B7791F', 'Not Relevant': '#8A94A6' };
    var pSub = { 'Quotation Status': 'draft · sent · revised · accepted · rejected', 'Future': 'requirement later, dated follow-up', 'Current': 'actively discussing now', 'Not Relevant': 'closed with reason' };
    var qByEnq = {}; quotes.forEach(function (q) { qByEnq[q.enquiryId] = q; });
    var maxN = 1, rowsP = Svc.PIPELINE.map(function (p) {
      var list = enqs.filter(function (e) { return Svc.classOf(e) === p && (p === 'Not Relevant' || ['Converted to Order', 'Closed', 'Cancelled'].indexOf(e.status) < 0); });
      var inP = list.filter(function (e) { return inR(e.createdAt); });
      var val = U.sum(list, function (e) { var q = qByEnq[e.id]; return q ? qVal(q) : 0; });
      maxN = Math.max(maxN, list.length);
      return { p: p, n: list.length, np: inP.length, val: val, fu: list.filter(function (e) { return e.nextFollowUp && e.nextFollowUp < today; }).length };
    });
    h += '<div class="section-head"><div><h2>Sales pipeline</h2><p>Enquiries by call classification · click a stage to work it</p></div>' + (Auth.can('calls.view') ? '<a class="btn-secondary" href="' + U.url('calls.php', { tab: 'pipeline' }) + '">Open pipeline board →</a>' : '') + '</div>';
    h += '<div class="pipeline"><div class="pipeline-row pipeline-head"><span>Stage</span><span class="r">All open<small>enquiries</small></span><span class="r">' + U.esc(R[2]) + '<small>new in period</small></span><span class="r">Quoted value<small>latest revision</small></span><span class="r">Follow-up</span></div>';
    rowsP.forEach(function (r) {
      h += '<a class="pipeline-row" style="color:inherit;text-decoration:none;" href="' + U.url('enquiries.php', { pipeline: r.p }) + '"><div class="stage-label"><span class="stage-dot" style="background:' + pcol[r.p] + '"></span><div><div class="stage-name">' + r.p + '<small>' + pSub[r.p] + '</small></div></div>' +
        '<div class="stage-bar-wrap"><div class="stage-bar"><div class="stage-bar-fill" style="width:' + (r.n / maxN * 100) + '%;background:' + pcol[r.p] + '"></div></div></div></div>' +
        '<div class="metric-cell"><div class="metric-val num">' + r.n + '</div></div><div class="metric-cell"><div class="metric-val num">' + r.np + '</div></div>' +
        '<div class="metric-cell"><div class="metric-amt strong num">' + (r.val ? U.inr(r.val, true) : '—') + '</div></div>' +
        '<div class="metric-cell" style="text-align:right;">' + (r.fu ? '<span class="status bad"><span class="dot"></span>' + r.fu + ' overdue</span>' : '<span class="status done"><span class="dot"></span>On track</span>') + '</div></a>';
    });
    h += '</div>';

    // Conversion
    var enqP = enqs.filter(function (e) { return inR(e.createdAt); });
    var quoted = enqP.filter(function (e) { return qByEnq[e.id]; });
    var sentQ = quotes.filter(function (q) { return inR(q.createdAt) && q.revisions.some(function (r) { return r.sentAt; }); });
    var acc = sentQ.filter(function (q) { return q.status === 'Accepted'; });
    var leadsP = leads.filter(function (l) { return inR(l.createdAt); });
    var ordAll = orders.filter(function (o) { return o.status !== 'Cancelled' && inR(o.confirmedAt || o.createdAt); });
    var conv = [
      ['Customer', 'Company', U.pct(leadsP.filter(function (l) { return l.status === 'Converted'; }).length, leadsP.length), leadsP.length],
      ['Enquiry', 'Quotation', U.pct(quoted.length, enqP.length), enqP.length],
      ['Quotation', 'Accepted', U.pct(acc.length, sentQ.length), sentQ.length],
      ['Accepted', 'Order', U.pct(acc.filter(function (q) { return q.orderId; }).length, acc.length), acc.length],
      ['Order', 'Delivered', U.pct(ordAll.filter(function (o) { return o.status === 'Delivered'; }).length, ordAll.length), ordAll.length]
    ];
    h += '<div class="section-head"><div><h2>Conversion</h2><p>' + U.esc(R[2]) + ' · share of records that moved to the next step</p></div></div><div class="conversion-grid">';
    conv.forEach(function (c) {
      var cls = c[2] >= 50 ? 'good' : c[2] >= 25 ? 'ok' : 'warn';
      h += '<div class="conv-card"><div class="conv-pair">' + c[0] + ' <span class="conv-arrow">→</span> ' + c[1] + '</div><div class="conv-pct num">' + c[2] + '<small>%</small></div><div class="conv-tag tag-' + cls + '">' + (c[3] ? 'of ' + c[3] : 'no data') + '</div></div>';
    });
    h += '</div>';

    // Charts row
    var months = [], d0 = new Date(); d0.setDate(1);
    for (var i = 5; i >= 0; i--) { var dm = new Date(d0.getFullYear(), d0.getMonth() - i, 1); months.push({ k: dm.getFullYear() + '-' + U.pad(dm.getMonth() + 1), l: U.MON[dm.getMonth()] }); }
    var byMonth = function (arr, key) { return months.map(function (m) { return arr.filter(function (x) { return String(x[key] || x.createdAt || '').slice(0, 7) === m.k; }).length; }); };
    var stageCounts = Svc.STAGES.map(function (st) {
      return { label: st.label, value: batches.filter(function (b) { return b.stage === st.key; }).length, color: st.color };
    });
    h += '<div class="overview-two-col" style="margin-top:8px;"><div class="form-card chart-card"><div class="card-head"><div><h3>Enquiries vs orders</h3><p class="card-sub">Last 6 months · monthly count</p></div></div>' +
      UI.barChart({ labels: months.map(function (m) { return m.l; }), series: [{ name: 'Enquiries', color: '#142033', values: byMonth(enqs, 'createdAt') }, { name: 'Quotations', color: '#8A94A6', values: byMonth(quotes, 'createdAt') }, { name: 'Orders', color: '#D40F14', values: byMonth(orders, 'confirmedAt') }], title: 'Enquiries vs orders' }) + '</div>' +
      '<div class="form-card"><div class="card-head"><div><h3>Production floor</h3><p class="card-sub">Open batches by stage</p></div>' + (Auth.can('production.view') ? '<a class="btn-secondary btn-sm" href="' + U.url('production.php') + '">Board →</a>' : '') + '</div>' +
      UI.hbars(stageCounts, null) +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">' + ['Packing Complete', 'Delivered', 'Dispatched', 'On Hold'].map(function (st) {
        return '<span class="status ' + UI.statusCls(st) + '"><span class="dot"></span>' + Svc.statusLabel(st) + ' · ' + orders.filter(function (o) { return o.status === st; }).length + '</span>';
      }).join('') + '</div></div></div>';

    // Follow-ups + activity
    var up = fus.slice().sort(U.by('dueDate')).slice(0, 8);
    var enqMap = {}; s.enquiries.forEach(function (e) { enqMap[e.id] = e; });
    h += '<div class="overview-two-col" style="margin-top:16px;"><div class="form-card"><div class="card-head"><div><h3>Follow-ups</h3><p class="card-sub">Overdue first</p></div><a class="btn-secondary btn-sm" href="' + U.url('calls.php', { tab: 'followups' }) + '">All →</a></div><div class="recent-list">' +
      (up.length ? up.map(function (f) {
        var dd = U.daysFromToday(f.dueDate), co = L.companyMap[Svc.custKey(f)] || {};
        return '<div class="recent-row"><div class="recent-left"><strong><a href="' + UI.custUrl(co) + '">' + U.esc(co.name || '—') + '</a></strong><small class="muted" style="display:block;font-size:11.5px;">' + U.esc(f.note || '') + (f.enquiryId && enqMap[f.enquiryId] ? ' · ' + enqMap[f.enquiryId].enqNo : '') + ' · ' + U.esc((L.userMap[f.ownerId] || {}).name || '') + '</small></div>' +
          '<div class="recent-right"><span class="status ' + (dd < 0 ? 'bad' : dd === 0 ? 'warn' : 'info') + '"><span class="dot"></span>' + U.relDay(f.dueDate) + '</span></div></div>';
      }).join('') : '<p class="empty-row">No open follow-ups.</p>') + '</div></div>';
    var acts = s.activity.slice().sort(U.by('at', 'desc'));
    if (!Auth.can('records.all')) acts = acts.filter(function (a) { return a.userId === me.id; });
    h += '<div class="form-card"><div class="card-head"><div><h3>Recent activity</h3><p class="card-sub">Across all modules</p></div>' + (Auth.can('activity.view') ? '<a class="btn-secondary btn-sm" href="' + U.url('activity.php') + '">Log →</a>' : '') + '</div><div class="timeline">' +
      (acts.slice(0, 9).map(function (a) { return '<div class="tl-item k-' + a.entity + '"><div class="tl-when">' + U.ago(a.at) + '</div><div class="tl-what">' + U.esc(a.summary) + '</div><div class="tl-who">' + U.esc(a.userName) + '</div></div>'; }).join('') || '<p class="empty-row">No activity yet.</p>') + '</div></div></div>';

    // Recent enquiries & orders
    var cName = function (id) { return U.esc((L.companyMap[id] || {}).name || '—'); };
    h += '<div class="overview-two-col" style="margin-top:16px;"><div><div class="section-head" style="margin-top:0"><div><h2>Recent enquiries</h2></div><a class="btn-secondary btn-sm" href="' + U.url('enquiries.php') + '">All →</a></div><div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>No</th><th>Company</th><th>Pipeline</th><th class="r">Qty</th></tr></thead><tbody>' +
      (enqs.slice().sort(U.by('createdAt', 'desc')).slice(0, 6).map(function (e) {
        return '<tr class="clickable" onclick="location.href=\'' + U.url('enquiry.php', { id: e.id }) + '\'"><td><span class="code">' + U.esc(e.enqNo) + '</span><span class="sub">' + U.fmtDate(e.date) + '</span></td><td>' + cName(Svc.custKey(e)) + '</td><td>' + (Svc.classOf(e) ? UI.badge(e.pipeline) : '<span class="muted">Awaiting call</span>') + '</td><td class="r">' + U.fmtNum(U.sum(e.items, 'qty')) + '</td></tr>';
      }).join('') || '<tr><td colspan="4" class="empty-row">No enquiries yet.</td></tr>') + '</tbody></table></div></div>';
    h += '<div><div class="section-head" style="margin-top:0"><div><h2>Recent orders</h2></div><a class="btn-secondary btn-sm" href="' + U.url('orders.php') + '">All →</a></div><div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>Order</th><th>Company</th><th>Status</th><th class="r">Value</th></tr></thead><tbody>' +
      (orders.slice().sort(U.by('confirmedAt', 'desc')).slice(0, 6).map(function (o) {
        return '<tr class="clickable" onclick="location.href=\'' + U.url('order.php', { id: o.id }) + '\'"><td><span class="code">' + U.esc(o.orderNo) + '</span><span class="sub">' + U.fmtDate(o.confirmedAt) + '</span></td><td>' + cName(Svc.custKey(o)) + '</td><td>' + UI.badge(o.status) + '</td><td class="r">' + U.inr(o.totals.total) + '</td></tr>';
      }).join('') || '<tr><td colspan="4" class="empty-row">No orders yet.</td></tr>') + '</tbody></table></div></div></div>';

    root.innerHTML = h;
  }

  root.addEventListener('click', function (e) {
    var a = e.target.closest('[data-period]'); if (!a) return;
    e.preventDefault(); period = a.dataset.period; sessionStorage.setItem('ista.dash.period', period); render();
  });
  root.addEventListener('change', function (e) {
    if (e.target.id === 'pfFrom' || e.target.id === 'pfTo') {
      from = U.qs('#pfFrom').value; to = U.qs('#pfTo').value;
      if (from && to) { if (from > to) return UI.toast('"From" must be before "To"', 'warn'); period = 'custom'; sessionStorage.setItem('ista.dash.period', period); sessionStorage.setItem('ista.dash.from', from); sessionStorage.setItem('ista.dash.to', to); render(); }
    }
  });
  render();
});
