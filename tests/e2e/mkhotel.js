// In-page helper for tests: a hotel can only come from converting a customer, so create the customer and convert it.
// Usage inside b.eval: `(${MK_HOTEL})({ name, type, phones, contacts, addresses, ... })`  → resolves the hotel record.
module.exports = `async function (d) {
  const lead = await Svc.saveLead(Svc.leadFromForm({ name: d.name, type: d.type || 'Hospital', industry: d.industry || '', email: d.email || 'hotel@example.com', website: d.website || '', gstin: d.gstin || '', sourceId: d.sourceId || null,
    ownerId: d.ownerId || null, tags: d.tags || [], notes: d.notes || '', phones: (d.phones && d.phones.length) ? d.phones : [{ label: 'Mobile', number: '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') }], contacts: d.contacts || [], addresses: d.addresses || [] }), null);
  return Svc.convertLead(lead.id);
}`;
