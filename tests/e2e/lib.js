const { launch, sleep } = require('./cdp');
const B = process.env.BASE || 'http://127.0.0.1:8099';
async function start(user = 'admin', pass = 'admin123', port) {
  const b = await launch(port);
  await b.goto(B + '/login.php');
  await b.waitFor('#loginForm:not([hidden])');
  await b.set('#lu', user); await b.set('#lp', pass);
  await b.click('#loginForm button[type=submit]'); await b.sleep(1500);
  b.B = B;
  b.dump = async (label) => { console.log('--', label, 'toasts:', JSON.stringify(await b.toasts()), 'logs:', JSON.stringify(b.logs.splice(0))); };
  b.errs = async (sel = '.field-err') => b.eval(`[...document.querySelectorAll('${sel}')].filter(e=>e.textContent.trim()).map(e=>{const f=e.closest('.form-field');const l=f&&f.querySelector('label');return (l?l.textContent.trim():'?')+': '+e.textContent.trim()})`);
  return b;
}
module.exports = { start, sleep, B };
