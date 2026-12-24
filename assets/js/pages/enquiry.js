/* ISTA — Enquiry detail: workflow stepper, product lines + specs + images, quotations */
App.page(async function () {
  var id = U.param('id'), root = U.qs('#enq');
  var e = await DB.get('enquiries', id);
  if (!e) { root.innerHTML = UI.empty('🔍', 'Enquiry not found', '', '<a class="btn-secondary" href="' + U.url('enquiries.php') + '">Back to enquiries</a>'); return; }
  if (e.isDraft) return U.go('enquiry-form.php', { id: id });
  U.qs('.page-header').style.display = 'none';
  var L = await UI.lookups(), fields = await DB.list('specFields');
  var fmap = {}; fields.forEach(function (f) { fmap[f.key] = f; });
  var co = L.companyMap[Svc.custKey(e)] || {}, ct = (co.contacts || []).find(function (c) { return c.id === e.contactId; });
  var quotes = await DB.list('quotations', function (q) { return q.enquiryId === id; });
  var fus = (await DB.list('followUps', function (f) { return f.enquiryId === id; })).sort(U.by('dueDate', 'desc'));
  var order = e.orderId ? await DB.get('orders', e.orderId) : null;
  var batches = order ? await DB.list('batches', function (b) { return b.orderId === order.id; }) : [];
  var dsp = order ? await DB.list('dispatches', function (d) { return d.orderId === order.id; }) : [];
  var q = quotes.filter(function (x) { return x.status !== 'Rejected'; })[0] || quotes[0];
  var locked = e.status === 'Converted to Order';
  document.title = e.enqNo + ' · ISTA';

  // Workflow stepper
  var steps = [
    ['Enquiry', true], ['Quotation', !!q], ['Approval', q && q.status === 'Accepted'], ['Order', !!order],
    ['Batch', batches.length > 0], ['Production', batches.some(function (b) { return Svc.stageIndex(b.stage) >= 1; })], ['Delivery', batches.some(function (b) { return Svc.stageIndex(b.stage) >= 2; })],
    ['Delivery Completed', batches.length > 0 && batches.every(function (b) { return b.stage === 'packed'; })]
  ];
  var cur = steps.findIndex(function (s) { return !s[1]; });
  var h = '<div class="detail-head"><div><div class="mono muted" style="font-size:11.5px">' + U.esc(e.enqNo) + ' · ' + U.fmtDate(e.date) + '</div><h1><a href="' + UI.custUrl(co) + '" style="color:inherit">' + U.esc(co.name || '—') + '</a></h1><div class="dh-meta">' +
    UI.badge(e.status) + (Svc.classOf(e) ? UI.badge(e.pipeline) : '') + (e.quoteSubStatus && e.pipeline === 'Quotation Status' ? '<span class="tag">' + U.esc(e.quoteSubStatus) + '</span>' : '') +
    (co.isLead ? '<span class="tag">Customer ' + U.esc(co.code) + ' · ' + U.esc(co.status) + '</span>' : '') + '<span>👤 ' + UI.userName(L, e.ownerId) + '</span>' + (ct ? '<span>☎ ' + U.esc(ct.name) + ((ct.phones || [])[0] ? ' · <a href="tel:' + U.esc(ct.phones[0].number) + '">' + U.esc(ct.phones[0].number) + '</a>' : '') + '</span>' : '') +
    (e.nextFollowUp && !locked ? '<span style="color:' + (e.nextFollowUp < U.today() ? 'var(--danger)' : 'inherit') + '">⏰ Follow-up ' + U.fmtDate(e.nextFollowUp) + ' (' + U.relDay(e.nextFollowUp) + ')</span>' : '') +
    (e.notRelevantReason ? '<span>Reason: ' + U.esc(e.notRelevantReason) + '</span>' : '') + '</div></div><div class="page-actions">' +
    (q ? '<a class="btn-secondary" href="' + U.url('quotation.php', { id: q.id }) + '">🧾 ' + U.esc(q.quoteNo) + '</a>' : (Auth.can('quotations.create') && ['Closed', 'Cancelled'].indexOf(e.status) < 0 ? '<button class="btn-primary" id="mkQuote">Create quotation</button>' : '')) +
    (order ? '<a class="btn-primary" href="' + U.url('order.php', { id: order.id }) + '">📦 ' + U.esc(order.orderNo) + '</a>' : '') +
    (Auth.can('enquiries.edit') && !locked ? '<a class="btn-secondary" href="' + U.url('enquiry-form.php', { id: id }) + '">✎ Edit</a><button class="btn-secondary" id="stBtn">Status…</button>' : '') +
    (Auth.can('enquiries.delete') && !quotes.length ? '<button class="btn-secondary danger" id="delBtn">Delete</button>' : '') + '</div></div>';
  h += '<div class="stepper">' + steps.map(function (s, i) { return '<div class="step-i ' + (s[1] ? 'done' : i === cur ? 'cur' : '') + '"><div class="sd">' + (s[1] ? '✓' : i + 1) + '</div>' + s[0] + '</div>'; }).join('') + '</div>';

  h += '<div class="two-col"><div><div class="section-head" style="margin-top:0"><div><h2>Products (' + e.items.length + ')</h2><p>' + U.fmtNum(U.sum(e.items, 'qty')) + ' pieces requested</p></div></div>';
  e.items.forEach(function (it, i) {
    var cat = L.categoryMap[it.categoryId] || {};
    var chips = Object.keys(it.specs || {}).filter(function (k) { return it.specs[k] !== '' && it.specs[k] != null && it.specs[k] !== false; }).map(function (k) {
      return '<span class="spec-chip">' + U.esc((fmap[k] || {}).label || k) + ': <b>' + U.esc(it.specs[k] === true ? 'Yes' : it.specs[k]) + '</b></span>';
    }).join('');
    h += '<div class="pline ' + (it.mode === 'Customized' ? 'custom' : '') + '"><div class="pline-head"><strong><span class="pline-no">#' + (i + 1) + '</span>' + U.esc(it.productName) + '</strong><span>' + UI.badge(it.mode, it.mode === 'Customized' ? 'open' : 'navy') + ' <strong class="mono" style="margin-left:8px">' + U.fmtNum(it.qty) + ' ' + U.esc(it.unit || '') + '</strong></span></div>' +
      '<div class="muted" style="font-size:11.5px;margin-bottom:6px">' + U.esc(cat.name || '') + '</div><div class="spec-list">' + (chips || '<span class="muted" style="font-size:12px">No specifications recorded</span>') + '</div>' +
      (it.customerNotes ? '<div class="enq-note" style="margin-top:8px">“' + U.esc(it.customerNotes) + '”</div>' : '') + (it.internalNotes ? '<div style="font-size:12px;margin-top:4px"><strong>Internal:</strong> ' + U.esc(it.internalNotes) + '</div>' : '') +
      '<div style="margin-top:10px" data-lgal="' + it.id + '"></div></div>';
  });
  h += '<div class="card"><div class="card-title"><h3>Enquiry reference images</h3></div><div id="egal"></div></div>' + (e.notes ? '<div class="card"><div class="card-title"><h3>Notes</h3></div><div style="white-space:pre-line;font-size:13px">' + U.esc(e.notes) + '</div></div>' : '') + '</div>';

  // right column
  h += '<div><div class="card"><div class="card-title"><h3>Quotations</h3></div>' + (quotes.length ? quotes.map(function (x) {
    var r = Svc.latestRev(x);
    return '<a class="recent-row" style="color:inherit;text-decoration:none" href="' + U.url('quotation.php', { id: x.id }) + '"><div><span class="code">' + U.esc(x.quoteNo) + '</span> <span class="tag">R' + x.currentRev + '</span><small class="muted" style="display:block">' + U.fmtDate(r.createdAt) + '</small></div><div style="text-align:right">' + UI.badge(x.status) + '<div class="mono" style="font-size:12px;margin-top:3px">' + U.inr(Svc.calcQuote(r, false).total) + '</div></div></a>';
  }).join('') : '<p class="muted" style="font-size:12.5px;margin:0">No quotation yet.</p>') + '</div>';
  h += '<div class="card"><div class="card-title"><h3>Follow-ups</h3></div>' + (fus.map(function (f) { return '<div class="recent-row"><div style="font-size:12.5px">' + U.esc(f.note || '') + '</div><div>' + UI.badge(f.status === 'Open' ? (f.dueDate < U.today() ? 'Overdue' : 'Open') : f.status, f.status === 'Open' ? (f.dueDate < U.today() ? 'bad' : 'warn') : 'muted') + ' <span class="mono" style="font-size:11px">' + U.fmtDate(f.dueDate) + '</span></div></div>'; }).join('') || '<p class="muted" style="font-size:12.5px;margin:0">None.</p>') + '</div></div></div>';
  root.innerHTML = h;

  var canEditImg = Auth.can('enquiries.edit') && !locked;
  Files.gallery(U.qs('#egal'), { ownerType: 'enquiry', ownerId: id, parentType: 'enquiry', parentId: id, accept: 'image', editable: canEditImg, emptyText: 'No enquiry-level images.' });
  U.qsa('[data-lgal]').forEach(function (g) { Files.gallery(g, { ownerType: 'enquiryItem', ownerId: g.dataset.lgal, parentType: 'enquiry', parentId: id, accept: 'image', editable: canEditImg, emptyText: 'No reference images for this product.' }); });

  var mk = U.qs('#mkQuote');
  if (mk) mk.onclick = async function () { mk.disabled = true; try { var nq = await Svc.createQuotation(id); UI.toast('Quotation ' + nq.quoteNo + ' created — add prices', 'ok'); U.go('quotation-form.php', { id: nq.id }); } catch (ex) { mk.disabled = false; UI.fail(ex); } };
  var st = U.qs('#stBtn');
  if (st) st.onclick = function () {
    UI.modal({ title: 'Update enquiry status', size: 'sm', body: UI.field({ k: 'status', label: 'Status', type: 'select', options: ['New', 'Under Review', 'In Progress', 'Closed', 'Cancelled'], value: ['New', 'Under Review', 'In Progress', 'Closed', 'Cancelled'].indexOf(e.status) >= 0 ? e.status : '', placeholder: 'Select…', required: true }) + '<div style="height:10px"></div>' + UI.field({ k: 'reason', label: 'Reason / note', type: 'textarea', rows: 2 }),
      actions: [{ label: 'Cancel' }, { label: 'Update', cls: 'btn-primary', onClick: async function (m) {
        if (!UI.validate(m.body)) return false;
        var v = UI.read(m.body), patch = { status: v.status };
        if (v.status === 'Closed' || v.status === 'Cancelled') { patch.notRelevantReason = v.reason; patch.pipeline = 'Not Relevant'; await Svc.setFollowUp({ companyId: e.companyId, leadId: e.leadId, enquiryId: id, dueDate: null }); }
        await DB.update('enquiries', id, patch); await Svc.log('enquiry', id, 'status', e.enqNo + ' → ' + v.status + (v.reason ? ' · ' + v.reason : ''), Svc.custKey(e));
        UI.toast('Status updated', 'ok'); location.reload();
      } }] });
  };
  var del = U.qs('#delBtn');
  if (del) del.onclick = async function () {
    if (!await UI.confirm('Delete enquiry ' + e.enqNo + ' and its reference images? Calls stay in the company history.', { danger: true, ok: 'Delete' })) return;
    var fl = await Files.listByParent('enquiry', id); for (var i = 0; i < fl.length; i++) await Files.remove(fl[i].id);
    var open = await DB.list('followUps', function (f) { return f.enquiryId === id && f.status === 'Open'; }); for (i = 0; i < open.length; i++) await DB.update('followUps', open[i].id, { status: 'Cancelled' });
    await DB.remove('enquiries', id); await Svc.log('enquiry', id, 'delete', 'Deleted enquiry ' + e.enqNo, Svc.custKey(e));
    UI.toast('Enquiry deleted', 'ok'); setTimeout(function () { U.go('enquiries.php'); }, 400);
  };
});
