/* ISTA — Quotation builder (edits the current DRAFT revision only; sent revisions are immutable) */
App.page(async function () {
  var id = U.param('id');
  if (!id) { U.go('quotations.php', { new: '1' }); return; }
  var q = await DB.get('quotations', id), root = U.qs('#qb');
  if (!q) { root.innerHTML = UI.empty('🔍', 'Quotation not found', '', '<a class="btn-secondary" href="' + U.url('quotations.php') + '">Back</a>'); return; }
  if (!Auth.can('quotations.edit')) return UI.denied();
  var rev = U.clone(Svc.latestRev(q));
  if (rev.status !== 'Draft') {
    root.innerHTML = '<div class="card">' + UI.empty('🔒', 'R' + rev.rev + ' is ' + rev.status.toLowerCase() + ' and locked', 'Create a new revision to change prices or terms. The sent version stays on record.', '<a class="btn-primary" href="' + U.url('quotation.php', { id: id }) + '">Open quotation</a>') + '</div>'; return;
  }
  var cfg = await DB.settings(), L = await UI.lookups(), co = L.companyMap[Svc.custKey(q)] || {}, fields = await DB.list('specFields');
  var fmap = {}; fields.forEach(function (f) { fmap[f.key] = f; });
  fields = fields.filter(function (f) { return f.active !== false; }).sort(U.by('sort'));
  // Specs copied from the enquiry (or saved on the quotation) win; catalogue defaults only fill values that are empty. The product master and the enquiry are never written from here.
  rev.items.forEach(function (it) {
    it.mode = it.mode || 'Standard';
    var p = L.productMap[it.productId]; if (!p) return;
    var own = it.specs || {}, merged = U.clone(p.defaults || {});
    Object.keys(own).forEach(function (k) { if (own[k] !== '' && own[k] != null) merged[k] = own[k]; });
    it.specs = merged;
  });
  var addMode = 'Standard';
  var hdr = { billingAddrId: q.billingAddrId };   // one address: it is used for both billing and delivery
  // structured delivery; quotations saved before this existed are read from their text ("21–28 days from design approval" → 21 / 28 / design)
  var dv = Object.assign(Svc.defaultDelivery(), rev.delivery || Svc.parseDelivery(rev.deliveryEstimate));
  UI.setTitle(q.quoteNo + ' · R' + rev.rev + ' (draft)', U.esc(co.name) + (rev.reason ? ' · Revision reason: ' + U.esc(rev.reason) : ''));
  var addrOpts = function (kind) { return (co.addresses || []).map(function (a) { return { value: a.id, label: [a.line1, a.city, a.state].filter(Boolean).join(', ') }; }); };

  function specText(it) { return Object.keys(it.specs || {}).filter(function (k) { return it.specs[k] !== '' && it.specs[k] != null && it.specs[k] !== false; }).map(function (k) { return ((fmap[k] || {}).label || k) + ': ' + it.specs[k]; }).join(' · '); }
  function productSel(it) {
    var ps = L.products.filter(function (p) { return p.active !== false || p.id === it.productId; }), known = !!L.productMap[it.productId];
    return '<select class="q-name" data-pid aria-label="Product">' + (known ? '' : '<option value="">' + U.esc(it.productName || 'Select product…') + '</option>') + UI.opts(ps.map(function (p) { return { value: p.id, label: p.name }; }), it.productId, null) + '</select>';
  }
  /** A line's GST must be one of the offered slabs; a line still holding a removed rate (12% / 28%) asks for a new choice. */
  function gstOk(it) { return it.taxPct == null || it.taxPct === '' || Svc.GST_RATES.indexOf(Number(it.taxPct)) >= 0; }
  var openSpecs = {};   // which line's details are expanded (by line id) — each line has its own section
  function specKey(it, i) { return it.lineId || ('i' + i); }
  function specFieldsOf(it) { return fields.filter(function (f) { return (f.categoryIds || []).indexOf(it.categoryId) >= 0; }); }
  /** "▸ Details · Customized · 2 of 5 filled" — opens / closes the line's specification section */
  function specToggle(it, i) {
    var fs = specFieldsOf(it); if (!fs.length) return '';
    var filled = fs.filter(function (f) { var v = (it.specs || {})[f.key]; return v !== '' && v != null && v !== false; }).length, open = !!openSpecs[specKey(it, i)];
    return '<button type="button" class="q-toggle" data-tg="' + i + '" aria-expanded="' + open + '">' + (open ? '▾' : '▸') + ' Details <span class="muted">· ' + (it.mode === 'Customized' ? 'Customized' : 'Standard') + ' · ' + filled + ' of ' + fs.length + ' filled</span></button>';
  }
  function specRow(it, i) {
    var g = specGrid(it); if (!g) return '';
    return '<tr class="q-spec-row" data-spec-of="' + i + '"' + (openSpecs[specKey(it, i)] ? '' : ' hidden') + '><td colspan="9">' + g + '</td></tr>';
  }
  /** Specification fields of the line's category: locked for Standard, editable for Customized */
  function specGrid(it) {
    var fs = specFieldsOf(it);
    if (!fs.length) return '';
    var ro = it.mode !== 'Customized', dis = ro ? ' disabled' : '';
    return '<div class="spec-grid">' + fs.map(function (f) {
      var v = (it.specs || {})[f.key]; v = v == null ? '' : v;
      var ctl = Masters.specControl(f, v, dis, it.lineId || 'x');
      return '<div class="form-field"><label>' + U.esc(f.label) + (Masters.specRequired(f) && !ro ? ' <span class="req">*</span>' : '') + (f.key === 'logo' && f.type === 'select' ? Masters.addLink('data-mo="' + f.id + '"', '+ Add') : '') + '</label>' + ctl + '<span class="field-err"></span></div>';
    }).join('') + '</div>' + (ro ? '<p class="field-help" style="margin:-4px 0 6px">Standard product — catalogue specs apply. Switch to <strong>Customized</strong> to change them for this quotation only.</p>' : '');
  }
  /** Delivery estimate block: Duration (basis + min–max days/weeks) or Exact dates; a legacy sentence we cannot read stays editable as Custom text. */
  function deliveryHTML() {
    var seg = [['duration', 'Duration'], ['dates', 'Exact dates']].concat(dv.type === 'text' || dv.text ? [['text', 'Custom text']] : []);
    var h = '<div class="q-dv-head"><label>Delivery estimate</label><div class="seg" role="group" aria-label="Delivery type">' + seg.map(function (x) { return '<button type="button" data-dvt="' + x[0] + '" class="' + (dv.type === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div></div><div class="fgrid q-dv-body">';
    if (dv.type === 'duration') {
      h += '<div class="form-field c5"><label>Delivery basis</label><select data-d="basis">' + UI.opts(Svc.DELIVERY_BASES, dv.basis, null) + '</select></div>' +
        '<div class="form-field c2"><label>From</label><input type="number" data-d="min" min="1" step="1" value="' + U.esc(dv.min) + '" class="num"></div>' +
        '<div class="form-field c2"><label>To</label><input type="number" data-d="max" min="1" step="1" value="' + U.esc(dv.max) + '" class="num"></div>' +
        '<div class="form-field c3"><label>Unit</label><select data-d="unit">' + UI.opts(Svc.DELIVERY_UNITS, dv.unit, null) + '</select></div>';
    } else if (dv.type === 'dates') {
      h += '<div class="form-field c4"><label>Expected delivery from</label><input type="date" data-d="startDate" value="' + U.esc(dv.startDate) + '"></div>' +
        '<div class="form-field c4"><label>Expected delivery to</label><input type="date" data-d="endDate" value="' + U.esc(dv.endDate) + '" min="' + U.esc(dv.startDate) + '"></div>';
    } else {
      h += '<div class="form-field c12"><label>Delivery estimate (text)</label><input data-d="text" value="' + U.esc(dv.text) + '"></div>';
    }
    return h + '</div><div class="q-dv-preview" id="qDvPrev"></div>';
  }
  function dvPreview() {
    var el = U.qs('#qDvPrev'); if (!el) return;
    var txt = Svc.deliveryText(dv), bad = Svc.validateDelivery(dv);
    el.innerHTML = bad ? '<span class="q-dv-err">' + U.esc(bad) + '</span>' : 'Customer sees: <strong>Delivery: ' + U.esc(txt) + '</strong>';
  }
  function draw() {
    var h = '<div class="form-section"><h3><span class="step">1</span>Customer &amp; address</h3><p class="hint">GST is split as CGST + SGST when the billing state is ' + U.esc(cfg.tax.homeState) + ', otherwise IGST.</p><div class="fgrid" id="qHead">' +
      '<div class="form-field c4"><label>Company</label><input value="' + U.esc(co.name) + '" disabled></div>' +
      UI.field({ k: 'billingAddrId', label: 'Address', type: 'select', options: addrOpts(), value: hdr.billingAddrId, col: 'c8' }) + '</div>' +
      ((co.addresses || []).length ? '' : '<div class="alert-strip info" style="margin-top:10px"><span class="as-ico">ℹ</span><div class="as-body">This company has no address, so GST is charged as CGST + SGST. <a href="' + U.url('company-form.php', { id: co.id }) + '">Add an address</a> if it is outside ' + U.esc(cfg.tax.homeState) + '.</div></div>') + '</div>';
    h += '<div class="form-section"><h3><span class="step">2</span>Line items</h3><p class="hint">Prices are per unit before GST. Discount is a percentage on the line; GST is applied on the discounted value.</p><div class="table-wrap q-wrap"><table class="data-table q-lines" id="qLines"><colgroup><col class="c-no"><col class="c-prod"><col class="c-qty"><col class="c-unit"><col class="c-rate"><col class="c-disc"><col class="c-gst"><col class="c-amt"><col class="c-x"></colgroup><thead><tr><th>#</th><th>Product &amp; description</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate ₹</th><th class="r">Disc %</th><th>GST %</th><th class="r">Amount</th><th></th></tr></thead><tbody>' +
      rev.items.map(function (it, i) {
        return '<tr data-i="' + i + '"><td class="mono q-no">' + (i + 1) + '</td><td class="q-prod">' + productSel(it) +
          '<div class="q-meta"><div class="seg" role="group" aria-label="Standard or customized"><button type="button" data-mode="Standard" class="' + (it.mode !== 'Customized' ? 'on' : '') + '">Standard</button><button type="button" data-mode="Customized" class="' + (it.mode === 'Customized' ? 'on' : '') + '">Customized</button></div>' + specToggle(it, i) + '</div>' +
          '<textarea class="q-desc" data-f="description" rows="1" placeholder="Description shown on quotation">' + U.esc(it.description || '') + '</textarea></td>' +
          '<td class="r"><input type="number" data-f="qty" min="1" step="1" value="' + U.esc(it.qty) + '" class="line-input num" aria-label="Quantity"></td>' +
          '<td><input data-f="unit" value="' + U.esc(it.unit || '') + '" class="line-input" aria-label="Unit"></td>' +
          '<td class="r"><input type="number" data-f="rate" min="0" step="0.01" value="' + U.esc(it.rate) + '" class="line-input num" aria-label="Rate"></td>' +
          '<td class="r"><input type="number" data-f="discountPct" min="0" max="100" step="0.5" value="' + U.esc(it.discountPct) + '" class="line-input num" aria-label="Discount percent"></td>' +
          '<td><select data-f="taxPct" class="line-input q-gst' + (gstOk(it) ? '' : ' has-err') + '" aria-label="GST percent">' + (gstOk(it) ? UI.opts(Svc.gstOptions(), it.taxPct == null || it.taxPct === '' ? 0 : it.taxPct, null) : UI.opts(Svc.gstOptions(), '', 'Select GST %')) + '</select></td>' +
          '<td class="r q-amt" data-amt="' + i + '">—</td><td class="q-x"><button type="button" class="icon-btn" data-rm="' + i + '" title="Remove line" aria-label="Remove line">✕</button></td></tr>' + specRow(it, i);
      }).join('') + '</tbody></table></div><div class="q-add">' + Masters.addLink('data-mp', '+ Add Product').replace('margin-left:6px', 'margin:0 8px 0 0') + '<select id="addProd" class="pill-select" style="max-width:320px">' + UI.opts(L.products.filter(function (p) { return p.active !== false; }).map(function (p) { return { value: p.id, label: p.name }; }), '', '+ Add a catalogue product…') + '</select> <select id="addMode" class="pill-select" style="max-width:160px" aria-label="Add as"><option value="Standard"' + (addMode === 'Standard' ? ' selected' : '') + '>as Standard</option><option value="Customized"' + (addMode === 'Customized' ? ' selected' : '') + '>as Customized</option></select></div></div>';
    h += '<div class="form-section"><h3><span class="step">3</span>Terms</h3><div class="fgrid" id="qTerms">' +
      UI.field({ k: 'validityDays', label: 'Validity (days)', type: 'number', value: rev.validityDays, col: 'c6', min: 1, required: true }) +
      UI.field({ k: 'otherCharges', label: 'Freight / other charges ₹', type: 'number', value: rev.otherCharges, col: 'c6', min: 0, help: 'Added after GST, not taxed' }) +
      '<div class="c12 q-delivery" id="qDelivery">' + deliveryHTML() + '</div>' +
      UI.field({ k: 'paymentTerms', label: 'Payment terms', type: 'textarea', rows: 1, value: rev.paymentTerms, col: 'c12' }) +
      UI.field({ k: 'terms', label: 'Terms & conditions', type: 'textarea', value: rev.terms, col: 'c12', rows: 3 }) +
      UI.field({ k: 'notes', label: 'Notes to customer', type: 'textarea', value: rev.notes, col: 'c12', rows: 2 }) + '</div></div>' +
      '<div class="sticky-actions"><a class="btn-secondary" href="' + U.url('quotation.php', { id: id }) + '">Cancel</a><button class="btn-secondary" id="qSave">Save draft</button>' + (Auth.can('quotations.send') ? '<button class="btn-primary" id="qSend">Save quotation</button>' : '') + '</div>';
    root.innerHTML = h; dvPreview(); totals(); autosize();
  }
  /** Terms textareas grow with their text, so nothing is ever hidden behind a scrollbar */
  function autosize() { U.qsa('#qTerms textarea').forEach(function (t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }); }
  function sync() {
    U.qsa('#qLines tbody tr[data-i]').forEach(function (tr) {
      var it = rev.items[+tr.dataset.i];
      U.qsa('[data-f]', tr).forEach(function (el) { var k = el.dataset.f; if (k === 'taxPct' && el.value === '') return; it[k] = ['qty', 'rate', 'discountPct', 'taxPct'].indexOf(k) >= 0 ? U.n(el.value) : el.value; });
      var sr = U.qs('#qLines tr.q-spec-row[data-spec-of="' + tr.dataset.i + '"]');
      if (it.mode === 'Customized' && sr) U.qsa('[data-spec]', sr).forEach(function (el) { it.specs = it.specs || {}; it.specs[el.dataset.spec] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value); });
    });
    Object.assign(rev, UI.read(U.qs('#qTerms'))); rev.otherCharges = U.n(rev.otherCharges); rev.validityDays = U.n(rev.validityDays);
    Object.assign(hdr, UI.read(U.qs('#qHead')));
  }
  function totals() {
    sync();
    var bill = (co.addresses || []).find(function (a) { return a.id === hdr.billingAddrId; }), inter = Svc.isInterState(bill, cfg), t = Svc.calcQuote(rev, inter);
    t.lines.forEach(function (l, i) { var c = U.qs('[data-amt="' + i + '"]'); if (c) c.innerHTML = '<strong>' + U.money2(l.total) + '</strong><span class="sub">' + U.money2(l.taxable) + '</span><span class="sub">+ ' + U.money2(l.tax) + ' GST</span>'; });
    var row = function (k, v, cls) { return '<div class="sum-row' + (cls ? ' ' + cls : '') + '"><span>' + k + '</span><span>' + v + '</span></div>'; };
    U.qs('#qSum').innerHTML = '<div class="summary-card q-sum"><h4>R' + rev.rev + ' totals</h4><div class="sum-label">Grand total</div><div class="sum-big">' + U.inr(t.total) + '</div><div class="sum-sub">incl. GST</div>' +
      row('Gross', U.money2(t.subtotal)) + row('Discount', '− ' + U.money2(t.discount)) + row('Taxable value', U.money2(t.taxable), 'strong') +
      (inter ? row('IGST', U.money2(t.igst)) : row('CGST', U.money2(t.cgst)) + row('SGST', U.money2(t.sgst))) +
      row('Freight / other', U.money2(t.otherCharges)) + row('Round off', U.money2(t.roundOff)) + '</div>' +
      '<p class="muted" style="font-size:11.5px;margin-top:10px">' + (inter ? 'Inter-state supply (billing state ≠ ' + U.esc(cfg.tax.homeState) + ') → IGST.' : 'Intra-state supply → CGST + SGST.') + ' ' + rev.items.filter(function (i) { return !(U.n(i.rate) > 0); }).length + ' line(s) without a price.</p>';
  }
  root.addEventListener('input', U.debounce(totals, 150));
  root.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('#qTerms textarea')) autosize(); });
  root.addEventListener('input', function (e) {
    if (e.target && e.target.matches && e.target.matches('input[data-f=rate]')) {
      if (U.n(e.target.value) > 0) e.target.classList.remove('has-err');
    }
  });
  window.addEventListener('resize', U.debounce(autosize, 200));
  root.addEventListener('change', function (e) { if (e.target.dataset && e.target.dataset.f === 'taxPct' && e.target.value !== '') e.target.classList.remove('has-err'); });
  root.addEventListener('change', function (e) {
    if (e.target.id === 'addMode') { addMode = e.target.value; return; }
    if (e.target.id === 'addProd' && e.target.value) {
      sync(); var p = L.productMap[e.target.value];
      var am = addMode = (U.qs('#addMode') || {}).value === 'Customized' ? 'Customized' : 'Standard';
      rev.items.push({ lineId: U.uid('ln'), productId: p.id, productName: p.name, categoryId: p.categoryId, mode: am, qty: 1, unit: p.unit, specs: U.clone(p.defaults || {}), description: p.description || '', rate: 0, discountPct: 0, taxPct: Svc.defaultGst(cfg) });
      draw(); return;
    }
    if (e.target.dataset && e.target.dataset.pid !== undefined) {
      sync(); var tr = e.target.closest('tr'), it = rev.items[+tr.dataset.i], np = L.productMap[e.target.value], op = L.productMap[it.productId];
      if (!np) { draw(); return; }
      var nd = U.clone(np.defaults || {});
      if (it.mode === 'Customized') {   // keep what the user really customised (differs from the old product's catalogue value) if the new category has that field
        var od = (op && op.defaults) || {}, keep = fields.filter(function (f) { return (f.categoryIds || []).indexOf(np.categoryId) >= 0; });
        keep.forEach(function (f) { var v = (it.specs || {})[f.key]; if (v !== '' && v != null && v !== false && v !== od[f.key]) nd[f.key] = v; });
      }
      it.productId = np.id; it.productName = np.name; it.categoryId = np.categoryId; it.unit = np.unit || it.unit; it.specs = nd;
      draw(); return;
    }
    totals();
  });
  function dvRedraw() { U.qs('#qDelivery').innerHTML = deliveryHTML(); dvPreview(); }
  function dvRead(el) {
    var k = el.dataset.d, v = el.value;
    dv[k] = (k === 'min' || k === 'max') ? (v === '' ? '' : Number(v)) : v;
    if (k === 'startDate' && dv.endDate && dv.endDate < v) { dv.endDate = v; var en = U.qs('[data-d=endDate]'); if (en) en.value = v; }
    if (k === 'min' && U.n(dv.max) < U.n(dv.min)) { dv.max = dv.min; var mx = U.qs('[data-d=max]'); if (mx) mx.value = dv.max; }   // keep max >= min while typing
    var ed = U.qs('[data-d=endDate]'); if (ed) ed.min = dv.startDate || '';
    dvPreview();
  }
  root.addEventListener('input', function (e) { if (e.target.dataset && e.target.dataset.d) dvRead(e.target); });
  root.addEventListener('change', function (e) { if (e.target.dataset && e.target.dataset.d) dvRead(e.target); });
  root.addEventListener('click', async function (e) {
    var mp = e.target.closest('[data-mp]'), mo = e.target.closest('[data-mo]');
    if (mp || mo) {
      e.preventDefault(); sync();
      var refresh = async function () {   // pick up the changed master data, keep what was typed
        L = await UI.lookups(); fields = await DB.list('specFields'); fields.forEach(function (f) { fmap[f.key] = f; });
        fields = fields.filter(function (f) { return f.active !== false; }).sort(U.by('sort'));
        rev.items.forEach(function (it) { var p = L.productMap[it.productId]; if (p) { it.productName = p.name; it.categoryId = p.categoryId; } });
        draw();
      };
      if (mp) Masters.manageProducts(refresh);
      else { var fld = fields.find(function (f) { return f.id === mo.dataset.mo; }); if (fld) Masters.manageOptions(fld, 'Logo Customisation types', refresh); }
      return;
    }
    var dvb = e.target.closest('[data-dvt]');
    if (dvb && dvb.dataset.dvt !== dv.type) {
      var prevText = Svc.deliveryText(dv);
      dv.type = dvb.dataset.dvt;
      if (dv.type === 'dates' && !dv.startDate) { dv.startDate = U.today(); dv.endDate = U.addDays(U.today(), 7); }
      if (dv.type === 'text' && !dv.text) dv.text = prevText;
      dvRedraw(); return;
    }
    var tg = e.target.closest('[data-tg]');
    if (tg) {
      sync(); var ti = +tg.dataset.tg, tit = rev.items[ti], tk = specKey(tit, ti), trow = U.qs('#qLines tr.q-spec-row[data-spec-of="' + ti + '"]');
      openSpecs[tk] = !openSpecs[tk]; if (trow) trow.hidden = !openSpecs[tk];
      tg.outerHTML = specToggle(tit, ti); return;
    }
    var mb = e.target.closest('[data-mode]');
    if (mb) {
      sync(); var li = rev.items[+mb.closest('tr').dataset.i];
      if (li.mode === mb.dataset.mode) return;
      li.mode = mb.dataset.mode;
      if (li.mode === 'Customized') openSpecs[specKey(li, +mb.closest('tr').dataset.i)] = true;   // show the fields that now need filling
      if (li.mode === 'Standard' && L.productMap[li.productId]) li.specs = U.clone(L.productMap[li.productId].defaults || {});   // drop customisations
      draw(); return;
    }
    var rm = e.target.closest('[data-rm]');
    if (rm) { sync(); if (rev.items.length === 1) return UI.toast('A quotation needs at least one line', 'warn'); rev.items.splice(+rm.dataset.rm, 1); draw(); }
    if (e.target.id === 'qSave' || e.target.id === 'qSend') {
      sync();
      if (!UI.validate(root)) return UI.toast('Please fix the highlighted fields', 'err', 5000);
      if (rev.items.some(function (i) { return !(U.n(i.qty) > 0); })) return UI.toast('Every line needs a quantity above 0', 'err');
      var badLine = rev.items.findIndex(function (i) { return U.n(i.rate) < 0 || U.n(i.discountPct) < 0 || U.n(i.discountPct) > 100 || U.n(i.taxPct) < 0; });
      var badGst = rev.items.findIndex(function (i) { return !gstOk(i); });
      if (badGst >= 0) { var gsel = U.qs('#qLines tr[data-i="' + badGst + '"] [data-f=taxPct]'); if (gsel) { gsel.classList.add('has-err'); gsel.focus(); } return UI.toast('Line ' + (badGst + 1) + ': select a GST % (0%, 5% or 18%) — the old rate is no longer offered.', 'err', 5000); }
      if (badLine >= 0) return UI.toast('Line ' + (badLine + 1) + ': unit price and GST cannot be negative, and discount must be between 0 and 100%.', 'err', 5000);
      var specBad = null;
      rev.items.forEach(function (it, idx) {
        if (it.mode !== 'Customized') return;
        fields.filter(function (f) { return Masters.specRequired(f) && (f.categoryIds || []).indexOf(it.categoryId) >= 0; }).forEach(function (f) {
          var miss = Masters.specMissing(f, (it.specs || {})[f.key]), el = root.querySelector('tr.q-spec-row[data-spec-of="' + idx + '"] [data-spec="' + f.key + '"]');
          if (miss && el) { UI.setErr(el, miss); if (!specBad) specBad = el; var sr0 = el.closest('tr'); if (sr0) { sr0.hidden = false; openSpecs[specKey(it, idx)] = true; } }
        });
      });
      if (specBad) { specBad.scrollIntoView({ block: 'center' }); specBad.focus(); return UI.toast('Logo Customisation, Embroidery Details and Print / Pattern are required on customized lines', 'err', 5000); }
      if (e.target.id === 'qSend') {
        if (!rev.items.length) return UI.toast('A quotation needs at least one line', 'warn');
        var missingLines = [];
        rev.items.forEach(function (it, idx) {
          var rInput = root.querySelector('tr[data-i="' + idx + '"] input[data-f=rate]');
          var v = it.rate;
          var valid = v !== null && v !== undefined && String(v).trim() !== '' && !isNaN(Number(v)) && Number(v) > 0;
          if (!valid) {
            missingLines.push({ index: idx + 1, name: it.productName || ('Line ' + (idx + 1)), input: rInput });
            if (rInput) rInput.classList.add('has-err');
          } else {
            if (rInput) rInput.classList.remove('has-err');
          }
        });
        if (missingLines.length > 0) {
          if (missingLines[0].input) {
            missingLines[0].input.scrollIntoView({ block: 'center' });
            missingLines[0].input.focus();
            missingLines[0].input.select();
          }
          var msg = missingLines.length === 1
            ? 'Please enter a unit price for ' + missingLines[0].name + ' (Line ' + missingLines[0].index + ').'
            : 'Please enter unit prices for: ' + missingLines.map(function (m) { return m.name + ' (Line ' + m.index + ')'; }).join(', ') + '.';
          return UI.toast(msg, 'err', 6000);
        }
      }
      var dvBad = Svc.validateDelivery(dv); if (dvBad) { dvPreview(); U.qs('#qDelivery').scrollIntoView({ block: 'center' }); return UI.toast(dvBad, 'err', 5000); }
      rev.delivery = U.clone(dv); rev.deliveryEstimate = Svc.deliveryText(dv);
      hdr.billingAddrId = hdr.billingAddrId || null; hdr.deliveryAddrId = hdr.billingAddrId;
      e.target.disabled = true;
      try {
        await Svc.saveQuoteDraft(id, { items: rev.items, validityDays: rev.validityDays, delivery: rev.delivery, deliveryEstimate: rev.deliveryEstimate, otherCharges: rev.otherCharges, paymentTerms: rev.paymentTerms, terms: rev.terms, notes: rev.notes }, hdr);
        // a finished quotation is recorded as sent straight away (no separate "mark as sent" step)
        if (e.target.id === 'qSend') { await Svc.sendQuotation(id, {}); UI.toast('Quotation saved', 'ok'); }
        else UI.toast('Draft saved', 'ok');
        U.go('quotation.php', { id: id });
      } catch (ex) { e.target.disabled = false; UI.fail(ex); }
    }
  });
  draw();
});
