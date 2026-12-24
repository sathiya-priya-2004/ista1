/* ISTA — Order detail.
 * Main flow:                       Confirmed → Batch → Production → Packing → Packing Complete
 * Inside it each batch runs:        Batch created → Production → Packing → Packing Complete
 * (Orders dispatched under the earlier workflow keep their Dispatched / Delivered status and a read-only dispatch tab.)
 * The page answers "where is this order?" and "what do I do next?" — the next valid step is offered as one button; stages are never picked by hand.
 * Tabs: Overview · Production · Dispatch history (only when the order has old dispatches) · Documents · History */
App.page(async function () {
  var id = U.param('id'), root = U.qs('#ord');
  var o = await DB.get('orders', id);
  if (!o) { root.innerHTML = UI.empty('🔍', 'Order not found', '', '<a class="btn-secondary" href="' + U.url('orders.php') + '">Back to orders</a>'); return; }
  U.qs('.page-header').style.display = 'none';
  var L = await UI.lookups(), cfg = await DB.settings(), esc = U.esc, clean = UI.clean;
  var co = L.companyMap[Svc.custKey(o)] || {};
  var batches = (await DB.list('batches', function (b) { return b.orderId === id; })).sort(U.by('createdAt'));
  var dsp = (await DB.list('dispatches', function (d) { return d.orderId === id; })).sort(U.by('date'));
  var acts = (await DB.list('activity', function (a) { return a.entityId === id || (a.entity === 'production' && batches.some(function (b) { return b.id === a.entityId; })) || (a.entity === 'dispatch' && dsp.some(function (d) { return d.id === a.entityId; })); })).sort(U.by('at', 'desc'));
  var closed = ['Cancelled', 'Delivered'].indexOf(o.status) >= 0;
  document.title = o.orderNo + ' · ISTA';
  var sentBy = {}; dsp.forEach(function (d) { if (d.status === 'Returned') return; var b = batches.find(function (x) { return x.id === d.batchId; }); if (!b) return; var share = d.qty / (b.qty || 1); b.lines.forEach(function (l) { sentBy[l.lineId] = (sentBy[l.lineId] || 0) + Math.round(l.qty * share); }); });
  var unb = Svc.unbatched(o, batches), unbLeft = unb.filter(function (r) { return r.remaining > 0; });
  var total = Svc.orderQty(o), sent = U.sum(dsp.filter(function (d) { return d.status !== 'Returned'; }), 'qty');
  var canBatch = Auth.can('production.edit') && !closed && !o.manualStatus && unbLeft.length > 0;

  /* ── Main flow: derived from the batches / dispatches (a manual hold or cancel does not move it) ── */
  var derived = Svc.computeOrderStatus(Object.assign({}, o, { manualStatus: null }), batches, dsp);
  var MAIN = ['Confirmed', 'Batch', 'Production', 'Packing', 'Packing Complete'];
  var legacy = Svc.LEGACY_ORDER_STATUSES.indexOf(derived) >= 0;   // dispatched / delivered under the earlier workflow
  var mainIdx = legacy ? 4 : MAIN.indexOf(derived);
  if (mainIdx < 0) mainIdx = 0;
  var finished = mainIdx === 4, delivered = derived === 'Delivered';
  var openBatches = batches.filter(function (b) { return b.stage !== 'packed'; });
  var partial = legacy && sent > 0 && sent < total;

  /* ── Header ── */
  var h = '<div class="detail-head"><div><div class="mono muted" style="font-size:11.5px">' + esc(o.orderNo) + ' · confirmed ' + U.fmtDate(o.confirmedAt) + ' by ' + esc(o.confirmedBy || '') + '</div><h1><a style="color:inherit" href="' + UI.custUrl(co) + '">' + esc(co.name || '—') + '</a></h1><div class="dh-meta">' + UI.badge(o.status) +
    '<span>PO <strong class="mono">' + esc(clean(o.poRef) || 'Not provided') + '</strong>' + (o.poDate ? ' · ' + U.fmtDate(o.poDate) : '') + '</span><span>From <a class="mono" href="' + U.url('quotation.php', { id: o.quotationId, rev: o.quoteRev }) + '">' + esc(o.quoteNo) + ' R' + o.quoteRev + '</a></span>' +
    '<span>Expected ' + (o.expectedDelivery ? U.fmtDate(o.expectedDelivery) + (o.expectedDelivery < U.today() && !closed && !finished ? ' <span class="delay-flag">LATE</span>' : '') : 'not set') + '</span><span>👤 ' + UI.userName(L, o.ownerId) + '</span></div></div><div class="page-actions">' +
    '<button class="btn-secondary" onclick="window.print()">🖨 Print</button>' +
    (canBatch ? '<button class="btn-primary" id="mkBatch">Create Production Batch</button>' : '') +
    (Auth.can('orders.status') || Auth.can('orders.edit') ? (o.manualStatus === 'On Hold' ? '<button class="btn-secondary" id="resume">▶ Resume</button>' : o.manualStatus ? '' : (!closed ? '<button class="btn-secondary" id="hold">⏸ Hold</button>' : '')) : '') +
    (Auth.can('orders.cancel') && !closed && !dsp.length ? '<button class="btn-secondary danger" id="cancel">Cancel order</button>' : '') + '</div></div>';
  if (o.manualStatus) h += '<div class="alert-strip ' + (o.manualStatus === 'Cancelled' ? 'bad' : 'warn') + '"><span class="as-ico">' + (o.manualStatus === 'Cancelled' ? '✕' : '⏸') + '</span><div class="as-body"><strong>Order ' + esc(o.manualStatus) + '.</strong> ' + esc(clean(((o.history || []).filter(function (x) { return x.to === o.manualStatus; }).pop() || {}).note)) + ' Production and delivery are paused.</div></div>';

  /* ── Main progress bar ── */
  h += '<div class="stepper">' + MAIN.map(function (s, i) { var done = i < mainIdx || finished; return '<div class="step-i ' + (done ? 'done' : i === mainIdx ? 'cur' : '') + '"><div class="sd">' + (done ? '✓' : i + 1) + '</div>' + Svc.statusLabel(s) + '</div>'; }).join('') + '</div>';

  /* ── Where is it now / what next ── */
  var nowText = delivered ? 'All ' + U.fmtNum(total) + ' pcs delivered.'
    : derived === 'Confirmed' ? 'Order confirmed — no batch has been created yet.'
    : derived === 'Packing Complete' ? 'Delivery is completed for all ' + U.fmtNum(total) + ' pcs.'
    : partial ? 'Partially dispatched — ' + U.fmtNum(sent) + ' of ' + U.fmtNum(total) + ' pcs sent.'
    : derived === 'Dispatched' ? 'All ' + U.fmtNum(total) + ' pcs were dispatched.'
    : openBatches.length ? openBatches.map(function (b) { return 'Batch ' + b.batchNo.split('/').pop() + ' at ' + Svc.stageLabel(b.stage); }).join(' · ') : '';
  h += '<div class="card order-now"><div class="on-head"><div><span class="nc-k">Order status</span><div class="on-status">' + esc(Svc.statusLabel(legacy ? derived : MAIN[mainIdx])) + (partial ? ' <span class="tag">Partially dispatched</span>' : '') + '</div></div><div class="on-text">' + esc(nowText) + '</div></div>';
  if (o.manualStatus) h += '<p class="nc-hint">Resume the order to continue.</p>';
  else {
    var rows = '';
    openBatches.forEach(function (b) {
      rows += '<div class="on-batch" data-batch="' + b.id + '"><div class="on-bhead"><span class="code">' + esc(b.batchNo) + '</span>' + (b.isSample ? ' <span class="tag">Sample</span>' : '') + '<span class="muted" style="font-size:12px"> ' + esc(b.lines.map(function (l) { return l.productName + ' × ' + l.qty; }).join(', ')) + '</span></div>' +
        ProdKit.nextHTML(b, { compact: true, noStage: true }) + '</div>';
    });
    if (unbLeft.length) rows += '<div class="on-batch"><div class="next-card compact"><div class="nc-line"><span class="nc-k">Still to batch</span><strong>' + unbLeft.map(function (r) { return esc(r.productName) + ' ' + r.remaining; }).join(' · ') + '</strong></div>' +
      '<p class="nc-hint">' + (batches.length ? 'Create another batch for the remaining quantity.' : 'The order is confirmed — create a batch to start.') + '</p>' + (canBatch ? '<button class="btn-primary" data-mkbatch>Create Production Batch</button>' : '') + '</div></div>';
    h += rows || (finished ? '' : '<p class="nc-hint">Nothing to do right now.</p>');
  }
  h += '</div><div id="oTabs"></div>';

  /* ── Overview: facts, totals, items, addresses, terms ── */
  var t = o.totals, inter = t.igst > 0;
  h += '<div class="tab-panel active" data-panel="overview"><div class="two-col"><div class="card"><div class="card-title"><h3>Order</h3>' + UI.badge(o.status) + '</div><dl class="kv"><dt>Customer</dt><dd><a href="' + UI.custUrl(co) + '"><strong>' + esc(co.name || '—') + '</strong></a></dd>' +
    '<dt>Order number</dt><dd class="mono">' + esc(o.orderNo) + '</dd><dt>Order date</dt><dd>' + U.fmtDate(o.confirmedAt) + '</dd><dt>Quotation</dt><dd><a class="mono" href="' + U.url('quotation.php', { id: o.quotationId, rev: o.quoteRev }) + '">' + esc(o.quoteNo) + ' R' + o.quoteRev + '</a></dd>' +
    '<dt>Customer PO</dt><dd class="mono">' + esc(clean(o.poRef) || 'Not provided') + (o.poDate ? ' · ' + U.fmtDate(o.poDate) : '') + '</dd>' +
    '<dt>Expected delivery</dt><dd>' + (o.expectedDelivery ? U.fmtDate(o.expectedDelivery) + (o.expectedDelivery < U.today() && !closed && !finished ? ' <span class="delay-flag">LATE</span>' : '') : 'Not set') + '</dd><dt>Delivery terms</dt><dd>' + esc(clean(o.deliveryEstimate) || 'Not specified') + '</dd>' +
    '<dt>GST</dt><dd>' + (o.gstPct == null || o.gstPct === '' ? '<span class="muted">Not recorded</span>' : esc(o.gstPct) + '%') + '</dd><dt>Advance paid</dt><dd>' + (o.advancePaid == null || o.advancePaid === '' ? '<span class="muted">Not recorded</span>' : U.inr(o.advancePaid)) + '</dd>' +
    '<dt>Quantity</dt><dd>' + U.fmtNum(total) + ' pcs · ' + U.fmtNum(sent) + ' dispatched</dd><dt>Assigned To</dt><dd>' + UI.userName(L, o.ownerId) + '</dd></dl></div>' +
    '<div class="card"><div class="card-title"><h3>Totals</h3></div><div class="qd-totals" style="width:auto;font-size:13px">' + [['Gross', t.subtotal], ['Discount', -t.discount], ['Taxable', t.taxable]].concat(inter ? [['IGST', t.igst]] : [['CGST', t.cgst], ['SGST', t.sgst]]).concat([['Freight / other', t.otherCharges], ['Round off', t.roundOff]]).map(function (r) { return '<div class="totals-row"><span>' + r[0] + '</span><strong style="font-size:13px">' + U.money2(r[1]) + '</strong></div>'; }).join('') +
    '<div class="totals-row" style="border-top:2px solid var(--navy);margin-top:6px;padding-top:8px"><span>Order total</span><strong>' + U.inr(t.total) + '</strong></div>' +
    (o.advancePaid != null && o.advancePaid !== '' ? '<div class="totals-row"><span>Advance paid</span><strong style="font-size:13px">' + U.money2(o.advancePaid) + '</strong></div><div class="totals-row"><span>Balance due</span><strong>' + U.inr(Math.max(0, U.round2(t.total - U.n(o.advancePaid)))) + '</strong></div>' : '') + '</div></div></div>' +
    '<div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th>#</th><th>Product</th><th class="r">Ordered</th><th class="r">Batched</th>' + (dsp.length ? '<th class="r">Dispatched</th>' : '') + '<th class="r">Rate</th><th class="r">Disc</th><th class="r">GST</th><th class="r">Amount</th></tr></thead><tbody>' +
    o.items.map(function (it, i) { var u = unb.find(function (x) { return x.lineId === it.lineId; }) || {}; return '<tr><td>' + (i + 1) + '</td><td><strong>' + esc(it.productName) + '</strong> ' + (it.mode === 'Customized' ? UI.badge('Customized', 'open') : '') + '<span class="sub">' + esc(UI.specText(L, it.specs)) + '</span></td>' +
      '<td class="r">' + U.fmtNum(it.qty) + ' ' + esc(it.unit || '') + '</td><td class="r">' + (u.batched || 0) + '</td>' + (dsp.length ? '<td class="r">' + (sentBy[it.lineId] || 0) + '</td>' : '') + '<td class="r">' + U.money2(it.rate) + '</td><td class="r">' + (U.n(it.discountPct) ? it.discountPct + '%' : '—') + '</td><td class="r">' + it.taxPct + '%</td><td class="r">' + U.money2(it.amount) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<div class="three-col" style="margin-top:14px"><div class="card"><div class="card-title"><h3>Billing address</h3></div><div class="addr"><strong>' + esc(co.name) + '</strong><br>' + UI.fmtAddr(o.billingAddress) + '</div><p class="mono" style="font-size:12px;margin:8px 0 0">GSTIN ' + esc(clean(o.gstin) || 'Not provided') + '</p></div>' +
    '<div class="card"><div class="card-title"><h3>Delivery address</h3></div><div class="addr">' + UI.fmtAddr(o.deliveryAddress) + '</div></div>' +
    '<div class="card"><div class="card-title"><h3>Terms</h3></div><dl class="kv"><dt>Payment</dt><dd>' + esc(clean(o.paymentTerms) || 'Not specified') + '</dd>' + (clean(o.notes) ? '<dt>Notes</dt><dd>' + esc(clean(o.notes)) + '</dd>' : '') + '</dl></div></div>' +
    (Auth.can('orders.edit') && !closed ? '<button class="btn-secondary" id="editBill" style="margin:0 0 14px">✎ Change addresses / PO / GSTIN</button>' : '') +
    '<div class="card"><div class="card-title"><h3>Terms &amp; conditions (snapshot from quotation)</h3></div><p style="white-space:pre-line;font-size:13px;margin:0">' + esc(clean(o.terms) || 'None') + '</p></div></div>';

  /* ── Production: batches with their progress and next step ── */
  h += '<div class="tab-panel" data-panel="production">' + (batches.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Batch</th><th>Products</th><th class="r">Qty</th><th>Current stage</th><th>Next step</th><th>Expected</th></tr></thead><tbody>' + batches.map(function (b) {
    var late = b.expectedDate && b.expectedDate < U.today() && b.stage !== 'packed', n = Svc.batchNext(b);
    return '<tr class="clickable" data-batch="' + b.id + '"><td><span class="code">' + esc(b.batchNo) + '</span>' + (b.isSample ? ' <span class="tag">Sample</span>' : '') + '</td><td style="font-size:12px">' + esc(b.lines.map(function (l) { return l.productName + ' × ' + l.qty; }).join(', ')) + '</td><td class="r">' + b.qty + '</td><td>' + UI.badge(Svc.stageLabel(b.stage), b.stage === 'packed' ? 'done' : 'warn') + '</td><td style="font-size:12.5px">' + esc(n.label || '—') + '</td><td>' + U.fmtDate(b.expectedDate) + (late ? ' <span class="delay-flag">LATE</span>' : '') + '</td></tr>';
  }).join('') + '</tbody></table></div><p class="muted" style="font-size:12.5px;margin-top:8px">Open a batch to see its Production and Delivery details, attachments and history.</p>' : '<div class="card">' + UI.empty('🏭', 'Not in production yet', 'Create a batch — you can split the order into several batches for partial production.', canBatch ? '<button class="btn-primary" data-mkbatch>Create Production Batch</button>' : '') + '</div>') +
    (unbLeft.length && batches.length ? '<p class="muted" style="font-size:12.5px">Still to batch: ' + unbLeft.map(function (r) { return esc(r.productName) + ' ' + r.remaining; }).join(' · ') + (canBatch ? ' · <a href="#" data-mkbatch>Create another batch</a>' : '') + '</p>' : '') + '</div>';

  /* ── Dispatch history (read-only; only for orders that were dispatched under the earlier workflow) ── */
  h += dsp.length ? '<div class="tab-panel" data-panel="dispatch">' +
    '<div class="alert-strip info" style="margin:0 0 12px"><span class="as-ico">ℹ</span><div class="as-body"><strong>Read-only history.</strong> Dispatch is no longer part of the order workflow. ' + U.fmtNum(sent) + ' of ' + U.fmtNum(total) + ' pcs were shipped.</div></div>' +
    '<div class="table-wrap"><table class="data-table"><thead><tr><th>Dispatch</th><th>Date</th><th>Batch</th><th class="r">Qty</th><th>Transporter / LR</th><th>Status</th><th>Feedback</th></tr></thead><tbody>' + dsp.map(function (d) {
      return '<tr class="clickable" data-dsp="' + d.id + '"><td><span class="code">' + esc(d.dspNo) + '</span></td><td>' + U.fmtDate(d.date) + '</td><td class="mono" style="font-size:11.5px">' + esc(d.batchNo) + '</td><td class="r">' + d.qty + '</td><td>' + esc(clean(d.transporter)) + '<span class="sub mono">' + esc(clean(d.lrNo)) + '</span></td><td>' + UI.badge(d.status) + (d.deliveredAt ? '<span class="sub">' + U.fmtDate(d.deliveredAt) + '</span>' : '') + '</td><td>' + (d.feedback && d.feedback.rating ? '<span class="stars">' + '★★★★★'.slice(0, d.feedback.rating) + '</span>' : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div></div>' : '';

  /* ── Documents: invoice references, order documents, product / design / packing / QC / LR files ── */
  h += '<div class="tab-panel" data-panel="documents"><div class="two-col"><div class="card"><div class="card-title"><h3>Invoice references</h3>' + (Auth.can('orders.edit') ? '<button class="btn-ghost" id="addInv">+ Add invoice</button>' : '') + '</div>' +
    ((o.invoices || []).length ? '<div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>Invoice no.</th><th>Date</th><th class="r">Amount</th><th>Note</th><th></th></tr></thead><tbody>' + o.invoices.map(function (v, i) { return '<tr><td class="mono">' + esc(v.no) + '</td><td>' + U.fmtDate(v.date) + '</td><td class="r">' + U.inr(v.amount) + '</td><td>' + esc(clean(v.note)) + '</td><td class="actions">' + (Auth.can('orders.edit') ? '<button class="icon-btn" data-rminv="' + i + '" aria-label="Remove">✕</button>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="muted" style="font-size:12px">Invoiced ' + U.inr(U.sum(o.invoices, 'amount')) + ' of ' + U.inr(t.total) + '</p>' : '<p class="muted" style="font-size:12.5px;margin:0">Invoicing is done in your accounts software; record the invoice numbers here for traceability.</p>') + '</div>' +
    '<div class="card"><div class="card-title"><h3>Invoice &amp; PO documents</h3></div><div id="invGal"></div></div></div>' +
    '<div class="card"><div class="card-title"><h3>Enquiry reference images</h3><a class="btn-ghost" href="' + U.url('enquiry.php', { id: o.enquiryId }) + '">Open enquiry →</a></div><div id="refG"></div></div><div class="card"><div class="card-title"><h3>Attachments &amp; files on this order</h3></div><div id="allG"></div></div></div>';

  /* ── History: status, activity, change requests, order revisions ── */
  h += '<div class="tab-panel" data-panel="history"><div class="two-col"><div class="card"><div class="card-title"><h3>Status history</h3></div><div class="timeline">' + (o.history || []).slice().reverse().map(function (x) { return '<div class="tl-item k-order"><div class="tl-when">' + U.fmtDT(x.at) + ' · ' + esc(x.by) + '</div><div class="tl-what">' + (x.from ? esc(x.from) + ' → ' : '') + '<strong>' + esc(x.to) + '</strong></div>' + (clean(x.note) && x.note !== 'auto' ? '<div class="tl-who">' + esc(clean(x.note)) + '</div>' : '') + '</div>'; }).join('') + '</div></div>' +
    '<div class="card"><div class="card-title"><h3>Activity</h3></div><div class="timeline">' + acts.slice(0, 60).map(function (a) { return '<div class="tl-item k-' + a.entity + '"><div class="tl-when">' + U.fmtDT(a.at) + ' · ' + esc(a.userName) + '</div><div class="tl-what">' + esc(a.summary) + '</div></div>'; }).join('') + '</div></div></div>' +
    '<div class="two-col"><div class="card"><div class="card-title"><h3>Change requests</h3>' + (Auth.can('orders.edit') && !closed ? '<button class="btn-ghost" id="addCR">+ New request</button>' : '') + '</div>' +
    ((o.changeRequests || []).length ? o.changeRequests.slice().reverse().map(function (c) {
      return '<div class="recent-row" style="align-items:flex-start"><div><strong>' + esc(c.description) + '</strong><small class="muted" style="display:block">' + U.fmtDT(c.at) + ' · ' + esc(c.by) + (clean(c.impact) ? ' · Impact: ' + esc(clean(c.impact)) : '') + (c.decidedBy ? ' · ' + esc(c.status) + ' by ' + esc(c.decidedBy) + (clean(c.decisionNote) ? ': ' + esc(clean(c.decisionNote)) : '') : '') + '</small></div><div style="display:flex;gap:4px;align-items:center">' + UI.badge(c.status, c.status === 'Approved' ? 'done' : c.status === 'Rejected' ? 'bad' : 'warn') +
        (c.status === 'Open' && Auth.isAdmin() ? '<button class="btn-secondary btn-xs" data-cr="' + c.id + '" data-to="Approved">Approve</button><button class="btn-ghost btn-xs" data-cr="' + c.id + '" data-to="Rejected">Reject</button>' : '') + '</div></div>';
    }).join('') : '<p class="muted" style="font-size:12.5px;margin:0">No change requests.</p>') + '</div>' +
    '<div class="card"><div class="card-title"><h3>Order revisions</h3>' + (Auth.can('orders.edit') && !closed ? '<button class="btn-ghost" id="revise">✎ Revise lines</button>' : '') + '</div>' +
    ((o.revisions || []).length ? '<div class="timeline">' + o.revisions.slice().reverse().map(function (r) { return '<div class="tl-item k-order"><div class="tl-when">#' + r.rev + ' · ' + U.fmtDT(r.at) + ' · ' + esc(r.by) + '</div><div class="tl-what">' + esc(r.reason) + '</div><div class="tl-who">' + U.inr(r.totalBefore) + ' → ' + U.inr(r.totalAfter) + ' · ' + r.after.map(function (a, i) { var b = r.before[i] || {}; return (b.qty !== a.qty || b.rate !== a.rate) ? esc(a.productName) + ': ' + (b.qty || 0) + '→' + a.qty + ' @ ' + (b.rate || 0) + '→' + a.rate : ''; }).filter(Boolean).join('; ') + '</div></div>'; }).join('') + '</div>' : '<p class="muted" style="font-size:12.5px;margin:0">No changes since confirmation — the order matches ' + esc(o.quoteNo) + ' R' + o.quoteRev + '.</p>') + '</div></div></div>';
  root.innerHTML = h;

  /* old links (?tab=billing / files / changes / summary) still land in the right place */
  var tabMap = { summary: 'overview', billing: 'overview', files: 'documents', changes: 'history' }, want = U.param('tab'); want = tabMap[want] || want;
  if (want === 'dispatch' && !dsp.length) want = 'overview';
  UI.tabs(U.qs('#oTabs'), [{ key: 'overview', label: 'Overview' }, { key: 'production', label: 'Production', count: batches.length }].concat(dsp.length ? [{ key: 'dispatch', label: 'Dispatch history', count: dsp.length }] : []).concat([
    { key: 'documents', label: 'Documents' }, { key: 'history', label: 'History' }]), want || 'overview', function (k) { UI.showPanel(root, k); });
  if (want) UI.showPanel(root, want);

  Files.gallery(U.qs('#invGal'), { ownerType: 'invoice', ownerId: id, parentType: 'order', parentId: id, accept: 'doc', editable: Auth.can('orders.edit'), emptyText: 'No documents.' });
  Files.gallery(U.qs('#refG'), { ownerType: 'enquiry', ownerId: o.enquiryId, accept: 'image', editable: false, emptyText: 'No enquiry-level images (see the enquiry for per-product images).' });
  Files.listByParent('order', id).then(async function (fl) {
    var ref = await Files.listByParent('enquiry', o.enquiryId); var all = fl.concat(ref.filter(function (f) { return f.ownerType === 'enquiryItem'; }));
    var box = U.qs('#allG');
    if (!all.length) { box.innerHTML = '<p class="muted" style="font-size:12.5px;margin:0">No files yet.</p>'; return; }
    box.innerHTML = '<div class="gallery">' + all.map(function (f, i) { return '<div class="g-item"><div class="g-thumb" data-fi="' + i + '">' + (f.type.indexOf('image/') === 0 ? '' : '📄') + '</div><div class="g-meta"><div class="g-cap">' + esc(f.caption || f.name) + '</div><div class="g-date">' + esc({ enquiryItem: 'Product ref', design: 'Design', packing: 'Packing', qc: 'QC', lr: 'LR copy', pod: 'POD', invoice: 'Invoice/PO' }[f.ownerType] || f.ownerType) + '</div></div></div>'; }).join('') + '</div>';
    all.forEach(function (f, i) { if (f.type.indexOf('image/') === 0) Files.url(f.id).then(function (u) { var t = box.querySelector('[data-fi="' + i + '"]'); if (t) t.style.backgroundImage = 'url("' + u + '")'; }); });
    box.onclick = function (e) { var t = e.target.closest('[data-fi]'); if (t) Files.lightbox(all, +t.dataset.fi); };
  });

  var reload = function () { var tab = (root.querySelector('#oTabs .active') || {}).dataset; location.href = U.url('order.php', { id: id, tab: tab && tab.tab !== 'overview' ? tab.tab : null }); };
  root.addEventListener('click', async function (e) {
    var t = e.target, b;
    try {
      if ((b = t.closest('[data-next]'))) { b.disabled = true; await ProdKit.runNext(b.dataset.next, reload, function (bid, tab) { ProdKit.batch(bid, tab, reload); }); b.disabled = false; return; }
      if ((b = t.closest('[data-dsp]'))) { ProdKit.dispatchDetail(b.dataset.dsp, reload); return; }
      if (t.closest('[data-mkbatch]')) { e.preventDefault(); ProdKit.createBatch(id, reload); return; }
      if ((b = t.closest('[data-batch]')) && !t.closest('button, a')) { ProdKit.batch(b.dataset.batch, null, reload); return; }
      if (t.id === 'mkBatch') ProdKit.createBatch(id, reload);
      if (t.id === 'hold') { var r = await UI.prompt('Put order on hold', 'Reason', { required: true }); if (r) { await Svc.setOrderManualStatus(id, 'On Hold', r); reload(); } }
      if (t.id === 'resume') { if (await UI.confirm('Resume ' + o.orderNo + '? Status returns to the production/dispatch-derived value.')) { await Svc.setOrderManualStatus(id, 'resume', ''); reload(); } }
      if (t.id === 'cancel') { var c = await UI.prompt('Cancel order ' + o.orderNo, 'Reason (logged)', { required: true, multiline: true, ok: 'Cancel order' }); if (c) { await Svc.setOrderManualStatus(id, 'Cancelled', c); reload(); } }
      if (t.id === 'addInv') UI.modal({ title: 'Add invoice reference', size: 'sm', body: '<div class="fgrid">' + UI.field({ k: 'no', label: 'Invoice no.', required: true, col: 'c12' }) + UI.field({ k: 'date', label: 'Date', type: 'date', value: U.today(), required: true, col: 'c6' }) + UI.field({ k: 'amount', label: 'Amount ₹', type: 'number', min: 0, required: true, col: 'c6' }) + UI.field({ k: 'note', label: 'Note', col: 'c12' }) + '</div>',
        actions: [{ label: 'Cancel' }, { label: 'Add', cls: 'btn-primary', onClick: async function (m) { if (!UI.validate(m.body)) return false; var v = UI.read(m.body); await DB.update('orders', id, { invoices: (o.invoices || []).concat([v]) }); await Svc.log('order', id, 'invoice', 'Invoice ' + v.no + ' (' + U.inr(v.amount) + ') recorded on ' + o.orderNo, Svc.custKey(o)); reload(); } }] });
      if ((b = t.closest('[data-rminv]'))) { if (await UI.confirm('Remove this invoice reference?', { danger: true })) { var inv = o.invoices.slice(); inv.splice(+b.dataset.rminv, 1); await DB.update('orders', id, { invoices: inv }); reload(); } }
      if (t.id === 'editBill') {
        var opts = (co.addresses || []).map(function (a) { return { value: a.id, label: (a.kind === 'billing' ? '[Billing] ' : '[Delivery] ') + (a.label || '') + ' — ' + a.city }; });
        UI.modal({ title: 'Billing & delivery details', sub: 'Picks from the company\'s saved addresses. The change is logged.', body: '<div class="fgrid">' + UI.field({ k: 'b', label: 'Billing address', type: 'select', options: opts, placeholder: 'Keep current', col: 'c6' }) + UI.field({ k: 'd', label: 'Delivery address', type: 'select', options: opts, placeholder: 'Keep current', col: 'c6' }) +
          UI.field({ k: 'poRef', label: 'PO ref', value: clean(o.poRef), col: 'c4' }) + UI.field({ k: 'poDate', label: 'PO date', type: 'date', value: o.poDate, col: 'c4' }) + UI.field({ k: 'gstin', label: 'GSTIN', value: clean(o.gstin), col: 'c4', attrs: 'data-gstin maxlength="15"' }) +
          UI.field({ k: 'expectedDelivery', label: 'Expected delivery', type: 'date', value: o.expectedDelivery, col: 'c4' }) + Svc.orderGstField({ value: o.gstPct, placeholder: 'Not recorded', optional: true }).replace(' <span class="req">*</span>', '').replace(' required', '') + Svc.orderAdvanceField({ value: o.advancePaid == null ? 0 : o.advancePaid }) + UI.field({ k: 'reason', label: 'Reason for change', required: true, col: 'c8' }) + '</div>',
          actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async function (m) {
            if (!UI.validate(m.body)) return false; var v = UI.read(m.body), find = function (x) { return U.clone((co.addresses || []).find(function (a) { return a.id === x; })); };
            var pay; try { pay = Svc.checkOrderPayment(v, o.totals.total, false); } catch (ex) { UI.setErr(m.body.querySelector(/advance|negative|number/i.test(ex.message) ? '[data-k=advancePaid]' : '[data-k=gstPct]'), ex.message); return false; }
            var p = { poRef: v.poRef, poDate: v.poDate, gstin: v.gstin.toUpperCase(), expectedDelivery: v.expectedDelivery, advancePaid: pay.advancePaid };
            if (pay.gstPct != null) p.gstPct = pay.gstPct;
            if (v.b) p.billingAddress = find(v.b); if (v.d) p.deliveryAddress = find(v.d);
            await DB.update('orders', id, p); await Svc.log('order', id, 'update', o.orderNo + ' billing/delivery details changed: ' + v.reason, Svc.custKey(o)); reload();
          } }] });
      }
      if (t.id === 'addCR') UI.modal({ title: 'New change request', body: UI.field({ k: 'description', label: 'What does the customer want changed?', type: 'textarea', required: true, rows: 3 }) + '<div style="height:10px"></div>' + UI.field({ k: 'impact', label: 'Impact (cost / timeline)' }),
        actions: [{ label: 'Cancel' }, { label: 'Log request', cls: 'btn-primary', onClick: async function (m) { if (!UI.validate(m.body)) return false; await Svc.addChangeRequest(id, UI.read(m.body)); reload(); } }] });
      if ((b = t.closest('[data-cr]'))) { var note = await UI.prompt(b.dataset.to + ' change request', 'Decision note'); if (note !== null) { await Svc.setChangeRequestStatus(id, b.dataset.cr, b.dataset.to, note); reload(); } }
      if (t.id === 'revise') {
        var items = U.clone(o.items);
        UI.modal({ title: 'Revise order lines', size: 'lg', sub: 'Changes after confirmation are logged as an order revision with the before/after values.',
          body: '<div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>Product</th><th class="r">Qty</th><th class="r">Rate ₹</th><th class="r">Disc %</th></tr></thead><tbody>' + items.map(function (it, i) {
            var min = (unb.find(function (x) { return x.lineId === it.lineId; }) || {}).batched || 0;
            return '<tr><td>' + esc(it.productName) + '</td><td class="r"><input type="number" data-rv="' + i + '" data-f="qty" min="' + min + '" value="' + it.qty + '" style="width:90px;text-align:right" class="line-input"><span class="sub">min ' + min + ' (batched)</span></td><td class="r"><input type="number" data-rv="' + i + '" data-f="rate" min="0" step="0.01" value="' + it.rate + '" style="width:100px;text-align:right" class="line-input"></td><td class="r"><input type="number" data-rv="' + i + '" data-f="discountPct" min="0" max="100" value="' + it.discountPct + '" style="width:70px;text-align:right" class="line-input"></td></tr>';
          }).join('') + '</tbody></table></div><div style="height:12px"></div>' + UI.field({ k: 'reason', label: 'Reason (required)', required: true, placeholder: 'Link the change request or customer email' }),
          actions: [{ label: 'Cancel' }, { label: 'Save revision', cls: 'btn-primary', onClick: async function (m) {
            if (!UI.validate(m.body)) return false; var bad = false;
            U.qsa('[data-rv]', m.body).forEach(function (el) { var v = U.n(el.value); if (el.min !== '' && v < U.n(el.min)) bad = true; items[+el.dataset.rv][el.dataset.f] = v; });
            if (bad) { UI.toast('Quantity cannot go below what is already batched', 'warn'); return false; }
            if (items.some(function (i) { return !(i.qty > 0); })) { UI.toast('Quantities must be above 0', 'warn'); return false; }
            await Svc.reviseOrderLines(id, items, UI.read(m.body).reason); reload();
          } }] });
      }
    } catch (ex) { UI.fail(ex); }
  });
});
