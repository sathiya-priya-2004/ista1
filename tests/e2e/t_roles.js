// Settings > Users > Manage roles: table columns, add a role, edit (rename) it, see it in the user form, protected Admin, delete (scratch DB only; run bin/migrate.php on it first)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const names = (b) => b.eval("Object.keys(Auth.ROLES).map(k=>Auth.ROLES[k].label).join('|')");
(async () => {
  const b = await start();
  try {
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(2000);
    ok(await b.eval("[...document.querySelectorAll('#pageActions button')].some(x=>/Manage roles/.test(x.textContent))"), 'Users tab has a Manage roles button');
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(1800); await b.clickText('#pageActions button', 'Manage roles'); await b.sleep(600);
    const head = await b.eval("[...document.querySelectorAll('.prod-modal thead th')].map(x=>x.textContent.trim()).join('|')");
    ok(/Role name\|Assigned users\|Status/.test(head), 'table columns: ' + head);
    const adminRow = await b.eval("[...document.querySelectorAll('.prod-modal tbody tr')].find(r=>/Admin/.test(r.innerText)).innerText");
    ok(/Default/.test(adminRow) && !/Delete/.test(adminRow), 'the Admin role is marked Default and has no Delete button');
    await b.clickText('.prod-modal-foot button', '+ Add new role'); await b.sleep(900);
    ok(await b.eval("!!document.querySelector('#rp [data-perm=\"orders.view\"]') && !!document.querySelector('#rf [data-k=active]')"), 'the Add role form has permissions and a status');
    await b.set('#rf [data-k=label]', 'Store Keeper'); await b.set('#rf [data-k=desc]', 'Checks stock');
    await b.eval("document.querySelector('#rp [data-perm=\"orders.view\"]').click(); document.querySelector('#rp [data-perm=\"production.view\"]').click();");
    await b.clickText('.prod-modal-foot button', 'Add role'); await b.sleep(2500);
    ok(/Store Keeper/.test(await names(b)), 'the new role appears after saving: ' + await names(b));
    const key = await b.eval("Object.keys(Auth.ROLES).find(k=>Auth.ROLES[k].label==='Store Keeper')");
    ok(await b.eval(`Auth.roleCan('${key}','orders.view') && Auth.roleCan('${key}','production.view') && !Auth.roleCan('${key}','orders.create')`), 'it has exactly the permissions that were ticked');
    // edit: rename + switch off
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(1800); await b.clickText('#pageActions button', 'Manage roles'); await b.sleep(600);
    await b.eval(`document.querySelector('[data-redit="${key}"]').click()`); await b.sleep(900);
    ok(await b.eval("document.querySelector('#rp [data-perm=\"orders.view\"]').checked"), 'the edit form shows its saved permissions');
    await b.set('#rf [data-k=label]', 'Stores Manager'); await b.set('#rf [data-k=active]', '0');
    await b.clickText('.prod-modal-foot button', 'Save role'); await b.sleep(2500);
    ok(/Stores Manager/.test(await names(b)) && !/Store Keeper/.test(await names(b)), 'renaming works everywhere (new name in the list)');
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(1800); await b.clickText('#pageActions button', 'Add user'); await b.sleep(700);
    ok(!(await b.eval("[...document.querySelector('#uf [data-k=role]').options].some(o=>/Stores Manager/.test(o.text))")), 'an inactive role is not offered for a new user');
    await b.clickText('.prod-modal-foot button', 'Cancel'); await b.sleep(400);
    // delete
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(1800); await b.clickText('#pageActions button', 'Manage roles'); await b.sleep(600);
    await b.eval(`document.querySelector('[data-rdel="${key}"]').click()`); await b.sleep(600);
    await b.eval("[...document.querySelectorAll('.prod-modal-foot button')].filter(x=>/^Delete$/.test(x.textContent.trim())).pop().click()"); await b.sleep(2500);
    ok(!/Stores Manager/.test(await names(b)), 'deleting an unused role removes it');
    // a role with users cannot be deleted
    await b.goto(b.B + '/settings.php?tab=users'); await b.sleep(1800); await b.clickText('#pageActions button', 'Manage roles'); await b.sleep(600);
    await b.eval("document.querySelector('[data-rdel=\"sales\"]').click()"); await b.sleep(700);
    ok(/Reassign/.test((await b.toasts()).join(' ')) && /Sales/.test(await names(b)), 'a role that users have shows a warning and stays');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
