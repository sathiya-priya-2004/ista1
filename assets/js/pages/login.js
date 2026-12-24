/* ISTA — login + first-run setup */
App.page(async function () {
  var form = U.qs('#loginForm'), setup = U.qs('#setupPanel'), err = U.qs('#loginErr');
  if (Auth.user()) return U.go(U.param('next') || 'index.php');
  var fresh = false;
  // eye button: shows what has been typed so it can be checked; hidden again as soon as the form is sent
  var pw = U.qs('#lp'), eye = U.qs('#lpEye');
  function showPassword(on) {
    pw.type = on ? 'text' : 'password';
    eye.title = on ? 'Hide password' : 'Show password';
    eye.setAttribute('aria-label', eye.title); eye.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  eye.onclick = function () { showPassword(pw.type === 'password'); };
  try { fresh = await Seed.needed(); }
  catch (e) { err.textContent = e.message; err.hidden = false; form.hidden = false; return; }
  if (fresh && Seed.setupAllowed) { setup.hidden = false; }
  else if (fresh) { err.textContent = 'This installation has no users yet. Ask the administrator to run "php bin/seed.php" on the server.'; err.hidden = false; form.hidden = false; }
  else { form.hidden = false; U.qs('#lu').focus(); }

  async function doSetup(withDemo, btn) {
    btn.disabled = true; btn.textContent = withDemo ? 'Setting up demo… (a few seconds)' : 'Setting up…';
    try {
      await Seed.masters();
      if (withDemo) await Seed.demo();
      await Auth.endSession();
      setup.hidden = true; form.hidden = false;
      U.qs('#lu').value = 'admin'; U.qs('#lp').focus();
      UI.toast('Ready. Sign in with the administrator account and change its password.', 'ok', 6000);
    } catch (e) { try { await Auth.endSession(); } catch (x) {} UI.fail(e); btn.disabled = false; }
  }
  U.qs('#setupDemo').onclick = function () { doSetup(true, this); };
  U.qs('#setupEmpty').onclick = function () { doSetup(false, this); };
  form.onsubmit = async function (e) {
    e.preventDefault(); err.hidden = true; showPassword(false);
    var u = U.qs('#lu').value.trim(), p = U.qs('#lp').value;
    if (!u || !p) { err.textContent = 'Enter username and password.'; err.hidden = false; return; }
    var btn = form.querySelector('button[type=submit]'), label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Signing in…';
    try { await Auth.login(u, p); location.replace(U.url(U.param('next') || 'index.php')); }
    catch (ex) {
      err.textContent = ex.status === 401 || ex.status === 403 || ex.status === 429 ? ex.message : 'Sign-in failed: ' + (ex.message || 'unknown error');
      err.hidden = false; U.qs('#lp').select();
      btn.disabled = false; btn.textContent = label;
    }
  };
});
