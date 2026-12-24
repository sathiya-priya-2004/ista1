/* ISTA — Hotel edit: the shared Customer / Hotel form (hotels are created only by converting a customer — see Leadflow.convertToHotel) */
App.page(async function () {
  var id = U.param('id'), c = id ? await DB.get('companies', id) : null;
  if (!id) { UI.toast('Hotels are created by converting a customer. Open Customers and use “Convert to Hotel”.', 'warn', 6000); return setTimeout(function () { U.go('leads.php'); }, 900); }
  if (!c) { U.qs('#coForm').innerHTML = UI.empty('🔍', 'Hotel not found', 'It may have been merged or deleted.', '<a class="btn-secondary" href="' + U.url('companies.php') + '">Back to hotels</a>'); return; }
  if (!Auth.can('companies.edit')) return UI.denied();
  var L = await UI.lookups();
  UI.setTitle('Edit ' + c.name, '<span class="mono">' + U.esc(c.code) + '</span>');
  CustomerForm.mount(U.qs('#coForm'), {
    rec: c, label: 'Hotel', L: L, isNew: false, cancelHref: U.url('company.php', { id: id }),
    statusOptions: ['Active', 'Inactive'],
    save: async function (d) {
      await Svc.saveCompany(d, id);
      UI.toast('Hotel saved', 'ok');
      setTimeout(function () { U.go('company.php', { id: id }); }, 350);
    }
  });
});
