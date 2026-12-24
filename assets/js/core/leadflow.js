/* ISTA — Customer → Hotel → Enquiry flow shared by the Customers page, the customer form and the enquiry form.
 *   Leadflow.convertToHotel(id, cb)   confirm → duplicate check → convert; cb(hotel) runs after a successful conversion.
 *   Leadflow.ensureCompany(leadId)    returns the company for a lead: the one it is already linked to, an existing match the
 *                                     user confirms, or a new one.
 *                                     Resolves null if the user cancels. The lead is kept and marked Converted.
 *   Leadflow.createEnquiry(leadId)    ensureCompany() then opens the enquiry form for that company. */
(function () {
  'use strict';
  var F = {}, esc = U.esc;

  /** Ask which existing company to link to (or none → create a new one). Resolves a company id, '' for "create new", or null for cancel. */
  function chooseMatch(lead, matches) {
    return new Promise(function (res) {
      var done = false;
      UI.modal({ title: 'Hotel already exists?', size: 'sm', sub: 'Customer ' + esc(lead.leadNo) + ' · ' + esc(lead.companyName),
        body: '<p style="margin:0 0 10px;font-size:13px">These hotels look like the same customer. Link the customer to one of them instead of creating a duplicate.</p>' +
          '<div id="lfMatch">' + matches.slice(0, 5).map(function (m, i) {
            return '<label class="check-row" style="display:block;margin-bottom:6px"><input type="radio" name="lfm" value="' + m.id + '"' + (i === 0 ? ' checked' : '') + '> <strong>' + esc(m.label) + '</strong> <span class="mono">' + esc(m.no || '') + '</span> <span class="muted">— ' + esc(m.reason) + '</span></label>';
          }).join('') + '<label class="check-row" style="display:block"><input type="radio" name="lfm" value=""> Create a new hotel</label></div>',
        onClose: function () { if (!done) res(null); },
        actions: [{ label: 'Cancel' }, { label: 'Continue', cls: 'btn-primary', onClick: function (m) {
          var r = m.el.querySelector('input[name=lfm]:checked'); done = true; res(r ? r.value : ''); } }] });
    });
  }

  /** The hotel to raise a customer's enquiry against: the one it already has, an existing match the user picks, or a new one.
   *  Resolves null if the user cancels the "hotel already exists" question. */
  F.ensureCompany = async function (leadId) {
    var lead = await DB.get('leads', leadId);
    if (!lead) throw new Error('Customer not found');
    if (lead.companyId) { var linked = await DB.get('companies', lead.companyId); if (linked) return linked; }
    var why = Svc.convertBlock(lead); if (why) throw new Error(why);
    var matches = await Svc.matchCompanies(lead), existingId = '';
    if (matches.length) { existingId = await chooseMatch(lead, matches); if (existingId === null) return null; }
    return Svc.convertLead(lead.id, existingId || null);
  };

  /** Customer → Hotel: confirm, check for an existing hotel (never a duplicate), convert, report. cb(hotel) runs on success. */
  F.convertToHotel = async function (leadId, cb) {
    try {
      var lead = await DB.get('leads', leadId);
      if (!lead) throw new Error('Customer not found');
      if (lead.status === 'Converted' && lead.companyId) { UI.toast('Already converted to a hotel.', 'warn'); return cb && cb(await DB.get('companies', lead.companyId)); }
      var why = Svc.convertBlock(lead); if (why) return UI.toast(why, 'warn', 9000);
      if (!await UI.confirm('Convert "' + lead.companyName + '" (' + lead.leadNo + ') to a Hotel?\n\nAll details, contact persons, phones, billing and delivery addresses, tags and notes are copied to the hotel. The customer stays in the list marked Converted.', { ok: 'Convert to Hotel', title: 'Convert to Hotel' })) return;
      var matches = await Svc.matchCompanies(lead), existingId = '';
      if (matches.length) { existingId = await chooseMatch(lead, matches); if (existingId === null) return; }
      var co = await Svc.convertLead(lead.id, existingId || null);
      UI.toast(existingId ? 'Linked to existing hotel ' + co.name + ' (' + co.code + ') — details merged' : 'Hotel ' + co.name + ' (' + co.code + ') created from ' + lead.leadNo, 'ok', 5000);
      if (cb) cb(co);
    } catch (ex) { UI.fail(ex); }
  };

  window.Leadflow = F;
})();
