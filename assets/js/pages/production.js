/* ISTA — Production board (Batch created → Production → Packing → Packing Complete) with a Packing queue and all batches */
App.page(async function () {
  var tab = U.param('tab') || 'board', L, s, esc = U.esc, tbl;
  if (['board', 'packing', 'all'].indexOf(tab) < 0) tab = 'board';   // old Design / QC links open the board
  UI.actions([{ label: '+ New batch', cls: 'btn-primary', perm: 'production.edit', onClick: function () { ProdKit.createBatch(null, reload); } }]);
  async function load() { L = await UI.lookups(); s = await DB.snapshot(); }
  function omap() { var m = {}; s.orders.forEach(function (o) { m[o.id] = o; }); return m; }
  /** Batches that are not on hold / cancelled (finished batches stay on the board in the Packing Complete column). */
  function live() { var om = omap(); return s.batches.filter(function (b) { return !(om[b.orderId] || {}).manualStatus; }); }
  function working() { return live().filter(function (b) { return b.stage !== 'packed'; }); }
  function late(b) { return b.expectedDate && b.expectedDate < U.today() && b.stage !== 'packed'; }
  function kpis() {
    var o = working(), k = function (l, v, sub, cls) { return '<div class="kpi-card ' + (cls || '') + '"><div class="kpi-label">' + l + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
    var unb = s.orders.filter(function (x) { return !x.manualStatus && ['Confirmed', 'Batch', 'Production', 'Packing'].indexOf(x.status) >= 0 && Svc.unbatched(x, s.batches.filter(function (b) { return b.orderId === x.id; })).some(function (r) { return r.remaining > 0; }); });
    var done = live().filter(function (b) { return b.stage === 'packed'; });
    U.qs('#pKpis').innerHTML = k('On the floor', o.length, U.fmtNum(U.sum(o, 'qty')) + ' pcs') + k('Delayed', o.filter(late).length, 'past expected date', o.filter(late).length ? 'warn' : '') +
      k('Delivery completed', done.length, U.fmtNum(U.sum(done, 'qty')) + ' pcs') + k('Orders needing batches', unb.length, unb.map(function (x) { return x.orderNo.split('/').pop(); }).slice(0, 3).join(', '));
  }
  function tabs() {
    var o = working();
    UI.tabs(U.qs('#pTabs'), [{ key: 'board', label: 'Board', count: live().length },
      { key: 'packing', label: 'Delivery', count: o.filter(function (b) { return b.stage === 'packing'; }).length }, { key: 'all', label: 'All batches', count: s.batches.length }],
      tab, function (k) { tab = k; tbl = null; history.replaceState(null, '', U.url('production.php', k === 'board' ? {} : { tab: k })); draw(); });
  }
  function card(b) {
    var o = omap()[b.orderId] || {}, co = L.companyMap[Svc.custKey(b)] || {};
    return '<div class="kanban-card" draggable="' + Auth.can('production.edit') + '" data-b="' + b.id + '"><div class="kc-code">' + esc(b.batchNo.split('/').slice(-2).join('/')) + (b.isSample ? ' · SAMPLE' : '') + '</div><div class="kc-title">' + esc(co.name || '') + '</div>' +
      '<div class="kc-line">' + esc(b.lines.map(function (l) { return l.productName + ' × ' + l.qty; }).join(', ')).slice(0, 80) + '</div><div class="kc-line mono" style="font-size:10.5px">' + esc(o.orderNo || '') + '</div>' +
      '<div class="kc-foot2"><span>' + UI.badge(b.stage === 'packed' ? 'Packed' : (b.packing || {}).status === 'In Progress' ? 'In Progress' : (b.production || {}).status) + '</span>' + (late(b) ? '<span class="delay-flag">' + Math.abs(U.daysFromToday(b.expectedDate)) + 'd late</span>' : '<span class="tag">' + (b.expectedDate ? U.fmtDate(b.expectedDate).slice(0, 6) : '—') + '</span>') + '</div></div>';
  }
  function board() {
    var o = live(), cols = Svc.STAGES;
    U.qs('#pBody').innerHTML = '<p class="muted" style="font-size:12.5px;margin:0 0 10px">Drag a card one step forward, or open it and use its Next step button: Start Production → Start Delivery → Delivery Completed.</p><div class="kanban-board k4">' + cols.map(function (c) {
      var list = o.filter(function (b) { return b.stage === c.key; });
      return '<div class="kanban-col" data-stage="' + c.key + '"><div class="kanban-col-head" style="background:' + c.color + '1A;color:' + c.color + '">' + c.label + ' <span class="kanban-count">' + list.length + '</span></div>' + (list.map(card).join('') || '<div style="text-align:center;color:var(--text-dim);font-size:12px;padding:16px">Empty</div>') + '</div>';
    }).join('') + '</div>';
  }
  function queue(kind) {
    var rows = (kind === 'all' ? s.batches : working()).map(function (b) { return Object.assign({}, b, { companyName: (L.companyMap[Svc.custKey(b)] || {}).name || '', late: late(b) }); });
    var colsBy = {
      packing: [{ key: 'pk', label: 'Delivery', sort: function (b) { return (b.packing || {}).status; }, render: function (b) { return UI.badge((b.packing || {}).status || 'Pending'); } }, { key: 'pc', label: 'Packages', cls: 'r', sort: function (b) { return (b.packing || {}).packageCount || 0; }, render: function (b) { return (b.packing || {}).packageCount || '—'; } }, { key: 'pi', label: 'Instructions', sort: false, render: function (b) { return '<div style="max-width:320px;font-size:12px">' + esc(UI.clean((b.packing || {}).instructions) || '—') + '</div>'; } }],
      all: [{ key: 'comp', label: 'Completed / rejected', sort: false, render: function (b) { var c = b.completion || {}; return (c.completedQty != null ? c.completedQty : '—') + ' / ' + (c.rejectedQty != null ? c.rejectedQty : '—'); } }, { key: 'pa', label: 'Completed at', sort: function (b) { return b.packedAt || ''; }, render: function (b) { return b.packedAt ? U.fmtDT(b.packedAt) : '—'; } }]
    }[kind];
    var cols = [{ key: 'batchNo', label: 'Batch', render: function (b) { return '<span class="code">' + esc(b.batchNo) + '</span><span class="sub mono">' + esc(b.orderNo) + '</span>'; } },
      { key: 'companyName', label: 'Company', render: function (b) { return '<strong>' + esc(b.companyName) + '</strong><span class="sub">' + esc(b.lines.map(function (l) { return l.productName + ' × ' + l.qty; }).join(', ')) + '</span>'; } },
      { key: 'stage', label: 'Stage', sort: function (b) { return Svc.stageIndex(b.stage); }, render: function (b) { return UI.badge(Svc.stageLabel(b.stage), b.stage === 'packed' ? 'done' : 'warn'); }, csv: function (b) { return Svc.stageLabel(b.stage); } }]
      .concat(colsBy).concat([{ key: 'expectedDate', label: 'Expected', render: function (b) { return U.fmtDate(b.expectedDate) + (b.late ? ' <span class="delay-flag">LATE</span>' : ''); } }]);
    var filters = kind === 'packing' ? [{ key: 'ps', label: 'Delivery', options: ['Pending', 'In Progress', 'Packed'], test: function (b, v) { return (b.packing || {}).status === v; } }]
      : [{ key: 'stage', label: 'Stage', options: Svc.STAGES.map(function (x) { return { value: x.key, label: x.label }; }) }];
    filters.push({ key: 'late', label: 'Delay', options: [{ value: '1', label: 'Delayed only' }], test: function (b) { return b.late; } });
    U.qs('#pBody').innerHTML = '<div id="qT"></div>';
    tbl = UI.table(U.qs('#qT'), { id: 'prod_' + kind, rows: rows.sort(U.by('expectedDate')), columns: cols, filters: filters, exportName: 'ista_batches_' + kind, searchKeys: ['batchNo', 'orderNo', 'companyName'],
      rowCls: function (b) { return b.late ? 'row-dup' : ''; },
      onRow: function (b) { ProdKit.batch(b.id, kind === 'packing' ? 'packing' : 'overview', reload); }, empty: UI.empty('🏭', 'No batches here', 'Batches are created from confirmed orders.') });
  }
  function draw() { if (tab === 'board') board(); else queue(tab); }
  async function reload() { await load(); kpis(); tabs(); draw(); }
  var drag = null, body = U.qs('#pBody');
  body.addEventListener('dragstart', function (e) { var c = e.target.closest('[data-b]'); if (c) drag = c.dataset.b; });
  body.addEventListener('dragover', function (e) { if (drag && e.target.closest('[data-stage]')) e.preventDefault(); });
  body.addEventListener('drop', async function (e) {
    var col = e.target.closest('[data-stage]'); if (!col || !drag) return; e.preventDefault();
    var id = drag; drag = null;
    try { var b = s.batches.find(function (x) { return x.id === id; }); if (b.stage === col.dataset.stage) return; await Svc.moveBatch(id, col.dataset.stage); UI.toast(b.batchNo + ' → ' + Svc.stageLabel(col.dataset.stage), 'ok'); reload(); } catch (ex) { UI.fail(ex); }
  });
  body.addEventListener('click', function (e) { if (tab !== 'board') return; var c = e.target.closest('[data-b]'); if (c) ProdKit.batch(c.dataset.b, null, reload); });
  await reload();
  if (U.param('neworder') && Auth.can('production.edit')) ProdKit.createBatch(U.param('neworder'), reload);
  if (U.param('open')) ProdKit.batch(U.param('open'), tab === 'board' || tab === 'all' ? null : tab, reload);
});
