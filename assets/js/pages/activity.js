/* ISTA — Activity / audit log */
App.page(async function () {
  var L = await UI.lookups();
  var links = { lead: function (a) { return U.url('customer-form.php', { id: a.entityId }); }, company: function (a) { return U.url('company.php', { id: a.entityId }); }, enquiry: function (a) { return U.url('enquiry.php', { id: a.entityId }); },
    quotation: function (a) { return U.url('quotation.php', { id: a.entityId }); }, order: function (a) { return U.url('order.php', { id: a.entityId }); }, production: function (a) { return U.url('production.php', { tab: 'all', open: a.entityId }); }, dispatch: function (a) { return U.url('dispatch.php', { tab: 'list', open: a.entityId }); } };
  var rows = (await DB.list('activity')).map(function (a) { return Object.assign({}, a, { companyName: (L.companyMap[Svc.custKey(a)] || {}).name || '' }); }).sort(U.by('at', 'desc'));
  var ents = Array.from(new Set(rows.map(function (r) { return r.entity; }))).filter(Boolean).sort();
  UI.table(U.qs('#aT'), { id: 'activity', rows: rows, pageSize: 50, exportName: 'ista_activity', dateKey: 'at', dateLabel: 'When', searchKeys: ['summary', 'userName', 'companyName', 'action'],
    filters: [{ key: 'entity', label: 'Module', options: ents.map(function (e) { return { value: e, label: U.titleCase(e) }; }) }, { key: 'userId', label: 'User', options: L.users.map(function (u) { return { value: u.id, label: u.name }; }) },
      { key: 'action', label: 'Action', options: function () { return Array.from(new Set(rows.map(function (r) { return r.action; }))).filter(Boolean).sort(); } }],
    rowCls: function (a) { return /override|wipe|delete|merge/.test(a.action) ? 'row-dup' : ''; },
    columns: [{ key: 'at', label: 'When', render: function (a) { return U.fmtDT(a.at) + '<span class="sub">' + U.ago(a.at) + '</span>'; } },
      { key: 'userName', label: 'User' }, { key: 'entity', label: 'Module', render: function (a) { return '<span class="tag">' + U.esc(U.titleCase(a.entity)) + '</span><span class="sub">' + U.esc(a.action) + '</span>'; } },
      { key: 'summary', label: 'What happened', render: function (a) { var l = links[a.entity] && a.entityId && a.action !== 'delete' ? links[a.entity](a) : null; return (l ? '<a href="' + l + '">' : '') + U.esc(a.summary) + (l ? '</a>' : ''); } },
      { key: 'companyName', label: 'Company' }], empty: UI.empty('🕘', 'No activity yet', '') });
});
