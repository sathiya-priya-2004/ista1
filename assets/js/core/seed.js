/* ISTA — first-run setup: masters + users, and optional demo data that walks the
 * whole workflow (lead → … → feedback). Demo data can be cleared from Settings.
 */
(function () {
  'use strict';
  var Seed = {};

  /** True while the database has no users (fresh install). Asked of the server — the users table is not readable before sign-in. */
  Seed.needed = function () { return Api.get('auth.php').then(function (r) { Seed.setupAllowed = !!r.setupAllowed; return !!r.needsSetup; }); };

  /** One-time scope migration: ISTA supplies bed linen, pillow covers, blankets and towels only.
   *  Bed / Pillow categories, their products and their specification fields are DEACTIVATED (never deleted),
   *  so existing enquiries, quotations and orders that reference them stay intact. */
  /** One-time: batches created before the Design → Production order existed are realigned so stage and statuses agree
   *  (a batch "in production" whose design was never approved goes back to Design; one at "design" with an approved design moves to Production). Nothing is deleted. */
  Seed.realignBatches = async function () {
    return;   // the design / QC stages no longer exist (the server presents old stages under the new names), so there is nothing to realign
    if (DB.flag('migr.batchFlow2') || !Auth.can('production.edit')) return;
    var bs = await DB.list('batches'), orders = {};
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i], to = b.stage, approved = (b.design || {}).status === 'Approved';
      if (b.stage === 'production' && !approved) to = 'design';
      else if (b.stage === 'design' && approved) to = 'production';
      var patch = Svc.sectionsFor(b, to, { keepQc: to === b.stage });
      if (to !== b.stage) { patch.stage = to; patch.history = (b.history || []).concat([{ at: U.nowISO(), by: 'System', field: 'stage', from: b.stage, to: to, note: 'Stage realigned to the Design → Production flow' }]); }
      if (Object.keys(patch).length) { await DB.update('batches', b.id, patch); orders[b.orderId] = 1; }
    }
    for (var oid in orders) await Svc.syncOrder(oid);
    DB.flag('migr.batchFlow2', true);
  };
  Seed.migrate = async function () {
    try { await Seed.realignBatches(); } catch (e) { /* retried on the next page load */ }
    return Seed.migrateScope();
  };
  Seed.migrateScope = async function () {
    if (DB.flag('migr.textileScope') || !Auth.can('products.edit')) return;   // needs a signed-in user who may edit the catalogue
    var cats = await DB.list('categories');
    var out = cats.filter(function (c) { return c.name === 'Bed' || c.name === 'Pillow'; });
    var ids = out.map(function (c) { return c.id; });
    for (var i = 0; i < out.length; i++) await DB.update('categories', out[i].id, { active: false });
    (await DB.list('products')).filter(function (p) { return ids.indexOf(p.categoryId) >= 0; }).forEach(function (p) { DB.update('products', p.id, { active: false }); });
    var gone = ['bedType', 'mattress', 'frame', 'filling', 'fillWeight'];
    (await DB.list('specFields')).filter(function (f) { return gone.indexOf(f.key) >= 0; }).forEach(function (f) { DB.update('specFields', f.id, { active: false }); });
    DB.flag('migr.textileScope', true);
  };

  /** First-run master data (users, lead sources, units, categories, spec fields, starter products) is created by the server
   *  (includes/Seeder.php) in one SQL transaction. It also opens an admin session so the optional demo data below can be loaded;
   *  the caller signs out again with Auth.endSession(). */
  Seed.masters = function () {
    return Api.post('auth.php', { action: 'setup' }, { noRedirect: true }).then(function (r) { Api.setCsrf(r.csrf); });   // APP.user stays empty: the demo data is attributed to 'System', as before
  };

  function daysAgoISO(n, h) { var d = new Date(); d.setDate(d.getDate() - n); d.setHours(h || 11, (n * 7) % 60, 0, 0); return d.toISOString(); }
  function dAgo(n) { return U.addDays(U.today(), -n); }

  Seed.demo = async function () {
    var users = await DB.list('users'), src = await DB.list('leadSources'), prods = await DB.list('products');
    var uid = function (un) { return users.find(function (u) { return u.username === un; }).id; };
    var sid = function (n) { return src.find(function (s) { return s.name === n; }).id; };
    var prod = function (n) { return prods.find(function (p) { return p.name === n; }); };
    var priya = uid('priya'), arun = uid('arun'), ravi = uid('ravi');

    var leadsData = [
      ['Lotus Multispeciality Hospital', 'Hospital', 'Dr. Meena Raghavan', 'Nursing Superintendent', '9843012345', 'purchase@lotushospital.example', 'Coimbatore', 'Tamil Nadu', 'Referral', 'Referred by Dr. Karthik', priya, 120],
      ['Nilgiri Heights Hotel', 'Hotel', 'Joseph Mathew', 'Housekeeping Manager', '9443022211', 'hk@nilgiriheights.example', 'Ooty', 'Tamil Nadu', 'Exhibition', 'HoReCa Expo Chennai stall visit', priya, 95],
      ['Sunrise Medical Centre', 'Hospital', 'Suresh Babu', 'Purchase Officer', '9786543210', 'stores@sunrisemc.example', 'Salem', 'Tamil Nadu', 'Website', 'Website enquiry form', arun, 40],
      ['Palm Grove Beach Resort', 'Hotel', 'Anitha Nair', 'Executive Housekeeper', '9847011122', 'eh@palmgrove.example', 'Kovalam', 'Kerala', 'Social Media', 'Instagram DM', priya, 70],
      ['Kaveri Nursing Home', 'Hospital', 'Dr. Senthil', 'Director', '9442233445', '', 'Erode', 'Tamil Nadu', 'Phone', 'Inbound call', arun, 18],
      ['Vel Residency', 'Hotel', 'Murugan V', 'Owner', '9500112233', 'velresidency@example.com', 'Madurai', 'Tamil Nadu', 'Data Scraping', 'Google Maps list – Madurai hotels', arun, 130],
      ['Riverside Care Hospital', 'Hospital', 'Latha P', 'Admin Head', '9894455667', 'admin@riversidecare.example', 'Tiruppur', 'Tamil Nadu', 'Data Scraping', 'Hospital directory scrape', priya, 6],
      ['Hotel Saffron Stay', 'Hotel', 'Imran Sheikh', 'GM', '9003344556', 'gm@saffronstay.example', 'Bengaluru', 'Karnataka', 'Social Media', 'LinkedIn', arun, 3],
      ['Metro Heart Institute', 'Hospital', 'Rekha S', 'Procurement', '9840099887', '', 'Chennai', 'Tamil Nadu', 'Exhibition', 'Medical Expo', null, 2],
      ['Blue Lagoon Inn', 'Hotel', 'Thomas K', 'Owner', '9847766554', 'bluelagoon@example.com', 'Kochi', 'Kerala', 'Referral', 'Referred by Palm Grove', priya, 1]
    ];
    var leads = [];
    for (var i = 0; i < leadsData.length; i++) {
      var L = leadsData[i];
      var ld = await Svc.saveLead({ companyName: L[0], companyType: L[1], contactName: L[2], designation: L[3], phones: [{ label: 'Mobile', number: L[4] }], email: L[5], city: L[6], state: L[7], sourceId: sid(L[8]), sourceDetails: L[9], ownerId: L[10], notes: '' });
      await DB.update('leads', ld.id, { createdAt: daysAgoISO(L[11]), status: i >= 6 ? (i === 6 ? 'Contacted' : 'New') : 'Qualified' });
      leads.push(ld);
    }
    var cos = [];
    var extra = [
      { gstin: '33AABCL1234M1Z5', website: 'lotushospital.example', industry: 'Healthcare', tags: ['Key account', 'Multi-site'],
        addresses: [{ kind: 'billing', label: 'Head office', line1: '221, Avinashi Road', line2: 'Peelamedu', city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641004', country: 'India' },
                    { kind: 'delivery', label: 'Linen store – Block B', line1: '221, Avinashi Road, Block B basement', line2: '', city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641004', country: 'India' },
                    { kind: 'delivery', label: 'Saravanampatti branch', line1: '14, Sathy Road', line2: 'Saravanampatti', city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641035', country: 'India' }],
        contacts: [{ name: 'Suresh Kannan', designation: 'Purchase Manager', department: 'Purchase', email: 'suresh.k@lotushospital.example', phones: [{ label: 'Office', number: '04224501234' }, { label: 'WhatsApp', number: '9843055555' }] }],
        phones: [{ label: 'Office', number: '04224501200' }] },
      { gstin: '33AAFCN5678K1Z2', industry: 'Hospitality', tags: ['Hill station'], addresses: [{ kind: 'billing', label: 'Hotel', line1: '7, Club Road', line2: '', city: 'Ooty', state: 'Tamil Nadu', pincode: '643001', country: 'India' }], contacts: [], phones: [] },
      { gstin: '', industry: 'Healthcare', tags: [], addresses: [{ kind: 'billing', label: 'Hospital', line1: '45, Omalur Main Road', line2: '', city: 'Salem', state: 'Tamil Nadu', pincode: '636009', country: 'India' }], contacts: [], phones: [] },
      { gstin: '32AAGCP9012L1Z8', industry: 'Hospitality', tags: ['Resort', 'Inter-state'], addresses: [{ kind: 'billing', label: 'Resort', line1: 'Lighthouse Beach Road', line2: '', city: 'Kovalam', state: 'Kerala', pincode: '695527', country: 'India' }], contacts: [{ name: 'Rajeev Menon', designation: 'Purchase Manager', department: 'Stores', email: 'stores@palmgrove.example', phones: [{ label: 'Mobile', number: '9847033344' }] }], phones: [] },
      { gstin: '', industry: 'Healthcare', tags: [], addresses: [{ kind: 'billing', label: 'Clinic', line1: '12, Perundurai Road', line2: '', city: 'Erode', state: 'Tamil Nadu', pincode: '638011', country: 'India' }], contacts: [], phones: [] },
      { gstin: '', industry: 'Hospitality', tags: [], addresses: [{ kind: 'billing', label: 'Hotel', line1: 'West Masi Street', line2: '', city: 'Madurai', state: 'Tamil Nadu', pincode: '625001', country: 'India' }], contacts: [], phones: [] }
    ];
    for (i = 0; i < 6; i++) {
      var co = await Svc.convertLead(leads[i].id);
      var ex = extra[i];
      co = await DB.update('companies', co.id, {
        gstin: ex.gstin, website: ex.website || '', industry: ex.industry, tags: ex.tags,
        addresses: ex.addresses.map(function (a) { return Object.assign({ id: U.uid('ad') }, a); }),
        contacts: co.contacts.concat(ex.contacts.map(function (c) { return Object.assign({ id: U.uid('ct') }, c); })),
        phones: co.phones.concat(ex.phones), createdAt: daysAgoISO(leadsData[i][11] - 1)
      });
      cos.push(co);
    }

    function line(pn, qty, specs, mode, notes) {
      var p = prod(pn);
      return { id: U.uid('ln'), productId: p.id, productName: p.name, categoryId: p.categoryId, mode: mode || 'Customized', qty: qty, unit: p.unit, specs: Object.assign({}, p.defaults, specs || {}), customerNotes: notes || '', internalNotes: '' };
    }
    async function enquiry(co, owner, items, ago, extraData) {
      var id = U.uid('enq');
      var e = await Svc.saveEnquiry(Object.assign({ companyId: co.id, contactId: (co.contacts[0] || {}).id || null, leadId: null, date: dAgo(ago), ownerId: owner, items: items, notes: '', isDraft: false }, extraData || {}), id, true);
      await DB.update('enquiries', e.id, { createdAt: daysAgoISO(ago) });
      return e;
    }
    async function call(co, enq, owner, ago, outcome, pipeline, notes, next, sub) {
      var c = await Svc.logCall({ companyId: co.id, contactId: (co.contacts[0] || {}).id || null, phone: (((co.contacts[0] || {}).phones || [])[0] || {}).number || '', enquiryId: enq ? enq.id : null, ownerId: owner, callAt: daysAgoISO(ago, 15), outcome: outcome, pipeline: pipeline, quoteSubStatus: sub || '', notes: notes, nextFollowUp: next || '' });
      await DB.update('calls', c.id, { createdAt: daysAgoISO(ago, 15) });
      return c;
    }
    async function price(q, rates) {
      var rev = Svc.latestRev(q);
      rev.items.forEach(function (it, i) { it.rate = rates[i]; });
      return Svc.saveQuoteDraft(q.id, { items: rev.items });
    }

    // 1 · Lotus — full cycle to partial delivery + QC failure on second batch
    var lotus = cos[0];
    var e1 = await enquiry(lotus, priya, [
      line('Flat Bed Sheet', 400, { color: 'White with 2" sky-blue border', size: '60" × 90"', tc: 180, logo: 'Embroidered', embroidery: 'Hospital logo, navy thread, 3" wide, bottom-right corner', stitching: 'Double hem' }, 'Customized', 'Logo artwork sent on WhatsApp'),
      line('Pillow Cover – Envelope', 400, { color: 'White', logo: 'Printed', pattern: 'Plain' }),
      line('Bath Towel', 200, { color: 'White', gsm: 500, logo: 'Jacquard', embroidery: 'LOTUS woven in dobby border' })
    ], 96, { notes: 'Annual linen replacement for 200-bed wing.' });
    await call(lotus, e1, priya, 95, 'Connected – interested', 'Current', 'Needs samples of 180 TC and 500 GSM towel.', dAgo(90));
    var q1 = await Svc.createQuotation(e1.id);
    q1 = await price(q1, [385, 95, 420]);
    await Svc.sendQuotation(q1.id, { via: 'Email', to: 'purchase@lotushospital.example' });
    await call(lotus, e1, priya, 85, 'Quotation discussed', 'Quotation Status', 'Asked for 5% on towels.', dAgo(80), 'Sent');
    await Svc.reviseQuotation(q1.id, 'Towel rate revised after negotiation');
    q1 = await DB.get('quotations', q1.id);
    q1 = await price(q1, [385, 95, 399]);
    await Svc.sendQuotation(q1.id, { via: 'Email' });
    await Svc.acceptQuotation(q1.id, { acceptedBy: 'Suresh Kannan (Purchase Manager)', acceptedOn: dAgo(78), mode: 'Purchase order', notes: 'PO LMH/PUR/2026/0412 received by email' });
    var o1 = await Svc.convertToOrder(q1.id, { gstPct: 18, poRef: 'LMH/PUR/2026/0412', poDate: dAgo(78), expectedDelivery: dAgo(40) });
    await DB.update('orders', o1.id, { createdAt: daysAgoISO(78), confirmedAt: daysAgoISO(78) });
    var b1 = await Svc.createBatch(o1.id, { lines: [{ lineId: o1.items[0].lineId, qty: 400 }, { lineId: o1.items[1].lineId, qty: 400 }], ownerId: ravi, startDate: dAgo(75), expectedDate: dAgo(50) });
    await Svc.moveBatch(b1.id, 'production');
    await Svc.moveBatch(b1.id, 'packing');
    await Svc.updateBatchSection(b1.id, 'packing', { instructions: 'Bundles of 10, poly-bag + carton of 50', packageCount: 16, packedOn: dAgo(48) });
    await Svc.updateBatchSection(b1.id, 'completion', { date: dAgo(47), completedQty: 800, rejectedQty: 0 });
    await Svc.moveBatch(b1.id, 'packed');
    var b2 = await Svc.createBatch(o1.id, { lines: [{ lineId: o1.items[2].lineId, qty: 200 }], ownerId: ravi, startDate: dAgo(44), expectedDate: dAgo(5) });
    await Svc.moveBatch(b2.id, 'production'); await Svc.moveBatch(b2.id, 'packing');

    // 2 · Nilgiri Heights — quotation R2 sent, negotiation
    var nil = cos[1];
    var e2 = await enquiry(nil, priya, [
      line('Duvet Cover', 150, { color: 'Ivory', size: '90" × 100"', tc: 300, pattern: '1 cm satin stripe' }),
      line('Polar Fleece Blanket', 150, { color: 'Charcoal grey', gsm: 350, logo: 'Embroidered', embroidery: 'NH monogram, gold thread' }),
      line('Bath Towel', 300, { color: 'White', gsm: 600, logo: 'Embroidered' })
    ], 60, { notes: 'Refurbishing 75 rooms before season.' });
    await call(nil, e2, priya, 58, 'Sent details / catalogue', 'Current', 'Shared catalogue and swatches.', dAgo(52));
    var q2 = await Svc.createQuotation(e2.id);
    q2 = await price(q2, [1450, 890, 520]);
    await Svc.sendQuotation(q2.id, { via: 'WhatsApp' });
    await Svc.reviseQuotation(q2.id, 'Volume discount on towels, 5% on duvets');
    q2 = await DB.get('quotations', q2.id);
    var r2 = Svc.latestRev(q2); r2.items[0].discountPct = 5; r2.items[2].rate = 495;
    await Svc.saveQuoteDraft(q2.id, { items: r2.items });
    await Svc.sendQuotation(q2.id, { via: 'Email' });
    await call(nil, e2, priya, 3, 'Negotiation', 'Quotation Status', 'Awaiting GM approval; call back Monday.', dAgo(-2), 'Revised');

    // 3 · Sunrise — bed sheets, draft quote
    var sun = cos[2];
    var e3 = await enquiry(sun, arun, [line('Flat Bed Sheet', 120, { color: 'Ivory', tc: 200 }, 'Customized', 'Hospital logo embroidery on hem'), line('Fitted Bed Sheet', 60, { color: 'Light green', size: '36" × 78" × 6"' })], 25);
    await call(sun, e3, arun, 24, 'Connected – interested', 'Current', 'Budget approved for new ward.', dAgo(20));
    await Svc.createQuotation(e3.id);
    await call(sun, e3, arun, 1, 'Connected – call back later', 'Quotation Status', 'Purchase officer on leave, will review quotation next week.', U.today(), 'Draft');

    // 4 · Palm Grove — inter-state order in design approval
    var palm = cos[3];
    var e4 = await enquiry(palm, priya, [line('Bath Towel', 500, { towelType: 'Pool', color: 'Navy / white stripe', gsm: 550, size: '36" × 70"', logo: 'Jacquard' }, 'Customized', 'Pool towels with resort logo')], 66);
    await call(palm, e4, priya, 64, 'Quotation discussed', 'Quotation Status', '', dAgo(60), 'Sent');
    var q4 = await Svc.createQuotation(e4.id);
    q4 = await price(q4, [610]);
    await Svc.sendQuotation(q4.id, { via: 'Email' });
    await Svc.acceptQuotation(q4.id, { acceptedBy: 'Rajeev Menon', acceptedOn: dAgo(20), mode: 'Email approval', notes: 'Approved over email, PO to follow' });
    var o4 = await Svc.convertToOrder(q4.id, { gstPct: 18, poRef: 'PGR/2026/118', expectedDelivery: U.addDays(U.today(), 18) });
    await DB.update('orders', o4.id, { createdAt: daysAgoISO(20), confirmedAt: daysAgoISO(20) });
    var b4 = await Svc.createBatch(o4.id, { lines: [{ lineId: o4.items[0].lineId, qty: 500 }], ownerId: ravi, startDate: dAgo(15), expectedDate: U.addDays(U.today(), 12) });
    await Svc.moveBatch(b4.id, 'production');

    // 5 · Kaveri — new, overdue follow-up
    var kav = cos[4];
    var e5 = await enquiry(kav, arun, [line('Cotton Waffle Blanket', 100, {}, 'Standard'), line('Pillow Cover – Zip', 200, { color: 'Pastel blue' })], 12, { nextFollowUp: dAgo(2) });
    await call(kav, e5, arun, 11, 'Connected – call back later', 'Future', 'Budget next month; reconnect.', dAgo(2));

    // 6 · Vel Residency — not relevant
    var vel = cos[5];
    var e6 = await enquiry(vel, arun, [line('Flat Bed Sheet', 50, {}, 'Standard')], 128);
    await call(vel, e6, arun, 126, 'Not interested', 'Not Relevant', 'Order too small, buys locally', '');
    await DB.update('enquiries', e6.id, { status: 'Closed', notRelevantReason: 'Quantity too small; prefers local supplier' });

    // Unconverted lead follow-ups
    await call(cos[0], null, priya, 0, 'Connected – interested', 'Current', 'Second wing refurbishment discussion.', U.addDays(U.today(), 5));

    // Backdate a few dates on quotes for the chart
    var qs = await DB.list('quotations');
    for (i = 0; i < qs.length; i++) {
      var e = await DB.get('enquiries', qs[i].enquiryId);
      await DB.update('quotations', qs[i].id, { createdAt: new Date(new Date(e.createdAt).getTime() + 2 * 86400000).toISOString() });
    }
    DB.flag('seeded', 'demo');
    DB.flag('demo', true);
  };

  window.Seed = Seed;
})();
