<?php
$current = 'login'; $pageTitle = 'Sign in'; $bare = true; $perm = '';
require __DIR__ . '/includes/header.php';
?>
<div class="login-bg">
  <div class="login-card" style="max-width:400px;">
    <img class="login-logo" src="<?= e(asset_url('assets/img/ista-logo.png')) ?>" alt="ISTA">
    <h1>ISTA CRM</h1>
    <p class="login-sub">Sales, production &amp; dispatch — one workspace</p>

    <div id="setupPanel" hidden>
      <div class="alert-strip info" style="margin-bottom:14px;"><span class="as-ico">✨</span><div class="as-body" style="font-size:12.5px;"><strong>First run.</strong><br>Set up the catalogue, roles and users. You can include sample hospitals &amp; hotels that walk through the full workflow, or start empty.</div></div>
      <button type="button" class="btn-primary btn-block" id="setupDemo">Set up with demo data</button>
      <button type="button" class="btn-secondary btn-block" id="setupEmpty" style="margin-top:8px;">Start empty (masters &amp; users only)</button>
      <p class="login-hint">Demo data can be cleared later from Settings → Backup &amp; Restore.</p>
    </div>

    <form id="loginForm" hidden novalidate>
      <div class="login-err" id="loginErr" hidden></div>
      <label>Username<input id="lu" autocomplete="username" required></label>
      <div class="login-pw">
        <label for="lp">Password</label>
        <div class="pw-wrap">
          <input id="lp" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required>
          <button type="button" class="pw-eye" id="lpEye" title="Show password" aria-label="Show password" aria-pressed="false">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="eye-off" d="M4 4l16 16"/></svg>
          </button>
        </div>
      </div>
      <button type="submit" class="btn-primary">Sign in</button>
    </form>
    <p class="login-foot">Secure sign-in · data is stored in the company database</p>
  </div>
</div>
<?php $pageScript = 'login'; require __DIR__ . '/includes/footer.php'; ?>
