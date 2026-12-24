/* ISTA — Quotation register */
App.page(async function () {
  var L = await UI.lookups(), cfg = await DB.settings();
  UI.actions([{ label: '+ New quotation', cls: 'btn-primary', perm: 'quotations.create', onClick: pickEnquiry }]);
  var enqs = await DB.list('enquiries'), emap = {}; enqs.forEach(function (e) { emap[e.id] = e; });
  var rows = Auth.scope(await DB.list('quotations'), 'ownerId', cfg).map(function (q) {
    var r = Svc.latestRev(q), co = L.companyMap[Svc.custKey(q)] || {};
    var bill = (co.addresses || []).find(function (a) { return a.id === q.billingAddrId; });
    var sent = q.revisions.filter(function (x) { return x.sentAt; }).pop();
    return Object.assign({}, q, { companyName: co.name || '—', enqNo: (emap[q.enquiryId] || {}).enqNo || '', value: Svc.calcQuote(r, Svc.isInterState(bill, cfg)).total,
      lastSent: sent ? sent.sentAt : '', validTill: sent ? U.addDays(U.ymd(sent.sentAt), U.n(sent.validityDays) || 15) : '' });
  }).sort(U.by('createdAt', 'desc'));
  var k = function (lbl, v, sub, cls) { return '<div class="kpi-card ' + (cls || '') + '"><div class="kpi-label">' + lbl + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
  var byS = function (st) { return rows.filter(function (r) { return st.indexOf(r.status) >= 0; }); };
  U.qs('#qKpis').innerHTML = k('Drafts', byS(['Draft']).length, U.inr(U.sum(byS(['Draft']), 'value'), true)) + k('Awaiting customer', byS(['Sent', 'Revised']).length, U.inr(U.sum(byS(['Sent', 'Revised']), 'value'), true), 'warn') +
    k('Accepted', byS(['Accepted']).length, U.inr(U.sum(byS(['Accepted']), 'value'), true), 'good') + k('Win rate', U.pct(byS(['Accepted']).length, byS(['Accepted', 'Rejected']).length) + '%', 'accepted ÷ decided');
  UI.table(U.qs('#qTable'), {
    id: 'quotations', rows: rows, exportName: 'ista_quotations', dateKey: 'createdAt', dateLabel: 'Created',
    initial: U.param('st') === 'open' ? { f: { status: '__open' } } : undefined,
    searchKeys: ['quoteNo', 'companyName', 'enqNo', 'orderNo', 'acceptedBy'],
    filters: [{ key: 'status', label: 'Status', options: [{ value: '__open', label: 'Open (draft/sent/revised)' }].concat(Svc.QUOTE_SUB.map(function (x) { return { value: x, label: x }; })), test: function (r, v) { return v === '__open' ? ['Draft', 'Sent', 'Revised'].indexOf(r.status) >= 0 : r.status === v; } },
      { key: 'ownerId', label: 'Assigned To', options: function () { return L.users.map(function (u) { return { value: u.id, label: u.name }; }); } }],
    columns: [
      { key: 'quoteNo', label: 'Quotation', render: function (r) { return '<span class="code">' + U.esc(r.quoteNo) + '</span> <span class="tag">R' + r.currentRev + '</span><span class="sub">' + U.fmtDate(r.createdAt) + '</span>'; } },
      { key: 'companyName', label: 'Company', render: function (r) { return '<strong>' + U.esc(r.companyName) + '</strong><span class="sub mono">' + U.esc(r.enqNo) + '</span>'; } },
      { key: 'status', label: 'Status', render: function (r) { return UI.badge(r.status) + (r.status === 'Accepted' ? '<span class="sub">R' + r.acceptedRev + ' · ' + U.esc(r.acceptedBy || '') + '</span>' : ''); } },
      { key: 'value', label: 'Value (latest rev.)', cls: 'r', render: function (r) { return U.inr(r.value); } },
      { key: 'lastSent', label: 'Sent', render: function (r) { return r.lastSent ? U.fmtDate(r.lastSent) : '<span class="muted">not sent</span>'; } },
      { key: 'validTill', label: 'Valid till', render: function (r) { if (!r.validTill || ['Accepted', 'Rejected'].indexOf(r.status) >= 0) return '<span class="muted">—</span>'; var d = U.daysFromToday(r.validTill); return '<span style="color:' + (d < 0 ? 'var(--danger)' : d <= 2 ? 'var(--warning)' : 'inherit') + '">' + U.fmtDate(r.validTill) + '</span>' + (d < 0 ? '<span class="sub">expired</span>' : ''); } },
      { key: 'orderNo', label: 'Order', render: function (r) { return r.orderNo ? '<a class="mono" style="font-size:11.5px" href="' + U.url('order.php', { id: r.orderId }) + '">' + U.esc(r.orderNo) + '</a>' : '—'; } },
      { key: 'ownerId', label: 'Assigned To', render: function (r) { return UI.userName(L, r.ownerId); }, csv: function (r) { return (L.userMap[r.ownerId] || {}).name; } }
    ],
    onRow: function (r) { U.go('quotation.php', { id: r.id }); },
    empty: UI.empty('🧾', 'No quotations yet', 'Quotations are created from an enquiry, so product lines and specs carry over.')
  });
  if (U.param('new') && Auth.can('quotations.create')) pickEnquiry();
  async function pickEnquiry() {
    var qd = {}; rows.forEach(function (q) { if (q.status !== 'Rejected') qd[q.enquiryId] = q; });
    var available = Auth.scope(enqs, 'ownerId', cfg).filter(function (e) {
      return !e.isDraft && ['Converted to Order', 'Closed', 'Cancelled'].indexOf(e.status) < 0;
    });
    if (!available.length) {
      return UI.modal({
        title: 'New quotation', size: 'sm', sub: 'Enquiry → Quotation',
        body: '<p style="margin:0 0 10px;font-size:13.5px">Quotations are created from an <strong>enquiry</strong>, so products, quantities and custom specs carry over automatically.</p><p class="muted" style="margin:0;font-size:13px">There are currently no open enquiries waiting for a quotation. Create an enquiry for the customer first.</p>',
        actions: [
          { label: 'Cancel' },
          { label: '+ New enquiry', cls: 'btn-primary', onClick: function () { U.go('enquiry-form.php'); } }
        ]
      });
    }
    var unquoted = available.filter(function (e) { return !qd[e.id]; });
    var list = unquoted.length ? unquoted : available;
    UI.modal({
      title: 'New quotation', size: 'sm', sub: 'Pick the enquiry to quote — its products and specs carry over.',
      body: UI.field({
        k: 'e', label: 'Enquiry', type: 'select', required: true,
        options: list.map(function (e) {
          var q = qd[e.id];
          return { value: e.id, label: e.enqNo.split('/').pop() + ' · ' + ((L.companyMap[Svc.custKey(e)] || {}).name || '') + (q ? ' (' + q.quoteNo + ' · ' + q.status + ')' : '') };
        })
      }),
      actions: [
        { label: 'Cancel' },
        {
          label: 'Create', cls: 'btn-primary', onClick: async function (m) {
            if (!UI.validate(m.body)) return false;
            var enqId = UI.read(m.body).e;
            var existingQ = qd[enqId];
            if (existingQ && existingQ.status === 'Draft') {
              U.go('quotation-form.php', { id: existingQ.id });
              return;
            }
            try {
              var q = await Svc.createQuotation(enqId);
              U.go('quotation-form.php', { id: q.id });
            } catch (ex) {
              if (existingQ) {
                U.go('quotation-form.php', { id: existingQ.id });
              } else {
                UI.fail(ex);
              }
            }
          }
        }
      ]
    });
  }
});
