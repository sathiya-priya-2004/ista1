/* ISTA — Order register */
App.page(async function () {
  var L = await UI.lookups(), cfg = await DB.settings(), s = await DB.snapshot();
  var rows = Auth.scope(s.orders, 'ownerId', cfg).map(function (o) {
    var dq = U.sum(s.batches.filter(function (b) { return b.orderId === o.id && b.stage === 'packed'; }), 'qty');
    var late = o.expectedDelivery && o.expectedDelivery < U.today() && ['Delivered', 'Cancelled', 'Dispatched', 'Partially Dispatched', 'Packing Complete'].indexOf(o.status) < 0;
    return Object.assign({}, o, { companyName: (L.companyMap[Svc.custKey(o)] || {}).name || '—', qty: Svc.orderQty(o), dispatched: dq, value: o.totals.total, late: late,
      batches: s.batches.filter(function (b) { return b.orderId === o.id; }).length });
  }).sort(U.by('confirmedAt', 'desc'));
  var active = rows.filter(function (o) { return ['Delivered', 'Dispatched', 'Cancelled', 'Packing Complete'].indexOf(o.status) < 0; });
  var k = function (lbl, v, sub, cls) { return '<div class="kpi-card ' + (cls || '') + '"><div class="kpi-label">' + lbl + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
  U.qs('#oKpis').innerHTML = k('Open orders', active.length, U.inr(U.sum(active, 'value'), true)) + k('Not yet in production', rows.filter(function (o) { return ['Confirmed', 'Batch'].indexOf(o.status) >= 0; }).length, 'need production', 'warn') +
    k('Past expected delivery', rows.filter(function (o) { return o.late; }).length, '', rows.some(function (o) { return o.late; }) ? 'warn' : '') + k('Delivery completed', rows.filter(function (o) { return o.status === 'Packing Complete'; }).length, U.inr(U.sum(rows.filter(function (o) { return o.status === 'Packing Complete'; }), 'value'), true), 'good');
  /* ── Create order: an order is the accepted quotation made firm, so this picks an accepted quotation that has no order yet ── */
  async function newOrder() {
    var ready = s.quotations.filter(function (q) { return q.status === 'Accepted' && !q.orderId; });
    if (!ready.length) {
      var openQ = s.quotations.filter(function (q) { return ['Draft', 'Sent', 'Revised'].indexOf(q.status) >= 0; }).length;
      return UI.modal({ title: 'Create order', size: 'sm', sub: 'Enquiry → Quotation → Order',
        body: '<p style="margin:0 0 8px;font-size:13.5px">An order is created from an <strong>accepted quotation</strong>, so its items, prices and terms are fixed. There is no accepted quotation waiting.</p><p class="muted" style="margin:0;font-size:13px">' +
          (openQ ? openQ + ' quotation(s) are still open — send them and record the customer\'s acceptance.' : 'Start with an enquiry for the customer, then quote it.') + '</p>',
        actions: [{ label: 'Close' }, { label: openQ ? 'Open quotations' : 'New enquiry', cls: 'btn-primary', onClick: function () { location.href = openQ ? U.url('quotations.php', { st: 'open' }) : U.url('enquiry-form.php'); return false; } }] });
    }
    var m = UI.modal({ title: 'Create order', size: 'lg', sub: 'Pick the accepted quotation to confirm as an order. Items, prices and terms are copied from the accepted revision.',
      body: '<div class="fgrid" id="noF">' + UI.field({ k: 'quotationId', label: 'Accepted quotation', type: 'select', required: true, col: 'c12',
        options: ready.map(function (q) { var rev = Svc.revByNo(q, q.acceptedRev) || Svc.latestRev(q); return { value: q.id, label: q.quoteNo + ' R' + q.acceptedRev + ' · ' + ((L.companyMap[Svc.custKey(q)] || {}).name || '') + ' · ' + U.inr(Svc.calcQuote(rev, false).total) }; }) }) +
        '<div class="c12" id="noRest"></div></div>',
      actions: [{ label: 'Cancel' }, { label: 'Confirm order', cls: 'btn-primary', onClick: async function (mm) {
        var f = mm.el.querySelector('#noF'); if (!UI.validate(f)) return false;
        var v = UI.read(f);
        if (v.expectedDelivery && v.expectedDelivery < U.today()) { UI.setErr(f.querySelector('[data-k=expectedDelivery]'), 'Expected delivery cannot be in the past'); return false; }
        var qq = ready.find(function (x) { return x.id === v.quotationId; }), tot = Svc.calcQuote(Svc.revByNo(qq, qq.acceptedRev) || Svc.latestRev(qq), false).total;
        try { Svc.checkOrderPayment(v, tot, true); } catch (ex) { UI.setErr(f.querySelector(/advance|negative|number/i.test(ex.message) ? '[data-k=advancePaid]' : '[data-k=gstPct]'), ex.message); return false; }
        v.deliveryAddrId = v.billingAddrId;
        var o = await Svc.convertToOrder(v.quotationId, v); UI.toast('Order ' + o.orderNo + ' confirmed', 'ok'); U.go('order.php', { id: o.id });
      } }] });
    var f = m.el.querySelector('#noF');
    function draw() {
      var q = ready.find(function (x) { return x.id === f.querySelector('[data-k=quotationId]').value; }), box = f.querySelector('#noRest');
      if (!q) { box.innerHTML = ''; return; }
      var co = L.companyMap[Svc.custKey(q)] || {}, ad = co.addresses || [];
      var addr = ad.map(function (a) { return { value: a.id, label: [a.line1, a.city, a.state].filter(Boolean).join(', ') }; });
      box.innerHTML = '<div class="fgrid">' + UI.field({ k: 'poRef', label: 'Customer PO / reference', value: q.acceptanceMode === 'Purchase order' ? UI.clean(q.acceptanceNotes) : '', col: 'c6' }) + UI.field({ k: 'poDate', label: 'PO date', type: 'date', value: q.acceptedOn, col: 'c3' }) +
        UI.field({ k: 'expectedDelivery', label: 'Expected delivery', type: 'date', required: true, col: 'c3', attrs: 'min="' + U.today() + '"' }) +
        Svc.orderGstField() +
        UI.field({ k: 'billingAddrId', label: 'Address', type: 'select', options: addr, value: q.billingAddrId, col: 'c12' }) +
        Svc.orderAdvanceField() + Svc.orderBalanceField() +
        UI.field({ k: 'notes', label: 'Order notes', type: 'textarea', rows: 2, col: 'c12' }) + '</div>' +
        (addr.length ? '' : '<div class="alert-strip info" style="margin:8px 0 0"><span class="as-ico">ℹ</span><div class="as-body">' + U.esc(co.name || 'This customer') + ' has no address saved. You can still create the order, or <a href="' + UI.custUrl(co) + '">add one</a> first.</div></div>');
      Svc.bindOrderBalance(box, Svc.calcQuote(Svc.revByNo(q, q.acceptedRev) || Svc.latestRev(q), false).total);
    }
    f.addEventListener('change', function (e) { if (e.target.dataset.k === 'quotationId') draw(); });
    draw();
  }
  if (Auth.can('orders.create')) UI.actions([{ label: '+ New order', cls: 'btn-primary', onClick: newOrder }]);
  if (U.param('new') && Auth.can('orders.create')) newOrder();
  var init = U.param('late') ? { f: { late: '1' } } : U.param('st') ? { f: { status: U.param('st') } } : undefined;
  UI.table(U.qs('#oTable'), {
    id: 'orders', rows: rows, exportName: 'ista_orders', dateKey: 'confirmedAt', dateLabel: 'Confirmed', initial: init,
    searchKeys: ['orderNo', 'companyName', 'poRef', 'quoteNo'], searchPlaceholder: 'Search order no, company, PO…',
    filters: [{ key: 'status', label: 'Status', options: Svc.ORDER_STATUSES.concat(Svc.LEGACY_ORDER_STATUSES).map(function (st) { return { value: st, label: Svc.statusLabel(st) }; }) }, { key: 'late', label: 'Delivery', options: [{ value: '1', label: 'Past expected date' }], test: function (r) { return r.late; } },
      { key: 'ownerId', label: 'Assigned To', options: function () { return L.users.map(function (u) { return { value: u.id, label: u.name }; }); } }],
    columns: [
      { key: 'orderNo', label: 'Order', render: function (o) { return '<span class="code">' + U.esc(o.orderNo) + '</span><span class="sub">' + U.fmtDate(o.confirmedAt) + '</span>'; } },
      { key: 'companyName', label: 'Company', render: function (o) { return '<strong>' + U.esc(o.companyName) + '</strong><span class="sub">PO ' + U.esc(o.poRef || '—') + '</span>'; } },
      { key: 'qty', label: 'Completed / ordered', cls: 'r', render: function (o) { return U.fmtNum(o.dispatched) + ' / ' + U.fmtNum(o.qty) + '<div class="progress" style="margin-top:4px;min-width:90px"><span style="width:' + Math.min(100, U.pct(o.dispatched, o.qty)) + '%"></span></div>'; }, csv: function (o) { return o.dispatched + '/' + o.qty; } },
      { key: 'batches', label: 'Batches', cls: 'r' },
      { key: 'expectedDelivery', label: 'Expected', render: function (o) { return o.expectedDelivery ? U.fmtDate(o.expectedDelivery) + (o.late ? ' <span class="delay-flag">LATE</span>' : '') : '—'; } },
      { key: 'status', label: 'Status', render: function (o) { return UI.badge(o.status); } },
      { key: 'value', label: 'Value', cls: 'r', render: function (o) { return U.inr(o.value); } }
    ],
    rowCls: function (o) { return o.late ? 'row-dup' : ''; },
    onRow: function (o) { U.go('order.php', { id: o.id }); },
    empty: UI.empty('📦', 'No orders yet', 'Orders are created by converting an accepted quotation.', '<a class="btn-secondary" href="' + U.url('quotations.php', { st: 'open' }) + '">Open quotations</a>')
  });
});
