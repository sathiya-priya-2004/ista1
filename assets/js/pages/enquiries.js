/* ISTA — Enquiry list */
App.page(async function () {
  var L = await UI.lookups(), cfg = await DB.settings();
  UI.actions([{ label: '+ New Enquiry', cls: 'btn-primary', perm: 'enquiries.create', href: U.url('enquiry-form.php') }]);
  var s = await DB.snapshot();
  var qBy = {}; s.quotations.forEach(function (q) { qBy[q.enquiryId] = q; });
  var imgCount = {};
  try { (await Files.all()).forEach(function (f) { var k = f.parentType === 'enquiry' ? f.parentId : (f.ownerType === 'enquiry' ? f.ownerId : null); if (k) imgCount[k] = (imgCount[k] || 0) + 1; }); } catch (e) {}
  var rows = Auth.scope(s.enquiries, 'ownerId', cfg).map(function (e) {
    var q = qBy[e.id];
    return Object.assign({}, e, { companyName: (L.companyMap[Svc.custKey(e)] || {}).name || '—', qty: U.sum(e.items, 'qty'), lines: e.items.length, custom: e.items.filter(function (i) { return i.mode === 'Customized'; }).length,
      quoteNo: q ? q.quoteNo : '', quoteStatus: q ? q.status : '', imgs: imgCount[e.id] || 0 });
  }).sort(U.by('createdAt', 'desc'));

  var stats = [
    ['fresh', '🆕', 'New', function (r) { return r.status === 'New' && !r.isDraft; }],
    ['sched', '🔄', 'In progress', function (r) { return ['Under Review', 'In Progress'].indexOf(r.status) >= 0; }],
    ['wait', '🧾', 'Quotation stage', function (r) { return ['Quotation Pending', 'Quotation Sent'].indexOf(r.status) >= 0; }],
    ['hot', '⏰', 'Follow-up overdue', function (r) { return r.nextFollowUp && r.nextFollowUp < U.today() && ['Converted to Order', 'Closed', 'Cancelled'].indexOf(r.status) < 0; }],
    ['cold', '📝', 'Drafts', function (r) { return r.isDraft; }]
  ];
  var active = null;
  function drawStats() {
    U.qs('#enqStats').innerHTML = stats.map(function (st, i) {
      return '<div class="enq-stat ' + st[0] + (active === i ? ' active' : '') + '" data-st="' + i + '" role="button" tabindex="0"><div class="enq-stat-icon">' + st[1] + '</div><div class="enq-stat-val">' + rows.filter(st[3]).length + '</div><div class="enq-stat-lbl">' + st[2] + '</div></div>';
    }).join('');
  }
  drawStats();
  var tbl = UI.table(U.qs('#enqTable'), {
    id: 'enquiries', rows: rows, exportName: 'ista_enquiries', dateKey: 'date', dateLabel: 'Enquiry date',
    initial: U.param('pipeline') ? { f: { pipeline: U.param('pipeline') }, q: '' } : (U.param('status') ? { f: { status: U.param('status') } } : undefined),
    searchText: function (r) { return [r.enqNo, r.companyName, r.notes, r.quoteNo, r.items.map(function (i) { return i.productName + ' ' + Object.values(i.specs || {}).join(' '); }).join(' ')].join(' '); },
    searchPlaceholder: 'Search ENQ no, company, product, colour, size…',
    filters: [
      { key: 'status', label: 'Status', options: ['Draft'].concat(Svc.ENQ_STATUSES), test: function (r, v) { return v === 'Draft' ? r.isDraft : (!r.isDraft && r.status === v); } },
      { key: 'pipeline', label: 'Pipeline', options: Svc.PIPELINE },
      { key: 'ownerId', label: 'Assigned To', options: function () { return L.users.map(function (u) { return { value: u.id, label: u.name }; }); } },
      { key: 'category', label: 'Category', options: function () { return L.categories.map(function (c) { return { value: c.id, label: c.name }; }); }, test: function (r, v) { return r.items.some(function (i) { return i.categoryId === v; }); } },
      { key: 'mode', label: 'Standard / Custom', options: ['Standard', 'Customized'], test: function (r, v) { return r.items.some(function (i) { return i.mode === v; }); } }
    ],
    columns: [
      { key: 'enqNo', label: 'Enquiry', render: function (r) { return '<span class="code">' + U.esc(r.enqNo) + '</span>' + (r.isDraft ? ' ' + UI.badge('Draft') : '') + '<span class="sub">' + U.fmtDate(r.date) + '</span>'; } },
      { key: 'companyName', label: 'Customer', render: function (r) { return '<strong>' + U.esc(r.companyName) + '</strong>' + (!r.companyId && r.leadId ? ' <span class="tag">Customer</span>' : '') + '<span class="sub">' + U.esc((L.userMap[r.ownerId] || {}).name || 'Unassigned') + '</span>'; } },
      { key: 'lines', label: 'Products', render: function (r) { return '<div style="max-width:320px;font-size:12.5px">' + U.esc(Svc.itemsSummary(r.items)) + '</div><span class="sub">' + (r.custom ? r.custom + ' customized · ' : '') + (r.imgs ? '📷 ' + r.imgs : '') + '</span>'; }, csv: function (r) { return Svc.itemsSummary(r.items); } },
      { key: 'qty', label: 'Qty', cls: 'r', render: function (r) { return U.fmtNum(r.qty); } },
      { key: 'pipeline', label: 'Pipeline', render: function (r) { return (Svc.classOf(r) ? UI.badge(r.pipeline) : '<span class="muted">Awaiting call</span>') + (r.quoteSubStatus && r.pipeline === 'Quotation Status' ? '<span class="sub">' + U.esc(r.quoteSubStatus) + '</span>' : ''); } },
      { key: 'status', label: 'Status', render: function (r) { return r.isDraft ? UI.badge('Draft') : UI.badge(r.status); } },
      { key: 'quoteNo', label: 'Quotation', render: function (r) { return r.quoteNo ? '<span class="mono" style="font-size:11.5px">' + U.esc(r.quoteNo) + '</span><span class="sub">' + U.esc(r.quoteStatus) + '</span>' : '<span class="muted">—</span>'; } },
      { key: 'nextFollowUp', label: 'Next follow-up', render: function (r) { if (!r.nextFollowUp) return '<span class="muted">—</span>'; var d = U.daysFromToday(r.nextFollowUp); return '<span style="color:' + (d < 0 ? 'var(--danger)' : d === 0 ? 'var(--warning)' : 'inherit') + ';font-weight:' + (d <= 0 ? 700 : 400) + '">' + U.fmtDate(r.nextFollowUp) + '</span><span class="sub">' + U.relDay(r.nextFollowUp) + '</span>'; } }
    ],
    onRow: function (r) { U.go(r.isDraft ? 'enquiry-form.php' : 'enquiry.php', { id: r.id }); },
    empty: UI.empty('📝', 'No enquiries yet', 'Record what a hospital or hotel wants — products, quantities, custom specs and reference photos.', Auth.can('enquiries.create') ? '<a class="btn-primary" href="' + U.url('enquiry-form.php') + '">+ New Enquiry</a>' : '')
  });
  U.qs('#enqStats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-st]'); if (!b) return;
    var i = +b.dataset.st; active = active === i ? null : i; drawStats();
    tbl.setRows(active === null ? rows : rows.filter(stats[i][3]));
  });
});
