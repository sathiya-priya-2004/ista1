/* ISTA — Reports: 10 reports with date range, person filter, one search, totals, print and CSV/XLSX export.
 *
 * Rules used by every report:
 *  - PERSON = the "Assigned To" of the hotel / customer the record belongs to (the same rule that decides who can see it,
 *    includes/Visibility.php). Only "Calls made" counts by the employee who made the call.
 *  - The server already sends each user only the records they may see; nothing here widens that.
 *  - Search, summary cards, chart, tables, totals, print and export are all produced from the same filtered records.
 *  - A value that was never entered shows as "—"; it is not guessed or shown as 0. */
App.page(async function () {
  var L = await UI.lookups(), s = await DB.snapshot(), esc = U.esc;
  var fyStart = U.fy().slice(0, 4) + '-04-01';
  var savedTo = sessionStorage.getItem('ista.rep.to');
  if (sessionStorage.getItem('ista.rep.toToday') === '1') savedTo = null;   // "up to today" stays up to today on a later visit
  var st = { r: U.param('r') || 'sales', from: sessionStorage.getItem('ista.rep.from') || fyStart, to: savedTo || U.today(), owner: '', q: '', sort: {}, page: {}, size: {} };
  var SIZES = [10, 25, 50, 100], NONE = '__none';   // every table has its own page and rows-per-page (default: the first of SIZES)
  UI.actions([{ label: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg> Print', onClick: function () { window.print(); } }]);

  /* ── dates ─────────────────────────────────────────────────────── */
  var day = function (v) { if (!v) return ''; v = String(v); return v.length > 10 && /Z$|[+-]\d\d:?\d\d$/.test(v) ? U.ymd(v) : v.slice(0, 10); };   // local calendar date
  var inR = function (d) { return !!d && d >= st.from && d <= st.to; };
  var daysBetween = function (a, b) { return Math.round((U.parseYmd(b) - U.parseYmd(a)) / 864e5); };
  var fdate = function (v) { return v ? U.fmtDate(v) : '—'; };

  /* ── who a record belongs to ───────────────────────────────────── */
  var byId = function (a) { var m = {}; a.forEach(function (x) { m[x.id] = x; }); return m; };
  var company = byId(s.companies), lead = byId(s.leads), orderMap = byId(s.orders);
  var leadOwner = function (l) { return (l.companyId && company[l.companyId] && company[l.companyId].ownerId) || l.ownerId || null; };
  var custOwner = function (r) {
    if (r.companyId) return (company[r.companyId] || {}).ownerId || null;
    var l = r.leadId && lead[r.leadId];
    if (!l) return null;
    return l.companyId && company[l.companyId] ? company[l.companyId].ownerId || null : l.ownerId || null;
  };
  var uname = function (id) { return (L.userMap[id] || {}).name || 'Unassigned'; };
  var cname = function (r) { return (L.companyMap[Svc.custKey(r)] || {}).name || '—'; };
  var picked = function (ownerId) { return !st.owner || (st.owner === NONE ? !ownerId || !L.userMap[ownerId] : ownerId === st.owner); };
  var mine = function (r) { return picked(custOwner(r)); };
  var hit = function () {   // the report search: every word must appear somewhere in the given texts
    var words = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean), text = Array.prototype.join.call(arguments, ' ').toLowerCase();
    return words.every(function (w) { return text.indexOf(w) >= 0; });
  };

  /* ── quantities carry their unit and are never added across units ── */
  var unitOrder = (L.units || []).map(function (u) { return u.name; });
  var uqty = function (items) { var m = {}; (items || []).forEach(function (i) { var u = i.unit || 'Unit not set'; m[u] = (m[u] || 0) + U.n(i.qty); }); return m; };
  var addQty = function (a, b) { Object.keys(b).forEach(function (u) { a[u] = (a[u] || 0) + b[u]; }); return a; };
  var unitKeys = function (maps) {
    var seen = {}; maps.forEach(function (m) { Object.keys(m).forEach(function (u) { seen[u] = 1; }); });
    return Object.keys(seen).sort(function (a, b) { var x = unitOrder.indexOf(a), y = unitOrder.indexOf(b); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.localeCompare(b); });
  };
  var unitText = function (m) { var k = unitKeys([m]); return k.length ? k.map(function (u) { return U.fmtNum(m[u]) + ' ' + u; }).join(' · ') : '0'; };
  /* one quantity column per unit present; rows keep their own unit map in .units */
  var unitCols = function (rows, label) {
    var keys = unitKeys(rows.map(function (r) { return r.units; }));
    keys.forEach(function (u, i) { rows.forEach(function (r) { r['u' + i] = r.units[u] || 0; }); });
    return keys.map(function (u, i) { return num('u' + i, label + ' (' + u + ')'); });
  };

  /* ── column helpers ────────────────────────────────────────────── */
  var txt = function (k, t, extra) { return Object.assign({ k: k, t: t }, extra || {}); };
  var num = function (k, t, extra) { return Object.assign({ k: k, t: t, r: 1, tot: 'sum', f: function (v) { return v === null || v === undefined ? '—' : U.fmtNum(v); } }, extra || {}); };
  var money = function (k, t, extra) { return num(k, t, Object.assign({ f: function (v) { return v === null || v === undefined ? '—' : U.inr(v); } }, extra || {})); };
  var pct = function (k, t, total) { return { k: k, t: t, r: 1, tot: total, f: function (v) { return v === null || v === undefined ? '—' : v + '%'; } }; };
  var date = function (k, t) { return { k: k, t: t, f: fdate, x: function (v) { return v ? U.fmtDate(v) : ''; } }; };
  var sum = U.sum;
  var total = function (c, rows) {
    if (!c.tot) return '';
    if (typeof c.tot === 'function') return c.tot(rows);
    var have = rows.filter(function (r) { return r[c.k] !== null && r[c.k] !== undefined; });
    return rows.length && !have.length ? null : U.round2(sum(have, c.k));
  };
  var rate = function (a, b) { return b ? U.pct(a, b) : null; };
  var card = function (label, value, tone) { return [label, value, tone || '']; };

  var FINISHED = ['Packing Complete', 'Dispatched', 'Delivered'];
  var orderLate = function (o) { return FINISHED.indexOf(o.status) < 0 && !!o.expectedDelivery && o.expectedDelivery < U.today(); };
  var STAGE = { queued: 'Batch created', production: 'In production', packing: 'Delivery in progress', packed: 'Delivery completed' };

  /* ── batches ───────────────────────────────────────────────────── */
  var batchOrder = function (b) { return orderMap[b.orderId] || {}; };
  var batchUnits = function (b) {
    var o = batchOrder(b), unit = {}; (o.items || []).forEach(function (i) { unit[i.lineId] = i.unit; });
    var lines = (b.lines || []).map(function (l) { return { unit: l.unit || unit[l.lineId], qty: l.qty }; });
    return lines.length ? uqty(lines) : uqty([{ unit: ((o.items || [])[0] || {}).unit, qty: b.qty }]);
  };
  /* when delivery was completed, and where that date comes from */
  var doneInfo = function (b) {
    if (b.stage !== 'packed') return { d: '', from: '' };
    var typed = day((b.completion || {}).date);
    if (typed) return { d: typed, from: 'Completion date' };
    var dsp = s.dispatches.filter(function (x) { return x.batchId === b.id && x.deliveredAt; }).map(function (x) { return day(x.deliveredAt); }).sort();
    if (dsp.length) return { d: dsp[dsp.length - 1], from: 'Dispatch delivery record' };
    if (b.packedAt) return { d: day(b.packedAt), from: 'Day marked completed' };
    var packedOn = day((b.packing || {}).packedOn);
    return packedOn ? { d: packedOn, from: 'Packing date' } : { d: '', from: '' };
  };
  var lateDays = function (b) {
    if (!b.expectedDate) return null;
    if (b.stage === 'packed') { var d = doneInfo(b).d; return d ? Math.max(0, daysBetween(b.expectedDate, d)) : null; }
    return batchOrder(b).status === 'Cancelled' ? null : Math.max(0, daysBetween(b.expectedDate, U.today()));
  };
  var myBatches = function () { return s.batches.filter(function (b) { return mine(b) && hit(b.batchNo, batchOrder(b).orderNo || '', cname(b)); }); };
  /* order lines that no batch covers yet (as things stand today) */
  var notStarted = function () {
    var out = [];
    s.orders.filter(function (o) { return o.status !== 'Cancelled' && FINISHED.indexOf(o.status) < 0 && day(o.confirmedAt) <= st.to && mine(o); }).forEach(function (o) {
      Svc.unbatched(o, s.batches.filter(function (b) { return b.orderId === o.id; })).forEach(function (l) {
        if (l.remaining > 0 && hit(o.orderNo, cname(o), l.productName)) out.push({ o: o.orderNo, c: cname(o), p: l.productName, unit: l.unit || 'Unit not set', ord: l.ordered, bat: l.batched, rem: l.remaining, due: o.expectedDelivery || '', od: o.expectedDelivery && o.expectedDelivery < U.today() ? daysBetween(o.expectedDelivery, U.today()) : 0, w: uname(custOwner(o)), units: uqty([{ unit: l.unit, qty: l.remaining }]) });
      });
    });
    return out.sort(U.by('od', 'desc'));
  };

  var ordersInPeriod = function () { return s.orders.filter(function (o) { return o.status !== 'Cancelled' && inR(day(o.confirmedAt)) && mine(o); }); };

  /* ══ the ten reports ═══════════════════════════════════════════ */
  var REPORTS = {
    sales: { t: 'Sales by hotel / customer', d: 'Orders confirmed in the period, for each hotel or customer', find: 'Search hotel or customer…', run: function () {
      var o = ordersInPeriod().filter(function (x) { return hit(cname(x), uname(custOwner(x))); });
      var g = U.groupBy(o, Svc.custKey);
      var rows = Object.keys(g).map(function (k) {
        var a = g[k];
        return { k: cname(a[0]), w: uname(custOwner(a[0])), n: a.length, units: a.reduce(function (m, x) { return addQty(m, uqty(x.items)); }, {}), v: sum(a, function (x) { return x.totals.total; }),
          done: a.filter(function (x) { return FINISHED.indexOf(x.status) >= 0; }).length, open: a.filter(function (x) { return FINISHED.indexOf(x.status) < 0; }).length, late: a.filter(orderLate).length };
      }).sort(U.by('v', 'desc'));
      return {
        cards: [card('Orders', o.length), card('Quantity ordered', unitText(o.reduce(function (m, x) { return addQty(m, uqty(x.items)); }, {}))), card('Order value', U.inr(sum(o, function (x) { return x.totals.total; })), 'anchor'),
          card('Delivery completed', o.filter(function (x) { return FINISHED.indexOf(x.status) >= 0; }).length, 'good'), card('Not yet completed', o.filter(function (x) { return FINISHED.indexOf(x.status) < 0; }).length), card('Overdue', o.filter(orderLate).length, o.some(orderLate) ? 'bad' : '')],
        chart: { title: 'Top 10 by order value', key: 'v', fmt: U.inr },
        tables: [{ rows: rows, cols: [txt('k', 'Hotel / customer'), txt('w', 'Assigned to'), num('n', 'Orders')].concat(unitCols(rows, 'Quantity'), [money('v', 'Order value'), num('done', 'Delivery completed'), num('open', 'Not yet completed'), num('late', 'Overdue')]) }],
        notes: ['Order value includes GST and other charges. Cancelled orders are left out.', 'The period is the date the order was confirmed.', 'Overdue: delivery is not completed and the order’s expected delivery date has passed (as of today).'] };
    } },

    products: { t: 'Sales by product', d: 'What was ordered in the period, for each product', find: 'Search product…', run: function () {
      var m = {}, orders = {}, all = ordersInPeriod();
      all.forEach(function (o) {
        o.items.forEach(function (it) {
          if (!hit(it.productName)) return;
          var key = it.productName + '|' + (it.unit || ''); orders[o.id] = o;
          var r = m[key] = m[key] || { k: it.productName, unit: it.unit || 'Unit not set', n: 0, c: 0, q: 0, v: 0 };
          r.n++; r.q += U.n(it.qty); r.v = U.round2(r.v + U.n(it.amount)); if (it.mode === 'Customized') r.c++;
        });
      });
      var rows = Object.keys(m).map(function (k) { return m[k]; }).sort(U.by('v', 'desc'));
      var lines = U.round2(sum(rows, 'v')), orderValue = sum(Object.keys(orders).map(function (k) { return orders[k]; }), function (o) { return o.totals.total; });
      var cards = [card('Orders', Object.keys(orders).length), card('Quantity ordered', unitText(rows.reduce(function (q, r) { return addQty(q, uqty([{ unit: r.unit, qty: r.q }])); }, {}))), card('Product value', U.inr(lines), 'anchor')];
      if (!st.q.trim()) cards.push(card('Other charges and rounding', U.inr(U.round2(orderValue - lines))), card('Total order value', U.inr(orderValue)));
      return {
        cards: cards, chart: { title: 'Top 10 products by value', key: 'v', fmt: U.inr },
        tables: [{ rows: rows, cols: [txt('k', 'Product'), txt('unit', 'Unit'), num('n', 'Order lines'), num('c', 'Customized lines'), num('q', 'Quantity', { tot: function (rs) { return unitText(rs.reduce(function (q, r) { return addQty(q, uqty([{ unit: r.unit, qty: r.q }])); }, {})); }, f: function (v) { return typeof v === 'number' ? U.fmtNum(v) : v; } }), money('v', 'Value incl. GST')] }],
        notes: ['Value is the product lines including GST. Order-level other charges and rounding belong to no product, so they are shown separately above.', 'Cancelled orders are left out. The period is the date the order was confirmed.'] };
    } },

    leads: { t: 'Customers by source', d: 'Customers added in the period, by where they came from and where they stand now', find: 'Search source or customer…', run: function () {
      var src = function (x) { return (L.sourceMap[x.sourceId] || {}).name || 'No source'; };
      var l = s.leads.filter(function (x) { return inR(day(x.leadDate) || day(x.createdAt)) && picked(leadOwner(x)) && hit(src(x), x.companyName); });
      var statuses = Svc.LEAD_STATUSES.slice(); l.forEach(function (x) { if (statuses.indexOf(x.status) < 0) statuses.push(x.status); });
      var count = function (a, v) { return a.filter(function (x) { return x.status === v; }).length; };
      var g = U.groupBy(l, src);
      var rows = Object.keys(g).map(function (k) { var a = g[k], r = { k: k, n: a.length, conv: count(a, 'Converted') }; statuses.forEach(function (v, i) { r['s' + i] = count(a, v); }); r.p = rate(r.conv, r.n); return r; }).sort(U.by('n', 'desc'));
      var converted = count(l, 'Converted');
      return {
        cards: [card('Customers', l.length), card('Converted to hotel', converted, 'good'), card('Conversion', rate(converted, l.length) === null ? '—' : rate(converted, l.length) + '%', 'anchor'), card('Not converted yet', l.length - converted - count(l, 'Not Relevant')), card('Not relevant', count(l, 'Not Relevant'))],
        chart: { title: 'Top 10 sources by number of customers', key: 'n' },
        tables: [{ rows: rows, cols: [txt('k', 'Source'), num('n', 'Customers')].concat(statuses.map(function (v, i) { return num('s' + i, v); }), [pct('p', 'Converted %', function (rs) { return rate(sum(rs, 'conv'), sum(rs, 'n')); })]) }],
        notes: ['Each customer is counted once, under its status today, so the status columns add up to “Customers”.', 'A customer that has become a hotel shows only under Converted, not under Qualified.', 'The period uses the Customer date; where none was entered, the date the record was added.'] };
    } },

    pipeline: { t: 'Enquiry status', d: 'Enquiries received in the period, and how far each has got', find: 'Search hotel, customer or enquiry number…', run: function () {
      var e = s.enquiries.filter(function (x) { return !x.isDraft && inR(day(x.date)) && mine(x) && hit(cname(x), x.enqNo, x.status); });
      var qs = U.groupBy(s.quotations, 'enquiryId');
      var wasSent = function (q) { return q.status === 'Accepted' || (q.revisions || []).some(function (r) { return r.sentAt; }); };
      var info = function (x) {
        var all = (qs[x.id] || []).slice().sort(U.by('createdAt')), sent = all.filter(wasSent), q = sent[sent.length - 1];
        var rev = q ? (q.acceptedRev && Svc.revByNo(q, q.acceptedRev)) || Svc.latestRev(q) : null;
        return { sent: sent.length > 0, draft: !sent.length && all.length > 0, v: rev ? Svc.calcQuote(rev, false).total : 0 };
      };
      var closed = ['Converted to Order', 'Closed', 'Cancelled'];
      var overdue = function (x) { return !!x.nextFollowUp && x.nextFollowUp < U.today() && closed.indexOf(x.status) < 0; };
      var statuses = Svc.ENQ_STATUSES.slice(); e.forEach(function (x) { if (statuses.indexOf(x.status) < 0) statuses.push(x.status); });
      var rows = statuses.map(function (v) {
        var a = e.filter(function (x) { return x.status === v; }), i = a.map(info);
        return { k: v, n: a.length, p: rate(a.length, e.length), units: a.reduce(function (m, x) { return addQty(m, uqty(x.items)); }, {}), sent: i.filter(function (z) { return z.sent; }).length, draft: i.filter(function (z) { return z.draft; }).length, none: i.filter(function (z) { return !z.sent && !z.draft; }).length, val: sum(i, 'v'), od: a.filter(overdue).length };
      }).filter(function (r) { return r.n; });
      var all = e.map(info), sentN = all.filter(function (z) { return z.sent; }).length, conv = e.filter(function (x) { return x.status === 'Converted to Order'; }).length, lost = e.filter(function (x) { return x.status === 'Closed' || x.status === 'Cancelled'; }).length;
      var share = function (n) { return rate(n, e.length) === null ? '' : ' (' + rate(n, e.length) + '%)'; };
      return {
        cards: [card('Enquiries', e.length), card('Quotation sent', sentN + share(sentN)), card('Converted to order', conv + share(conv), 'good'), card('Still open', e.length - conv - lost), card('Closed or cancelled', lost), card('Follow-up overdue', e.filter(overdue).length, e.some(overdue) ? 'bad' : '')],
        chart: { title: 'Enquiries by status', key: 'n' },
        tables: [{ rows: rows, cols: [txt('k', 'Status'), num('n', 'Enquiries'), pct('p', 'Share %', function (rs) { return rate(sum(rs, 'n'), e.length); })].concat(unitCols(rows, 'Quantity asked'), [num('sent', 'Quotation sent'), num('draft', 'Quotation not sent yet'), num('none', 'No quotation'), money('val', 'Value of sent quotations'), num('od', 'Follow-up overdue')]) }],
        notes: ['A quotation counts as sent only once it has actually been sent (or accepted). A draft is not counted as quoted.', 'Only statuses that have enquiries are listed. Follow-up overdue is as of today.'] };
    } },

    quotes: { t: 'Quotation results', d: 'Quotations created in the period and what happened to them', find: 'Search quotation, hotel or customer…', run: function () {
      var rows = s.quotations.filter(function (x) { return inR(day(x.createdAt)) && mine(x) && hit(x.quoteNo, cname(x), x.status, uname(custOwner(x))); }).map(function (x) {
        var acc = x.acceptedRev ? Svc.revByNo(x, x.acceptedRev) : null, rev = acc || Svc.latestRev(x);
        var sent = (acc && acc.sentAt && acc) || x.revisions.slice().reverse().find(function (r) { return r.sentAt; });
        var sentOn = sent ? day(sent.sentAt) : '', till = sentOn ? U.addDays(sentOn, U.n(sent.validityDays) || 15) : '', open = x.status === 'Sent' || x.status === 'Revised';
        var days = x.status === 'Accepted' && sentOn && x.acceptedOn ? Math.max(0, daysBetween(sentOn, day(x.acceptedOn))) : null;
        var afterExpiry = x.status === 'Accepted' && !!till && !!x.acceptedOn && day(x.acceptedOn) > till, expired = open && !!till && till < U.today();
        var plural = function (n) { return n + ' day' + (n === 1 ? '' : 's'); };
        var result = x.status === 'Accepted' ? (days === null ? 'Accepted' : days === 0 ? 'Accepted the same day' : 'Accepted after ' + plural(days)) + (afterExpiry ? ' — after it had expired' : '')
          : x.status === 'Rejected' ? 'Rejected: ' + (x.rejectedReason || 'reason not given')
          : open ? (sentOn ? 'Waiting ' + plural(Math.max(0, daysBetween(sentOn, U.today()))) + (expired ? ' — expired' : '') : 'Waiting for a reply') : 'Not sent yet';
        return { k: x.quoteNo, c: cname(x), w: uname(custOwner(x)), s: x.status, v: Svc.calcQuote(rev, false).total, se: sentOn, vt: till, res: result, rv: x.revisions.length, o: x.orderNo || '', days: days, after: afterExpiry, expired: expired };
      }).sort(U.by('k', 'desc'));
      var of = function (v) { return rows.filter(function (r) { return r.s === v; }); };
      var acc = of('Accepted'), rej = of('Rejected'), waiting = rows.filter(function (r) { return r.s === 'Sent' || r.s === 'Revised'; }), timed = rows.filter(function (r) { return r.days !== null; });
      return {
        cards: [card('Accepted', acc.length + ' · ' + U.inr(sum(acc, 'v')), 'good'), card('Rejected', rej.length + ' · ' + U.inr(sum(rej, 'v')), rej.length ? 'bad' : ''), card('Awaiting reply', waiting.length + ' · ' + U.inr(sum(waiting, 'v'))), card('Of which expired', rows.filter(function (r) { return r.expired; }).length),
          card('Not sent yet (draft)', of('Draft').length), card('Win rate', rate(acc.length, acc.length + rej.length) === null ? '—' : rate(acc.length, acc.length + rej.length) + '%', 'anchor'), card('Average days to accept', timed.length ? (sum(timed, 'days') / timed.length).toFixed(1) : '—'), card('Accepted after expiry', rows.filter(function (r) { return r.after; }).length)],
        tables: [{ rows: rows, cols: [txt('k', 'Quotation'), txt('c', 'Hotel / customer'), txt('w', 'Assigned to'), txt('s', 'Status'), money('v', 'Value'), date('se', 'Sent on'), date('vt', 'Valid until'), txt('res', 'Result'), num('rv', 'Versions', { tot: null }), txt('o', 'Order')] }],
        notes: ['Win rate = accepted ÷ (accepted + rejected).', 'Value is the accepted version for accepted quotations, otherwise the latest version.', 'Valid until = sent date plus the quotation’s validity days.'] };
    } },

    people: { t: 'Salesperson performance', d: 'Work and results for each salesperson', find: 'Search name…', run: function () {
      var inRange = {
        calls: s.calls.filter(function (x) { return inR(day(x.callAt)); }), enq: s.enquiries.filter(function (x) { return !x.isDraft && inR(day(x.date)); }),
        sent: s.quotations.filter(function (x) { return (x.revisions || []).some(function (r) { return inR(day(r.sentAt)); }); }), acc: s.quotations.filter(function (x) { return inR(day(x.acceptedOn)); }),
        ord: s.orders.filter(function (x) { return x.status !== 'Cancelled' && inR(day(x.confirmedAt)); }), od: s.followUps.filter(function (x) { return x.status === 'Open' && x.dueDate < U.today(); })
      };
      var all = Auth.can('records.all'), only = all ? st.owner : Auth.user().id;
      var sells = function (u) { return u.active !== false && ['calls.create', 'quotations.create', 'orders.create'].some(function (p) { return Auth.roleCan(u.role, p); }); };
      var people = L.users.map(function (u) { return { id: u.id, name: u.name, u: u }; }).concat([{ id: NONE, name: 'Unassigned' }]);
      var rows = people.filter(function (p) { return (!only || p.id === only) && hit(p.name); }).map(function (p) {
        var is = function (owner) { return p.id === NONE ? !owner || !L.userMap[owner] : owner === p.id; };
        var theirs = function (a) { return a.filter(function (x) { return is(custOwner(x)); }); };
        var o = theirs(inRange.ord);
        var r = { k: p.name, c: inRange.calls.filter(function (x) { return is(x.ownerId); }).length, e: theirs(inRange.enq).length, q: theirs(inRange.sent).length, a: theirs(inRange.acc).length, o: o.length, v: sum(o, function (x) { return x.totals.total; }), f: theirs(inRange.od).length };
        r.any = r.c + r.e + r.q + r.a + r.o + r.f > 0;
        r.show = r.any || only === p.id || (!!st.q.trim() && !!p.u && sells(p.u));
        return r;
      }).filter(function (r) { return r.show; }).sort(U.by('v', 'desc'));
      return {
        cards: [card('Calls made', sum(rows, 'c')), card('Enquiries', sum(rows, 'e')), card('Quotations sent', sum(rows, 'q')), card('Orders', sum(rows, 'o')), card('Order value', U.inr(sum(rows, 'v')), 'anchor'), card('Overdue follow-ups now', sum(rows, 'f'), sum(rows, 'f') ? 'bad' : '')],
        chart: { title: 'Top 10 by order value', key: 'v', fmt: U.inr },
        tables: [{ rows: rows, cols: [txt('k', 'Person'), num('c', 'Calls made'), num('e', 'Enquiries'), num('q', 'Quotations sent'), num('a', 'Quotations accepted'), num('o', 'Orders'), money('v', 'Order value'), num('f', 'Overdue follow-ups now')] }],
        notes: ['Enquiries, quotations, orders and follow-ups are credited to the person the hotel / customer is assigned to. “Calls made” counts the person who made the call.', 'Overdue follow-ups are as of today and do not depend on the period.', all ? 'People with nothing to show are left out. “Unassigned” holds records of hotels with no one assigned.' : 'You see your own row. Calls other people made on your hotels are listed in Call activity.'] };
    } },

    calls: { t: 'Call activity', d: 'Calls made in the period, by the person who made them (entered in the CRM, not phone-system records)', by: 'Called by', find: 'Search name…', run: function () {
      var dur = function (v) { if (v === null || v === undefined) return '—'; var h = Math.floor(v / 3600), m = Math.floor(v % 3600 / 60), sec = Math.round(v % 60); return (h ? h + 'h ' : '') + m + 'm ' + U.pad(sec, 2) + 's'; };
      var c = s.calls.filter(function (x) { return inR(day(x.callAt)) && picked(x.ownerId) && hit(uname(x.ownerId)); });
      var timed = function (a) { return a.filter(function (x) { return U.n(x.durationSec) > 0; }); };
      var level = function (a, v) { return a.filter(function (x) { return x.interest === v; }).length; };
      var g = U.groupBy(c, function (x) { return uname(x.ownerId); });
      var rows = Object.keys(g).map(function (k) {
        var a = g[k], con = a.filter(function (x) { return Svc.isConnected(x.outcome); }).length, t = timed(a);
        var r = { k: k, n: a.length, con: con, no: a.length - con, p: rate(con, a.length), hot: level(a, 'Hot'), warm: level(a, 'Warm'), cold: level(a, 'Cold'), tn: t.length, dur: t.length ? sum(t, function (x) { return U.n(x.durationSec); }) : null };
        r.nr = r.n - r.hot - r.warm - r.cold; return r;
      }).sort(U.by('n', 'desc'));
      var con = sum(rows, 'con'), t = timed(c);
      var outcomes = Svc.CALL_OUTCOMES.concat(c.map(function (x) { return x.outcome; })).filter(function (o, i, a) { return a.indexOf(o) === i && c.some(function (x) { return x.outcome === o; }); });
      var orows = outcomes.map(function (o) {
        var r = { k: o || 'Not recorded', as: Svc.isConnected(o) ? 'Connected' : 'Not connected', n: c.filter(function (x) { return x.outcome === o; }).length };
        rows.forEach(function (p, i) { r['p' + i] = g[p.k].filter(function (x) { return x.outcome === o; }).length; });
        return r;
      });
      return {
        cards: [card('Calls', c.length), card('Connected', con + (c.length ? ' (' + rate(con, c.length) + '%)' : ''), 'good'), card('Not connected', c.length - con), card('Total duration entered', dur(t.length ? sum(t, function (x) { return U.n(x.durationSec); }) : null), 'anchor'), card('Calls with a duration', t.length + ' of ' + c.length)],
        chart: { title: 'Top 10 by number of calls', key: 'n' },
        tables: [
          { rows: rows, cols: [txt('k', 'Person'), num('n', 'Calls'), num('con', 'Connected'), num('no', 'Not connected'), pct('p', 'Connected %', function (rs) { return rate(sum(rs, 'con'), sum(rs, 'n')); }), num('hot', 'Interest: Hot'), num('warm', 'Interest: Warm'), num('cold', 'Interest: Cold'), num('nr', 'Interest not recorded'), num('tn', 'Calls with a duration'), num('dur', 'Total duration', { f: dur, x: function (v) { return v === null ? '' : dur(v); } })] },
          { title: 'Call outcomes', rows: orows, cols: [txt('k', 'Outcome'), txt('as', 'Counted as'), num('n', 'All calls')].concat(rows.map(function (p, i) { return num('p' + i, p.k); })) }
        ],
        notes: ['Duration is what the caller typed in. “—” means no duration was entered; it does not mean the call took no time.', 'Interest is only recorded on some calls; the rest are counted under “not recorded”.'] };
    } },

    followups: { t: 'Follow-ups on time', d: 'Follow-ups whose due date falls in the period', find: 'Search name, hotel or note…', run: function () {
      var f = s.followUps.filter(function (x) { return inR(x.dueDate) && x.status !== 'Cancelled' && mine(x) && hit(uname(custOwner(x)), cname(x), x.note || ''); });
      var kind = function (x) { if (x.status === 'Done') return day(x.doneAt) <= x.dueDate ? 'ot' : 'lt'; return x.dueDate < U.today() ? 'od' : 'nd'; };
      var tally = function (a) { var r = { n: a.length, ot: 0, lt: 0, od: 0, nd: 0 }; a.forEach(function (x) { r[kind(x)]++; }); r.p = rate(r.ot, r.ot + r.lt + r.od); return r; };
      var g = U.groupBy(f, function (x) { return uname(custOwner(x)); });
      var rows = Object.keys(g).map(function (k) { return Object.assign({ k: k }, tally(g[k])); }).sort(U.by('n', 'desc'));
      var all = tally(f);
      var open = f.filter(function (x) { return x.status !== 'Done'; }).sort(U.by('dueDate')).map(function (x) {
        var late = x.dueDate < U.today() ? daysBetween(x.dueDate, U.today()) : 0;
        return { d: x.dueDate, s: late ? 'Overdue by ' + late + ' day' + (late === 1 ? '' : 's') : x.dueDate === U.today() ? 'Due today' : 'Upcoming', c: cname(x), note: x.note || '', w: uname(custOwner(x)), by: x.ownerId ? uname(x.ownerId) : '—' };
      });
      return {
        cards: [card('Follow-ups', all.n), card('Done on time', all.ot, 'good'), card('Done late', all.lt), card('Overdue', all.od, all.od ? 'bad' : ''), card('Not yet due', all.nd), card('On time', all.p === null ? '—' : all.p + '%', 'anchor')],
        chart: { title: 'Top 10 by number of follow-ups', key: 'n' },
        tables: [
          { rows: rows, cols: [txt('k', 'Assigned to'), num('n', 'Follow-ups'), num('ot', 'Done on time'), num('lt', 'Done late'), num('od', 'Overdue'), num('nd', 'Not yet due'), pct('p', 'On time %', function (rs) { return rate(sum(rs, 'ot'), sum(rs, 'ot') + sum(rs, 'lt') + sum(rs, 'od')); })] },
          { title: 'Still open', rows: open, empty: 'No open follow-ups in this period.', cols: [date('d', 'Due date'), txt('s', 'Status'), txt('c', 'Hotel / customer'), txt('note', 'Note'), txt('w', 'Assigned to'), txt('by', 'Follow-up set for')] }
        ],
        notes: ['On time % = done on time ÷ (done on time + done late + overdue). Follow-ups not yet due are left out of the percentage.', 'Due today and still open counts as “Not yet due”. Cancelled follow-ups are left out.', 'To include upcoming follow-ups, choose a later end date.'] };
    } },

    production: { t: 'Production status & delays', d: 'Batches started in the period, every batch still running, and ordered quantities not yet in production', find: 'Search batch, order, hotel or product…', run: function () {
      var rows = myBatches().filter(function (x) { return inR(x.startDate) || (x.stage !== 'packed' && String(x.startDate || '') <= st.to); }).map(function (x) {
        var late = lateDays(x), done = x.stage === 'packed', cancelled = batchOrder(x).status === 'Cancelled', c = x.completion || {};
        var entered = function (v) { return v === null || v === undefined || v === '' || !done && !U.n(v) ? null : U.n(v); };
        var recorded = c.completedQty !== null && c.completedQty !== undefined && c.completedQty !== '';
        var status = cancelled ? 'Order cancelled' : late === null ? (done ? 'Completed (date unknown)' : 'No expected date') : late > 0 ? (done ? 'Completed late' : 'Running late') : (done ? 'Completed on time' : 'On schedule');
        return { k: x.batchNo, o: batchOrder(x).orderNo || '', c: cname(x), w: uname(custOwner(x)), units: batchUnits(x), s: STAGE[x.stage] || Svc.stageLabel(x.stage), ds: status, sd: x.startDate || '', ed: x.expectedDate || '', cd: doneInfo(x).d, dl: late,
          dr: (x.production || {}).delayReason || (late > 0 ? 'Not recorded' : ''), sh: recorded ? entered(c.shortQty) || 0 : null, dm: recorded ? entered(c.rejectedQty) || 0 : null };
      }).sort(function (a, z) { return (z.dl || 0) - (a.dl || 0); });
      var waiting = notStarted(), n = function (t) { return rows.filter(function (r) { return r.ds === t; }).length; };
      return {
        cards: [card('Batches listed', rows.length), card('Running on schedule', n('On schedule')), card('Running late', n('Running late'), n('Running late') ? 'bad' : ''), card('Completed on time', n('Completed on time'), 'good'), card('Completed late', n('Completed late'), n('Completed late') ? 'bad' : ''), card('Not yet in production', unitText(waiting.reduce(function (m, r) { return addQty(m, r.units); }, {})), waiting.length ? 'anchor' : '')],
        tables: [
          { title: 'Production batches', rows: rows, empty: 'No batches for this period.', cols: [txt('k', 'Batch'), txt('o', 'Order'), txt('c', 'Hotel / customer'), txt('w', 'Assigned to')].concat(unitCols(rows, 'Quantity'), [txt('s', 'Stage'), txt('ds', 'Status'), date('sd', 'Started'), date('ed', 'Expected'), date('cd', 'Completed'), num('dl', 'Days late', { tot: null }), txt('dr', 'Delay reason'), num('sh', 'Short'), num('dm', 'Damaged')]) },
          { title: 'Ordered but not yet in production', rows: waiting, empty: 'Everything ordered is in a batch.', cols: [txt('o', 'Order'), txt('c', 'Hotel / customer'), txt('w', 'Assigned to'), txt('p', 'Product'), txt('unit', 'Unit'), num('ord', 'Ordered', { tot: null }), num('bat', 'In batches', { tot: null }), num('rem', 'Not yet in production', { tot: function (rs) { return unitText(rs.reduce(function (m, r) { return addQty(m, r.units); }, {})); }, f: function (v) { return typeof v === 'number' ? U.fmtNum(v) : v; } }), date('due', 'Expected delivery'), num('od', 'Days overdue', { tot: null })] }
        ],
        notes: ['Days late compares a batch with its own expected date: running batches against today, completed ones against the completion date.', '“Not yet in production” is as of today, for orders confirmed up to the end date. Cancelled and completed orders are left out.', 'Short and Damaged show “—” until the completion quantities are entered on the batch.'] };
    } },

    completion: { t: 'Completed deliveries', d: 'Batches whose delivery was completed in the period, against their expected date', find: 'Search batch, order or hotel…', run: function () {
      var packed = myBatches().filter(function (x) { return x.stage === 'packed'; });
      var undated = packed.filter(function (x) { return !doneInfo(x).d; }).length;
      var rows = packed.filter(function (x) { return inR(doneInfo(x).d); }).map(function (x) {
        var late = lateDays(x), c = x.completion || {}, done = doneInfo(x);
        var entered = function (v) { return v === null || v === undefined || v === '' ? null : U.n(v); };
        var has = entered(c.completedQty) !== null;
        return { k: x.batchNo, o: batchOrder(x).orderNo || x.orderNo || '', c: cname(x), w: uname(custOwner(x)), units: batchUnits(x), ed: x.expectedDate || '', cd: done.d, from: done.from, dl: late, ot: late === null ? '—' : late > 0 ? 'Late' : 'On time',
          cq: entered(c.completedQty), dm: has ? entered(c.rejectedQty) || 0 : null, sh: has ? entered(c.shortQty) || 0 : null, sr: c.shortReason || '' };
      }).sort(U.by('cd', 'desc'));
      var yes = rows.filter(function (r) { return r.ot === 'On time'; }).length, lateN = rows.filter(function (r) { return r.ot === 'Late'; }).length, recorded = rows.filter(function (r) { return r.cq !== null; });
      return {
        cards: [card('Completed batches', rows.length), card('On time', yes, 'good'), card('Late', lateN, lateN ? 'bad' : ''), card('On time %', rate(yes, yes + lateN) === null ? '—' : rate(yes, yes + lateN) + '%', 'anchor'), card('Quantities entered for', recorded.length + ' of ' + rows.length), card('Damaged / short', recorded.length ? sum(recorded, 'dm') + ' / ' + sum(recorded, 'sh') : '—')],
        tables: [{ rows: rows, cols: [txt('k', 'Batch'), txt('o', 'Order'), txt('c', 'Hotel / customer'), txt('w', 'Assigned to')].concat(unitCols(rows, 'Batch quantity'), [date('ed', 'Expected'), date('cd', 'Completed'), txt('from', 'Completion date taken from'), num('dl', 'Days late', { tot: null }), txt('ot', 'Result'), num('cq', 'Completed quantity'), num('dm', 'Damaged'), num('sh', 'Short'), txt('sr', 'Short reason')]) }],
        notes: ['Completion date, in this order: the batch’s Completion date; the delivery date on an old dispatch record; the day it was marked Delivery completed; for the oldest records, the packing date.',
          'Quantities show “—” until they are entered on the batch.' + (undated ? ' ' + undated + ' completed batch(es) have no date at all and are not listed.' : '')] };
    } }
  };
  var ORDER = ['sales', 'products', 'leads', 'pipeline', 'quotes', 'people', 'calls', 'followups', 'production', 'completion'];
  if (!Object.prototype.hasOwnProperty.call(REPORTS, st.r)) st.r = 'sales';   // e.g. a bookmark to a report that was removed

  /* ══ page: filters, one search, cards, chart, tables, notes ═════ */
  UI.tabs(U.qs('#rPick'), ORDER.map(function (k) { return { key: k, label: REPORTS[k].t }; }), st.r, function (k) { st.r = k; st.q = ''; st.sort = {}; st.page = {}; st.size = {}; history.replaceState(null, '', U.url('reports.php', { r: k })); run(); });
  U.qs('#rPick').classList.add('no-print');
  var people = L.users.map(function (u) { return { value: u.id, label: u.name }; }).concat([{ value: NONE, label: 'Unassigned' }]);
  U.qs('#rFilter').innerHTML = '<span class="period-filter-lbl">Period</span><div class="period-filter-pills">' + [['mtd', 'This month'], ['q', 'Last 90 days'], ['fy', 'This FY'], ['all', 'All']].map(function (p) { return '<a href="#" class="pill-link" data-p="' + p[0] + '">' + p[1] + '</a>'; }).join('') + '</div>' +
    '<div class="period-custom"><input type="date" class="pill-select" id="rf" value="' + st.from + '" aria-label="From"><span class="period-custom-lbl">to</span><input type="date" class="pill-select" id="rt" value="' + st.to + '"' + (st.from ? ' min="' + st.from + '"' : '') + ' aria-label="To"></div>' +
    (Auth.can('records.all') ? '<div class="rep-person"><span class="period-filter-lbl" id="roLbl">Assigned to</span><select class="pill-select" id="ro" aria-label="Person">' + UI.opts(people, '', 'All people') + '</select></div>' : '');
  U.qs('#rFilter').addEventListener('click', function (e) {
    var p = e.target.closest('[data-p]'); if (!p) return; e.preventDefault(); var d = new Date();
    st.to = U.today(); st.from = { mtd: U.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), q: U.addDays(U.today(), -89), fy: fyStart, all: '2000-01-01' }[p.dataset.p];
    U.qs('#rf').value = st.from; U.qs('#rt').value = st.to; U.qs('#rt').min = st.from; st.page = {}; run();
  });
  U.qs('#rFilter').addEventListener('change', function (e) {
    if (e.target.id === 'ro') st.owner = e.target.value;
    else if (e.target.id === 'rf') {
      var rfVal = U.qs('#rf').value || '2000-01-01';
      st.from = rfVal;
      U.qs('#rt').min = rfVal;
      if (U.qs('#rt').value && U.qs('#rt').value < rfVal) {
        U.qs('#rt').value = rfVal;
        st.to = rfVal;
        UI.toast('End date adjusted to match start date', 'warn');
      }
    } else if (e.target.id === 'rt') {
      var rtVal = U.qs('#rt').value || U.today();
      if (st.from && rtVal < st.from) {
        U.qs('#rt').value = st.from;
        st.to = st.from;
        return UI.toast('End date cannot be earlier than start date', 'warn');
      }
      st.to = rtVal;
    }
    st.page = {}; run();
  });

  function markPeriod() {
    var d = new Date(), t = U.today(), map = { mtd: U.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), q: U.addDays(t, -89), fy: fyStart, all: '2000-01-01' }, found = null;
    if (st.to === t) Object.keys(map).forEach(function (k) { if (map[k] === st.from) found = k; });
    U.qsa('#rFilter [data-p]').forEach(function (a) { a.classList.toggle('active', a.dataset.p === found); });
    U.qs('#rFilter .period-custom').classList.toggle('active', !found);
  }

  var current = null;   // what is on screen; print and export use exactly this
  var personText = function () {
    var R = REPORTS[st.r];
    if (!Auth.can('records.all')) return 'Records you can see';
    return (R.by || 'Assigned to') + ': ' + (!st.owner ? 'all people' : st.owner === NONE ? 'Unassigned' : uname(st.owner));
  };
  var periodText = function () { return U.fmtDate(st.from) + ' – ' + U.fmtDate(st.to); };
  var sorted = function (t, i) {
    var so = st.sort[i]; if (!so) return t.rows;
    return t.rows.slice().sort(U.by(function (r) { var v = r[so.k]; return v === null || v === undefined ? (so.dir === 'asc' ? Infinity : -Infinity) : v; }, so.dir));
  };
  var shown = function (c, v) { return c.f ? c.f(v) : v === null || v === undefined ? '' : String(v); };

  function tableHtml(t, i) {
    var rows = sorted(t, i), size = st.size[i] || SIZES[0], pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(st.page[i] || 1, pages), so = st.sort[i] || {};
    var h = (t.title ? '<h3 class="rep-sub">' + esc(t.title) + '</h3>' : '') + '<div class="table-wrap"><table class="data-table" data-t="' + i + '"><thead><tr>' + t.cols.map(function (c) {
      var ind = so.k === c.k ? '<span class="sort-ind">' + (so.dir === 'desc' ? '▼' : '▲') + '</span>' : '';
      return '<th class="sortable ' + (c.r ? 'r' : '') + '" data-sort="' + c.k + '" tabindex="0">' + esc(c.t) + ind + '</th>';
    }).join('') + '</tr></thead><tbody>';
    if (!rows.length) h += '<tr class="rep-none"><td colspan="' + t.cols.length + '">' + (st.q.trim() ? 'Nothing matches “' + esc(st.q.trim()) + '”.' : esc(t.empty || 'No data for this period. Widen the date range.')) + '</td></tr>';
    // every row is in the page (so printing shows all of them); the screen shows one page at a time
    rows.forEach(function (r, n) { h += '<tr' + (n < (page - 1) * size || n >= page * size ? ' class="pg-off"' : '') + '>' + t.cols.map(function (c) { return '<td class="' + (c.r ? 'r' : '') + '">' + esc(shown(c, r[c.k])) + '</td>'; }).join('') + '</tr>'; });
    h += '</tbody>';
    if (rows.length && t.cols.some(function (c) { return c.tot; })) h += '<tbody class="rep-total"><tr>' + t.cols.map(function (c, n) { return '<td class="' + (c.r ? 'r' : '') + '">' + (n === 0 ? 'Total' : c.tot ? esc(shown(c, total(c, rows))) : '') + '</td>'; }).join('') + '</tr></tbody>';
    h += '</table></div>';
    if (rows.length) h += pagerHtml(i, rows.length, size, page, pages);
    return h;
  }

  function pagerHtml(i, count, size, page, pages) {
    var btn = function (to, label, off, extra) { return '<button type="button" data-pg="' + i + ':' + to + '"' + (off ? ' disabled' : '') + (extra || '') + '>' + label + '</button>'; };
    var range = ((page - 1) * size + 1) + '–' + Math.min(page * size, count) + ' of ' + count;
    var first = Math.max(1, Math.min(page - 2, pages - 4)), nums = '';   // up to five page numbers around the current one
    for (var p = first; p <= Math.min(pages, first + 4); p++) nums += btn(p, p, false, p === page ? ' class="active" aria-current="page"' : '');
    return '<div class="pager no-print"><span>Showing ' + range + '</span><span class="rep-pg"><label>Rows per page <select data-size="' + i + '">' + UI.opts(SIZES, size, null) + '</select></label>' +
      '<span class="pg-btns">' + btn(page - 1, '‹ Previous', page <= 1) + nums + btn(page + 1, 'Next ›', page >= pages) + '</span></span></div>';
  }

  function body() {
    var R = REPORTS[st.r], out = current = R.run();
    var h = '<div class="rep-kpis">' + out.cards.map(function (c) { return '<div class="rep-kpi ' + c[2] + '"><div><div class="rep-kpi-lbl">' + esc(c[0]) + '</div><div class="rep-kpi-val">' + esc(c[1]) + '</div></div></div>'; }).join('') + '</div>';
    var main = out.tables[0];
    if (out.chart && main.rows.length) h += '<div class="card chart-card no-print-break"><h3 class="rep-chart-title">' + esc(out.chart.title) + '</h3>' + UI.hbars(main.rows.slice().sort(U.by(out.chart.key, 'desc')).slice(0, 10).map(function (r) { return { label: String(r.k), value: r[out.chart.key] }; }), out.chart.fmt) + '</div>';
    h += out.tables.map(tableHtml).join('');
    h += '<div class="rep-notes"><strong>How to read this report</strong><ul>' + out.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
    U.qs('#rBody').innerHTML = h;
  }

  function run() {
    sessionStorage.setItem('ista.rep.from', st.from); sessionStorage.setItem('ista.rep.to', st.to); sessionStorage.setItem('ista.rep.toToday', st.to === U.today() ? '1' : '0');
    markPeriod();
    var R = REPORTS[st.r];
    if (U.qs('#roLbl')) U.qs('#roLbl').textContent = R.by || 'Assigned to';
    U.qs('#rOut').innerHTML = '<div class="section-head rep-head"><div><h2>' + esc(R.t) + '</h2><p>' + esc(R.d) + '</p><p class="rep-scope">' + esc(periodText() + ' · ' + personText()) + '<span id="rQ"></span></p></div></div>' +
      '<div class="filter-strip no-print"><div class="fs-search"><input type="search" id="rSearch" placeholder="' + esc(R.find) + '" value="' + esc(st.q) + '" aria-label="Search this report"></div><div class="fs-right">' +
      (Auth.can('reports.export') ? '<button type="button" class="btn-secondary btn-sm" data-export="csv">⬇ CSV</button><button type="button" class="btn-secondary btn-sm" data-export="xlsx">⬇ XLSX</button>' : '') + '</div></div><div id="rBody"></div>';
    body(); scopeLine();
  }
  var scopeLine = function () { U.qs('#rQ').textContent = st.q.trim() ? ' · Search: “' + st.q.trim() + '”' : ''; };

  /* ── export: exactly what is on screen (all pages), with the period, filters, summary and totals ── */
  function sheet(t, i) {
    var rows = sorted(t, i), val = function (c, v) { if (c.x) return c.x(v); return v === null || v === undefined ? '' : v; };
    var out = [t.cols.map(function (c) { return c.t; })].concat(rows.map(function (r) { return t.cols.map(function (c) { return val(c, r[c.k]); }); }));
    if (rows.length && t.cols.some(function (c) { return c.tot; })) out.push(t.cols.map(function (c, n) { return n === 0 ? 'Total' : c.tot ? val(c, total(c, rows)) : ''; }));
    return out;
  }
  function about() {
    var R = REPORTS[st.r];
    return [['Report', R.t], ['What it shows', R.d], ['Period', periodText()], ['Filter', personText()], ['Search', st.q.trim() || 'none'], ['Exported on', U.fmtDate(U.today())], []]
      .concat([['Summary']], current.cards.map(function (c) { return [c[0], c[1]]; }), [[], ['How to read']], current.notes.map(function (n) { return [n]; }));
  }
  function exportReport(kind) {
    var name = 'ista_report_' + st.r + '_' + U.today();
    if (kind === 'xlsx') {
      return U.needXLSX().then(function () {
        var wb = XLSX.utils.book_new();
        current.tables.forEach(function (t, i) { XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet(t, i)), (t.title || 'Report').replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31)); });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(about()), 'About this report');
        XLSX.writeFile(wb, name + '.xlsx');
      }, UI.fail);
    }
    var lines = about();
    current.tables.forEach(function (t, i) { lines = lines.concat([[], [t.title || 'Report']], sheet(t, i)); });
    var cell = function (v) { v = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    U.download(name + '.csv', '﻿' + lines.map(function (r) { return r.map(cell).join(','); }).join('\r\n'), 'text/csv;charset=utf-8');
  }

  var out = U.qs('#rOut');
  out.addEventListener('input', U.debounce(function (e) { if (e.target.id === 'rSearch') { st.q = e.target.value; st.page = {}; body(); scopeLine(); } }, 180));
  var sortBy = function (th) {
    var i = th.closest('table').dataset.t, k = th.dataset.sort, so = st.sort[i];
    st.sort[i] = { k: k, dir: so && so.k === k && so.dir === 'asc' ? 'desc' : 'asc' }; body();
  };
  out.addEventListener('change', function (e) { if (e.target.matches('select[data-size]')) { var n = e.target.dataset.size; st.size[n] = +e.target.value; st.page[n] = 1; body(); } });
  out.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('th[data-sort]')) sortBy(e.target); });
  out.addEventListener('click', function (e) {
    var th = e.target.closest('th[data-sort]'); if (th) return sortBy(th);
    var pg = e.target.closest('[data-pg]'); if (pg && !pg.disabled) { var p = pg.dataset.pg.split(':'); st.page[p[0]] = +p[1]; return body(); }
    var ex = e.target.closest('[data-export]'); if (ex) exportReport(ex.dataset.export);
  });
  run();
});
