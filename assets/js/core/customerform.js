/* ISTA — the ONE Customer / Hotel form: details, multiple phones, contact persons (each with phones), billing & delivery addresses.
 *   CustomerForm.mount(form, o)
 *     form          the <form> element to fill
 *     o.rec         record being edited (name, type, industry, email, website, gstin, sourceId, sourceDetails, ownerId, status, tags, notes, phones, contacts, addresses)
 *     o.label       'Customer' | 'Hotel' — only used in wording
 *     o.L           UI.lookups() result
 *     o.statusOptions / o.statusDisabled / o.statusHelp   the status dropdown (differs by record kind, the field itself is shared)
 *     o.isNew, o.cancelHref, o.saveLabel
 *     o.findDuplicates(d, phones)  → Promise of [{ id, label, no, reason, type }] (optional; checked on create, and on edit when o.dupOnEdit)
 *     o.dupLink(x)                 → href of a possible duplicate
 *     o.save(d)                    → Promise; called with the validated record fields */
var CustomerForm = (function () {
  var M = {};

  M.mount = function (form, o) {
    var c = o.rec, L = o.L, label = o.label || 'Customer', lc = label.toLowerCase();
    var contacts = U.clone(c.contacts || []), addresses = U.clone(c.addresses || []);
    function blankAddress(kind) { return { id: U.uid('ad'), kind: kind, label: kind === 'billing' ? 'Head office' : '', line1: '', line2: '', city: '', state: Geo.DEFAULT_STATE, pincode: '', country: Geo.DEFAULT_COUNTRY }; }
    // there is one "Address" box, so an older second line is joined onto it rather than kept out of sight
    addresses.forEach(function (a) { if (a.line2) { a.line1 = [a.line1, a.line2].filter(Boolean).join(', '); a.line2 = ''; } });
    var coPhones, ctPhones = [];

    // The "Customer name" at the top is the first contact person; the rest are listed under Contact persons.
    // Contact persons show only a name and a phone here; any designation / department / email already saved is kept.
    var primary = contacts.shift() || { id: U.uid('ct'), name: '', designation: '', department: '', email: '', phones: [] };
    var origEmail = String(c.email || primary.email || '').toLowerCase();
    var mainPhones = U.clone(c.phones || []), known = mainPhones.map(function (p) { return U.normPhone(p.number); });
    (primary.phones || []).forEach(function (p) { var n = U.normPhone(p.number); if (n && known.indexOf(n) < 0) { mainPhones.push(p); known.push(n); } });

    form.innerHTML = '<div class="form-section"><h3><span class="step">1</span>Customer &amp; hotel</h3><p class="hint">The main details of this ' + lc + '.</p><div class="fgrid" id="mainGrid">' +
      UI.field({ k: 'custName', label: 'Customer name', required: true, value: primary.name, col: 'c6', placeholder: 'Person you deal with' }) +
      '<div class="form-field c6"><label>Contact number <span class="req">*</span></label><div id="coPhones"></div></div>' +
      UI.field({ k: 'name', label: 'Hotel name', required: true, value: c.name, col: 'c6' }) +
      UI.field({ k: 'email', label: 'Email', type: 'email', value: c.email || primary.email, col: 'c6', placeholder: 'name@example.com' }) +
      '</div><div id="contacts" style="margin-top:18px"></div><button type="button" class="btn-add" id="addContact">+ Add contact person</button></div>' +
      '<div class="form-section"><h3><span class="step">2</span>Billing &amp; delivery addresses</h3><p class="hint">Optional. Quotations and orders pick from these; any extra address is for delivery.</p><div id="addresses"></div><button type="button" class="btn-add" id="addAddr">+ Add address</button></div>' +
      '<div class="form-section" id="otherSec"><h3><span class="step">3</span>Other details</h3><p class="hint">Classification, ownership and notes.</p><div class="fgrid">' +
      UI.field({ k: 'type', label: 'Type', type: 'select', options: Svc.COMPANY_TYPES, value: c.type, required: true, placeholder: null, col: 'c4' }) +
      // an older typed Industry value stays selectable, so saving never wipes it
      UI.field({ k: 'industry', label: 'Industry', type: 'select', value: c.industry, col: 'c4',
        options: Svc.INDUSTRIES.concat(c.industry && Svc.INDUSTRIES.indexOf(c.industry) < 0 ? [c.industry] : []) }) +
      UI.field({ k: 'gstin', label: 'GSTIN', value: c.gstin, col: 'c4', attrs: 'data-gstin maxlength="15" style="text-transform:uppercase"', help: 'Optional. 15 characters, e.g. 33AABCL1234M1Z5' }) +
      UI.field({ k: 'sourceId', label: 'Customer source', type: 'select', options: L.sources.filter(function (s) { return s.active !== false || s.id === c.sourceId; }).map(function (s) { return { value: s.id, label: s.name }; }), value: c.sourceId, col: 'c4' }) +
      // a user without "records.all" cannot choose: what they add is theirs (the server sets the same)
      UI.field({ k: 'ownerId', label: 'Assigned To', type: 'select', required: true, options: L.users.filter(function (u) { return u.active !== false || u.id === c.ownerId; }).map(function (u) { return { value: u.id, label: u.name }; }), value: c.ownerId || (o.isNew && !Auth.can('records.all') ? Auth.user().id : ''), col: 'c4', attrs: Auth.can('records.all') ? 'data-reqmsg="Choose who this is assigned to"' : 'disabled', help: Auth.can('records.all') ? '' : 'Only an admin can change who this is assigned to' }) +
      UI.field({ k: 'status', label: 'Status', type: 'select', options: o.statusOptions, value: c.status, col: 'c4', placeholder: null, attrs: o.statusDisabled ? 'disabled' : '', help: o.statusHelp || '' }) +
      UI.field({ k: 'notes', label: 'Notes', type: 'textarea', value: c.notes, col: 'c12', rows: 4 }) +
      '</div></div>' +
      '<div id="dupBox"></div>' +
      '<div class="sticky-actions"><a class="btn-secondary" href="' + o.cancelHref + '">Cancel</a><button type="submit" class="btn-primary" id="saveBtn">' + (o.saveLabel || (o.isNew ? 'Create ' + lc : 'Save changes')) + '</button></div>';

    coPhones = UI.phoneRows(U.qs('#coPhones', form), mainPhones, { single: true });

    // "+ Add / Remove" beside Customer source, for those who may edit that list
    if (Auth.can('settings.edit')) {
      var srcSel = U.qs('[data-k=sourceId]', form), srcLabel = srcSel.closest('.form-field').querySelector('label');
      srcLabel.insertAdjacentHTML('beforeend', ' <a href="#" class="m-add" data-src-manage style="font-size:11px;font-weight:600;text-transform:none;letter-spacing:0;margin-left:6px">+ Add / Remove</a>');
      srcLabel.querySelector('[data-src-manage]').addEventListener('click', function (e) {
        e.preventDefault();
        Masters.manageSources(function (sources, addedId) {
          var keep = addedId || srcSel.value;
          L.sources = sources;
          // a source just removed stays selectable only on the record that already had it saved
          srcSel.innerHTML = UI.opts(sources.filter(function (s) { return s.active !== false || s.id === c.sourceId; }).map(function (s) { return { value: s.id, label: s.name }; }), keep, 'Select…');
        });
      });
    }

    // "+ Add / Remove" beside Type (edits the Business types list in Settings)
    if (Auth.can('settings.edit')) {
      var typeSel = U.qs('[data-k=type]', form), typeLabel = typeSel.closest('.form-field').querySelector('label');
      typeLabel.insertAdjacentHTML('beforeend', ' <a href="#" class="m-add" data-type-manage style="font-size:11px;font-weight:600;text-transform:none;letter-spacing:0;margin-left:6px">+ Add / Remove</a>');
      typeLabel.querySelector('[data-type-manage]').addEventListener('click', function (e) {
        e.preventDefault();
        Masters.manageTypes(function (types, addedName) {
          var keep = addedName || typeSel.value;
          typeSel.innerHTML = UI.opts(types.concat(c.type && types.indexOf(c.type) < 0 ? [c.type] : []), types.indexOf(keep) >= 0 || keep === c.type ? keep : 'Other');
        });
      });
    }

    function blankContact() { return { id: U.uid('ct'), name: '', designation: '', department: '', email: '', phones: [] }; }
    function drawContacts() {
      var box = U.qs('#contacts', form); ctPhones = [];
      box.innerHTML = '';
      if (!contacts.length) contacts.push(blankContact());   // always one row ready to fill; left empty, it is not saved
      contacts.forEach(function (ct, i) {
        var d = document.createElement('div'); d.className = 'repeater-row'; d.dataset.ci = i;
        d.innerHTML = '<div class="fgrid" style="grid-column:1/-1">' +
          UI.field({ k: 'name', label: 'Contact person name', value: ct.name, col: 'c3' }) +
          '<div class="form-field c5"><label>Contact person number</label><div class="ctp"></div></div>' +
          UI.field({ k: 'designation', label: 'Role (optional)', value: ct.designation, col: 'c3', placeholder: 'e.g. Manager, Purchase' }) +
          '<div class="form-field c1"><label>&nbsp;</label><button type="button" class="btn-ghost danger" data-rmc="' + i + '" aria-label="Remove contact person">Remove</button></div></div>';
        box.appendChild(d);
        ctPhones.push(UI.phoneRows(d.querySelector('.ctp'), ct.phones, { single: true }));
      });
    }
    function syncContacts() {
      U.qsa('#contacts .repeater-row', form).forEach(function (row, i) { var v = UI.read(row); Object.assign(contacts[i], { name: v.name, designation: v.designation, phones: ctPhones[i].get() }); });
    }
    function filled(ct) { return !!(String(ct.name || '').trim() || String(ct.designation || '').trim() || (ct.phones || []).length); }
    function drawAddr() {
      var box = U.qs('#addresses', form); box.innerHTML = '';
      if (!addresses.length) addresses.push(blankAddress('billing'));
      if (!addresses.some(function (a) { return a.kind === 'billing'; })) addresses[0].kind = 'billing';
      addresses.forEach(function (a, i) {
        var d = document.createElement('div'); d.className = 'repeater-row'; d.dataset.ai = i;
        d.innerHTML = '<div class="fgrid addr-grid" style="grid-column:1/-1">' +
          (addresses.length > 1 ? '<strong class="c12" style="grid-column:1/-1;font-size:12.5px">' + (a.kind === 'billing' ? 'Billing address' : 'Delivery address') + '</strong>' : '') +
          UI.field({ k: 'line1', label: 'Address', value: a.line1, col: 'ag-l1', placeholder: 'Building number, street, area' }) +
          UI.field({ k: 'country', label: 'Country', value: a.country || 'India', col: 'ag-country' }) +
          UI.field({ k: 'state', label: 'State', value: a.state, col: 'ag-state', help: 'Decides CGST+SGST vs IGST' }) + UI.field({ k: 'city', label: 'City', value: a.city, col: 'ag-city' }) +
          UI.field({ k: 'pincode', label: 'PIN code', value: a.pincode, col: 'ag-pin', attrs: 'inputmode="numeric" maxlength="6"' }) +
          '<div class="ag-rm"><button type="button" class="btn-ghost danger" data-rma="' + i + '">Remove address</button></div></div>';
        box.appendChild(d);
        Geo.attach(d);
      });
    }
    /** An untouched row (only the pre-filled state and country) is not an address. If the first row is left empty, the next one becomes billing. */
    function usedAddresses() {
      var used = addresses.filter(function (a) { return String(a.line1 || '').trim() || String(a.city || '').trim() || String(a.pincode || '').trim() || (a.state && a.state !== Geo.DEFAULT_STATE); });
      if (used.length && !used.some(function (a) { return a.kind === 'billing'; })) used[0].kind = 'billing';
      return used;
    }
    function syncAddr() { U.qsa('#addresses .repeater-row', form).forEach(function (row, i) { Object.assign(addresses[i], UI.read(row)); }); }
    drawContacts(); drawAddr();

    form.addEventListener('click', function (e) {
      if (e.target.id === 'addContact') { syncContacts(); contacts.push(blankContact()); drawContacts(); var rr = U.qsa('#contacts .repeater-row', form); rr[rr.length - 1].querySelector('input').focus(); }
      if (e.target.id === 'addAddr') { syncAddr(); addresses.push(blankAddress('delivery')); drawAddr(); }
      var r;
      if ((r = e.target.closest('[data-rmc]'))) { syncContacts(); contacts.splice(+r.dataset.rmc, 1); drawContacts(); }
      if ((r = e.target.closest('[data-rma]'))) { syncAddr(); addresses.splice(+r.dataset.rma, 1); drawAddr(); }
    });

    var forced = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      syncContacts(); syncAddr();
      var fieldsOk = UI.validate(form);
      var phOk = [coPhones.check(true)].concat(ctPhones.map(function (p, i) { return p.check(filled(contacts[i])); })).every(Boolean);
      // a contact person is optional, but once started it needs a name (and, above, a number)
      contacts.forEach(function (ct, i) {
        if (filled(ct) && !String(ct.name || '').trim()) { fieldsOk = false; UI.setErr(U.qsa('#contacts .repeater-row', form)[i].querySelector('[data-k=name]'), 'Contact name is required'); }
      });
      if (!fieldsOk) return UI.toast('Please fix the highlighted fields', 'err');
      if (!phOk) return UI.toast('Please correct the phone number(s) shown in red', 'err');
      var pinBad = addresses.filter(function (a) { return a.pincode && !Svc.validPin(a.pincode, a.country); })[0];
      if (pinBad) { var pe = U.qsa('#addresses .repeater-row', form)[addresses.indexOf(pinBad)].querySelector('[data-k=pincode]'); UI.setErr(pe, /^india$/i.test(pinBad.country || 'India') ? 'PIN code must be 6 digits (e.g. 641001)' : 'Enter a valid postal code'); pe.focus(); return UI.toast('Please fix the highlighted fields', 'err'); }
      var top = Object.assign(UI.read(U.qs('#mainGrid', form)), UI.read(U.qs('#otherSec', form)));
      if (Svc.hasEmoji(top.custName)) { UI.setErr(form.querySelector('[data-k=custName]'), 'Customer name cannot contain emojis'); return UI.toast('Please fix the highlighted fields', 'err'); }
      if (Svc.hasEmoji(top.name)) { UI.setErr(form.querySelector('[data-k=name]'), 'Hotel name cannot contain emojis'); return UI.toast('Please fix the highlighted fields', 'err'); }
      var email = top.email.toLowerCase();
      // the customer keeps an email of their own until the Email field above is changed
      var main = Object.assign({}, primary, { name: top.custName, email: email === origEmail && primary.email ? primary.email : email, phones: coPhones.get() });
      // website, tags and source details are no longer on the form: whatever a record already has is kept
      var d = { name: top.name, type: top.type, industry: top.industry, email: email, website: c.website || '', gstin: top.gstin.toUpperCase(), sourceId: top.sourceId, sourceDetails: c.sourceDetails || '', ownerId: top.ownerId || null,
        tags: c.tags || [], notes: top.notes, phones: coPhones.get(), contacts: [main].concat(contacts.filter(filled)), addresses: usedAddresses() };
      if (!o.statusDisabled) d.status = top.status;
      if (o.findDuplicates && (o.isNew || o.dupOnEdit) && !forced) {
        var ph = d.phones.map(function (p) { return p.number; }); contacts.forEach(function (ct) { (ct.phones || []).forEach(function (p) { ph.push(p.number); }); });
        var dups = await o.findDuplicates(d, ph);
        var same = o.isNew && o.blockSameName ? dups.filter(function (x) { return x.type === 'company' && String(x.label).trim().toLowerCase() === String(d.name).trim().toLowerCase(); })[0] : null;
        if (same) { UI.setErr(form.querySelector('[data-k=name]'), 'A hotel with this name already exists (' + same.no + ')'); form.querySelector('[data-k=name]').focus(); return UI.toast('"' + same.label + '" already exists as ' + same.no + '. Open it instead of creating a duplicate.', 'err', 6000); }
        if (dups.length) {
          forced = true;
          U.qs('#saveBtn', form).textContent = o.isNew ? 'Create anyway' : 'Save anyway';
          UI.toast('Possible duplicate found (' + dups[0].reason + ') — check the box below, then click “' + (o.isNew ? 'Create anyway' : 'Save anyway') + '” if it is a different ' + lc + '.', 'warn', 7000);
          U.qs('#dupBox', form).innerHTML = '<div class="dup-box"><strong>⚠ This looks like an existing record.</strong> Open it instead, or continue to save this ' + lc + ' anyway.<ul>' + dups.map(function (x) { return '<li><a href="' + o.dupLink(x) + '" target="_blank">' + U.esc(x.label) + '</a> <span class="mono">' + U.esc(x.no || '') + '</span> — ' + x.reason + '</li>'; }).join('') + '</ul></div>';
          U.qs('#dupBox', form).scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
      var btn = U.qs('#saveBtn', form); btn.disabled = true;
      try { await o.save(d); } catch (ex) { btn.disabled = false; UI.fail(ex); }
    });
  };
  return M;
})();
