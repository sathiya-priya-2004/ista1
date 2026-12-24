/* ISTA — Enquiry form: customer, multiple product lines with category-driven specs,
 * Standard vs Customized, per-line and per-enquiry reference images, draft save. */
App.page(async function () {
  var id = U.param('id'), existing = id ? await DB.get('enquiries', id) : null;
  if (id && !existing) { U.qs('#enqForm').innerHTML = UI.empty('🔍', 'Enquiry not found', '', '<a class="btn-secondary" href="' + U.url('enquiries.php') + '">Back</a>'); return; }
  if (!Auth.can(existing ? 'enquiries.edit' : 'enquiries.create')) return UI.denied();
  if (existing && existing.status === 'Converted to Order') { UI.toast('This enquiry is converted to an order and is locked.', 'warn'); return U.go('enquiry.php', { id: id }); }
  var isNew = !existing;
  var enqId = existing ? existing.id : U.uid('enq');
  var L = await UI.lookups();
  var fields = (await DB.list('specFields')).filter(function (f) { return f.active !== false; }).sort(U.by('sort'));
  var hasQuote = existing ? (await DB.list('quotations', function (q) { return q.enquiryId === id; })).length : 0;
  var e = existing || { companyId: U.param('company') || '', contactId: '', leadId: U.param('lead') || null, date: U.today(), ownerId: Auth.user().id, items: [], notes: '', nextFollowUp: U.addDays(U.today(), 2) };
  // A new enquiry can be raised for a hotel or for a customer that is not a hotel yet: the hotel is created when the enquiry
  // is saved, so nobody has to convert it first. Enquiries already saved against a customer keep working and stay editable.
  var custType = existing ? (existing.customerType || (existing.companyId ? 'company' : 'lead')) : 'company';
  if (!existing && e.leadId) {   // ?lead= link: that customer's hotel if it has one, otherwise the customer itself
    var ld = L.leadMap[e.leadId];
    e.companyId = ld ? (ld.companyId || ld.id) : '';
    e.leadId = null;
  }
  if (!existing && e.companyId) {   // opened for one customer: handled by = who it is assigned to
    var pre = L.userMap[(L.companyMap[e.companyId] || {}).ownerId];
    if (pre && pre.active !== false && ['sales', 'admin'].indexOf(pre.role) >= 0) e.ownerId = pre.id;
  }

  var items = U.clone(e.items || []);
  if (!items.length) items.push(newLine());
  UI.setTitle(isNew ? 'New Enquiry' : 'Edit ' + e.enqNo, isNew ? 'Capture products, quantities, custom specs and reference images.' : (e.isDraft ? 'Draft — finish and save to make it live.' : 'Status: ' + e.status));
  var form = U.qs('#enqForm'), galleries = {}, enqGallery;

  function newLine() { return { id: U.uid('ln'), productId: '', productName: '', categoryId: '', mode: 'Standard', qty: '', unit: 'Piece', specs: {}, customerNotes: '', internalNotes: '' }; }
  function productOpts(sel) {
    return '<option value="">Select product…</option>' + L.categories.filter(function (c) { return c.active !== false; }).sort(U.by('sort')).map(function (c) {
      var ps = L.products.filter(function (p) { return p.categoryId === c.id && (p.active !== false || p.id === sel); });
      return ps.length ? '<optgroup label="' + U.esc(c.name) + '">' + ps.map(function (p) { return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + U.esc(p.name) + '</option>'; }).join('') + '</optgroup>' : '';
    }).join('');
  }
  function specGrid(it) {
    var fs = fields.filter(function (f) { return (f.categoryIds || []).indexOf(it.categoryId) >= 0; });
    if (!it.categoryId) return '<p class="muted" style="font-size:12px;margin:8px 0">Pick a product to see its specification fields.</p>';
    if (!fs.length) return '<p class="muted" style="font-size:12px;margin:8px 0">No specification fields set up for this category (Settings → Specification fields).</p>';
    var cust = it.mode === 'Customized';   // the fields are the same for both; only Customized makes the required ones mandatory
    return '<div class="spec-grid">' + fs.map(function (f) {
      var v = it.specs[f.key] == null ? '' : it.specs[f.key];
      var ctl = Masters.specControl(f, v, '', it.id);
      return '<div class="form-field' + (f.type === 'textarea' ? '" style="grid-column:span 2' : '') + '"><label>' + U.esc(f.label) + (Masters.specRequired(f) && cust ? ' <span class="req">*</span>' : '') + (f.key === 'logo' && f.type === 'select' ? Masters.addLink('data-mo="' + f.id + '"', '+ Add') : '') + '</label>' + ctl + '<span class="field-err"></span></div>';
    }).join('') + '</div>';
  }
  function lineHTML(it, i) {
    return '<div class="pline ' + (it.mode === 'Customized' ? 'custom' : '') + '" data-li="' + i + '"><div class="pline-head"><strong><span class="pline-no">#' + (i + 1) + '</span>' + U.esc(it.productName || 'New product line') + '</strong>' +
      '<div style="display:flex;gap:8px;align-items:center"><div class="seg" role="group" aria-label="Standard or customized"><button type="button" data-mode="Standard" class="' + (it.mode === 'Standard' ? 'on' : '') + '">Standard</button><button type="button" data-mode="Customized" class="' + (it.mode === 'Customized' ? 'on' : '') + '">Customized</button></div>' +
      (items.length > 1 ? '<button type="button" class="icon-btn" data-rml title="Remove line" aria-label="Remove line">✕</button>' : '') + '</div></div>' +
      '<div class="fgrid"><div class="form-field c8"><label>Product <span class="req">*</span>' + Masters.addLink('data-mp', '+ Add Product') + '</label><select data-lk="productId" required>' + productOpts(it.productId) + '</select><span class="field-err"></span></div>' +
      '<div class="form-field c4"><label>Quantity <span class="req">*</span></label><input type="number" data-lk="qty" min="1" step="1" value="' + U.esc(it.qty) + '" required><span class="field-err"></span></div></div>' +
      specGrid(it) +
      '<div class="fgrid"><div class="form-field c6"><label>Customer requirements / notes' + (it.mode === 'Customized' ? ' <span class="req">*</span>' : '') + '</label><textarea data-lk="customerNotes" rows="2">' + U.esc(it.customerNotes) + '</textarea><span class="field-err"></span></div>' +
      '<div class="form-field c6"><label>Internal notes</label><textarea data-lk="internalNotes" rows="2" placeholder="Not shown on quotation">' + U.esc(it.internalNotes) + '</textarea></div>' +
      '<div class="form-field c12"><label>Reference images for this product' + (it.mode === 'Customized' ? ' <span class="req">*</span>' : '') + '</label><div class="lgal" data-gal="' + it.id + '"></div><span class="field-err"></span></div></div></div>';
  }
  var cos = L.companies.filter(function (c) { return c.status !== 'Inactive' || c.id === e.companyId; }).sort(U.by('name'));
  /** Leads that can take an enquiry: not converted, not Not Relevant (the lead already on this enquiry is always kept). */
  function leadList() { return L.leads.filter(function (l) { return (l.status !== 'Converted' && l.status !== 'Not Relevant') || l.id === e.leadId; }).sort(U.by('leadNo', 'desc')); }
  function leadLabel(l) { var p = (l.phones || [])[0]; return l.leadNo + ' — ' + l.companyName + (l.contactName ? ' — ' + l.contactName : '') + (p ? ' — ' + p.number : '') + ' — ' + ((L.sourceMap[l.sourceId] || {}).name || 'No source') + ' — ' + l.status; }
  function leadOpts(q, sel) {
    var ql = String(q || '').toLowerCase().trim(), qd = ql.replace(/\D/g, '');
    var rows = leadList().filter(function (l) {
      if (l.id === sel || !ql) return true;
      return leadLabel(l).toLowerCase().indexOf(ql) >= 0 || (qd.length >= 3 && (l.phones || []).some(function (p) { return String(p.number).replace(/\D/g, '').indexOf(qd) >= 0; }));
    });
    return '<option value="">Select customer…</option>' + rows.map(function (l) { return '<option value="' + l.id + '"' + (l.id === sel ? ' selected' : '') + '>' + U.esc(leadLabel(l)) + '</option>'; }).join('');
  }
  /** Hotels, plus (while the enquiry is new or a draft) the customers that are not hotels yet. */
  function companyOpts() {
    var list = cos.slice();
    if ((isNew || e.isDraft) && Auth.can('leads.edit')) list = list.concat(L.leads.filter(function (l) { return !l.companyId && l.status !== 'Converted' && l.status !== 'Not Relevant'; }).map(function (l) { return L.companyMap[l.id]; }));
    return UI.opts(list.sort(U.by('name')).map(function (c) { var b = (c.addresses || [])[0] || {}; return { value: c.id, label: c.name + (b.city ? ' — ' + b.city : '') + ' (' + c.code + ')' }; }), e.companyId, 'Select hotel…');
  }
  /** The selected customer (company, or a lead shown like a company) */
  function curCustomer() { var el = U.qs('#secCust [data-k=' + (custType === 'lead' ? 'leadId' : 'companyId') + ']'); return el && el.value ? L.companyMap[el.value] : null; }
  /** The contact person fills in by itself: on a new enquiry it is the customer's main contact. */
  function contactOpts(co, sel) {
    var list = (co || {}).contacts || [];
    if (!sel && list.length && (isNew || list.length === 1)) sel = list[0].id;
    return UI.opts(list.map(function (c) { var p = (c.phones || [])[0]; return { value: c.id, label: c.name + (c.designation ? ' · ' + c.designation : '') + (p && p.number ? ' — ' + p.number : '') }; }), sel, list.length ? 'Select contact…' : 'No contacts on file');
  }
  /** Read-only card with what we know about the lead (it stays a lead; nothing is copied into a company) */
  function leadCard(co) {
    if (!co || !co.isLead) return '';
    var lead = L.leadMap[co.id] || {}, a = (co.addresses || [])[0], ph = (co.phones || []).map(function (p) { return U.esc(p.number); }).join(', ');
    return '<div class="lead-card" style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;font-size:12.5px;background:var(--surface-2)">' +
      '<strong>' + U.esc(co.name) + '</strong> <span class="tag">' + U.esc(co.code) + ' · ' + U.esc(co.status) + '</span>' +
      '<div class="muted" style="margin-top:4px">' + [co.contacts[0] ? U.esc(co.contacts[0].name) + (co.contacts[0].designation ? ' (' + U.esc(co.contacts[0].designation) + ')' : '') : '', ph, U.esc(co.email || '')].filter(Boolean).join(' · ') + '</div>' +
      '<div class="muted">' + (a ? U.esc(UI.addrText(a)) : 'No billing address on the lead') + '</div>' +
      '<div class="muted">Source: ' + U.esc((L.sourceMap[lead.sourceId] || {}).name || '—') + (lead.sourceDetails ? ' · ' + U.esc(lead.sourceDetails) : '') + ' · Assigned To: ' + U.esc((L.userMap[lead.ownerId] || {}).name || 'Unassigned') + '</div>' +
      '<div class="field-help" style="margin-top:4px">The enquiry stays linked to this lead. Convert the customer to a company later — its enquiries move with it.</div></div>';
  }
  function custFields() {
    var seg = isNew ? '' : '<div class="form-field c12"><label>Customer type</label><div class="seg" role="group" aria-label="Customer type" id="custType">' +
      '<button type="button" data-ct="lead" class="' + (custType === 'lead' ? 'on' : '') + '">Customer</button><button type="button" data-ct="company" class="' + (custType === 'company' ? 'on' : '') + '">Hotel</button></div></div>';
    if (custType === 'lead') {
      var cur = L.leadMap[e.leadId];
      return seg + '<div class="form-field c12" id="leadFf"><label>Customer <span class="req">*</span></label>' +
        '<input type="search" id="leadQ" placeholder="Search customer no., company, contact or phone…" autocomplete="off" style="margin-bottom:6px">' +
        '<span class="field-err" id="leadQErr" style="display:block;margin-bottom:6px"></span>' +
        '<select data-k="leadId" required>' + leadOpts('', e.leadId) + '</select><span class="field-err"></span>' +
        (leadList().length ? '' : '<span class="field-help">There are no open leads. <a href="' + U.url('leads.php') + '" target="_blank">Add a customer</a> and reload, or choose Company.</span>') + '</div>' +
        '<div class="c12" id="leadInfo">' + leadCard(cur ? L.companyMap[cur.id] : null) + '</div>' +
        '<div class="form-field c6"><label>Contact person</label><select data-k="contactId" id="ctSel">' + contactOpts(cur ? L.companyMap[cur.id] : null, e.contactId) + '</select></div>';
    }
    return seg + '<div class="form-field c6"><label>Hotel <span class="req">*</span></label><select data-k="companyId" required>' + companyOpts() + '</select><span class="field-err"></span></div>' +
      '<div class="form-field c6"><label>Contact person</label><select data-k="contactId" id="ctSel">' + contactOpts(L.companyMap[e.companyId], e.contactId) + '</select></div>';
  }

  form.innerHTML = (hasQuote ? '<div class="alert-strip warn"><span class="as-ico">!</span><div class="as-body">A quotation already exists for this enquiry. Changes here do not update the quotation — revise the quotation separately.</div></div>' : '') +
    '<div class="form-section" id="secCust"><h3><span class="step">1</span>Customer</h3><p class="hint">' + (isNew ? 'Which hotel is asking? Every saved customer is listed, and the contact person fills in automatically.' : 'Who is asking?') + '</p><div class="fgrid" id="custBox">' + custFields() + '</div><div class="fgrid">' +
    UI.field({ k: 'date', label: 'Enquiry date', type: 'date', value: e.date, required: true, col: 'c4' }) +
    UI.field({ k: 'ownerId', label: 'Handled by', type: 'select', options: L.users.filter(function (u) { return u.active !== false && ['sales', 'admin'].indexOf(u.role) >= 0; }).map(function (u) { return { value: u.id, label: u.name }; }), value: e.ownerId, col: 'c4', placeholder: 'Unassigned' }) +
    UI.field({ k: 'nextFollowUp', label: 'Next follow-up', type: 'date', value: e.nextFollowUp || '', col: 'c4', help: 'Creates a follow-up reminder' }) +
    '</div></div>' +
    '<div class="form-section"><h3><span class="step">2</span>Products</h3><p class="hint">Add every product the customer wants. Customized lines unlock the specification fields.</p><div id="lines"></div><button type="button" class="btn-add" id="addLine">+ Add another product</button></div>' +
    '<div class="form-section"><h3><span class="step">3</span>Reference images for the whole enquiry</h3><p class="hint">Room photos, existing linen, logo artwork, sketches… (JPG/PNG/WEBP, 10 MB each). Stored securely on the server.</p><div id="enqGal"></div></div>' +
    '<div class="form-section"><h3><span class="step">4</span>Notes</h3><div class="fgrid">' + UI.field({ k: 'notes', label: 'Enquiry notes', type: 'textarea', value: e.notes, col: 'c12', rows: 3 }) + '</div></div>' +
    '<div class="sticky-actions"><a class="btn-secondary" href="' + (isNew ? U.url('enquiries.php') : U.url(e.isDraft ? 'enquiries.php' : 'enquiry.php', { id: id })) + '">Cancel</a>' +
    (isNew || e.isDraft ? '<button type="button" class="btn-secondary" id="draftBtn">Save as draft</button>' : '') +
    '<button type="submit" class="btn-primary" id="saveBtn">' + (isNew || e.isDraft ? 'Save enquiry' : 'Save changes') + '</button></div>';

  /** Add / edit / delete buttons under the contact dropdown (hotels only — a lead's contact is part of the lead itself) */
  var ctMgr = null;
  function attachContacts() {
    ctMgr = custType === 'company' ? ContactMgr.attach({
      select: U.qs('#ctSel'),
      getCompany: function () { var el = U.qs('#secCust [data-k=companyId]'); return el && el.value ? L.companyMap[el.value] : null; },
      onChange: function (co, sel) {
        L.companyMap[co.id] = co; L.companies = L.companies.map(function (c) { return c.id === co.id ? co : c; });
        U.qs('#ctSel').innerHTML = contactOpts(co, sel); ctMgr.sync(); summary();
      }
    }) : null;
    if (ctMgr) ctMgr.sync();
  }
  attachContacts();

  function drawLines() {
    var box = U.qs('#lines');
    box.innerHTML = items.map(lineHTML).join('');
    galleries = {};
    U.qsa('[data-gal]', box).forEach(function (g) { galleries[g.dataset.gal] = Files.gallery(g, { ownerType: 'enquiryItem', ownerId: g.dataset.gal, parentType: 'enquiry', parentId: enqId, accept: 'image', onChange: summary }); });
    summary();
  }
  function syncLine(i) {
    var row = U.qs('.pline[data-li="' + i + '"]'); if (!row) return;
    var it = items[i];
    U.qsa('[data-lk]', row).forEach(function (el) { it[el.dataset.lk] = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value; });
    U.qsa('[data-spec]', row).forEach(function (el) { it.specs[el.dataset.spec] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value); });
  }
  function syncAll() { items.forEach(function (_, i) { syncLine(i); }); }
  async function summary() {
    syncAll();
    var f = UI.read(U.qs('#secCust')), co = curCustomer();
    var imgs = 0; try { imgs = (await Files.listByParent('enquiry', enqId)).length; } catch (x) {}
    var ct = co && (co.contacts || []).find(function (c) { return c.id === f.contactId; });
    U.qs('#enqSummary').innerHTML = '<div class="summary-card"><h4>Enquiry summary</h4><div style="font-weight:700;font-size:15px">' + U.esc(co ? co.name : 'No customer selected') + (co && co.isLead && !isNew ? ' <span style="font-size:11px;opacity:.7">(' + U.esc(co.code) + ' · lead)</span>' : '') + '</div><div style="font-size:12px;opacity:.75;margin-bottom:10px">' + U.esc(ct ? ct.name : '') + '</div>' +
      '<div class="sum-big">' + U.fmtNum(U.sum(items, 'qty')) + '</div><div style="font-size:11px;opacity:.7;margin-bottom:10px">total quantity</div>' +
      items.map(function (it, i) { return '<div class="sum-row"><span>#' + (i + 1) + ' ' + U.esc(it.productName || '—') + (it.mode === 'Customized' ? ' ✦' : '') + '</span><span>' + U.fmtNum(it.qty || 0) + '</span></div>'; }).join('') +
      '<div class="sum-row"><span>Customized lines</span><span>' + items.filter(function (i) { return i.mode === 'Customized'; }).length + '</span></div>' +
      '<div class="sum-row"><span>Reference images</span><span>' + imgs + '</span></div>' +
      '<div class="sum-row"><span>Next follow-up</span><span>' + (f.nextFollowUp ? U.fmtDate(f.nextFollowUp) : '—') + '</span></div></div>' +
      '<p class="muted" style="font-size:11.5px;margin-top:10px">✦ = customized. ' + (isNew ? 'Number is assigned on first save.' : '<span class="mono">' + U.esc(e.enqNo) + '</span>') + '</p>';
  }

  drawLines();
  enqGallery = Files.gallery(U.qs('#enqGal'), { ownerType: 'enquiry', ownerId: enqId, parentType: 'enquiry', parentId: enqId, accept: 'image', onChange: summary });

  form.addEventListener('change', function (ev) {
    var t = ev.target, row = t.closest('.pline');
    if (t.dataset.k === 'companyId') {
      U.qs('#ctSel').innerHTML = contactOpts(L.companyMap[t.value], ''); if (ctMgr) ctMgr.sync();
      var picked = L.companyMap[t.value], hb = U.qs('#secCust [data-k=ownerId]');   // handled by = who the customer is assigned to (still editable)
      if (picked && picked.ownerId && hb && [].some.call(hb.options, function (o) { return o.value === picked.ownerId; })) hb.value = picked.ownerId;
    }
    if (t.dataset.k === 'leadId') {
      var co = t.value ? L.companyMap[t.value] : null, lead = t.value ? L.leadMap[t.value] : null;
      U.qs('#ctSel').innerHTML = contactOpts(co, '');
      U.qs('#leadInfo').innerHTML = leadCard(co);
      var own = U.qs('#secCust [data-k=ownerId]');
      if (lead && lead.ownerId && own) own.value = lead.ownerId;           // handled by = the lead's owner (still editable)
    }
    if (row && t.dataset.lk === 'productId') {
      var i = +row.dataset.li, oldPid = items[i].productId; syncLine(i);
      var p = L.productMap[t.value], it = items[i];
      if (p) {
        var typed = it.specs;
        if (it.mode !== 'Customized') {   // Standard: keep only what was typed over the old product's catalogue values
          var od = (L.productMap[oldPid] || {}).defaults || {}; typed = {};
          Object.keys(it.specs || {}).forEach(function (k) { var v = it.specs[k]; if (v !== '' && v != null && v !== false && v !== od[k]) typed[k] = v; });
        }
        it.productName = p.name; it.categoryId = p.categoryId; it.unit = p.unit || it.unit; it.specs = Object.assign({}, p.defaults || {}, typed);
      }
      else { it.productName = ''; it.categoryId = ''; }
      row.outerHTML = lineHTML(it, i); rebindGallery(it.id);
    }
    summary();
  });
  form.addEventListener('input', function (ev) {
    if (ev.target.id === 'leadQ') {
      var raw = ev.target.value;
      var hasEmoji = /[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u.test(raw);
      var hasInvalid = hasEmoji || /[^\p{L}\p{N}\s&,.\-\/'#@+()_]/u.test(raw);
      var errEl = U.qs('#leadQErr');
      if (hasInvalid) {
        if (errEl) errEl.textContent = 'Emojis and unsupported characters are not allowed';
        var clean = raw.replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
                       .replace(/[^\p{L}\p{N}\s&,.\-\/'#@+()_]/gu, '');
        ev.target.value = clean;
      } else {
        if (errEl) errEl.textContent = '';
      }
      var sel = U.qs('#secCust [data-k=leadId]');
      if (sel) sel.innerHTML = leadOpts(ev.target.value, sel.value);
    }
  });
  form.addEventListener('input', U.debounce(summary, 250));
  function rebindGallery(lineId) {
    var g = U.qs('[data-gal="' + lineId + '"]');
    if (g) galleries[lineId] = Files.gallery(g, { ownerType: 'enquiryItem', ownerId: lineId, parentType: 'enquiry', parentId: enqId, accept: 'image', onChange: summary });
  }
  form.addEventListener('click', async function (ev) {
    var t = ev.target, row = t.closest('.pline');
    var mp = t.closest('[data-mp]'), mo = t.closest('[data-mo]');
    if (mp || mo) {
      ev.preventDefault(); syncAll();
      var refresh = async function () {   // pick up the changed master data, keep what was typed
        L = await UI.lookups(); fields = (await DB.list('specFields')).filter(function (f) { return f.active !== false; }).sort(U.by('sort'));
        items.forEach(function (it) { var p = L.productMap[it.productId]; if (it.productId && !p) { it.productId = ''; it.productName = ''; it.categoryId = ''; } else if (p) { it.productName = p.name; it.categoryId = p.categoryId; } });
        drawLines(); summary();
      };
      if (mp) Masters.manageProducts(refresh);
      else { var fld = fields.find(function (f) { return f.id === mo.dataset.mo; }); if (fld) Masters.manageOptions(fld, 'Logo Customisation types', refresh); }
      return;
    }
    if (t.id === 'addLine') { syncAll(); items.push(newLine()); drawLines(); var last = U.qsa('.pline'); last[last.length - 1].querySelector('select').focus(); }
    if (row && t.dataset.mode) {
      var i = +row.dataset.li; syncLine(i); var it = items[i];
      it.mode = t.dataset.mode;
      row.outerHTML = lineHTML(it, i); rebindGallery(it.id); summary();
    }
    if (row && t.closest('[data-rml]')) {
      var j = +row.dataset.li; syncAll();
      var n = (await Files.list('enquiryItem', items[j].id)).length;
      if (!await UI.confirm('Remove line #' + (j + 1) + (items[j].productName ? ' (' + items[j].productName + ')' : '') + '?' + (n ? '\nIts ' + n + ' reference image(s) will be deleted.' : ''), { danger: true, ok: 'Remove' })) return;
      var fl = await Files.list('enquiryItem', items[j].id); for (var k = 0; k < fl.length; k++) await Files.remove(fl[k].id);
      items.splice(j, 1); drawLines();
    }
    var ctb = t.closest('[data-ct]');
    if (ctb && ctb.dataset.ct !== custType) {
      custType = ctb.dataset.ct;
      if (custType === 'lead') e.companyId = ''; else e.leadId = e.leadId && L.leadMap[e.leadId] && L.leadMap[e.leadId].status !== 'Converted' ? e.leadId : null;   // company enquiries may keep the lead they came from as history
      e.contactId = '';
      U.qs('#custBox').innerHTML = custFields(); attachContacts(); summary();
    }
    if (t.id === 'draftBtn') save(true);
  });
  form.addEventListener('submit', function (ev) { ev.preventDefault(); save(false); });

  async function save(draft) {
    syncAll();
    var top = UI.read(U.qs('#secCust'));
    var ok = true;
    if (draft) {
      if (custType === 'lead' ? !top.leadId : !top.companyId) { UI.setErr(U.qs('[data-k=' + (custType === 'lead' ? 'leadId' : 'companyId') + ']'), 'Pick a ' + custType + ' even for drafts'); return UI.toast('Pick the ' + custType + ' first', 'err'); }
    } else {
      ok = UI.validate(form);
      items.forEach(function (it, i) {
        var row = U.qs('.pline[data-li="' + i + '"]');
        if (!it.productId) { ok = false; UI.setErr(row.querySelector('[data-lk=productId]'), 'Required'); }
        if (!(U.n(it.qty) > 0)) { ok = false; UI.setErr(row.querySelector('[data-lk=qty]'), 'Enter quantity'); }
        else if (U.n(it.qty) !== Math.floor(U.n(it.qty))) { ok = false; UI.setErr(row.querySelector('[data-lk=qty]'), 'Whole numbers only'); }
        if (it.mode === 'Customized') fields.filter(function (f) { return Masters.specRequired(f) && (f.categoryIds || []).indexOf(it.categoryId) >= 0; }).forEach(function (f) {
          var miss = Masters.specMissing(f, it.specs[f.key]);
          if (miss) { ok = false; var el = row.querySelector('[data-spec="' + f.key + '"]'); if (el) UI.setErr(el, miss); }
        });
      });
      // Customized products: customer notes and at least one reference image are mandatory (a line that was already saved as Customized earlier is left alone)
      for (var ci = 0; ci < items.length; ci++) {
        var cit = items[ci]; if (cit.mode !== 'Customized') continue;
        if (!isNew && (existing.items || []).some(function (x) { return x.id === cit.id && x.mode === 'Customized'; })) continue;
        var crow = U.qs('.pline[data-li="' + ci + '"]');
        if (!String(cit.customerNotes || '').trim()) { ok = false; UI.setErr(crow.querySelector('[data-lk=customerNotes]'), 'Customer notes are required.'); }
        if (!(await Files.list('enquiryItem', cit.id)).length) { ok = false; UI.setErr(crow.querySelector('[data-gal]'), 'Please upload at least one reference image.'); }
      }
      if (!ok) return UI.toast('Please complete the highlighted fields', 'err');
    }
    var effType = custType;
    // A customer that is not a hotel yet becomes one now (its hotel is matched or created), then the enquiry is saved against it.
    var fromLead = custType === 'company' ? (((L.companyMap[top.companyId] || {}).isLead && top.companyId) || null) : (!draft && top.leadId) || null;
    if (fromLead) {
      var chosen = ((L.companyMap[fromLead] || {}).contacts || []).find(function (c) { return c.id === top.contactId; }), linkedCo;
      try { linkedCo = await Leadflow.ensureCompany(fromLead); } catch (ex) { return UI.fail(ex); }
      if (!linkedCo) return;
      var same = (linkedCo.contacts || []).find(function (c) { return c.id === top.contactId; }) || (chosen && (linkedCo.contacts || []).find(function (c) { return U.normName(c.name) === U.normName(chosen.name); }));
      effType = 'company'; top.companyId = linkedCo.id; top.contactId = same ? same.id : ''; e.leadId = fromLead;
      // keep the screen in step, so a second attempt (if saving fails) uses the hotel
      L.companyMap[linkedCo.id] = linkedCo; cos = cos.filter(function (c) { return c.id !== linkedCo.id; }).concat(linkedCo);
      L.leads = L.leads.filter(function (l) { return l.id !== fromLead; });
      if (custType === 'company') { e.companyId = linkedCo.id; U.qs('#secCust [data-k=companyId]').innerHTML = companyOpts(); U.qs('#ctSel').innerHTML = contactOpts(linkedCo, top.contactId); if (ctMgr) ctMgr.sync(); }
    }
    var data = { customerType: effType, companyId: effType === 'company' ? top.companyId : null, leadId: effType === 'lead' ? top.leadId : (e.leadId || null), contactId: top.contactId || null, date: top.date || U.today(), ownerId: top.ownerId || null, nextFollowUp: top.nextFollowUp || null, notes: (U.qs('#coreForm [data-k=notes], [data-k=notes]') ? U.qs('[data-k=notes]').value.trim() : '') || '',
      items: items.filter(function (it) { return !draft || it.productId || it.qty; }).map(function (it) { return Object.assign({}, it, { qty: U.n(it.qty) }); }), isDraft: draft };
    U.qsa('#saveBtn,#draftBtn').forEach(function (b) { b.disabled = true; });
    try {
      var saved = await Svc.saveEnquiry(data, enqId, isNew);
      UI.toast((draft ? 'Draft saved · ' : 'Enquiry saved · ') + saved.enqNo, 'ok');
      setTimeout(function () { U.go(draft ? 'enquiries.php' : 'enquiry.php', draft ? {} : { id: saved.id }); }, 350);
    } catch (ex) { U.qsa('#saveBtn,#draftBtn').forEach(function (b) { b.disabled = false; }); UI.fail(ex); }
  }
  window.addEventListener('beforeunload', function () {});
});
