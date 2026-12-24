/* ISTA — business services (workflow rules live here, not in pages).
 * Workflow rules live here, not in pages. They run in the browser and talk to MySQL only through DB (api/data.php);
 * every write is permission-checked and every constraint enforced again by the server and the database.
 */
(function () {
  'use strict';
  var Svc = {};

  Svc.LEAD_STATUSES = ['New', 'Contacted', 'Qualified', 'Converted', 'Not Relevant'];
  Svc.COMPANY_TYPES = ['Hospital', 'Hotel', 'Institutional', 'Other'];
  /** The Type list is editable (Settings companyTypes). The array is updated in place so every page that holds it sees the change. */
  Svc.syncTypes = function (list) { if (!Array.isArray(list) || !list.length) return; Svc.COMPANY_TYPES.length = 0; list.forEach(function (t) { Svc.COMPANY_TYPES.push(t); }); };
  Svc.INDUSTRIES = ['Hospitality', 'Hospital & Health care', 'Others'];
  Svc.ENQ_STATUSES = ['New', 'Under Review', 'In Progress', 'Quotation Pending', 'Quotation Sent', 'Converted to Order', 'Closed', 'Cancelled'];
  /* The four call classifications. Enquiries not yet called have no classification; older saved data may still hold 'New' / 'Order Confirmed' — treat those as unclassified (Svc.classOf). */
  Svc.PIPELINE = ['Quotation Status', 'Future', 'Current', 'Not Relevant'];
  Svc.classOf = function (x) { return Svc.PIPELINE.indexOf(x && x.pipeline) >= 0 ? x.pipeline : ''; };
  Svc.QUOTE_SUB = ['Draft', 'Sent', 'Revised', 'Accepted', 'Rejected'];
  /** Order workflow: Confirmed → Batch → Production → Packing → Packing Complete (+ On Hold / Cancelled). */
  Svc.ORDER_STATUSES = ['Confirmed', 'Batch', 'Production', 'Packing', 'Packing Complete', 'On Hold', 'Cancelled'];
  /** Order statuses are stored as 'Packing' / 'Packing Complete'; they are shown to people as Delivery / Delivery Completed. */
  Svc.STATUS_LABELS = { 'Packing': 'Delivery', 'Packing Complete': 'Delivery Completed' };
  Svc.statusLabel = function (s) { return Svc.STATUS_LABELS[s] || s; };
  /** Statuses of orders that were dispatched under the earlier workflow. They are history: kept and shown, never produced by the new flow. */
  Svc.LEGACY_ORDER_STATUSES = ['Partially Dispatched', 'Dispatched', 'Delivered'];
  Svc.PROD_STATUSES = ['Not Started', 'Queued', 'In Progress', 'On Hold', 'Completed'];
  Svc.DELIVERY_STATUSES = ['Pending', 'In Transit', 'Delivered', 'Delivery Issue', 'Returned'];
  Svc.CALL_OUTCOMES = ['Connected – interested', 'Connected – call back later', 'Sent details / catalogue', 'Quotation discussed', 'Negotiation', 'Order confirmed', 'No answer', 'Busy / switched off', 'Wrong number', 'Not interested'];
  Svc.DELAY_REASONS = ['Material / fabric shortage', 'Design approval pending', 'Capacity / machine', 'Labour shortage', 'Rework after QC', 'Customer change request', 'Power / utilities', 'Other'];
  /** Connected vs unsuccessful: the one place that decides it (the call dialog and the team dashboards both use this). */
  Svc.CONNECTED_OUTCOMES = ['Connected – interested', 'Connected – call back later', 'Sent details / catalogue', 'Quotation discussed', 'Negotiation', 'Order confirmed', 'Not interested'];
  Svc.UNSUCCESSFUL_OUTCOMES = ['No answer', 'Busy / switched off', 'Wrong number'];
  Svc.isConnected = function (outcome) { return Svc.CONNECTED_OUTCOMES.indexOf(outcome) >= 0; };
  Svc.INTEREST_LEVELS = ['Hot', 'Warm', 'Cold'];
  Svc.CUSTOMER_RESPONSES = ['Positive', 'Neutral', 'Negative'];
  /** Talk time is typed in by the caller (minutes + seconds) — it is not measured from the phone. */
  Svc.fmtDuration = function (sec) { sec = Math.round(Number(sec) || 0); var m = Math.floor(sec / 60), s = sec % 60; return m + 'm ' + (s < 10 ? '0' : '') + s + 's'; };
  Svc.PHONE_LABELS = ['Mobile', 'Office', 'WhatsApp', 'Landline', 'Other'];
  /* ── Delivery estimate: structured, with the customer-facing sentence derived from it ───────────────
   * rev.delivery = { type: 'duration'|'dates'|'text', basis, min, max, unit: 'days'|'weeks', startDate, endDate, text }
   * rev.deliveryEstimate (the sentence) is always kept in step with it, so the quotation view, print and order snapshot are unchanged. */
  Svc.DELIVERY_BASES = [
    { value: 'design', label: 'From Design Approval', text: 'from design approval' },
    { value: 'order', label: 'From Order Confirmation', text: 'from order confirmation' },
    { value: 'po', label: 'From PO Confirmation', text: 'from PO confirmation' },
    { value: 'orderdate', label: 'From Order Date', text: 'from order date' }
  ];
  Svc.DELIVERY_UNITS = [{ value: 'days', label: 'Days' }, { value: 'weeks', label: 'Weeks' }];
  Svc.defaultDelivery = function () { return { type: 'duration', basis: 'design', min: 21, max: 28, unit: 'days', startDate: '', endDate: '', text: '' }; };
  /** Turn an older free-text estimate ("21–28 days from design approval") into the structure; text we cannot read stays as type 'text'. */
  Svc.parseDelivery = function (text) {
    var t = String(text == null ? '' : text).trim(), d = Svc.defaultDelivery();
    if (!t) return d;
    var m = /^(\d+)\s*(?:[–—-]|to)?\s*(\d+)?\s*(days?|weeks?)\s*(?:from|after)\s+(.+)$/i.exec(t);
    if (m) {
      var rest = m[4].toLowerCase(), basis = /design/.test(rest) ? 'design' : /\bpo\b|purchase/.test(rest) ? 'po' : /order\s*date/.test(rest) ? 'orderdate' : /order|confirm/.test(rest) ? 'order' : '';
      if (basis) return { type: 'duration', basis: basis, min: +m[1], max: m[2] ? +m[2] : +m[1], unit: /^w/i.test(m[3]) ? 'weeks' : 'days', startDate: '', endDate: '', text: '' };
    }
    d.type = 'text'; d.text = t; return d;
  };
  /** The sentence the customer sees, e.g. "21–28 days from design approval" or "21 Oct 2026 – 28 Oct 2026". */
  Svc.deliveryText = function (d) {
    if (!d) return '';
    if (d.type === 'text') return String(d.text || '').trim();
    if (d.type === 'dates') {
      if (!d.startDate || !d.endDate) return '';
      return d.startDate === d.endDate ? U.fmtDate(d.startDate) : U.fmtDate(d.startDate) + ' – ' + U.fmtDate(d.endDate);
    }
    var b = Svc.DELIVERY_BASES.filter(function (x) { return x.value === d.basis; })[0];
    var unit = d.unit === 'weeks' ? 'weeks' : 'days', mn = U.n(d.min), mx = U.n(d.max);
    if (!b || !(mn > 0) || !(mx >= mn)) return '';
    if (mn === 1 && mx === 1) unit = unit.replace(/s$/, '');
    return (mn === mx ? mn : mn + '–' + mx) + ' ' + unit + ' ' + b.text;
  };
  /** Error text or null. */
  Svc.validateDelivery = function (d) {
    if (d.type === 'text') return String(d.text || '').trim() ? null : 'Enter the delivery estimate.';
    if (d.type === 'dates') {
      if (!d.startDate || !d.endDate) return 'Choose both the first and last expected delivery date.';
      return d.startDate <= d.endDate ? null : 'The delivery end date cannot be before the start date.';
    }
    if (!Svc.DELIVERY_BASES.some(function (x) { return x.value === d.basis; })) return 'Choose what the delivery period counts from.';
    var mn = Number(d.min), mx = Number(d.max);
    if (!(mn >= 1) || mn !== Math.floor(mn) || !(mx >= 1) || mx !== Math.floor(mx)) return 'Delivery days must be whole numbers of 1 or more.';
    return mx >= mn ? null : 'The maximum delivery period cannot be shorter than the minimum.';
  };
  /** GST slabs offered everywhere (quotation lines, default GST in Settings). */
  Svc.GST_RATES = [0, 5, 18];
  /** The default GST % for new lines: the Settings value when it is still an offered slab, otherwise 18 (12% and 28% are no longer offered). */
  Svc.defaultGst = function (cfg) { var d = Number(cfg && cfg.tax && cfg.tax.defaultGst); return Svc.GST_RATES.indexOf(d) >= 0 ? d : 18; };
  /** <select> options for a GST % field: "18%" labels, and a rate that is saved on a line but not in the slab list (older data, custom rate)
   *  is kept as an extra option so it is displayed and re-saved exactly — never silently turned into 0. */
  Svc.gstOptions = function () { return Svc.GST_RATES.map(function (r) { return { value: r, label: r + '%' }; }); };
  /** GST slabs offered when an order is confirmed (12% and 28% are no longer offered there). Keep in step with Rules::ORDER_GST in includes/Rules.php. */
  Svc.ORDER_GST_RATES = [0, 5, 18];
  /** The two payment fields of the order dialogs. */
  Svc.orderGstField = function (o) {
    o = o || {};
    return UI.field({ k: 'gstPct', label: 'GST (%)', type: 'select', required: true, col: 'c6', value: o.value == null ? '' : String(o.value), placeholder: o.placeholder || 'Select GST %',
      options: Svc.ORDER_GST_RATES.map(function (r) { return { value: String(r), label: r + '%' }; }), attrs: 'data-reqmsg="Select a GST percentage"', help: o.help || '' });
  };
  Svc.orderAdvanceField = function (o) {
    o = o || {};
    return UI.field({ k: 'advancePaid', label: 'Advance Amount Paid (₹)', type: 'number', step: '0.01', required: true, min: 0, value: o.value == null ? 0 : o.value, col: 'c6', attrs: 'inputmode="decimal"', help: 'Actual advance received from the customer. Enter 0 if none.' });
  };
  /** Balance payment still due (order value − advance), shown beside the advance in the order dialogs. */
  Svc.orderBalanceField = function () {
    return '<div class="form-field c6"><label>Balance payment (₹)</label><input type="text" data-balance readonly tabindex="-1" aria-live="polite"><span class="field-help">Order value minus the advance paid.</span></div>';
  };
  Svc.bindOrderBalance = function (root, total) {
    var adv = root.querySelector('[data-k=advancePaid]'), out = root.querySelector('[data-balance]');
    if (!adv || !out) return;
    var draw = function () { out.value = U.money2(Math.max(0, U.round2(total - U.n(adv.value)))); };
    adv.addEventListener('input', draw); draw();
  };
  /** Checks the GST % and advance of an order against its value. Returns { gstPct, advancePaid } or throws an Error with the message to show. */
  Svc.checkOrderPayment = function (v, total, needGst) {
    var out = {}, g = v.gstPct;
    if (g === '' || g == null) { if (needGst) throw new Error('Select a GST percentage to confirm the order.'); }
    else { g = Number(g); if (Svc.ORDER_GST_RATES.indexOf(g) < 0) throw new Error('Choose a GST percentage from the list (' + Svc.ORDER_GST_RATES.join('%, ') + '%).'); out.gstPct = g; }
    if (v.advancePaid === '' || v.advancePaid == null) throw new Error('Enter the advance amount paid (0 if none).');
    var a = Number(v.advancePaid);
    if (!isFinite(a)) throw new Error('Advance amount must be a number.');
    if (a < 0) throw new Error('Advance amount cannot be negative.');
    if (U.round2(a) > U.round2(total)) throw new Error('Advance amount cannot be more than the order value (' + U.inr(total) + ').');
    out.advancePaid = U.round2(a);
    return out;
  };
  /* Batch flow: Batch created → Production → Packing → Packing Complete.
   * b.stage is the single source of truth; the production / packing statuses are derived from it (Svc.sectionsFor).
   * Records saved under the earlier workflow (design / qc / ready / dispatched) are mapped to these stages by the server when they are read. */
  Svc.STAGES = [
    { key: 'queued', label: 'Batch created', color: '#8A94A6' },
    { key: 'production', label: 'Production', color: '#B7791F' },
    { key: 'packing', label: 'Delivery', color: '#1D4ED8' },
    { key: 'packed', label: 'Delivery Completed', color: '#16803C' }
  ];
  /** The steps shown inside a Production Batch. */
  Svc.PROD_STEPS = ['queued', 'production', 'packing', 'packed'];
  /** Progress of a batch for the mini progress bar: [{key,label,state:'done'|'cur'|'todo'}]. Packing Complete is the last step; once reached everything is done. */
  Svc.batchSteps = function (b) {
    var at = Svc.stageIndex(b.stage), idx = Math.max(1, at);
    return Svc.PROD_STEPS.map(function (k, i) {
      return { key: k, label: Svc.stageLabel(k), state: at >= Svc.PROD_STEPS.length - 1 || i < idx ? 'done' : i === idx ? 'cur' : 'todo' };
    });
  };
  Svc.stageLabel = function (k) { var s = Svc.STAGES.find(function (x) { return x.key === k; }); return s ? s.label : k; };
  Svc.stageIndex = function (k) { return Svc.STAGES.findIndex(function (x) { return x.key === k; }); };

  function me() { return Auth.user() || { id: null, name: 'System' }; }
  function log(entity, id, action, summary, companyId, extra) {
    return DB.log(Object.assign({ entity: entity, entityId: id, action: action, summary: summary, companyId: companyId || null }, extra || {}));
  }
  Svc.log = log;

  /* ── Customer = a company, or (before conversion) a lead ───────────────
   * An enquiry — and every call, follow-up, quotation, order, batch and dispatch created from it — belongs to a company OR a lead.
   * Records carry both ids (companyId is empty while the customer is still a lead). When the lead is converted, convertLead()
   * re-points every one of them at the new company, so nothing is lost. */
  Svc.LEAD_CONTACT_ID = 'lead_contact';     // stands for the lead's own contact person until a company contact exists
  Svc.LEAD_ADDR_ID = 'lead_billing';         // stands for the lead's billing address
  /** Key under which a record's customer is looked up (UI.lookups().companyMap holds companies AND leads). */
  Svc.custKey = function (r) { return r ? (r.companyId || r.leadId || null) : null; };
  /** A lead presented like a company, so the quotation / order / call code can treat both the same. */
  Svc.leadAsCustomer = function (l) {
    var b = l.billing && Svc.hasBilling(l.billing) ? l.billing : null;
    return { id: l.id, isLead: true, code: l.leadNo, name: l.companyName, type: l.companyType || 'Other', status: l.status, email: l.email || '', gstin: l.gstin || '', website: l.website || '', industry: l.industry || '', tags: l.tags || [], ownerId: l.ownerId || null,
      phones: l.phones || [],
      contacts: (l.contacts && l.contacts.length) ? l.contacts : l.contactName ? [{ id: Svc.LEAD_CONTACT_ID, name: l.contactName, designation: l.designation || '', department: '', email: l.email || '', phones: l.phones || [] }] : [],
      addresses: (l.addresses && l.addresses.length) ? l.addresses : b ? [{ id: Svc.LEAD_ADDR_ID, kind: 'billing', label: 'Billing', line1: b.line1 || '', line2: b.line2 || '', city: b.city || '', state: b.state || '', pincode: b.pincode || '', country: b.country || 'India' }]
        : (l.city ? [{ id: Svc.LEAD_ADDR_ID, kind: 'billing', label: 'Billing', line1: '', line2: '', city: l.city, state: l.state || '', pincode: '', country: 'India' }] : []) };
  };
  /** The customer (company, or the lead as a company-like object) of an enquiry / quotation / order … */
  Svc.getCustomer = function (src) {
    if (src.companyId) return DB.get('companies', src.companyId);
    if (src.leadId) return DB.get('leads', src.leadId).then(function (l) { return l ? Svc.leadAsCustomer(l) : null; });
    return Promise.resolve(null);
  };
  /** Customer rule for an enquiry: exactly one of lead / company. Fills customerType. Returns an error text or null. */
  Svc.validateCustomer = function (d) {
    if (!d.customerType) d.customerType = d.companyId ? 'company' : (d.leadId ? 'lead' : '');
    if (d.customerType === 'company') return d.companyId ? null : 'Select the company for this enquiry.';
    if (d.customerType === 'lead') { d.companyId = null; return d.leadId ? null : 'Select the customer for this enquiry.'; }
    return 'Choose who the enquiry is for: a customer or a company.';
  };

  /* ── Duplicate detection ─────────────────────────────────────────── */
  /** probe: {name, phones:[], email}; returns [{type,id,label,reason}] */
  Svc.findDuplicates = function (probe, excl) {
    excl = excl || {};
    var nm = U.normName(probe.name), em = U.normEmail(probe.email);
    var ph = (probe.phones || []).map(U.normPhone).filter(function (p) { return p.length >= 8; });
    return Promise.all([DB.list('leads'), DB.list('companies')]).then(function (r) {
      var out = [];
      function check(type, rec, name, phones, emails, no) {
        var reasons = [];
        if (nm && nm.length > 2 && U.normName(name) === nm) reasons.push('same name');
        var rp = (phones || []).map(U.normPhone);
        if (ph.some(function (p) { return rp.indexOf(p) >= 0; })) reasons.push('same phone');
        if (em && (emails || []).map(U.normEmail).indexOf(em) >= 0) reasons.push('same email');
        if (reasons.length) out.push({ type: type, id: rec.id, label: name, no: no, reason: reasons.join(', ') });
      }
      r[0].forEach(function (l) {
        if (l.id === excl.leadId) return;
        check('lead', l, l.companyName, (l.phones || []).map(function (p) { return p.number || p; }), [l.email], l.leadNo);
      });
      r[1].forEach(function (c) {
        if (c.id === excl.companyId) return;
        var phones = (c.phones || []).map(function (p) { return p.number; });
        var emails = [c.email];
        (c.contacts || []).forEach(function (ct) { (ct.phones || []).forEach(function (p) { phones.push(p.number); }); emails.push(ct.email); });
        check('company', c, c.name, phones, emails, c.code);
      });
      return out;
    });
  };

  /* ── Leads ───────────────────────────────────────────────────────── */
  Svc.hasBilling = function (b) { return !!b && ['line1', 'line2', 'city', 'state', 'pincode'].some(function (k) { return b[k] && String(b[k]).trim(); }); };
  Svc.hasEmoji = function (str) {
    return (window.U && U.hasEmoji) ? U.hasEmoji(str) : /[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1FA00}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/u.test(String(str || ''));
  };
  Svc.cleanEmoji = function (str) {
    return (window.U && U.cleanEmoji) ? U.cleanEmoji(str) : String(str || '').replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1FA00}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, '');
  };
  Svc.validCity = function (str) {
    str = String(str || '').trim();
    return /^[\p{L}\s.\-']{2,}$/u.test(str) && !Svc.hasEmoji(str) && !/\d/.test(str);
  };
  Svc.validState = function (str) {
    str = String(str || '').trim();
    return /^[\p{L}\s.\-']{2,}$/u.test(str) && !Svc.hasEmoji(str) && !/\d/.test(str);
  };
  Svc.validAddress = function (str) {
    str = String(str || '').trim();
    return !Svc.hasEmoji(str) && /[\p{L}\p{N}]/u.test(str) && /^[\p{L}\p{N}\s,.\/\-#&'()]+$/u.test(str);
  };
  Svc.validPersonName = function (str) {
    str = String(str || '').trim();
    if (!str) return false;
    if (Svc.hasEmoji(str)) return false;
    return /^[\p{L}\s.\-']{2,100}$/u.test(str) && /[\p{L}]/u.test(str);
  };
  Svc.hasMeaningfulText = function (str) {
    str = String(str || '').trim();
    if (!str) return true;
    if (Svc.hasEmoji(str)) return false;
    return /[\p{L}\p{N}]/u.test(str);
  };
  /** Validate a PIN / postal code for the given country (India = 6 digits). */
  Svc.validPin = function (pin, country) {
    pin = String(pin || '').trim();
    return /^india$/i.test(String(country || 'India').trim()) ? /^[0-9]{6}$/.test(pin) : /^[A-Za-z0-9][A-Za-z0-9 -]{1,8}[A-Za-z0-9]$/.test(pin);
  };
  /** A customer as the shared Customer / Hotel form sees it. Older customers (single contact name + billing object) are shown as one contact and one billing address. */
  Svc.leadToForm = function (l) {
    var contacts = (l.contacts && l.contacts.length) ? U.clone(l.contacts) : (l.contactName ? [{ id: U.uid('ct'), name: l.contactName, designation: l.designation || '', department: '', email: '', phones: [] }] : []);
    var addresses = (l.addresses && l.addresses.length) ? U.clone(l.addresses) : (Svc.hasBilling(l.billing || {})
      ? [{ id: U.uid('ad'), kind: 'billing', label: 'Billing', line1: l.billing.line1 || '', line2: l.billing.line2 || '', city: l.billing.city || '', state: l.billing.state || '', pincode: l.billing.pincode || '', country: l.billing.country || 'India' }]
      : (l.city ? [{ id: U.uid('ad'), kind: 'billing', label: 'Head office', line1: '', line2: '', city: l.city, state: l.state || '', pincode: '', country: 'India' }] : []));
    return { name: l.companyName, type: l.companyType, industry: l.industry, email: l.email, website: l.website, gstin: l.gstin, sourceId: l.sourceId, sourceDetails: l.sourceDetails, ownerId: l.ownerId, status: l.status,
      tags: l.tags || [], notes: l.notes, phones: l.phones || [], contacts: contacts, addresses: addresses };
  };
  /** Fields saved for a customer from the shared form. contactName / designation / billing / city / state are kept in step with the first contact and the billing address, so every older screen, import and report keeps working. */
  Svc.leadFromForm = function (d) {
    var ct = (d.contacts || [])[0] || {}, b = (d.addresses || []).filter(function (a) { return a.kind === 'billing'; })[0] || {};
    var out = { companyName: d.name, companyType: d.type, industry: d.industry || '', email: d.email || '', website: d.website || '', gstin: d.gstin || '', sourceId: d.sourceId || null, sourceDetails: d.sourceDetails || '', ownerId: d.ownerId || null,
      tags: d.tags || [], notes: d.notes || '', phones: d.phones || [], contacts: d.contacts || [], addresses: d.addresses || [],
      contactName: ct.name || '', designation: ct.designation || '',
      billing: { line1: b.line1 || '', line2: b.line2 || '', city: b.city || '', state: b.state || '', pincode: b.pincode || '', country: b.country || 'India' }, city: b.city || '', state: b.state || '' };
    if (d.status !== undefined) out.status = d.status;
    return out;
  };
  /** Records written against the customer before it had real contact / address ids point at placeholders: re-point them at the saved ones. */
  function remapLeadPlaceholders(lead) {
    var ct = (lead.contacts || [])[0], bill = (lead.addresses || []).filter(function (a) { return a.kind === 'billing'; })[0] || null;
    if (!ct && !bill) return Promise.resolve();
    return Promise.all(['enquiries', 'calls', 'followUps', 'quotations', 'orders'].map(function (c) {
      return DB.list(c, function (x) { return x.leadId === lead.id && !x.companyId && (x.contactId === Svc.LEAD_CONTACT_ID || x.billingAddrId === Svc.LEAD_ADDR_ID || x.deliveryAddrId === Svc.LEAD_ADDR_ID); }).then(function (rows) {
        return Promise.all(rows.map(function (x) {
          var patch = {};
          if (x.contactId === Svc.LEAD_CONTACT_ID && ct) patch.contactId = ct.id;
          if (x.billingAddrId === Svc.LEAD_ADDR_ID && bill) patch.billingAddrId = bill.id;
          if (x.deliveryAddrId === Svc.LEAD_ADDR_ID && bill) patch.deliveryAddrId = bill.id;
          return Object.keys(patch).length ? DB.update(c, x.id, patch) : null;
        }));
      });
    }));
  }
  Svc.saveLead = function (data, id) {
    if (data.companyName && Svc.hasEmoji(data.companyName)) return Promise.reject(new Error('Company name cannot contain emojis.'));
    if (data.email && !U.isEmail(data.email)) return Promise.reject(new Error('Please enter a valid email address.'));
    if (data.city && !Svc.validCity(data.city)) return Promise.reject(new Error('Enter a valid city name (letters only).'));
    if (data.state && !Svc.validState(data.state)) return Promise.reject(new Error('Enter a valid state name (letters only).'));
    if (data.sourceDetails) {
      if (Svc.hasEmoji(data.sourceDetails)) return Promise.reject(new Error('Source details cannot contain emojis.'));
      if (!/[\p{L}\p{N}]/u.test(data.sourceDetails)) return Promise.reject(new Error('Source details must contain meaningful text.'));
    }
    data.phones = (data.phones || []).filter(function (p) { return p.number; });
    if (id) return DB.update('leads', id, data).then(function (r) { return remapLeadPlaceholders(r).then(function () { return log('lead', id, 'update', 'Updated customer ' + r.companyName, r.companyId).then(function () { return r; }); }); });
    return DB.nextNo('lead').then(function (no) {
      return DB.create('leads', Object.assign({ leadNo: no, status: 'New', createdBy: me().id }, data));
    }).then(function (r) { return log('lead', r.id, 'create', 'New customer ' + r.companyName + ' (' + r.leadNo + ')', r.companyId).then(function () { return r; }); });
  };
  /** Conversion rule: only a Qualified lead can become a company (New → Contacted → Qualified → Converted). Returns the reason it cannot, or null. */
  Svc.convertBlock = function (lead) {
    if (lead.status === 'Converted') return 'This customer has already been converted to a hotel.';
    if (lead.status === 'Not Relevant') return 'This customer is marked Not Relevant, so it cannot be converted. If it is a genuine prospect, change its status first.';
    return null;
  };
  /** After a lead becomes a company: every enquiry, call, follow-up, quotation, order, batch and dispatch that belonged to the lead
   *  now belongs to the company (lead id kept as history). Contact / address placeholders are mapped to the company's real ones. */
  function adoptLeadRecords(lead, company) {
    var bill = (company.addresses || []).filter(function (a) { return a.kind === 'billing'; })[0] || (company.addresses || [])[0] || null;
    var ct = lead.contactName ? (company.contacts || []).filter(function (c) { return U.normName(c.name) === U.normName(lead.contactName); })[0] : null;
    var total = 0;
    return Promise.all(['enquiries', 'calls', 'followUps', 'quotations', 'orders', 'batches', 'dispatches'].map(function (c) {
      return DB.list(c, function (x) { return x.leadId === lead.id && !x.companyId; }).then(function (rows) {
        return Promise.all(rows.map(function (x) {
          var patch = { companyId: company.id };
          if (c === 'enquiries') patch.customerType = 'company';
          if (x.contactId === Svc.LEAD_CONTACT_ID) patch.contactId = ct ? ct.id : null;
          if (c === 'quotations') {
            if (x.billingAddrId === Svc.LEAD_ADDR_ID) patch.billingAddrId = bill ? bill.id : null;
            if (x.deliveryAddrId === Svc.LEAD_ADDR_ID) patch.deliveryAddrId = bill ? bill.id : null;
          }
          total++;
          return DB.update(c, x.id, patch);
        }));
      });
    })).then(function () { return total; });
  }
  /** Existing companies that look like this lead (same name / phone / email) — used before a company is created for it. */
  Svc.matchCompanies = function (lead) {
    return Svc.findDuplicates({ name: lead.companyName, phones: (lead.phones || []).map(function (p) { return p.number || p; }), email: lead.email }, { leadId: lead.id })
      .then(function (r) { return r.filter(function (x) { return x.type === 'company'; }); });
  };
  /** Why a lead cannot be deleted, or null: enquiries that exist only against the lead would be orphaned. */
  Svc.leadDeleteBlock = function (leadId) {
    return DB.list('enquiries', function (e) { return e.leadId === leadId && !e.companyId; }).then(function (rows) {
      return rows.length ? 'This customer has ' + rows.length + ' enquir' + (rows.length === 1 ? 'y' : 'ies') + ' (' + rows.slice(0, 3).map(function (e) { return e.enqNo; }).join(', ') + ') and no company yet. Convert it to a company first, or remove those enquiries.' : null;
    });
  };
  /** Everything a customer holds, shaped as a hotel record (contacts and addresses keep their ids so records that point at them stay valid). */
  function leadAsCompanyData(lead) {
    var f = Svc.leadToForm(lead);
    return { name: f.name, type: f.type || 'Other', industry: f.industry || (lead.companyType === 'Hospital' ? 'Hospital & Health care' : lead.companyType === 'Hotel' ? 'Hospitality' : ''), email: f.email || '', website: f.website || '', gstin: f.gstin || '',
      sourceId: f.sourceId || null, sourceDetails: f.sourceDetails || '', ownerId: f.ownerId || null, tags: f.tags || [], notes: f.notes || '', phones: f.phones || [], contacts: f.contacts, addresses: f.addresses };
  }
  /** Merge a customer's details into an existing hotel without losing or duplicating anything on either side. */
  function mergeIntoCompany(c, d) {
    var phones = (c.phones || []).slice(), known = phones.map(function (x) { return U.normPhone(x.number); });
    (d.phones || []).forEach(function (pp) { if (known.indexOf(U.normPhone(pp.number)) < 0) { phones.push(pp); known.push(U.normPhone(pp.number)); } });
    var contacts = (c.contacts || []).slice();
    (d.contacts || []).forEach(function (ct) { if (!contacts.some(function (x) { return U.normName(x.name) === U.normName(ct.name); })) contacts.push(ct); });
    var key = function (a) { return U.normName((a.line1 || '') + ' ' + (a.pincode || '')); };
    var addresses = (c.addresses || []).slice();
    (d.addresses || []).forEach(function (a) { if (!addresses.some(function (x) { return key(x) === key(a); })) addresses.push(a); });
    var tags = (c.tags || []).slice(); (d.tags || []).forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); });
    var patch = { phones: phones, contacts: contacts, addresses: addresses, tags: tags };
    ['industry', 'website', 'gstin', 'email', 'sourceId', 'sourceDetails'].forEach(function (k) { if (!c[k] && d[k]) patch[k] = d[k]; });
    if (d.notes && (c.notes || '').indexOf(d.notes) < 0) patch.notes = (c.notes ? c.notes + ' — ' : '') + d.notes;
    return patch;
  }
  /** Convert customer → hotel (new or an existing one). Never deletes the customer; the hotel records which customer it came from. */
  /** opts.auto: kept for the enquiry flow — an already converted customer simply returns its hotel. */
  Svc.convertLead = function (leadId, existingCompanyId, opts) {
    opts = opts || {};
    return DB.tx(function () {
      return DB.get('leads', leadId).then(function (lead) {
        if (!lead) throw new Error('Customer not found');
        if (lead.status === 'Converted' && lead.companyId) return DB.get('companies', lead.companyId);   // already linked: reuse, never duplicate
        var why = Svc.convertBlock(lead); if (why) throw new Error(why);
        var d = leadAsCompanyData(lead);
        var p = existingCompanyId ? DB.get('companies', existingCompanyId).then(function (c) {
          if (!c) throw new Error('Hotel not found');
          return DB.update('companies', c.id, Object.assign(mergeIntoCompany(c, d), { mergedFromId: lead.id }));
        }) : Promise.resolve().then(function () {
          return DB.nextNo('company');
        }).then(function (code) {
          if (existingCompanyId) return code;   // p already resolved to the updated hotel
          return DB.create('companies', Object.assign({ code: code, status: 'Active', pipeline: '', createdBy: me().id, convertedFromId: lead.id }, d));
        });
        return p.then(function (company) {
          return DB.update('leads', lead.id, { status: 'Converted', companyId: company.id, convertedAt: U.nowISO() }).then(function () {
            return adoptLeadRecords(lead, company);
          }).then(function (n) {
            return log('lead', lead.id, 'convert', 'Customer ' + lead.leadNo + ' converted → hotel ' + company.name + (n ? ' · ' + n + ' record(s) moved to the hotel' : ''), company.id);
          }).then(function () { return company; });
        });
      });
    });
  };

  /* ── Companies ───────────────────────────────────────────────────── */
  Svc.saveCompany = function (data, id) {
    if (id) return DB.update('companies', id, data).then(function (r) { return log('company', id, 'update', 'Updated company ' + r.name, id).then(function () { return r; }); });
    return DB.nextNo('company').then(function (code) {
      return DB.create('companies', Object.assign({ code: data.code || code, status: 'Active', pipeline: '', createdBy: me().id }, data, { code: data.code || code }));
    }).then(function (r) { return log('company', r.id, 'create', 'New company ' + r.name, r.id).then(function () { return r; }); });
  };
  /** Merge dupId into keepId — moves every linked record, unions contacts/phones/addresses. */
  Svc.mergeCompanies = function (keepId, dupId) {
    if (keepId === dupId) return Promise.reject(new Error('Pick two different companies.'));
    return DB.tx(function () {
      return Promise.all([DB.get('companies', keepId), DB.get('companies', dupId)]).then(function (r) {
        var keep = r[0], dup = r[1];
        if (!keep || !dup) throw new Error('Company not found');
        var colls = ['leads', 'enquiries', 'calls', 'followUps', 'quotations', 'orders', 'batches', 'dispatches'];
        return Promise.all(colls.map(function (c) {
          return DB.list(c, function (x) { return x.companyId === dupId; }).then(function (rows) {
            return Promise.all(rows.map(function (x) { return DB.update(c, x.id, { companyId: keepId }); }));
          });
        })).then(function () {
          var kp = (keep.phones || []).map(function (p) { return U.normPhone(p.number); });
          var phones = (keep.phones || []).concat((dup.phones || []).filter(function (p) { return kp.indexOf(U.normPhone(p.number)) < 0; }));
          var kc = (keep.contacts || []).map(function (c) { return U.normName(c.name); });
          var contacts = (keep.contacts || []).concat((dup.contacts || []).filter(function (c) { return kc.indexOf(U.normName(c.name)) < 0; }));
          var addresses = (keep.addresses || []).concat(dup.addresses || []);
          var tags = Array.from(new Set((keep.tags || []).concat(dup.tags || [])));
          return DB.update('companies', keepId, { phones: phones, contacts: contacts, addresses: addresses, tags: tags, notes: [keep.notes, dup.notes ? '[Merged from ' + dup.name + '] ' + dup.notes : ''].filter(Boolean).join('\n') });
        }).then(function () { return DB.remove('companies', dupId); })
          .then(function () { return log('company', keepId, 'merge', 'Merged ' + dup.name + ' (' + dup.code + ') into ' + keep.name, keepId); });
      });
    });
  };

  /* ── Follow-ups ──────────────────────────────────────────────────── */
  Svc.openFollowUps = function (filterFn) {
    return DB.list('followUps', function (f) { return f.status === 'Open' && (!filterFn || filterFn(f)); });
  };
  /** Close existing open follow-ups for the same enquiry (or company when no enquiry) and optionally open a new one. */
  Svc.setFollowUp = function (o) {
    var match = function (f) { return f.status === 'Open' && (o.enquiryId ? f.enquiryId === o.enquiryId : (!f.enquiryId && Svc.custKey(f) === Svc.custKey(o))); };
    return DB.list('followUps', match).then(function (open) {
      return Promise.all(open.map(function (f) { return DB.update('followUps', f.id, { status: 'Done', doneAt: U.nowISO(), doneCallId: o.callId || null }); }));
    }).then(function () {
      if (!o.dueDate) return null;
      return DB.create('followUps', { companyId: o.companyId || null, leadId: o.leadId || null, enquiryId: o.enquiryId || null, contactId: o.contactId || null, ownerId: o.ownerId || me().id, dueDate: o.dueDate, dueTime: o.dueTime || '', note: o.note || '', status: 'Open', createdFromCallId: o.callId || null });
    }).then(function (fu) {
      if (o.enquiryId) return DB.update('enquiries', o.enquiryId, { nextFollowUp: o.dueDate || null }).then(function () { return fu; });
      return fu;
    });
  };
  Svc.completeFollowUp = function (id) { return DB.update('followUps', id, { status: 'Done', doneAt: U.nowISO() }); };

  /* ── Calls ───────────────────────────────────────────────────────── */
  /** Every call is its own record; previous calls are never overwritten. */
  Svc.validateCall = function (d) {
    if (!d.companyId && !d.leadId) return 'Pick the customer (company or customer).';
    if (!d.outcome) return 'Pick the call outcome.';
    if (d.pipeline && Svc.PIPELINE.indexOf(d.pipeline) < 0) return 'Unknown call classification: ' + d.pipeline;
    if (d.pipeline === 'Future' && !d.nextFollowUp) return '"Future" needs a next follow-up date.';
    if (d.phone && !/^[6-9][0-9]{9}$/.test(String(d.phone).trim())) return 'Number called must be a 10-digit mobile number starting with 6-9.';
    return null;
  };
  /** The extra detail rules of the call dialog. opts.legacy = an older call being edited that never had these details (stays editable as it is). */
  Svc.validateCallDetails = function (d, opts) {
    var legacy = !!(opts && opts.legacy), out = {}, dur = d.durationSec;
    if (dur != null && dur !== '' && (!isFinite(dur) || dur < 0 || dur > 86399 || Math.floor(dur) !== Number(dur))) out.duration = 'Enter a valid duration (minutes and seconds).';
    else if (Svc.isConnected(d.outcome) && !legacy && !(Number(dur) > 0)) out.duration = 'Duration is required for a connected call (more than 0 seconds).';
    if (d.interest && Svc.INTEREST_LEVELS.indexOf(d.interest) < 0) out.interest = 'Pick Hot, Warm or Cold.';
    else if (Svc.isConnected(d.outcome) && d.outcome !== 'Not interested' && !legacy && !d.interest) out.interest = 'Interest level is required for a connected call.';
    if (d.customerResponse && Svc.CUSTOMER_RESPONSES.indexOf(d.customerResponse) < 0) out.customerResponse = 'Pick Positive, Neutral or Negative.';
    if (d.nextFollowUpTime && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(d.nextFollowUpTime)) out.nextFollowUpTime = 'Enter a valid time.';
    if (d.nextFollowUpTime && !d.nextFollowUp) out.nextFollowUpTime = 'Set the follow-up date first.';
    return out;
  };
  Svc.logCall = function (d) {
    var bad = Svc.validateCall(d); if (bad) return Promise.reject(new Error(bad));
    return DB.tx(function () {
      return DB.create('calls', Object.assign({ ownerId: d.ownerId || me().id, callAt: d.callAt || U.nowISO() }, d)).then(function (call) {
        var jobs = [];
        if (d.enquiryId) jobs.push(DB.get('enquiries', d.enquiryId).then(function (enq) {
          if (!enq) return;
          var patch = { pipeline: d.pipeline || enq.pipeline, lastCallAt: call.callAt };
          if (d.pipeline === 'Quotation Status' && d.quoteSubStatus) patch.quoteSubStatus = d.quoteSubStatus;
          if (d.pipeline === 'Not Relevant') patch.notRelevantReason = d.notRelevantReason || '';
          if (enq.status === 'New') patch.status = 'In Progress';
          return DB.update('enquiries', enq.id, patch);
        }));
        if (d.companyId) jobs.push(DB.update('companies', d.companyId, { lastContactAt: call.callAt, pipeline: d.pipeline || undefined }).catch(function () {}));
        if (d.leadId) jobs.push(DB.get('leads', d.leadId).then(function (ld) {   // the customer's call status follows the call: classification + last contact; a first call moves New → Contacted, Not Relevant follows
          if (!ld || ld.status === 'Converted') return null;
          var patch = { pipeline: d.pipeline || ld.pipeline || '', lastContactAt: call.callAt };
          if (d.pipeline === 'Not Relevant') patch.status = 'Not Relevant'; else if (ld.status === 'New' || ld.status === 'Not Relevant') patch.status = 'Contacted';
          return DB.update('leads', ld.id, patch);
        }).catch(function () {}));
        return Promise.all(jobs).then(function () {
          return Svc.setFollowUp({ companyId: d.companyId, leadId: d.leadId, enquiryId: d.enquiryId, contactId: d.contactId, ownerId: call.ownerId, dueDate: d.nextFollowUp, dueTime: d.nextFollowUpTime || '', note: d.followUpNote || d.outcome, callId: call.id });
        }).then(function () {
          return log('call', call.id, 'create', 'Call logged · ' + (d.outcome || '') + (d.pipeline ? ' · ' + d.pipeline : ''), Svc.custKey(d), { enquiryId: d.enquiryId });
        }).then(function () { return call; });
      });
    });
  };

  /* ── Enquiries ───────────────────────────────────────────────────── */
  Svc.saveEnquiry = function (data, id, isNew) {
    var bad = Svc.validateCustomer(data); if (bad) return Promise.reject(new Error(bad));
    var p;
    if (!isNew) p = DB.update('enquiries', id, data);
    else p = DB.nextNo('enquiry').then(function (no) {
      return DB.create('enquiries', Object.assign({ id: id, enqNo: no, status: 'New', pipeline: '', createdBy: me().id }, data));
    });
    return p.then(function (enq) {
      return (data.nextFollowUp !== undefined && !data.isDraft ? Svc.syncEnquiryFollowUp(enq) : Promise.resolve()).then(function () {
        return log('enquiry', enq.id, isNew ? 'create' : 'update', (isNew ? 'New enquiry ' : 'Updated enquiry ') + enq.enqNo + (enq.isDraft ? ' (draft)' : ''), Svc.custKey(enq), { enquiryId: enq.id });
      }).then(function () { return enq; });
    });
  };
  Svc.syncEnquiryFollowUp = function (enq) {
    return DB.list('followUps', function (f) { return f.status === 'Open' && f.enquiryId === enq.id; }).then(function (open) {
      var cur = open[0];
      if (!enq.nextFollowUp) return Promise.all(open.map(function (f) { return DB.update('followUps', f.id, { status: 'Cancelled' }); }));
      if (cur && cur.dueDate === enq.nextFollowUp) return null;
      return Svc.setFollowUp({ companyId: enq.companyId, leadId: enq.leadId, enquiryId: enq.id, contactId: enq.contactId, ownerId: enq.ownerId, dueDate: enq.nextFollowUp, note: 'Enquiry follow-up' });
    });
  };
  Svc.itemsSummary = function (items) {
    return (items || []).map(function (i) { return (i.productName || 'Item') + ' × ' + U.fmtNum(i.qty) + ' ' + (i.unit || ''); }).join(' · ');
  };

  /* ── Quotations ──────────────────────────────────────────────────── */
  /** Line & document totals with GST split (CGST+SGST in home state, else IGST). */
  Svc.calcQuote = function (rev, interState) {
    var sub = 0, disc = 0, tax = 0;
    var lines = (rev.items || []).map(function (it) {
      var gross = U.n(it.qty) * U.n(it.rate);
      var d = gross * U.n(it.discountPct) / 100;
      var taxable = gross - d;
      var t = taxable * U.n(it.taxPct) / 100;
      sub += gross; disc += d; tax += t;
      return { gross: U.round2(gross), discount: U.round2(d), taxable: U.round2(taxable), tax: U.round2(t), total: U.round2(taxable + t) };
    });
    var taxable = sub - disc, other = U.n(rev.otherCharges);
    var raw = taxable + tax + other, grand = Math.round(raw);
    return {
      lines: lines, subtotal: U.round2(sub), discount: U.round2(disc), taxable: U.round2(taxable), tax: U.round2(tax),
      cgst: interState ? 0 : U.round2(tax / 2), sgst: interState ? 0 : U.round2(tax / 2), igst: interState ? U.round2(tax) : 0,
      otherCharges: U.round2(other), roundOff: U.round2(grand - raw), total: grand
    };
  };
  Svc.isInterState = function (addr, settings) {
    if (!addr || !addr.state) return false;
    return String(addr.state).trim().toLowerCase() !== String(settings.tax.homeState || '').trim().toLowerCase();
  };
  Svc.latestRev = function (q) { return q.revisions[q.revisions.length - 1]; };
  Svc.revByNo = function (q, n) { return q.revisions.find(function (r) { return r.rev === n; }); };

  Svc.createQuotation = function (enquiryId) {
    return DB.tx(function () {
      return Promise.all([DB.get('enquiries', enquiryId), DB.settings(), DB.list('quotations', function (q) { return q.enquiryId === enquiryId && q.status !== 'Rejected'; })]).then(function (r) {
        var enq = r[0], s = r[1];
        if (!enq) throw new Error('Enquiry not found');
        if (enq.isDraft) throw new Error('Finish the draft enquiry before quoting.');
        if (r[2].length) throw new Error('This enquiry already has an open quotation (' + r[2][0].quoteNo + '). Revise it instead.');
        return Svc.getCustomer(enq).then(function (co) {
          if (!co) throw new Error('The customer of this enquiry no longer exists.');
          var bill = (co.addresses || []).find(function (a) { return a.kind === 'billing'; }) || (co.addresses || [])[0];
          var rev = {
            rev: 1, status: 'Draft', createdAt: U.nowISO(), createdBy: me().id, createdByName: me().name,
            items: enq.items.map(function (it) {
              return { lineId: it.id, productId: it.productId, productName: it.productName, categoryId: it.categoryId, mode: it.mode, qty: it.qty, unit: it.unit,
                specs: U.clone(it.specs || {}), description: it.customerNotes || '', rate: 0, discountPct: 0, taxPct: Svc.defaultGst(s) };
            }),
            otherCharges: 0, validityDays: s.quotation.validityDays, delivery: Svc.parseDelivery(s.quotation.deliveryEstimate), deliveryEstimate: s.quotation.deliveryEstimate,
            paymentTerms: s.quotation.paymentTerms, terms: s.quotation.terms, notes: ''
          };
          return DB.nextNo('quotation').then(function (no) {
            return DB.create('quotations', {
              quoteNo: no, enquiryId: enq.id, companyId: enq.companyId || null, leadId: enq.leadId || null, contactId: enq.contactId, ownerId: enq.ownerId || me().id,
              billingAddrId: bill ? bill.id : null, deliveryAddrId: bill ? bill.id : null, status: 'Draft', currentRev: 1, revisions: [rev]
            });
          }).then(function (q) {
            return DB.update('enquiries', enq.id, { status: 'Quotation Pending', pipeline: 'Quotation Status', quoteSubStatus: 'Draft' })
              .then(function () { return log('quotation', q.id, 'create', 'Quotation ' + q.quoteNo + ' R1 drafted from ' + enq.enqNo, Svc.custKey(q), { enquiryId: enq.id }); })
              .then(function () { return q; });
          });
        });
      });
    });
  };
  /** Only a Draft revision can be edited in place. Sent revisions are immutable. */
  Svc.saveQuoteDraft = function (qid, patchRev, headerPatch) {
    return DB.get('quotations', qid).then(function (q) {
      var cur = Svc.latestRev(q);
      if (cur.status !== 'Draft') throw new Error('R' + cur.rev + ' has been ' + cur.status.toLowerCase() + ' and is locked. Create a revision to change it.');
      Object.assign(cur, patchRev, { rev: cur.rev, status: 'Draft', updatedAt: U.nowISO() });
      return DB.update('quotations', qid, Object.assign({ revisions: q.revisions }, headerPatch || {}));
    }).then(function (q) { return log('quotation', qid, 'update', 'Edited ' + q.quoteNo + ' R' + q.currentRev + ' (draft)', Svc.custKey(q)).then(function () { return q; }); });
  };
  Svc.reviseQuotation = function (qid, reason) {
    return DB.get('quotations', qid).then(function (q) {
      if (q.orderId) throw new Error('This quotation already has an order. Change the order itself instead.');
      var wasAccepted = q.status === 'Accepted';
      var cur = Svc.latestRev(q);
      if (cur.status === 'Draft') throw new Error('R' + cur.rev + ' is still a draft — just edit it.');
      var next = U.clone(cur);
      next.rev = cur.rev + 1; next.status = 'Draft'; next.createdAt = U.nowISO(); next.createdBy = me().id; next.createdByName = me().name;
      next.reason = reason || ''; delete next.sentAt; delete next.sentTo; delete next.respondedAt;
      delete next.acceptedBy; delete next.acceptedOn;
      if (cur.status === 'Sent' || cur.status === 'Accepted') cur.status = 'Superseded';
      var patch = { revisions: q.revisions, currentRev: next.rev, status: 'Revised' };
      if (wasAccepted) {   // the new revision needs the customer's acceptance again; who accepted the old one stays in the revision log
        cur.acceptedBy = q.acceptedBy; cur.acceptedOn = q.acceptedOn;
        Object.assign(patch, { acceptedRev: null, acceptedBy: null, acceptedOn: null, acceptanceMode: null, acceptanceNotes: null, acceptanceRecordedBy: null });
      }
      q.revisions.push(next);
      return DB.update('quotations', qid, patch).then(function (u) {
        return DB.update('enquiries', q.enquiryId, { quoteSubStatus: 'Revised', pipeline: 'Quotation Status' }).then(function () {
          return log('quotation', qid, 'revise', q.quoteNo + ' revised → R' + next.rev + (reason ? ' · ' + reason : ''), Svc.custKey(q), { enquiryId: q.enquiryId });
        }).then(function () { return u; });
      });
    });
  };
  Svc.sendQuotation = function (qid, o) {
    return DB.get('quotations', qid).then(function (q) {
      if (!q) throw new Error('Quotation not found');
      var cur = Svc.latestRev(q);
      if (cur.status !== 'Draft') throw new Error('Only a draft revision can be marked as sent.');
      if (!cur.items.length || cur.items.some(function (i) { return !(U.n(i.rate) > 0); })) throw new Error('Every line needs a unit price before sending.');
      cur.status = 'Sent';
      cur.sentAt = o.sentAt || U.nowISO();
      cur.sentVia = o.via || '';
      cur.sentTo = o.to || '';
      return DB.update('quotations', qid, {
        revisions: q.revisions,
        status: 'Sent',
        sentAt: cur.sentAt,
        sentVia: cur.sentVia,
        sentTo: cur.sentTo
      }).then(function (u) {
        var p = q.enquiryId ? DB.update('enquiries', q.enquiryId, { status: 'Quotation Sent', pipeline: 'Quotation Status', quoteSubStatus: 'Sent' }).catch(function () {}) : Promise.resolve();
        return p.then(function () {
          return log('quotation', qid, 'send', q.quoteNo + ' R' + cur.rev + ' sent' + (cur.sentVia ? ' via ' + cur.sentVia : ''), Svc.custKey(q), { enquiryId: q.enquiryId });
        }).then(function () { return u; });
      });
    });
  };
  /** Acceptance records who, when and exactly which revision. */
  Svc.acceptQuotation = function (qid, o) {
    return DB.get('quotations', qid).then(function (q) {
      var cur = Svc.latestRev(q);
      if (cur.status !== 'Sent') throw new Error('Only the latest sent revision can be accepted.');
      if (!o.acceptedBy) throw new Error('Record who accepted on the customer side.');
      cur.status = 'Accepted'; cur.respondedAt = U.nowISO();
      return DB.update('quotations', qid, {
        revisions: q.revisions, status: 'Accepted', acceptedRev: cur.rev, acceptedBy: o.acceptedBy, acceptedOn: o.acceptedOn || U.today(),
        acceptanceMode: o.mode || '', acceptanceNotes: o.notes || '', acceptanceRecordedBy: me().name
      }).then(function (u) {
        return DB.update('enquiries', q.enquiryId, { pipeline: 'Quotation Status', quoteSubStatus: 'Accepted' }).then(function () {
          return log('quotation', qid, 'accept', q.quoteNo + ' R' + cur.rev + ' accepted by ' + o.acceptedBy, Svc.custKey(q), { enquiryId: q.enquiryId });
        }).then(function () { return u; });
      });
    });
  };
  Svc.rejectQuotation = function (qid, reason) {
    return DB.get('quotations', qid).then(function (q) {
      var cur = Svc.latestRev(q);
      if (['Sent', 'Draft'].indexOf(cur.status) < 0) throw new Error('This revision cannot be rejected.');
      cur.status = 'Rejected'; cur.respondedAt = U.nowISO();
      return DB.update('quotations', qid, { revisions: q.revisions, status: 'Rejected', rejectedReason: reason || '' }).then(function (u) {
        return DB.update('enquiries', q.enquiryId, { quoteSubStatus: 'Rejected' }).then(function () {
          return log('quotation', qid, 'reject', q.quoteNo + ' R' + cur.rev + ' rejected' + (reason ? ' · ' + reason : ''), Svc.custKey(q), { enquiryId: q.enquiryId });
        }).then(function () { return u; });
      });
    });
  };

  /* ── Orders ──────────────────────────────────────────────────────── */
  /** Standard flow: only an Accepted quotation converts; snapshot of the accepted revision; atomic. */
  Svc.convertToOrder = function (qid, o) {
    o = o || {};
    return DB.tx(function () {
      return Promise.all([DB.get('quotations', qid), DB.settings()]).then(function (r) {
        var q = r[0], s = r[1];
        if (!q) throw new Error('Quotation not found');
        if (q.status !== 'Accepted') throw new Error('Only an accepted quotation can be converted to an order.');
        if (q.orderId) throw new Error('Already converted to an order.');
        var rev = Svc.revByNo(q, q.acceptedRev);
        return Svc.getCustomer(q).then(function (co) {
          if (!co) throw new Error('The customer of this quotation no longer exists.');
          var addr = function (id) { return U.clone((co.addresses || []).find(function (a) { return a.id === id; }) || null); };
          var bill = addr(o.billingAddrId || q.billingAddrId), del = addr(o.deliveryAddrId || q.deliveryAddrId);
          var totals = Svc.calcQuote(rev, Svc.isInterState(bill, s));
          var pay = Svc.checkOrderPayment(o, totals.total, true);
          return DB.nextNo('order').then(function (no) {
            return DB.create('orders', {
              orderNo: no, quotationId: q.id, quoteNo: q.quoteNo, quoteRev: rev.rev, enquiryId: q.enquiryId, companyId: q.companyId || null, leadId: q.leadId || null, contactId: q.contactId,
              ownerId: q.ownerId, status: 'Confirmed', confirmedAt: U.nowISO(), confirmedBy: me().name,
              items: rev.items.map(function (it, i) { return Object.assign(U.clone(it), { lineId: it.lineId || U.uid('ln'), amount: totals.lines[i].total }); }),
              totals: totals, billingAddress: bill, deliveryAddress: del, gstin: co.gstin || '',
              poRef: o.poRef || '', poDate: o.poDate || '', paymentTerms: rev.paymentTerms, deliveryEstimate: rev.deliveryEstimate,
              expectedDelivery: o.expectedDelivery || '', gstPct: pay.gstPct, advancePaid: pay.advancePaid, terms: rev.terms, notes: o.notes || '', invoices: [], changeRequests: [], revisions: [], history: [{ at: U.nowISO(), by: me().name, to: 'Confirmed', note: 'Converted from ' + q.quoteNo + ' R' + rev.rev }]
            });
          }).then(function (ord) {
            return DB.update('quotations', q.id, { orderId: ord.id, orderNo: ord.orderNo })
              .then(function () { return DB.update('enquiries', q.enquiryId, { status: 'Converted to Order', orderId: ord.id }); })
              .then(function () { return Svc.setFollowUp({ companyId: q.companyId, leadId: q.leadId, enquiryId: q.enquiryId, dueDate: null }); })
              .then(function () { return log('order', ord.id, 'create', 'Order ' + ord.orderNo + ' confirmed from ' + q.quoteNo + ' R' + rev.rev + ' · ' + U.inr(totals.total), Svc.custKey(q), { enquiryId: q.enquiryId }); })
              .then(function () { return ord; });
          });
        });
      });
    });
  };
  /** Post-confirmation edits are logged as order revisions — never silent. */
  Svc.reviseOrderLines = function (orderId, items, reason) {
    if (!reason) return Promise.reject(new Error('A reason is required for changes after confirmation.'));
    return Promise.all([DB.get('orders', orderId), DB.settings()]).then(function (r) {
      var o = r[0], s = r[1];
      var before = U.clone(o.items);
      var totals = Svc.calcQuote({ items: items, otherCharges: o.totals.otherCharges }, Svc.isInterState(o.billingAddress, s));
      items.forEach(function (it, i) { it.amount = totals.lines[i].total; });
      var revs = (o.revisions || []).concat([{ rev: (o.revisions || []).length + 1, at: U.nowISO(), by: me().name, reason: reason, before: before, after: U.clone(items), totalBefore: o.totals.total, totalAfter: totals.total }]);
      return DB.update('orders', orderId, { items: items, totals: totals, revisions: revs }).then(function (u) {
        return log('order', orderId, 'revise', o.orderNo + ' revised (#' + revs.length + '): ' + reason + ' · ' + U.inr(o.totals.total) + ' → ' + U.inr(totals.total), Svc.custKey(o)).then(function () { return u; });
      });
    });
  };
  Svc.addChangeRequest = function (orderId, cr) {
    return DB.get('orders', orderId).then(function (o) {
      var list = (o.changeRequests || []).concat([Object.assign({ id: U.uid('cr'), at: U.nowISO(), by: me().name, status: 'Open' }, cr)]);
      return DB.update('orders', orderId, { changeRequests: list }).then(function (u) {
        return log('order', orderId, 'change-request', 'Change request on ' + o.orderNo + ': ' + cr.description, Svc.custKey(o)).then(function () { return u; });
      });
    });
  };
  Svc.setChangeRequestStatus = function (orderId, crId, status, note) {
    return DB.get('orders', orderId).then(function (o) {
      (o.changeRequests || []).forEach(function (c) { if (c.id === crId) { c.status = status; c.decidedBy = me().name; c.decidedAt = U.nowISO(); c.decisionNote = note || ''; } });
      return DB.update('orders', orderId, { changeRequests: o.changeRequests }).then(function (u) {
        return log('order', orderId, 'change-request', 'Change request ' + status.toLowerCase() + ' on ' + o.orderNo, Svc.custKey(o)).then(function () { return u; });
      });
    });
  };
  /** Manual status: only On Hold / Cancelled / resume. Everything else is derived. */
  Svc.setOrderManualStatus = function (orderId, status, reason) {
    return DB.get('orders', orderId).then(function (o) {
      if (status === 'resume' && o.manualStatus === 'Cancelled') throw new Error('A cancelled order cannot be resumed.');
      if (status !== 'resume' && ['On Hold', 'Cancelled'].indexOf(status) < 0) throw new Error('Unknown order status: ' + status);
      var patch = { manualStatus: status === 'resume' ? null : status };
      patch.history = (o.history || []).concat([{ at: U.nowISO(), by: me().name, to: status === 'resume' ? 'Resumed' : status, note: reason || '' }]);
      return DB.update('orders', orderId, patch).then(function () { return Svc.syncOrder(orderId); }).then(function (u) {
        return log('order', orderId, 'status', o.orderNo + ' → ' + (status === 'resume' ? 'resumed' : status) + (reason ? ' · ' + reason : ''), Svc.custKey(o)).then(function () { return u; });
      });
    });
  };
  Svc.orderQty = function (o) { return U.sum(o.items || [], 'qty'); };
  /** Order status from its batches. Confirmed → Batch (batches exist) → Production → Packing → Packing Complete (every batch complete and the whole order batched).
   *  An order that was dispatched under the earlier workflow keeps its Dispatched / Delivered status (it is history). */
  Svc.computeOrderStatus = function (o, batches, dispatches) {
    if (o.manualStatus) return o.manualStatus;
    var total = Svc.orderQty(o), active = (dispatches || []).filter(function (d) { return d.status !== 'Returned'; });
    if (active.length) {
      var sent = U.sum(active, 'qty'), delivered = U.sum(active.filter(function (d) { return d.status === 'Delivered'; }), 'qty');
      if (total > 0 && delivered >= total) return 'Delivered';
      if (total > 0 && sent >= total) return 'Dispatched';
      if (sent > 0) return 'Partially Dispatched';
    }
    if (!batches.length) return 'Confirmed';
    var minIdx = Math.min.apply(null, batches.map(function (b) { return Math.max(0, Svc.stageIndex(b.stage)); }));
    var k = Svc.STAGES[minIdx].key;
    if (k === 'packed') return Svc.unbatched(o, batches).some(function (r) { return r.remaining > 0; }) ? 'Packing' : 'Packing Complete';
    return { queued: 'Batch', production: 'Production', packing: 'Packing' }[k] || 'Confirmed';
  };
  Svc.syncOrder = function (orderId) {
    return Promise.all([DB.get('orders', orderId), DB.list('batches', function (b) { return b.orderId === orderId; }), DB.list('dispatches', function (d) { return d.orderId === orderId; })]).then(function (r) {
      var o = r[0]; if (!o) return null;
      var st = Svc.computeOrderStatus(o, r[1], r[2]);
      if (st === o.status) return o;
      var h = (o.history || []).concat([{ at: U.nowISO(), by: me().name, from: o.status, to: st, note: 'auto' }]);
      return DB.update('orders', orderId, { status: st, history: h, deliveredAt: st === 'Delivered' ? U.nowISO() : o.deliveredAt || null });
    });
  };
  /** Remaining (unbatched) quantity per order line. */
  Svc.unbatched = function (order, batches) {
    var used = {};
    batches.forEach(function (b) { (b.lines || []).forEach(function (l) { used[l.lineId] = (used[l.lineId] || 0) + U.n(l.qty); }); });
    return order.items.map(function (it) { return { lineId: it.lineId, productName: it.productName, unit: it.unit, ordered: U.n(it.qty), batched: used[it.lineId] || 0, remaining: Math.max(0, U.n(it.qty) - (used[it.lineId] || 0)) }; });
  };

  /* ── Production batches ──────────────────────────────────────────── */
  Svc.createBatch = function (orderId, o) {
    return DB.tx(function () {
      return Promise.all([DB.get('orders', orderId), DB.list('batches', function (b) { return b.orderId === orderId; }), DB.settings()]).then(function (r) {
        var ord = r[0], s = r[2];
        if (!ord) throw new Error('Order not found');
        if (ord.manualStatus === 'Cancelled') throw new Error('Order is cancelled.');
        var rem = Svc.unbatched(ord, r[1]);
        var lines = (o.lines || []).filter(function (l) { return U.n(l.qty) > 0; });
        if (!lines.length) throw new Error('Enter a quantity for at least one line.');
        lines.forEach(function (l) {
          var x = rem.find(function (y) { return y.lineId === l.lineId; });
          if (!x) throw new Error('Unknown order line');
          if (U.n(l.qty) > x.remaining) throw new Error(x.productName + ': only ' + x.remaining + ' ' + (x.unit || '') + ' left to batch.');
          l.productName = x.productName; l.unit = x.unit;
        });
        return DB.nextNo('batch').then(function (no) {
          var qty = U.sum(lines, 'qty');
          return DB.create('batches', {
            batchNo: no, orderId: ord.id, orderNo: ord.orderNo, companyId: ord.companyId || null, leadId: ord.leadId || null, lines: lines, qty: qty,
            ownerId: o.ownerId || me().id, startDate: o.startDate || U.today(), expectedDate: o.expectedDate || ord.expectedDelivery || '', notes: o.notes || '',
            isSample: !!o.isSample, stage: 'queued',
            production: { status: 'Queued', remarks: '' },
            packing: { status: 'Pending', instructions: '', packageCount: null, packedOn: '', remarks: '' }, packedAt: null,
            completion: { date: '', completedQty: null, rejectedQty: null, remarks: '' },
            history: [{ at: U.nowISO(), by: me().name, field: 'stage', to: 'queued', note: 'Batch created' }]
          });
        }).then(function (b) {
          return Svc.syncOrder(orderId).then(function () { return log('production', b.id, 'create', 'Batch ' + b.batchNo + ' created for ' + ord.orderNo + ' · ' + b.qty + ' pcs', Svc.custKey(ord)); }).then(function () { return b; });
        });
      });
    });
  };
  /** The production / packing statuses that a stage implies — they can never contradict b.stage. Returns only the sections that change.
   *  Old design / QC sections of earlier batches are never touched. */
  Svc.sectionsFor = function (b, to) {
    var i = Svc.stageIndex(to), now = U.nowISO(), out = {};
    var pr = Object.assign({}, b.production), pk = Object.assign({}, b.packing);
    if (i <= 0) { pr.status = 'Queued'; pk.status = 'Pending'; }
    else if (i === 1) { pr.status = 'In Progress'; pr.startedAt = pr.startedAt || now; delete pr.completedAt; pk.status = 'Pending'; }
    else if (i === 2) { pr.status = 'Completed'; pr.completedAt = pr.completedAt || now; pk.status = 'In Progress'; }
    else if (i >= 3) { pr.status = 'Completed'; pr.completedAt = pr.completedAt || now; pk.status = 'Packed'; pk.packedOn = pk.packedOn || U.today(); }
    if (i < 3 && pk.packedOn && b.stage === 'packed') pk.packedOn = '';
    if (JSON.stringify(pr) !== JSON.stringify(b.production || {})) out.production = pr;
    if (JSON.stringify(pk) !== JSON.stringify(b.packing || {})) out.packing = pk;
    return out;
  };
  /** What to do next with a batch. {key, label, hint, perm} — key is one of to-production, to-packing, to-packed, done. */
  Svc.batchNext = function (b) {
    var st = b.stage;
    if (st === 'queued') return { key: 'to-production', label: 'Start Production', hint: 'The batch is created — production can begin.', perm: 'production.edit' };
    if (st === 'production') return { key: 'to-packing', label: 'Start Delivery', hint: 'Production is finished — start delivery.', perm: 'production.edit' };
    if (st === 'packing') return { key: 'to-packed', label: 'Delivery Completed', hint: 'Delivery work is finished — record the completion.', perm: 'production.edit' };
    return { key: 'done', label: null, hint: 'Delivery is completed' + (b.packedAt ? ' (' + U.fmtDT(b.packedAt) + ')' : '') + '. This batch has finished the workflow.', perm: null };
  };
  /** Move a batch to a stage, one step at a time. Moving back needs a reason. Packing Complete stamps packedAt. */
  Svc.moveBatch = function (batchId, to, note) {
    return DB.get('batches', batchId).then(function (b) {
      if (!b) throw new Error('Batch not found');
      if (to === b.stage) return b;
      var fi = Svc.stageIndex(b.stage), ti = Svc.stageIndex(to);
      if (ti < 0) throw new Error('Unknown stage: ' + to);
      if (ti < fi && !note) throw new Error('Give a reason to move a batch back to ' + Svc.stageLabel(to) + '.');
      if (ti > fi + 1) throw new Error('Move one stage at a time — next is ' + Svc.stageLabel(Svc.STAGES[fi + 1].key) + '.');
      var patch = Object.assign({ stage: to, packedAt: to === 'packed' ? U.nowISO() : null, history: (b.history || []).concat([{ at: U.nowISO(), by: me().name, field: 'stage', from: b.stage, to: to, note: note || '' }]) }, Svc.sectionsFor(b, to));
      return DB.update('batches', batchId, patch).then(function (u) {
        return Svc.syncOrder(b.orderId).then(function () { return log('production', batchId, 'stage', b.batchNo + ': ' + Svc.stageLabel(b.stage) + ' → ' + Svc.stageLabel(to) + (note ? ' · ' + note : ''), Svc.custKey(b)); }).then(function () { return u; });
      });
    });
  };
  /** Update one block (production / packing / completion) with history. */
  Svc.updateBatchSection = function (batchId, section, data, note) {
    return DB.get('batches', batchId).then(function (b) {
      var before = b[section] || {};
      if (section === 'completion') {
        var cq = U.n(data.completedQty != null ? data.completedQty : before.completedQty), rq = U.n(data.rejectedQty != null ? data.rejectedQty : before.rejectedQty);
        if (cq < 0 || rq < 0) throw new Error('Quantities cannot be negative.');
        if (cq + rq > U.n(b.qty)) throw new Error('Completed + damaged/rejected cannot exceed the batch quantity (' + b.qty + ').');
        data = Object.assign({}, data, { shortQty: Math.max(0, U.n(b.qty) - cq - rq) });
        if (data.shortQty > 0 && !(data.shortReason || before.shortReason)) throw new Error('Give a reason for the ' + data.shortQty + ' pcs short in this batch.');
      }
      if (section === 'production') {
        if (data.status != null && Svc.PROD_STATUSES.indexOf(data.status) < 0) throw new Error('Choose a valid production status.');
        var sDate = String(data.startedAt || '').slice(0, 10);
        var cDate = String(data.completedAt || '').slice(0, 10);
        if (sDate && cDate && cDate < sDate) throw new Error('Completed date cannot be earlier than started date.');
        if (((data.status != null ? data.status : before.status) === 'Completed') && !(cDate || String(before.completedAt || '').slice(0, 10))) throw new Error('Select the completion date.');
        if (data.delayNote && !Svc.hasMeaningfulText(data.delayNote)) throw new Error(Svc.hasEmoji(data.delayNote) ? 'Delay details cannot contain emojis.' : 'Delay details must contain meaningful text.');
        if (data.remarks && !Svc.hasMeaningfulText(data.remarks)) throw new Error(Svc.hasEmoji(data.remarks) ? 'Remarks cannot contain emojis.' : 'Remarks must contain meaningful text.');
      }
      if (section === 'packing' && b.stage !== 'queued' && b.stage !== 'production' && (data.packageCount !== undefined || data.qcCheck !== undefined || b.stage === 'packed')) {
        var pc = data.packageCount !== undefined ? data.packageCount : before.packageCount, qc = data.qcCheck !== undefined ? data.qcCheck : before.qcCheck;
        if (pc === '' || pc == null || !(Number(pc) >= 1) || Number(pc) !== Math.floor(Number(pc))) throw new Error('Enter the number of packages / cartons (a whole number, 1 or more).');
        if (qc !== 'Yes' && qc !== 'No') throw new Error('Select the QC check.');
      }
      var next = Object.assign({}, before, data);
      var changes = Object.keys(data).filter(function (k) { return JSON.stringify(before[k]) !== JSON.stringify(data[k]) && ['checklist', 'inspections', 'revisions'].indexOf(k) < 0; });
      var hist = (b.history || []).slice();
      changes.forEach(function (k) { hist.push({ at: U.nowISO(), by: me().name, field: section + '.' + k, from: before[k] == null ? '' : String(before[k]), to: data[k] == null ? '' : String(data[k]), note: note || '' }); });
      var patch = { history: hist }; patch[section] = next;
      return DB.update('batches', batchId, patch).then(function (u) {
        return Svc.syncOrder(b.orderId).then(function () {
          return changes.length ? log('production', batchId, section, b.batchNo + ' · ' + section + ': ' + changes.map(function (k) { return k + ' → ' + (data[k] === '' ? '—' : data[k]); }).join(', ').slice(0, 180), Svc.custKey(b)) : null;
        }).then(function () { return u; });
      });
    });
  };

  /* ── Dispatch & delivery ─────────────────────────────────────────── */
  /* Dispatch is no longer part of the order workflow. Existing dispatch records stay available to view; nothing new can be created or changed
   * (the server refuses it as well). */
  Svc.DISPATCH_OFF_MSG = 'Dispatch is no longer part of the order workflow. Existing dispatch records are kept for viewing only.';
  Svc.batchDispatchable = function (b, dispatches) {
    var base = b.completion && U.n(b.completion.completedQty) > 0 ? U.n(b.completion.completedQty) : U.n(b.qty);
    var sent = U.sum(dispatches.filter(function (d) { return d.batchId === b.id && d.status !== 'Returned'; }), 'qty');
    return Math.max(0, base - sent);
  };
  Svc.createDispatch = function () { return Promise.reject(new Error(Svc.DISPATCH_OFF_MSG)); };
  Svc.updateDispatch = function () { return Promise.reject(new Error(Svc.DISPATCH_OFF_MSG)); };
  Svc.saveFeedback = function () { return Promise.reject(new Error(Svc.DISPATCH_OFF_MSG)); };
  Svc.COMPLAINT_STATUSES = ['Open', 'Resolved'];
  Svc.ratingLocked = function (d) { return !!(d.feedback && U.n(d.feedback.rating) > 0); };

  /* ── Call edit / delete (enquiry + company state is re-derived from the remaining calls) ── */
  function canTouchCall(c) { return Auth.can('records.all') || c.ownerId === me().id; }
  function resyncFromCalls(companyId, enquiryId) {   // companyId here is the customer key (company id, or lead id)
    return DB.list('calls', function (c) { return Svc.custKey(c) === companyId; }).then(function (all) {
      var latest = function (rows) { return rows.slice().sort(U.by('callAt', 'desc'))[0]; };
      var jobs = [], lc = latest(all), le = enquiryId ? latest(all.filter(function (c) { return c.enquiryId === enquiryId; })) : null;
      jobs.push(DB.update('companies', companyId, { pipeline: lc ? (lc.pipeline || '') : '', lastContactAt: lc ? lc.callAt : null }).catch(function () {}));
      jobs.push(DB.update('leads', companyId, { pipeline: lc ? (lc.pipeline || '') : '', lastContactAt: lc ? lc.callAt : null }).catch(function () {}));
      if (enquiryId) jobs.push(DB.update('enquiries', enquiryId, { pipeline: le ? (le.pipeline || '') : '', quoteSubStatus: le && le.pipeline === 'Quotation Status' ? (le.quoteSubStatus || '') : '', notRelevantReason: le && le.pipeline === 'Not Relevant' ? (le.notRelevantReason || '') : '', lastCallAt: le ? le.callAt : null }).catch(function () {}));
      return Promise.all(jobs);
    });
  }
  Svc.updateCall = function (id, d) {
    return DB.get('calls', id).then(function (c) {
      if (!c) throw new Error('Call not found');
      if (!canTouchCall(c)) throw new Error('You can only edit your own calls.');
      var next = Object.assign({}, c, d, { companyId: c.companyId, enquiryId: c.enquiryId });
      var bad = Svc.validateCall(next); if (bad) throw new Error(bad);
      return DB.tx(function () {
        return DB.update('calls', id, { callAt: next.callAt, phone: next.phone, contactId: next.contactId, outcome: next.outcome, pipeline: next.pipeline, quoteSubStatus: next.pipeline === 'Quotation Status' ? next.quoteSubStatus : '', notRelevantReason: next.pipeline === 'Not Relevant' ? next.notRelevantReason : '', notes: next.notes, durationSec: next.durationSec == null ? undefined : next.durationSec, interest: next.interest || '', customerResponse: next.customerResponse || '', responseNote: next.responseNote || '', remarks: next.remarks || '', nextFollowUp: next.nextFollowUp || '', nextFollowUpTime: next.nextFollowUp ? (next.nextFollowUpTime || '') : '', followUpNote: next.followUpNote || '', editedAt: U.nowISO(), editedBy: me().name })
          .then(function () { return DB.list('followUps', function (f) { return f.createdFromCallId === id && f.status === 'Open'; }); })
          .then(function (open) {
            if (!open.length) return null;
            if (!next.nextFollowUp) return Promise.all(open.map(function (f) { return DB.update('followUps', f.id, { status: 'Cancelled' }); }));
            return Promise.all(open.map(function (f) { return DB.update('followUps', f.id, { dueDate: next.nextFollowUp, dueTime: next.nextFollowUpTime || '', note: next.followUpNote || next.outcome || f.note }); }));
          })
          .then(function () { return c.enquiryId ? DB.list('followUps', function (f) { return f.enquiryId === c.enquiryId && f.status === 'Open'; }).then(function (o) { return DB.update('enquiries', c.enquiryId, { nextFollowUp: o.length ? o.sort(U.by('dueDate'))[0].dueDate : null }); }) : null; })
          .then(function () { return resyncFromCalls(Svc.custKey(c), c.enquiryId); })
          .then(function () { return log('call', id, 'update', 'Call edited · ' + (next.outcome || '') + (next.pipeline ? ' · ' + next.pipeline : ''), Svc.custKey(c), { enquiryId: c.enquiryId }); });
      });
    });
  };
  Svc.deleteCall = function (id) {
    return DB.get('calls', id).then(function (c) {
      if (!c) throw new Error('Call not found');
      if (!Auth.can('calls.delete') || !canTouchCall(c)) throw new Error('You are not allowed to delete this call.');
      return DB.tx(function () {
        return DB.list('followUps', function (f) { return f.createdFromCallId === id && f.status === 'Open'; })
          .then(function (open) { return Promise.all(open.map(function (f) { return DB.update('followUps', f.id, { status: 'Cancelled' }); })); })
          .then(function () { return DB.remove('calls', id); })
          .then(function () { return c.enquiryId ? DB.list('followUps', function (f) { return f.enquiryId === c.enquiryId && f.status === 'Open'; }).then(function (o) { return DB.update('enquiries', c.enquiryId, { nextFollowUp: o.length ? o.sort(U.by('dueDate'))[0].dueDate : null }); }) : null; })
          .then(function () { return resyncFromCalls(Svc.custKey(c), c.enquiryId); })
          .then(function () { return log('call', id, 'delete', 'Call deleted · ' + (c.outcome || '') + (c.pipeline ? ' · ' + c.pipeline : ''), Svc.custKey(c), { enquiryId: c.enquiryId }); });
      });
    });
  };

  /* ── Delete guards (keep history intact) ─────────────────────────── */
  Svc.canDelete = function (coll, id) {
    var deps = {
      companies: [['leads', 'companyId'], ['enquiries', 'companyId'], ['calls', 'companyId'], ['quotations', 'companyId'], ['orders', 'companyId'], ['batches', 'companyId'], ['dispatches', 'companyId']],
      enquiries: [['quotations', 'enquiryId'], ['orders', 'enquiryId']],
      products: [],
      categories: [['products', 'categoryId']]
    }[coll] || [];
    return Promise.all(deps.map(function (d) { return DB.list(d[0], function (x) { return x[d[1]] === id; }); })).then(function (r) {
      var blocking = r.map(function (rows, i) { return rows.length ? rows.length + ' ' + deps[i][0] : null; }).filter(Boolean);
      return blocking.length ? 'Linked ' + blocking.join(', ') + ' exist. Deactivate instead, or remove those first.' : null;
    });
  };

  window.Svc = Svc;
})();
