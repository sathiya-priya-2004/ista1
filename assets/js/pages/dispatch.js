/* ISTA — Dispatch history (read-only): shipments, LR register, feedback & complaints recorded before dispatch left the order workflow */
App.page(async function () {
  var tab = U.param('tab') || 'list', L, s, esc = U.esc, lrCount = {};
  if (['list', 'lr', 'feedback'].indexOf(tab) < 0) tab = 'list';
  async function load() {
    L = await UI.lookups(); s = await DB.snapshot(); lrCount = {};
    try { (await Files.all()).forEach(function (f) { if (f.ownerType === 'lr') lrCount[f.ownerId] = (lrCount[f.ownerId] || 0) + 1; }); } catch (e) {}
  }
  function cname(id) { return (L.companyMap[id] || {}).name || '—'; }
  function kpis() {
    var d = s.dispatches, k = function (l, v, sub, cls) { return '<div class="kpi-card ' + (cls || '') + '"><div class="kpi-label">' + l + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
    var issues = d.filter(function (x) { return x.status === 'Delivery Issue' || (x.complaint && x.complaint.status === 'Open'); }).length;
    var rated = d.filter(function (x) { return x.feedback && x.feedback.rating; });
    U.qs('#dKpis').innerHTML = k('Dispatches on record', d.length, U.fmtNum(U.sum(d.filter(function (x) { return x.status !== 'Returned'; }), 'qty')) + ' pcs') + k('In transit', d.filter(function (x) { return x.status === 'In Transit' || x.status === 'Pending'; }).length) +
      k('Issues / open complaints', issues, '', issues ? 'warn' : '') + k('Avg rating', rated.length ? (U.sum(rated, function (x) { return x.feedback.rating; }) / rated.length).toFixed(1) + ' ★' : '—', rated.length + ' responses');
  }
  function tabs() {
    UI.tabs(U.qs('#dTabs'), [{ key: 'list', label: 'Dispatches', count: s.dispatches.length }, { key: 'lr', label: 'LR copies' }, { key: 'feedback', label: 'Feedback & complaints' }], tab,
      function (k) { tab = k; history.replaceState(null, '', U.url('dispatch.php', { tab: k })); draw(); });
  }
  function draw() {
    var box = U.qs('#dBody'); box.innerHTML = '<div class="alert-strip info" style="margin:0 0 12px"><span class="as-ico">ℹ</span><div class="as-body"><strong>Read-only history.</strong> Dispatch is no longer part of the order workflow — these records are kept for reference and cannot be changed.</div></div><div id="dT"></div>'; var el = U.qs('#dT');
    if (tab === 'list') {
      UI.table(el, { id: 'd_list', rows: s.dispatches.map(function (d) { return Object.assign({}, d, { companyName: cname(Svc.custKey(d)), lr: lrCount[d.id] || 0 }); }).sort(U.by('date', 'desc')), exportName: 'ista_dispatches', dateKey: 'date', dateLabel: 'Dispatched',
        searchKeys: ['dspNo', 'orderNo', 'batchNo', 'companyName', 'lrNo', 'trackingNo', 'transporter', 'vehicleNo'], searchPlaceholder: 'Search DSP, order, LR, tracking, transporter…',
        filters: [{ key: 'status', label: 'Status', options: Svc.DELIVERY_STATUSES }, { key: 'transporter', label: 'Transporter', options: function () { return Array.from(new Set(s.dispatches.map(function (d) { return d.transporter; }).filter(Boolean))); } }],
        columns: [
          { key: 'dspNo', label: 'Dispatch', render: function (d) { return '<span class="code">' + esc(d.dspNo) + '</span><span class="sub mono">' + esc(d.orderNo) + '</span>'; } },
          { key: 'date', label: 'Date', render: function (d) { return U.fmtDate(d.date); } },
          { key: 'companyName', label: 'Company', render: function (d) { return '<strong>' + esc(d.companyName) + '</strong>'; } },
          { key: 'qty', label: 'Qty', cls: 'r' },
          { key: 'transporter', label: 'Transporter / LR', render: function (d) { return esc(d.transporter) + '<span class="sub mono">' + esc(d.lrNo || 'no LR no.') + (d.lr ? ' · 📄' + d.lr : '') + '</span>'; } },
          { key: 'status', label: 'Status', render: function (d) { return UI.badge(d.status) + (d.deliveredAt ? '<span class="sub">' + U.fmtDate(d.deliveredAt) + ' · ' + esc(d.receivedBy || '') + '</span>' : ''); } },
          { key: 'fb', label: 'Feedback', sort: function (d) { return d.feedback ? d.feedback.rating : 0; }, render: function (d) { return (d.feedback && d.feedback.rating ? '<span class="stars">' + '★★★★★'.slice(0, d.feedback.rating) + '</span>' : '—') + (d.complaint && d.complaint.text ? '<span class="sub" style="color:' + (d.complaint.status === 'Open' ? 'var(--danger)' : 'inherit') + '">Complaint · ' + esc(d.complaint.status) + '</span>' : ''); }, csv: function (d) { return d.feedback ? d.feedback.rating : ''; } }
        ], onRow: function (d) { ProdKit.dispatchDetail(d.id, reload); }, empty: UI.empty('🚚', 'No dispatches yet', '') });
    }
    if (tab === 'lr') {
      Files.all().then(function (all) {
        var dm = {}; s.dispatches.forEach(function (d) { dm[d.id] = d; });
        var rows = all.filter(function (f) { return f.ownerType === 'lr'; }).map(function (f) { var d = dm[f.ownerId] || {}; return Object.assign({}, f, { dspNo: d.dspNo || '(deleted)', lrNo: d.lrNo || '', transporter: d.transporter || '', companyName: cname(Svc.custKey(d)), dispatchId: d.id, date: d.date }); });
        var missing = s.dispatches.filter(function (d) { return !lrCount[d.id]; });
        box.insertAdjacentHTML('afterbegin', missing.length ? '<div class="alert-strip warn"><span class="as-ico">📄</span><div class="as-body"><strong>' + missing.length + ' dispatch' + (missing.length > 1 ? 'es have' : ' has') + ' no LR copy uploaded:</strong> ' + missing.slice(0, 8).map(function (d) { return '<a href="#" data-dd="' + d.id + '">' + esc(d.dspNo.split('/').pop()) + '</a>'; }).join(', ') + '</div></div>' : '');
        UI.table(el, { id: 'd_lr', rows: rows.sort(U.by('createdAt', 'desc')), searchKeys: ['dspNo', 'lrNo', 'transporter', 'companyName', 'name', 'caption'],
          columns: [
            { key: 'dspNo', label: 'Dispatch', render: function (f) { return '<span class="code">' + esc(f.dspNo) + '</span>'; } },
            { key: 'lrNo', label: 'LR no.', render: function (f) { return '<span class="mono">' + esc(f.lrNo || '—') + '</span><span class="sub">' + esc(f.transporter) + '</span>'; } },
            { key: 'companyName', label: 'Company' },
            { key: 'name', label: 'File', render: function (f) { return (f.type === 'application/pdf' ? '📄 ' : '🖼 ') + esc(f.caption || f.name) + '<span class="sub">' + Math.round(f.size / 1024) + ' KB · ' + esc(f.uploadedBy || '') + '</span>'; } },
            { key: 'createdAt', label: 'Uploaded', render: function (f) { return U.fmtDT(f.createdAt); } },
            { key: '', label: '', sort: false, cls: 'actions', noClick: true, render: function (f) { return '<button class="btn-secondary btn-xs" data-dl="' + f.id + '">⬇ Download</button>'; } }
          ], onRow: function (f) { if (f.dispatchId) ProdKit.dispatchDetail(f.dispatchId, reload); }, empty: UI.empty('📄', 'No LR copies uploaded yet', 'Open a dispatch to upload its lorry receipt (PDF or photo).') });
      });
    }
    if (tab === 'feedback') {
      var rows = s.dispatches.filter(function (d) { return d.status === 'Delivered' || d.feedback || d.complaint; }).map(function (d) { return Object.assign({}, d, { companyName: cname(Svc.custKey(d)), rating: d.feedback ? d.feedback.rating || 0 : 0, comments: d.feedback ? d.feedback.comments : '', cstatus: d.complaint && d.complaint.text ? d.complaint.status : '' }); });
      UI.table(el, { id: 'd_fb', rows: rows.sort(U.by('deliveredAt', 'desc')), exportName: 'ista_feedback', searchKeys: ['dspNo', 'orderNo', 'companyName', 'comments'],
        filters: [{ key: 'fbs', label: 'Feedback', options: [{ value: 'none', label: 'Not collected' }, { value: 'low', label: '1–2 ★' }, { value: 'good', label: '4–5 ★' }], test: function (r, v) { return v === 'none' ? !r.rating : v === 'low' ? r.rating && r.rating <= 2 : r.rating >= 4; } },
          { key: 'cstatus', label: 'Complaint', options: ['Open', 'Resolved'] }],
        columns: [
          { key: 'dspNo', label: 'Dispatch', render: function (d) { return '<span class="code">' + esc(d.dspNo) + '</span><span class="sub mono">' + esc(d.orderNo) + '</span>'; } },
          { key: 'companyName', label: 'Company', render: function (d) { return '<strong>' + esc(d.companyName) + '</strong><span class="sub">Delivered ' + U.fmtDate(d.deliveredAt) + '</span>'; } },
          { key: 'rating', label: 'Rating', render: function (d) { return d.rating ? '<span class="stars">' + '★★★★★'.slice(0, d.rating) + '<span style="color:var(--border-strong)">' + '★★★★★'.slice(0, 5 - d.rating) + '</span></span>' : '<span class="muted">not collected</span>'; } },
          { key: 'comments', label: 'Comments', render: function (d) { return '<div style="max-width:320px;font-size:12.5px">' + esc(d.comments || '—') + '</div>'; } },
          { key: 'cstatus', label: 'Complaint', render: function (d) { return d.cstatus ? UI.badge(d.cstatus, d.cstatus === 'Open' ? 'bad' : 'done') + '<span class="sub">' + esc(d.complaint.text).slice(0, 60) + '</span>' : '—'; } }
        ], onRow: function (d) { ProdKit.dispatchDetail(d.id, reload); }, empty: UI.empty('⭐', 'No deliveries yet', 'Feedback is recorded against each delivered dispatch.') });
    }
  }
  U.qs('#dBody').addEventListener('click', function (e) {
    var dl = e.target.closest('[data-dl]'); if (dl) Files.download(dl.dataset.dl);
    var dd = e.target.closest('[data-dd]'); if (dd) { e.preventDefault(); ProdKit.dispatchDetail(dd.dataset.dd, reload); }
  });
  async function reload() { await load(); kpis(); tabs(); draw(); }
  await reload();
  if (U.param('open')) ProdKit.dispatchDetail(U.param('open'), reload);
});
