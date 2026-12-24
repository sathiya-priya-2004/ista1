/* ISTA — Quotation view: printable document per revision, download, accept/reject/revise, convert to order */
App.page(async function () {
  var id = U.param('id'), root = U.qs('#qv');
  var q = await DB.get('quotations', id);
  if (!q) { root.innerHTML = UI.empty('🔍', 'Quotation not found', '', '<a class="btn-secondary" href="' + U.url('quotations.php') + '">Back</a>'); return; }
  var cfg = await DB.settings(), L = await UI.lookups(), co = L.companyMap[Svc.custKey(q)] || {}, enq = await DB.get('enquiries', q.enquiryId), fields = await DB.list('specFields');
  var fmap = {}; fields.forEach(function (f) { fmap[f.key] = f; });
  var cur = Svc.latestRev(q), showRev = +(U.param('rev') || cur.rev);
  var rev = Svc.revByNo(q, showRev) || cur;
  var bill = (co.addresses || []).find(function (a) { return a.id === q.billingAddrId; }), del = (co.addresses || []).find(function (a) { return a.id === q.deliveryAddrId; });
  var inter = Svc.isInterState(bill, cfg), t = Svc.calcQuote(rev, inter), ct = (co.contacts || []).find(function (c) { return c.id === q.contactId; }) || (co.contacts || [])[0];
  var custPhone = ((ct && (ct.phones || [])[0]) || (co.phones || [])[0] || {}).number || '';
  var handledBy = (L.userMap[(enq && enq.ownerId) || q.ownerId] || {}).name || '';
  UI.setTitle(q.quoteNo, U.esc(co.name) + ' · ' + UI.badge(q.status) + ' · current revision R' + cur.rev);

  var acts = [{ label: '▦ Customize columns', cls: 'btn-secondary', onClick: function (e) { columnsMenu(e); } }, { label: '⬇ Download quotation', cls: 'btn-navy', onClick: download }];
  if (cur.status === 'Draft' && Auth.can('quotations.edit')) acts.push({ label: '✎ Edit R' + cur.rev, href: U.url('quotation-form.php', { id: id }) });
  if (cur.status === 'Sent' && Auth.can('quotations.approve')) { acts.push({ label: '✕ Rejected', cls: 'btn-secondary danger', onClick: reject }); acts.push({ label: '✓ Record acceptance', cls: 'btn-primary', onClick: accept }); }
  var canRevise = !q.orderId && (['Sent', 'Rejected'].indexOf(cur.status) >= 0 || q.status === 'Accepted') && Auth.can('quotations.edit');
  if (canRevise) acts.push({ label: '↻ Create revision R' + (cur.rev + 1), onClick: revise });
  if (q.status === 'Accepted' && !q.orderId && Auth.can('orders.create')) acts.push({ label: '📦 Convert to order', cls: 'btn-primary', onClick: convert });
  if (q.orderId) acts.push({ label: '📦 ' + q.orderNo, cls: 'btn-primary', href: U.url('order.php', { id: q.orderId }) });
  if (q.revisions.length === 1 && cur.status === 'Draft' && Auth.can('quotations.delete')) acts.push({ label: 'Delete', cls: 'btn-secondary danger', onClick: remove });
  UI.actions(acts);

  var h = '';
  if (cur.status === 'Draft') h += '<div class="alert-strip info no-print"><span class="as-ico">ℹ</span><div class="as-body">This is a <strong>draft</strong>. Open <strong>Edit</strong> and press <strong>Save quotation</strong> to finish it.</div></div>';
  if (q.status === 'Accepted') h += '<div class="alert-strip ok no-print"><span class="as-ico">✓</span><div class="as-body"><strong>Accepted — R' + q.acceptedRev + '</strong> by ' + U.esc(q.acceptedBy) + ' on ' + U.fmtDate(q.acceptedOn) + (q.acceptanceMode ? ' · ' + U.esc(q.acceptanceMode) : '') + (q.acceptanceNotes ? ' · ' + U.esc(q.acceptanceNotes) : '') + ' · recorded by ' + U.esc(q.acceptanceRecordedBy || '') + '</div></div>';
  if (q.status === 'Rejected') h += '<div class="alert-strip bad no-print"><span class="as-ico">✕</span><div class="as-body"><strong>Rejected</strong>' + (q.rejectedReason ? ' — ' + U.esc(q.rejectedReason) : '') + '. You can create a revision to re-open negotiation.</div></div>';
  h += '<div class="tabs no-print" id="revTabs">' + q.revisions.map(function (r) {
    return '<button type="button" data-rev="' + r.rev + '" class="' + (r.rev === rev.rev ? 'active' : '') + '">R' + r.rev + ' <span class="tab-count">' + U.esc(r.status) + '</span></button>';
  }).join('') + '</div>';
  if (rev.reason) h += '<p class="no-print muted" style="font-size:12.5px;margin:-6px 0 12px">Revision reason: <strong style="color:var(--navy)">' + U.esc(rev.reason) + '</strong> · by ' + U.esc(rev.createdByName || '') + ' on ' + U.fmtDT(rev.createdAt) + '</p>';
  var wm = rev.status === 'Draft' ? 'DRAFT' : rev.status === 'Superseded' ? 'SUPERSEDED' : rev.status === 'Rejected' ? 'REJECTED' : '';
  var c = cfg.company;
  // Product table: the columns shown are a view setting kept only while this page is open (never saved, never changes the quotation)
  var QCOLS = [['sn', '#', 'c'], ['item', 'Item &amp; specification', ''], ['qty', 'Qty', 'c'], ['rate', 'Rate', 'c'], ['disc', 'Disc', 'c'], ['taxable', 'Taxable', 'r'], ['gst', 'GST', 'c'], ['amount', 'Amount', 'r']];
  var QOPT = { qty: 'Qty', rate: 'Rate', disc: 'Disc', taxable: 'Taxable', gst: 'GST', amount: 'Amount' };
  var vis = { qty: true, rate: true, disc: true, taxable: true, gst: true, amount: true };
  function qTable() {
    var on = QCOLS.filter(function (x) { return x[0] === 'sn' || x[0] === 'item' || vis[x[0]]; });
    var rows = rev.items.map(function (it, i) {
      var sp = Object.keys(it.specs || {}).filter(function (k) { return it.specs[k] !== '' && it.specs[k] != null && it.specs[k] !== false; }).map(function (k) { return U.esc((fmap[k] || {}).label || k) + ': ' + U.esc(it.specs[k]); }).join(' · ');
      var ln = t.lines[i];
      return {
        sn: String(i + 1),
        item: '<strong>' + U.esc(it.productName) + '</strong>' + (it.mode === 'Customized' ? ' <span class="qd-custom">CUSTOM</span>' : '') + (sp ? '<div class="qd-sp">' + sp + '</div>' : '') + (it.description ? '<div class="qd-sp">' + U.esc(it.description) + '</div>' : ''),
        qty: U.fmtNum(it.qty) + '<br>' + U.esc(it.unit || ''), rate: U.money2(it.rate), disc: (U.n(it.discountPct) ? it.discountPct + '%' : '—'),
        taxable: U.money2(ln.taxable), gst: it.taxPct + '%', amount: U.money2(ln.total),
        _txt: { sn: [String(i + 1)], qty: [U.fmtNum(it.qty), String(it.unit || '')], rate: [U.money2(it.rate)], disc: [String(U.n(it.discountPct) ? it.discountPct + '%' : '—')], taxable: [U.money2(ln.taxable)], gst: [it.taxPct + '%'], amount: [U.money2(ln.total)] }
      };
    });
    // One <col> per shown column, each as wide as its longest value (measured in the document font), so a currency amount never wraps.
    // Layout rule: when Qty is shown, Serial + Item + Qty fill exactly the left 50% of the table and the other number columns share the right 50%,
    // so the Qty / Rate border sits on the same centre line as the dividers of the boxes above and below. If the amounts need more than 50%, they keep their own width.
    var g = document.createElement('canvas').getContext('2d'), fam = getComputedStyle(document.body).fontFamily || 'sans-serif';
    var measure = function (txt, font) { g.font = font + ' ' + fam; return g.measureText(txt).width; };
    var minW = { sn: 30, qty: 56, rate: 60, disc: 46, taxable: 60, gst: 44, amount: 68 }, need = {};
    on.forEach(function (x) {
      var k = x[0]; if (k === 'item') return;
      var w = measure(x[1].toUpperCase(), '700 10.5px') + 18;
      rows.forEach(function (r) { r._txt[k].forEach(function (tx) { w = Math.max(w, measure(tx, '400 12px') + 18); }); });
      need[k] = Math.max(minW[k], Math.ceil(w) + 2);
    });
    var TW = 828, right = on.map(function (x) { return x[0]; }).filter(function (k) { return k !== 'sn' && k !== 'item' && k !== 'qty'; });
    var rightSum = right.reduce(function (a, k) { return a + need[k]; }, 0), align = vis.qty && right.length && rightSum <= TW / 2;
    var pct = function (px) { return (px / TW * 100).toFixed(3) + '%'; };
    var cols = on.map(function (x) {
      var k = x[0]; if (k === 'item') return '<col>';
      if (align && right.indexOf(k) >= 0) return '<col style="width:' + (need[k] / rightSum * 50).toFixed(3) + '%">';
      return '<col style="width:' + (align ? pct(need[k]) : need[k] + 'px') + '">';
    }).join('');
    return '<table><colgroup>' + cols + '</colgroup><thead><tr>' + on.map(function (x) { return '<th class="qc-' + x[0] + ' ' + x[2] + '">' + x[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (cell) { return '<tr>' + on.map(function (x) { return '<td class="qc-' + x[0] + ' ' + x[2] + '">' + cell[x[0]] + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }
  function columnsMenu(ev) {
    var old = document.getElementById('colMenu'); if (old) { old.remove(); return; }
    var btn = ev.currentTarget, r = btn.getBoundingClientRect(), m = document.createElement('div');
    m.id = 'colMenu'; m.className = 'card no-print';
    m.style.cssText = 'position:fixed;z-index:2500;width:230px;padding:12px;top:' + (r.bottom + 6) + 'px;left:' + Math.max(8, Math.min(r.left, window.innerWidth - 240)) + 'px;box-shadow:var(--shadow-pop)';
    function paint() {
      m.innerHTML = '<div style="font-weight:700;font-size:12px;margin-bottom:8px">Columns shown in the quotation</div>' +
        '<label class="check-row" style="margin:4px 0;opacity:.6"><input type="checkbox" checked disabled> Serial number</label><label class="check-row" style="margin:4px 0;opacity:.6"><input type="checkbox" checked disabled> Item &amp; specification</label>' +
        Object.keys(QOPT).map(function (k) { return '<label class="check-row" style="margin:4px 0"><input type="checkbox" data-col="' + k + '"' + (vis[k] ? ' checked' : '') + '> ' + QOPT[k] + '</label>'; }).join('') +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn-secondary btn-sm" data-pre="all">Select all</button><button type="button" class="btn-secondary btn-sm" data-pre="basic">Basic format</button><button type="button" class="btn-secondary btn-sm" data-pre="reset">Reset</button></div>';
    }
    function apply() { U.qs('.qdoc .qd-tbl').innerHTML = qTable(); paint(); }
    m.onclick = function (e) {
      var pre = e.target.closest('[data-pre]');
      if (pre) { var p = pre.dataset.pre; Object.keys(QOPT).forEach(function (k) { vis[k] = p !== 'basic' || ['qty', 'rate', 'amount'].indexOf(k) >= 0; }); apply(); }
    };
    m.onchange = function (e) { var k = e.target.dataset.col; if (k) { vis[k] = e.target.checked; apply(); } };
    paint(); document.body.appendChild(m);
    setTimeout(function () { document.addEventListener('click', function off(e2) { if (e2.composedPath().indexOf(m) < 0 && e2.target !== btn) { m.remove(); document.removeEventListener('click', off); } }); }, 0);
  }
  var twoAddr = !!del && !(bill && del.id === bill.id);   // older quotations with a different delivery address still show both
  var partyHeads = '<div>Customer</div>' + (twoAddr ? '<div>Bill to</div><div>Ship to</div>' : '<div>Address</div>');
  var partyBody = '<div><strong>' + U.esc(co.name) + '</strong>' + (ct ? '<br>Attn: ' + U.esc(ct.name) + (ct.designation ? ', ' + U.esc(ct.designation) : '') : '') + (custPhone ? '<br>Phone: ' + U.esc(custPhone) : '') + (co.gstin ? '<br>GSTIN ' + U.esc(co.gstin) : '') + '</div>' +
    (twoAddr ? '<div class="addr">' + UI.fmtAddr(bill) + '</div><div class="addr">' + UI.fmtAddr(del) + '</div>' : '<div class="addr">' + UI.fmtAddr(bill) + '</div>');
  var tot = function (l, v, cls) { return '<div' + (cls ? ' class="' + cls + '"' : '') + '><span>' + l + '</span><span>' + v + '</span></div>'; };
  h += '<div class="qdoc watermark" data-wm="' + wm + '"><div class="qd-box">' +
    '<div class="qd-row qd-head"><div class="qd-co"><img src="' + APP.logo + '" alt="ISTA"><div><strong>' + U.esc(c.legalName || c.name) + '</strong>' + (c.address ? '<br>' + U.esc(c.address) : '') + (c.gstin ? '<br>GSTIN ' + U.esc(c.gstin) : '') + (c.phone ? '<br>Phone: ' + U.esc(c.phone) : '') + (c.email ? '<br>' + U.esc(c.email) : '') + '</div></div><h2>QUOTATION</h2></div>' +
    '<div class="qd-row qd-cols2"><div><strong>' + U.esc(q.quoteNo) + ' · R' + rev.rev + '</strong><br>Date: ' + U.fmtDate(rev.sentAt || rev.createdAt) + '<br>Valid for: ' + rev.validityDays + ' days</div><div>Enquiry: ' + U.esc(enq ? enq.enqNo : '') + (handledBy ? '<br>Handled by: ' + U.esc(handledBy) : '') + '</div></div>' +
    '<div class="qd-row qd-grey qd-parties qd-n' + (twoAddr ? 3 : 2) + '">' + partyHeads + '</div>' +
    '<div class="qd-row qd-parties qd-n' + (twoAddr ? 3 : 2) + '">' + partyBody + '</div>' +
    '<div class="qd-tbl">' + qTable() + '</div>' +
    '<div class="qd-row qd-cols2 qd-sum"><div class="qd-bank">' + (c.bank ? '<strong>BANK DETAILS</strong><div class="qd-wrap">' + U.esc(c.bank) + '</div>' : '') + '</div><div class="qd-totals">' +
    tot('Gross', U.money2(t.subtotal)) + (t.discount ? tot('Discount', '− ' + U.money2(t.discount)) : '') + tot('Taxable value', U.money2(t.taxable)) +
    (inter ? tot('IGST', U.money2(t.igst)) : tot('CGST', U.money2(t.cgst)) + tot('SGST', U.money2(t.sgst))) +
    (t.otherCharges ? tot('Freight / other', U.money2(t.otherCharges)) : '') + tot('Round off', U.money2(t.roundOff)) + tot('Total', U.inr(t.total), 'grand') + '</div></div>' +
    '<div class="qd-row qd-grey qd-cols2"><div>Payment &amp; delivery</div><div>Terms &amp; conditions</div></div>' +
    '<div class="qd-row qd-cols2"><div class="qd-wrap">' + U.esc(rev.paymentTerms || '') + '<br>Delivery: ' + U.esc(rev.deliveryEstimate || '') + '</div><div class="qd-wrap" style="white-space:pre-line">' + U.esc(rev.terms || '') + '</div></div>' +
    (rev.notes ? '<div class="qd-row qd-wrap"><strong>Notes:</strong> ' + U.esc(rev.notes) + '</div>' : '') +
    '<div class="qd-row qd-cols2 qd-sign"><div>Customer acceptance<br><br><br>______________________<br>Name, signature &amp; seal</div><div style="text-align:right">For ' + U.esc(c.legalName || c.name) + '<br><br><br>______________________<br>Authorised signatory</div></div></div></div>';
  h += '<div class="two-col no-print" style="margin-top:16px"><div class="card"><div class="card-title"><h3>Customer acceptance evidence</h3></div><p class="muted" style="font-size:12px;margin-top:-6px">Signed quotation, PO scan, approval email screenshot (PDF or image).</p><div id="accGal"></div></div>' +
    '<div class="card"><div class="card-title"><h3>Revision log</h3></div><div class="timeline">' + q.revisions.slice().reverse().map(function (r) {
      return '<div class="tl-item k-quotation"><div class="tl-when">' + U.fmtDT(r.createdAt) + '</div><div class="tl-what"><strong>R' + r.rev + '</strong> · ' + UI.badge(r.status) + ' · ' + U.inr(Svc.calcQuote(r, inter).total) + '</div><div class="tl-who">' + U.esc(r.createdByName || '') + (r.reason ? ' · ' + U.esc(r.reason) : '') + (r.sentAt ? ' · sent ' + U.fmtDate(r.sentAt) + (r.sentVia ? ' via ' + U.esc(r.sentVia) : '') : '') + (r.acceptedBy ? ' · was accepted by ' + U.esc(r.acceptedBy) + ' on ' + U.fmtDate(r.acceptedOn) : '') + '</div></div>';
    }).join('') + '</div></div></div>';
  root.innerHTML = h;
  Files.gallery(U.qs('#accGal'), { ownerType: 'quoteAcceptance', ownerId: id, parentType: 'quotation', parentId: id, accept: 'doc', editable: Auth.can('quotations.approve'), emptyText: 'No evidence uploaded.' });
  U.qs('#revTabs').onclick = function (e) { var b = e.target.closest('[data-rev]'); if (b) U.go('quotation.php', { id: id, rev: b.dataset.rev }); };

  /** The browser's print window, where "Save as PDF" downloads the file; it is named after the quotation. */
  function download() {
    var title = document.title;
    document.title = q.quoteNo + '-R' + rev.rev;
    window.addEventListener('afterprint', function () { document.title = title; }, { once: true });
    window.print();
  }
  function accept() {
    UI.modal({ title: 'Record acceptance of R' + cur.rev, sub: 'Captures exactly which revision the customer approved.',
      body: '<div class="fgrid">' + UI.field({ k: 'acceptedBy', label: 'Accepted by (customer side)', required: true, value: ct ? ct.name + (ct.designation ? ' (' + ct.designation + ')' : '') : '', col: 'c8' }) +
        UI.field({ k: 'acceptedOn', label: 'Date', type: 'date', value: U.today(), required: true, col: 'c4' }) +
        UI.field({ k: 'mode', label: 'How', type: 'select', options: ['Purchase order', 'Signed quotation', 'Email approval', 'WhatsApp approval', 'Verbal (phone)'], required: true, col: 'c6' }) +
        UI.field({ k: 'notes', label: 'Reference / notes', col: 'c6', placeholder: 'PO no., email subject…' }) + '</div><p class="field-help" style="margin-top:8px">Upload the PO or signed copy below the document after saving.</p>',
      actions: [{ label: 'Cancel' }, { label: 'Record acceptance', cls: 'btn-primary', onClick: async function (m) { if (!UI.validate(m.body)) return false; await Svc.acceptQuotation(id, UI.read(m.body)); UI.toast('Quotation accepted', 'ok'); location.reload(); } }] });
  }
  function reject() {
    UI.modal({ title: 'Reject quotation', sub: 'The quotation is marked rejected. You can then create a revision.',
      body: UI.field({ k: 'reason', label: 'Reason (price, timeline, lost to competitor…)', type: 'textarea', rows: 3, required: true }),
      actions: [{ label: 'Cancel' }, { label: 'Reject', cls: 'btn-primary', onClick: async function (m) {
        if (!UI.validate(m.body)) return false;
        await Svc.rejectQuotation(id, UI.read(m.body).reason); UI.toast('Quotation rejected', 'ok'); location.reload();
      } }] });
  }
  async function revise() {
    // after a rejection the reason is already recorded, so the revision opens straight away
    var r = cur.status === 'Rejected' ? 'Rejected' + (q.rejectedReason ? ': ' + q.rejectedReason : '')
      : await UI.prompt('Create revision R' + (cur.rev + 1), q.status === 'Accepted' ? 'What is changing and why? The customer must accept the new revision again.' : 'What is changing and why?', { required: true, ok: 'Create revision', multiline: true });
    if (r === null) return; await Svc.reviseQuotation(id, r); UI.toast('R' + (cur.rev + 1) + ' created as draft', 'ok'); U.go('quotation-form.php', { id: id });
  }
  function convert() {
    var addr = (co.addresses || []).map(function (a) { return { value: a.id, label: [a.line1, a.city, a.state].filter(Boolean).join(', ') }; });
    var m = UI.modal({ title: 'Convert ' + q.quoteNo + ' R' + q.acceptedRev + ' to an order', size: 'lg', sub: 'The order keeps a snapshot of the accepted items, prices and terms. Later changes are logged as order revisions.',
      body: '<div class="fgrid">' + UI.field({ k: 'poRef', label: 'Customer PO / reference', value: q.acceptanceMode === 'Purchase order' ? q.acceptanceNotes : '', col: 'c6' }) + UI.field({ k: 'poDate', label: 'PO date', type: 'date', value: q.acceptedOn, col: 'c3' }) +
        UI.field({ k: 'expectedDelivery', label: 'Expected delivery', type: 'date', required: true, col: 'c3', attrs: 'min="' + U.today() + '"' }) +
        Svc.orderGstField() +
        UI.field({ k: 'billingAddrId', label: 'Address', type: 'select', options: addr, value: q.billingAddrId, col: 'c12' }) +
        Svc.orderAdvanceField() + Svc.orderBalanceField() +
        UI.field({ k: 'notes', label: 'Order notes', type: 'textarea', rows: 2, col: 'c12' }) + '</div><div class="alert-strip info" style="margin:12px 0 0"><span class="as-ico">ℹ</span><div class="as-body">Order value: <strong>' + U.inr(Svc.calcQuote(Svc.revByNo(q, q.acceptedRev), inter).total) + '</strong> · ' + Svc.revByNo(q, q.acceptedRev).items.length + ' lines. Reference images from ' + U.esc(enq ? enq.enqNo : 'the enquiry') + ' stay linked for production.</div></div>',
      actions: [{ label: 'Cancel' }].concat(canRevise ? [{ label: '↻ Revise quote', onClick: function () { revise(); } }] : [], [{ label: 'Confirm order', cls: 'btn-primary', onClick: async function (m) {
        if (!UI.validate(m.body)) return false;
        var v = UI.read(m.body), tot = Svc.calcQuote(Svc.revByNo(q, q.acceptedRev), inter).total;
        try { Svc.checkOrderPayment(v, tot, true); } catch (ex) { UI.setErr(m.body.querySelector(/advance|negative|number/i.test(ex.message) ? '[data-k=advancePaid]' : '[data-k=gstPct]'), ex.message); return false; }
        v.deliveryAddrId = v.billingAddrId;
        var o = await Svc.convertToOrder(id, v); UI.toast('Order ' + o.orderNo + ' confirmed', 'ok'); U.go('order.php', { id: o.id });
      } }]) });
    Svc.bindOrderBalance(m.body, Svc.calcQuote(Svc.revByNo(q, q.acceptedRev), inter).total);
  }
  async function remove() {
    if (!await UI.confirm('Delete draft ' + q.quoteNo + '? The enquiry goes back to "In Progress".', { danger: true, ok: 'Delete' })) return;
    await DB.remove('quotations', id); await DB.update('enquiries', q.enquiryId, { status: 'In Progress', quoteSubStatus: null });
    await Svc.log('quotation', id, 'delete', 'Deleted draft ' + q.quoteNo, q.companyId); UI.toast('Deleted', 'ok'); U.go('quotations.php');
  }
});
