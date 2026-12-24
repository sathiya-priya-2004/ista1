const MK_HOTEL = require('./mkhotel');
// Builds company -> enquiry -> quotation -> order -> batch -> QC pass -> dispatch (in-page, via the app's own services)
module.exports = async function fixture(b, tag = 'A', opts = {}) {
  await b.goto(b.B + '/index.php');
  return b.eval(`(async () => {
    const tag = ${JSON.stringify(tag)}, opts = ${JSON.stringify(opts)};
    const L = await UI.lookups();
    const prod = L.products[0];
    const co = await (${MK_HOTEL})({ name: 'Fix Co ' + tag + ' ' + Date.now(), type: 'Hospital', industry: '', email: '', website: '', gstin: '', sourceId: null, ownerId: Auth.user().id, tags: [], notes: '', phones: [{label:'Mobile', number:'98765' + Math.floor(10000+Math.random()*89999)}],
      contacts: [{ id: 'ct1', name: 'Contact', designation: 'Buyer', department: 'Purchase', email: 'contact@example.com', phones: [{ label: 'Mobile', number: '9876511121' }] }],
      addresses: [{ id: 'ad1', kind: 'billing', label: 'HO', line1: '1 Road', line2: '', city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641001', country: 'India' }] });
    const enq = await Svc.saveEnquiry({ customerType: 'company', companyId: co.id, contactId: 'ct1', ownerId: Auth.user().id, isDraft: false,
      items: [{ id: 'it1', productId: prod.id, productName: prod.name, categoryId: prod.categoryId, mode: 'Standard', qty: (opts.qty || 100), unit: prod.unit || 'pcs', specs: {}, customerNotes: '' }] }, U.uid('enq'), true);
    let q = await Svc.createQuotation(enq.id);
    const rev = Svc.latestRev(q); rev.items.forEach(i => i.rate = 100);
    await Svc.saveQuoteDraft(q.id, { items: rev.items });
    await Svc.sendQuotation(q.id, { via: 'email', to: 'x' });
    await Svc.acceptQuotation(q.id, { acceptedBy: 'Boss', mode: 'email' });
    const ord = await Svc.convertToOrder(q.id,{gstPct:18,advancePaid:0});
    return { companyId: co.id, enquiryId: enq.id, quoteId: q.id, orderId: ord.id, orderNo: ord.orderNo };
  })()`);
};
