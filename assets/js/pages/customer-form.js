/* ISTA — Add / edit a customer: the same shared form as a Hotel (CustomerForm), saved as a customer record.
 * Convert to Hotel / View Hotel / Delete live in the page actions. */
App.page(async function () {
  var id = U.param('id'), l = id ? await DB.get('leads', id) : null;
  if (id && !l) { U.qs('#custForm').innerHTML = UI.empty('🔍', 'Customer not found', 'It may have been deleted.', '<a class="btn-secondary" href="' + U.url('leads.php') + '">Back to customers</a>'); return; }
  if (!id && !Auth.can('leads.create')) return UI.denied();
  var ro = !!id && !Auth.can('leads.edit');
  var L = await UI.lookups();
  var rec = l ? Svc.leadToForm(l) : { type: 'Hospital', status: 'New', ownerId: Auth.role() === 'sales' ? Auth.user().id : '', phones: [], contacts: [], addresses: [], tags: [] };
  var converted = !!l && l.status === 'Converted';
  UI.setTitle(l ? 'Edit ' + l.companyName : 'Add Customer', l ? '<span class="mono">' + U.esc(l.leadNo) + '</span>' : 'Duplicates are checked on name, phone and email.');

  var acts = [];
  if (l) {
    if (converted && l.companyId) acts.push({ label: 'View Hotel', cls: 'btn-secondary', href: U.url('company.php', { id: l.companyId }) });
    else if (l.status !== 'Not Relevant' && Auth.can('leads.edit')) acts.push({ label: 'Convert to Hotel', cls: 'btn-primary', onClick: function () { Leadflow.convertToHotel(l.id, function (co) { U.go('company.php', { id: co.id }); }); } });
    if (Auth.can('leads.delete')) acts.push({ label: 'Delete', cls: 'btn-secondary danger', onClick: del });
  }
  UI.actions(acts);

  async function del() {
    var why = await Svc.leadDeleteBlock(l.id); if (why) return UI.toast(why, 'warn', 9000);
    if (await UI.confirm('Delete customer ' + l.leadNo + ' (' + l.companyName + ')?' + (l.companyId ? '\nThe linked hotel is not affected.' : ''), { danger: true, ok: 'Delete' })) {
      await DB.remove('leads', l.id); await Svc.log('lead', l.id, 'delete', 'Deleted customer ' + l.leadNo + ' ' + l.companyName); UI.toast('Customer deleted', 'ok');
      setTimeout(function () { U.go('leads.php'); }, 400);
    }
  }

  if (l) {   // where this customer stands: status, hotel, enquiries
    var co = l.companyId ? await DB.get('companies', l.companyId) : null, enqs = (await DB.list('enquiries', function (e) { return e.leadId === l.id; })).sort(U.by('createdAt'));
    U.qs('#custRel').innerHTML = '<div class="card" style="margin:0 0 14px;padding:10px 14px;font-size:13px"><dl class="kv" style="margin:0"><dt>Customer</dt><dd><span class="mono">' + U.esc(l.leadNo) + '</span></dd>' +
      '<dt>Status</dt><dd>' + UI.badge(l.status) + (l.convertedAt ? ' <span class="muted">converted ' + U.fmtDate(l.convertedAt) + '</span>' : '') + '</dd>' +
      '<dt>Hotel</dt><dd>' + (co ? '<a href="' + U.url('company.php', { id: co.id }) + '"><strong>' + U.esc(co.name) + '</strong></a> <span class="mono">' + U.esc(co.code) + '</span>' : '<span class="muted">Not converted yet</span>') + '</dd>' +
      (l.leadDate ? '<dt>Customer date</dt><dd>' + U.esc(U.fmtDT(l.leadDate)) + '</dd>' : '') + (l.productInterest ? '<dt>Product interest</dt><dd>' + U.esc(l.productInterest) + '</dd>' : '') + (l.quantityBand ? '<dt>Quantity band</dt><dd>' + U.esc(l.quantityBand) + '</dd>' : '') + (l.quoteValue != null && l.quoteValue !== '' ? '<dt>Quote value</dt><dd>' + U.inr(l.quoteValue) + '</dd>' : '') +
      '<dt>Enquiries</dt><dd>' + (enqs.length ? enqs.map(function (e) { return '<a class="mono" href="' + U.url('enquiry.php', { id: e.id }) + '">' + U.esc(e.enqNo) + '</a>'; }).join(', ') : '<span class="muted">None yet</span>') + '</dd></dl></div>';
  }

  if (l) { U.qs('#custRel').insertAdjacentHTML('beforeend', '<div id="custHist"></div>'); CallHist.mount(U.qs('#custHist'), l.id, { canLog: Auth.can('calls.create') }); }   // every call, its notes and the follow-ups

  var form = U.qs('#custForm');
  CustomerForm.mount(form, {
    rec: rec, label: 'Customer', L: L, isNew: !l, dupOnEdit: true, cancelHref: U.url('leads.php'),
    saveLabel: l ? 'Save changes' : 'Save customer',
    statusOptions: Svc.LEAD_STATUSES.filter(function (s) { return s !== 'Converted' || converted; }),
    statusDisabled: converted,
    statusHelp: converted ? 'Already converted to a hotel' : 'Any status except Not Relevant can be converted to a hotel',
    findDuplicates: function (d, phones) { return Svc.findDuplicates({ name: d.name, phones: phones, email: d.email }, { leadId: l ? l.id : null, companyId: l ? l.companyId : null }); },
    dupLink: function (x) { return x.type === 'company' ? U.url('company.php', { id: x.id }) : U.url('customer-form.php', { id: x.id }); },
    save: async function (d) {
      var saved = await Svc.saveLead(Svc.leadFromForm(d), l ? l.id : null);
      UI.toast(l ? 'Customer updated' : 'Customer ' + saved.leadNo + ' added', 'ok');
      setTimeout(function () { U.go('leads.php'); }, 350);
    }
  });
  if (ro) form.querySelectorAll('input,select,textarea,button').forEach(function (x) { x.disabled = true; });
});
