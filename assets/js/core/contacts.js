/* ISTA — Add / edit / delete a hotel's contact persons right next to a "Contact person" dropdown.
 *   ContactMgr.attach({ select, getCompanyId, onChange })
 *     select        the existing <select> of contacts (its design is left untouched)
 *     getCompany    () → the hotel record currently picked (null or a lead = nothing to manage)
 *     onChange      (company, selectedContactId) → caller redraws its dropdown from company.contacts
 * Contacts live inside the hotel record, so every change re-reads that hotel, touches only the chosen contact and saves the list back. */
var ContactMgr = (function () {
  var M = {};

  function canEdit() { return Auth.can('companies.edit'); }
  function label(c) { return c.name + (c.designation ? ' · ' + c.designation : ''); }

  function form(ct) {
    return '<div class="fgrid" id="ctf">' +
      UI.field({ k: 'name', label: 'Name', value: ct.name, required: true, col: 'c6', attrs: 'data-reqmsg="Contact name is required"' }) + UI.field({ k: 'designation', label: 'Designation', value: ct.designation, col: 'c6' }) +
      UI.field({ k: 'department', label: 'Department', value: ct.department, col: 'c6' }) + UI.field({ k: 'email', label: 'Email', type: 'email', value: ct.email, col: 'c6' }) +
      '<div class="form-field c12"><label>Phones <span class="req">*</span></label><div id="ctfPh"></div></div></div>';
  }

  /** Open the add / edit dialog. Resolves with the saved contact (or null when cancelled). */
  function edit(co, ct) {
    var isNew = !ct, cur = ct || { id: U.uid('ct'), name: '', designation: '', department: '', email: '', phones: [] }, ph;
    return new Promise(function (res) {
      var saved = null;
      UI.modal({
        title: isNew ? 'Add contact person' : 'Edit contact person', size: 'lg', sub: 'Hotel: ' + U.esc(co.name), body: form(cur),
        onOpen: function (m) { ph = UI.phoneRows(m.el.querySelector('#ctfPh'), cur.phones); },
        onClose: function () { res(saved); },
        actions: [{ label: 'Cancel' }, { label: isNew ? 'Add contact' : 'Save changes', cls: 'btn-primary', onClick: async function (m) {
          var f = m.el.querySelector('#ctf');
          var fOk = UI.validate(f), pOk = ph.check(true);
          if (!fOk || !pOk) return false;
          var v = UI.read(f);
          if (Svc.hasEmoji(v.name)) { UI.setErr(f.querySelector('[data-k=name]'), 'Name cannot contain emojis'); return false; }
          var fresh = await DB.get('companies', co.id);   // latest list, so nobody else's change is overwritten
          if (!fresh) throw new Error('Hotel not found');
          var contacts = (fresh.contacts || []).slice(), next = Object.assign({}, cur, { name: v.name, designation: v.designation, department: v.department, email: v.email, phones: ph.get() }), i = contacts.findIndex(function (c) { return c.id === cur.id; });
          if (i >= 0) contacts[i] = next; else contacts.push(next);
          saved = { company: await Svc.saveCompany({ contacts: contacts }, co.id), contact: next };
          UI.toast(isNew ? 'Contact added' : 'Contact updated', 'ok');
        } }]
      });
    });
  }

  async function remove(co, ct) {
    if (!await UI.confirm('Delete contact person "' + ct.name + '" from ' + co.name + '?\nExisting enquiries, calls and quotations keep their history.', { danger: true, ok: 'Delete' })) return null;
    var fresh = await DB.get('companies', co.id);
    if (!fresh) throw new Error('Hotel not found');
    var r = await Svc.saveCompany({ contacts: (fresh.contacts || []).filter(function (c) { return c.id !== ct.id; }) }, co.id);
    UI.toast('Contact deleted', 'ok');
    return r;
  }

  M.label = label;
  M.attach = function (o) {
    var sel = o.select, ff = sel.closest('.form-field'); if (!ff || !canEdit()) return;
    var bar = document.createElement('div'); bar.className = 'ct-actions'; bar.style.cssText = 'display:flex;gap:6px;margin-top:6px';
    bar.innerHTML = '<button type="button" class="btn-ghost" data-ctact="add">+ Add</button><button type="button" class="btn-ghost" data-ctact="edit">✎ Edit</button><button type="button" class="btn-ghost danger" data-ctact="del">🗑 Delete</button>';
    ff.appendChild(bar);
    function company() { return o.getCompany(); }
    function sync() {   // Add needs a hotel; Edit / Delete need a hotel and a picked contact
      var co = company(), has = !!co && !co.isLead;
      bar.querySelector('[data-ctact=add]').disabled = !has;
      bar.querySelector('[data-ctact=edit]').disabled = !has || !sel.value;
      bar.querySelector('[data-ctact=del]').disabled = !has || !sel.value;
    }
    bar.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-ctact]'); if (!b || b.disabled) return;
      var co = company(); if (!co || co.isLead) return;
      var ct = (co.contacts || []).find(function (c) { return c.id === sel.value; });
      try {
        if (b.dataset.ctact === 'add') { var a = await edit(co, null); if (a) o.onChange(a.company, a.contact.id); }
        else if (ct && b.dataset.ctact === 'edit') { var u = await edit(co, ct); if (u) o.onChange(u.company, u.contact.id); }
        else if (ct && b.dataset.ctact === 'del') { var r = await remove(co, ct); if (r) o.onChange(r, ''); }
      } catch (ex) { UI.fail(ex); }
      sync();
    });
    sel.addEventListener('change', sync);
    return { sync: sync };
  };
  return M;
})();
