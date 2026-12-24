/* ISTA — Company profile: overview, contacts, addresses, and every linked record + timeline */
App.page(async function () {
  var id = U.param('id'), root = U.qs('#co');
  var c = await DB.get('companies', id);
  if (!c) { root.innerHTML = UI.empty('🔍', 'Hotel not found', 'It may have been merged into another hotel or deleted.', '<a class="btn-secondary" href="' + U.url('companies.php') + '">Back to hotels</a>'); return; }
  U.qs('.page-header').style.display = 'none';
  var L = await UI.lookups(), s = await DB.snapshot();
  var mine = function (arr) { return arr.filter(function (x) { return x.companyId === id; }); };
  var enqs = mine(s.enquiries).sort(U.by('createdAt', 'desc')), calls = mine(s.calls).sort(U.by('callAt', 'desc')), quotes = mine(s.quotations).sort(U.by('createdAt', 'desc'));
  var orders = mine(s.orders).sort(U.by('confirmedAt', 'desc')), dsp = mine(s.dispatches).sort(U.by('date', 'desc')), leads = mine(s.leads), fus = mine(s.followUps).filter(function (f) { return f.status === 'Open'; });
  var myLeads = s.leads.filter(function (l) { return l.companyId === id; }).map(function (l) { return l.id; });
  var acts = s.activity.filter(function (a) { return a.companyId === id || myLeads.indexOf(a.companyId) >= 0; }).sort(U.by('at', 'desc'));
  document.title = c.name + ' · ISTA';

  var h = '<div class="detail-head"><div><div class="mono muted" style="font-size:11.5px">' + U.esc(c.code) + '</div><h1>' + U.esc(c.name) + '</h1><div class="dh-meta">' +
    UI.badge(c.type) + (Svc.classOf(c) ? UI.badge(c.pipeline) : '') + (c.status === 'Inactive' ? UI.badge('Inactive') : '') +
    '<span>👤 ' + UI.userName(L, c.ownerId) + '</span>' + (c.industry ? '<span>🏷 ' + U.esc(c.industry) + '</span>' : '') +
    (c.gstin ? '<span class="mono">GSTIN ' + U.esc(c.gstin) + '</span>' : '<span class="muted">No GSTIN</span>') + (c.lastContactAt ? '<span>Last contact ' + U.ago(c.lastContactAt) + '</span>' : '') + '</div>' +
    ((c.tags || []).length ? '<div style="margin-top:6px">' + UI.tags(c.tags) + '</div>' : '') + '</div>' +
    '<div class="page-actions">' +
    (Auth.can('calls.create') ? '<a class="btn-secondary" href="' + U.url('calls.php', { log: 1, company: id }) + '">📞 Log call</a>' : '') +
    (Auth.can('enquiries.create') ? '<a class="btn-primary" href="' + U.url('enquiry-form.php', { company: id }) + '">+ New Enquiry</a>' : '') +
    (Auth.can('companies.edit') ? '<a class="btn-secondary" href="' + U.url('company-form.php', { id: id }) + '">✎ Edit</a>' : '') +
    (Auth.can('companies.delete') ? '<button class="btn-secondary danger" id="delCo">Delete</button>' : '') + '</div></div>';

  var tv = function (lbl, v, sub) { return '<div class="kpi-card"><div class="kpi-label">' + lbl + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
  h += '<div class="kpi-grid kpi-grid-clients">' + tv('Enquiries', enqs.length, enqs.filter(function (e) { return ['Converted to Order', 'Closed', 'Cancelled'].indexOf(e.status) < 0; }).length + ' open') + tv('Calls', calls.length) +
    tv('Quotations', quotes.length, quotes.filter(function (q) { return q.status === 'Accepted'; }).length + ' accepted') + tv('Order value', U.inr(U.sum(orders, function (o) { return o.totals.total; }), true), orders.length + ' orders') +
    tv('Follow-ups', fus.length, fus.filter(function (f) { return f.dueDate < U.today(); }).length + ' overdue') + '</div>';

  h += '<div id="coTabs"></div>';
  // Overview
  h += '<div class="tab-panel active" data-panel="overview"><div class="two-col"><div>' +
    '<div class="card"><div class="card-title"><h3>Contact persons</h3>' + (Auth.can('companies.edit') ? '<a class="btn-ghost" href="' + U.url('company-form.php', { id: id }) + '">+ Add / edit</a>' : '') + '</div>' +
    ((c.contacts || []).length ? '<div class="three-col" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px">' + c.contacts.map(function (ct) {
      return '<div class="contact-card"><strong>' + U.esc(ct.name) + '</strong><div class="muted" style="font-size:11.5px;margin-bottom:6px">' + U.esc([ct.designation, ct.department].filter(Boolean).join(' · ')) + '</div>' + UI.phones(ct.phones) + (ct.email ? '<div style="font-size:12px;margin-top:4px"><a href="mailto:' + U.esc(ct.email) + '">' + U.esc(ct.email) + '</a></div>' : '') + '</div>';
    }).join('') + '</div>' : '<p class="muted" style="font-size:12.5px;margin:0">No contact persons yet.</p>') + '</div>' +
    '<div class="card"><div class="card-title"><h3>Addresses</h3></div>' + ((c.addresses || []).length ? '<div class="three-col" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px">' + c.addresses.map(function (a) {
      return '<div class="contact-card addr"><span class="status ' + (a.kind === 'billing' ? 'navy' : 'info') + '" style="margin-bottom:6px"><span class="dot"></span>' + (a.kind === 'billing' ? 'Billing' : 'Delivery') + '</span><br><strong>' + U.esc(a.label || '') + '</strong><br>' + UI.fmtAddr(a) + '</div>';
    }).join('') + '</div>' : '<p class="muted" style="font-size:12.5px;margin:0">No addresses.</p>') + '</div></div>' +
    '<div><div class="card"><div class="card-title"><h3>Details</h3></div><dl class="kv">' +
    '<dt>Phones</dt><dd>' + UI.phones(c.phones) + '</dd><dt>Email</dt><dd>' + (c.email ? '<a href="mailto:' + U.esc(c.email) + '">' + U.esc(c.email) + '</a>' : '—') + '</dd>' +
    '<dt>Website</dt><dd>' + U.esc(c.website || '—') + '</dd><dt>Source</dt><dd>' + U.esc((L.sourceMap[c.sourceId] || {}).name || '—') + '</dd>' +
    '<dt>Created</dt><dd>' + U.fmtDate(c.createdAt) + '</dd><dt>Source customer</dt><dd>' + (leads.length ? leads.map(function (l) { var p = (l.phones || [])[0]; return '<a href="' + U.url('customer-form.php', { id: l.id }) + '" class="mono">' + U.esc(l.leadNo) + '</a><span class="muted" style="display:block;font-size:12px">' + U.esc([l.contactName, p && p.number, (L.sourceMap[l.sourceId] || {}).name].filter(Boolean).join(' · ')) + (l.convertedAt ? ' · converted ' + U.fmtDate(l.convertedAt) : '') + '</span>'; }).join('') : 'Added directly (no customer)') + '</dd>' +
    '<dt>Notes</dt><dd style="white-space:pre-line">' + U.esc(c.notes || '—') + '</dd></dl></div>' +
    '<div class="card"><div class="card-title"><h3>Open follow-ups</h3></div>' + (fus.length ? fus.sort(U.by('dueDate')).map(function (f) {
      var dd = U.daysFromToday(f.dueDate); return '<div class="recent-row"><div>' + U.esc(f.note || 'Follow-up') + '<small class="muted" style="display:block">' + U.esc((L.userMap[f.ownerId] || {}).name || '') + '</small></div><span class="status ' + (dd < 0 ? 'bad' : dd === 0 ? 'warn' : 'info') + '"><span class="dot"></span>' + U.fmtDate(f.dueDate) + '</span></div>';
    }).join('') : '<p class="muted" style="font-size:12.5px;margin:0">None scheduled.</p>') + '</div></div></div></div>';

  function mini(cols, rows, empty) {
    if (!rows.length) return '<div class="card">' + UI.empty('📭', empty, '') + '</div>';
    return '<div class="table-wrap"><table class="data-table"><thead><tr>' + cols.map(function (c) { return '<th class="' + (c[2] || '') + '">' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr class="' + (r.__href ? 'clickable' : '') + '"' + (r.__href ? ' onclick="location.href=\'' + r.__href + '\'"' : '') + '>' + cols.map(function (c) { return '<td class="' + (c[2] || '') + '">' + c[1](r) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  h += '<div class="tab-panel" data-panel="enquiries">' + mini([['Enquiry', function (e) { return '<span class="code">' + U.esc(e.enqNo) + '</span>' + (e.isDraft ? ' ' + UI.badge('Draft') : ''); }], ['Date', function (e) { return U.fmtDate(e.date); }], ['Products', function (e) { return U.esc(Svc.itemsSummary(e.items)); }], ['Pipeline', function (e) { return UI.badge(e.pipeline); }], ['Status', function (e) { return UI.badge(e.status); }]],
    enqs.map(function (e) { return Object.assign({ __href: U.url('enquiry.php', { id: e.id }) }, e); }), 'No enquiries for this company yet') + '</div>';
  h += '<div class="tab-panel" data-panel="calls">' + mini([['When', function (x) { return U.fmtDT(x.callAt); }], ['By', function (x) { return U.esc((L.userMap[x.ownerId] || {}).name || ''); }], ['Outcome', function (x) { return U.esc(x.outcome || ''); }], ['Classification', function (x) { return UI.badge(x.pipeline) + (x.quoteSubStatus ? ' <span class="tag">' + U.esc(x.quoteSubStatus) + '</span>' : ''); }], ['Notes', function (x) { return U.esc(x.notes || ''); }], ['Next', function (x) { return x.nextFollowUp ? U.fmtDate(x.nextFollowUp) : '—'; }]], calls, 'No calls logged') + '</div>';
  h += '<div class="tab-panel" data-panel="quotations">' + mini([['Quotation', function (q) { return '<span class="code">' + U.esc(q.quoteNo) + '</span> <span class="tag">R' + q.currentRev + '</span>'; }], ['Date', function (q) { return U.fmtDate(q.createdAt); }], ['Status', function (q) { return UI.badge(q.status); }], ['Value', function (q) { return U.inr(Svc.calcQuote(Svc.latestRev(q), false).total); }, 'r']],
    quotes.map(function (q) { return Object.assign({ __href: U.url('quotation.php', { id: q.id }) }, q); }), 'No quotations') + '</div>';
  h += '<div class="tab-panel" data-panel="orders">' + mini([['Order', function (o) { return '<span class="code">' + U.esc(o.orderNo) + '</span><span class="sub">PO ' + U.esc(o.poRef || '—') + '</span>'; }], ['Confirmed', function (o) { return U.fmtDate(o.confirmedAt); }], ['Status', function (o) { return UI.badge(o.status); }], ['Value', function (o) { return U.inr(o.totals.total); }, 'r']],
    orders.map(function (o) { return Object.assign({ __href: U.url('order.php', { id: o.id }) }, o); }), 'No orders') + '</div>';
  h += '<div class="tab-panel" data-panel="dispatch">' + mini([['Dispatch', function (d) { return '<span class="code">' + U.esc(d.dspNo) + '</span><span class="sub">' + U.esc(d.orderNo) + '</span>'; }], ['Date', function (d) { return U.fmtDate(d.date); }], ['Transporter / LR', function (d) { return U.esc(d.transporter || '') + '<span class="sub mono">' + U.esc(d.lrNo || '') + '</span>'; }], ['Qty', function (d) { return d.qty; }, 'r'], ['Status', function (d) { return UI.badge(d.status); }], ['Feedback', function (d) { return d.feedback && d.feedback.rating ? '<span class="stars">' + '★★★★★'.slice(0, d.feedback.rating) + '</span>' : '—'; }]],
    dsp.map(function (d) { return Object.assign({ __href: U.url('dispatch.php', { tab: 'list', open: d.id }) }, d); }), 'No dispatches') + '</div>';
  h += '<div class="tab-panel" data-panel="timeline"><div class="card"><div class="timeline">' + (acts.map(function (a) {
    return '<div class="tl-item k-' + a.entity + '"><div class="tl-when">' + U.fmtDT(a.at) + '</div><div class="tl-what">' + U.esc(a.summary) + '</div><div class="tl-who">' + U.esc(a.userName) + '</div></div>';
  }).join('') || '<p class="muted">No activity yet.</p>') + '</div></div></div>';
  root.innerHTML = h;

  UI.tabs(U.qs('#coTabs'), [{ key: 'overview', label: 'Overview' }, { key: 'enquiries', label: 'Enquiries', count: enqs.length }, { key: 'calls', label: 'Calls', count: calls.length }, { key: 'quotations', label: 'Quotations', count: quotes.length },
    { key: 'orders', label: 'Orders', count: orders.length }, { key: 'dispatch', label: 'Dispatch history', count: dsp.length }, { key: 'timeline', label: 'Timeline', count: acts.length }], U.param('tab') || 'overview', function (k) { UI.showPanel(root, k); });
  if (U.param('tab')) UI.showPanel(root, U.param('tab'));

  var del = U.qs('#delCo');
  if (del) del.onclick = async function () {
    var why = await Svc.canDelete('companies', id);
    if (why) return UI.toast(why, 'warn', 6000);
    if (!await UI.confirm('Delete ' + c.name + '? Calls and follow-ups linked to it will remain in the activity log.', { danger: true, ok: 'Delete company' })) return;
    await DB.remove('companies', id); await Svc.log('company', id, 'delete', 'Deleted company ' + c.name);
    UI.toast('Hotel deleted', 'ok'); setTimeout(function () { U.go('companies.php'); }, 400);
  };
});
