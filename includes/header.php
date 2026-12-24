<?php
/**
 * ISTA — page shell.
 * Expects: $current, $pageTitle, optional $pageSub, $crumbs, $perm, $pageScript, $bare
 */
require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/functions.php';

$current   = isset($current) ? $current : 'overview';
$pageTitle = isset($pageTitle) ? $pageTitle : 'Overview';
$pageSub   = isset($pageSub) ? $pageSub : '';
$crumbs    = isset($crumbs) ? $crumbs : array();
$perm      = isset($perm) ? $perm : 'dashboard.view';
$bare      = !empty($bare);   // login page: no topbar

// Identify the signed-in user from the server session. Pages other than the login page need one.
$authUser = null; $appFlags = new stdClass();
try {
    $authUser = Auth::user();
    if (!$bare && !$authUser) {
        $next = basename($_SERVER['SCRIPT_NAME']) . (!empty($_SERVER['QUERY_STRING']) ? '?' . $_SERVER['QUERY_STRING'] : '');
        header('Location: ' . base_url('login.php') . '?next=' . rawurlencode($next));
        exit;
    }
    if ($authUser) $appFlags = Repository::flags();
} catch (DbUnavailable $e) {
    http_response_code(503);
    header('Retry-After: 30');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Temporarily unavailable</title></head>'
       . '<body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;color:#1f2937"><h1 style="font-size:20px">The system is temporarily unavailable</h1>'
       . '<p>We could not reach the database. Nothing has been lost — please try again in a minute. If this continues, contact your administrator.</p></body></html>';
    exit;
}
header('Cache-Control: no-store');

function nav_is_active($item, $current) {
    if ($item['key'] === $current) return true;
    if (!empty($item['alias']) && in_array($current, $item['alias'], true)) return true;
    if (!empty($item['children'])) {
        foreach ($item['children'] as $c) { if ($c['key'] === $current) return true; }
    }
    return false;
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title><?= e($pageTitle) ?> · <?= e(APP_NAME) ?></title>
  <link rel="icon" type="image/png" href="<?= e(asset_url('assets/img/favicon.png')) ?>">
  <link rel="stylesheet" href="<?= e(asset_url('assets/vendor/bootstrap.min.css')) ?>">
  <link rel="stylesheet" href="<?= e(asset_url('assets/css/base.css')) ?>">
  <link rel="stylesheet" href="<?= e(asset_url('assets/css/ista.css')) ?>">
  <script>
    window.APP = {
      base: <?= json_encode(base_path()) ?>,
      page: <?= json_encode($current) ?>,
      perm: <?= json_encode($perm) ?>,
      name: <?= json_encode(APP_NAME) ?>,
      version: <?= json_encode(APP_VERSION) ?>,
      logo: <?= json_encode(asset_url('assets/img/ista-logo.png')) ?>,
      csrf: <?= json_encode(Auth::csrf()) ?>,
      user: <?= json_encode(Auth::publicUser($authUser), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>,
      roles: <?= json_encode(Auth::roles()) ?>,
      permissions: <?= json_encode(Auth::permissionGroups()) ?>,
      flags: <?= json_encode($appFlags, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>
    };
  </script>
  <script src="<?= e(asset_url('assets/js/core/util.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/api.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/store.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/files.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/auth.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/ui.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/services.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/masters.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/leadflow.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/contacts.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/callhist.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/callmgr.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/geo.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/customerform.js')) ?>"></script>
  <script src="<?= e(asset_url('assets/js/core/seed.js')) ?>"></script>
</head>
<body class="page-<?= e($current) ?>">
<?php if (!$bare): ?>
<header class="topbar">
  <div class="topbar-inner">
    <button type="button" class="mobile-menu-btn" onclick="toggleMobileNav()" aria-label="Open menu">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
    </button>
    <a href="<?= e(base_url('index.php')) ?>" class="brand">
      <img class="brand-logo-svg" src="<?= e(asset_url('assets/img/ista-logo.png')) ?>" alt="ISTA">
      <div class="brand-text">
        <strong><?= e(APP_NAME) ?></strong>
        <small><?= e(APP_TAGLINE) ?> · <?= e(FY_LABEL) ?></small>
      </div>
    </a>
    <nav class="nav" aria-label="Main">
      <?php foreach (nav_items() as $it): $act = nav_is_active($it, $current); ?>
        <?php if (empty($it['children'])): ?>
          <a href="<?= e(base_url($it['href'])) ?>" data-perm="<?= e($it['perm']) ?>" class="nav-btn <?= $act ? 'active' : '' ?>"><?= e($it['label']) ?></a>
        <?php else: ?>
          <div class="nav-group" data-group="<?= e($it['key']) ?>">
            <button type="button" class="nav-btn <?= $act ? 'active' : '' ?>" aria-haspopup="true" aria-expanded="false" onclick="toggleNavGroup(this, event)"><?= e($it['label']) ?> <span class="chev">▼</span></button>
            <div class="nav-drop" hidden>
              <?php foreach ($it['children'] as $c): ?>
                <a href="<?= e(base_url($c['href'])) ?>" data-perm="<?= e($c['perm']) ?>" class="<?= $c['key'] === $current ? 'active' : '' ?>">
                  <span class="ico"><?= $c['ico'] ?></span><span><strong><?= e($c['label']) ?></strong><small><?= e($c['sub']) ?></small></span>
                </a>
              <?php endforeach; ?>
            </div>
          </div>
        <?php endif; ?>
      <?php endforeach; ?>
    </nav>
    <div class="topbar-right">
      <div class="topsearch">
        <span class="s-ico"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span>
        <input type="search" id="globalSearch" placeholder="Search company, phone…" autocomplete="off" aria-label="Global search">
        <kbd class="s-key" aria-hidden="true">/</kbd>
        <div class="search-results" id="searchResults" hidden></div>
      </div>
      <div class="bell-wrap">
        <button type="button" class="bell-btn" id="bellBtn" aria-label="Notifications">🔔<span class="bell-count" id="bellCount" hidden>0</span></button>
        <div class="bell-menu" id="bellMenu" hidden></div>
      </div>
      <a href="<?= e(base_url('enquiry-form.php')) ?>" class="btn-primary new-enquiry-btn" data-perm="enquiries.create" aria-label="New Enquiry"><span class="new-enquiry-label">+ New Enquiry</span><span class="new-enquiry-icon">+</span></a>

      <div class="user-wrap">
        <button type="button" class="user-chip-btn" onclick="toggleUserMenu(event)" aria-label="Account menu">
          <span class="avatar" id="uAvatar">··</span>
          <div class="user-chip-text"><strong id="uName">…</strong><small id="uRole"></small></div>
          <span class="user-chevron">▾</span>
        </button>
        <div class="user-menu" id="userMenu" hidden>
          <div class="user-menu-head">
            <span class="avatar avatar-lg" id="uAvatar2">··</span>
            <div><strong id="uName2"></strong><small id="uRole2"></small></div>
          </div>
          <div class="user-menu-section">
            <?php foreach (settings_items() as $s): ?>
              <a href="<?= e(base_url($s['href'])) ?>" data-perm="<?= e($s['perm']) ?>" class="user-menu-item <?= $current === $s['key'] ? 'active' : '' ?>"><span class="user-menu-ico"><?= $s['ico'] ?></span><span><?= e($s['label']) ?></span></a>
            <?php endforeach; ?>
          </div>
          <div class="user-menu-section">
            <a href="#" onclick="Auth.logout();return false;" class="user-menu-item user-menu-signout"><span class="user-menu-ico">⏎</span><span>Sign out</span></a>
          </div>
        </div>
      </div>
    </div>
  </div>
</header>

<!-- ── MOBILE NAV DRAWER ───────────────────────────────────── -->
<div class="mobile-nav-backdrop" id="mobileNavBackdrop" hidden onclick="closeMobileNav()"></div>
<aside class="mobile-nav-drawer" id="mobileNavDrawer" hidden aria-label="Navigation menu">
  <div class="mobile-nav-head">
    <img src="<?= e(asset_url('assets/img/ista-logo.png')) ?>" alt="ISTA" style="height:38px;width:auto;">
    <button type="button" class="mobile-nav-close" onclick="closeMobileNav()" aria-label="Close menu">×</button>
  </div>
  <nav class="mobile-nav-list">
    <?php foreach (nav_items() as $ni => $it): ?>
      <?php if (empty($it['children'])): ?>
        <?php if ($ni > 0): ?><div class="mobile-nav-divider"><?= e(strtoupper($it['label'])) ?></div><?php endif; ?>
        <a href="<?= e(base_url($it['href'])) ?>" data-perm="<?= e($it['perm']) ?>" class="mobile-nav-item <?= nav_is_active($it, $current) ? 'active' : '' ?>"><span class="mobile-nav-ico"><?= $it['ico'] ?></span><span><?= e($it['label']) ?></span></a>
      <?php else: ?>
        <div class="mobile-nav-divider"><?= e(strtoupper($it['label'])) ?></div>
        <?php foreach ($it['children'] as $c): ?>
          <a href="<?= e(base_url($c['href'])) ?>" data-perm="<?= e($c['perm']) ?>" class="mobile-nav-item <?= $c['key'] === $current ? 'active' : '' ?>"><span class="mobile-nav-ico"><?= $c['ico'] ?></span><span><?= e($c['label']) ?></span></a>
        <?php endforeach; ?>
      <?php endif; ?>
    <?php endforeach; ?>
  </nav>
  <div class="mobile-nav-divider">SETTINGS</div>
  <nav class="mobile-nav-list">
    <?php foreach (settings_items() as $s): ?>
      <a href="<?= e(base_url($s['href'])) ?>" data-perm="<?= e($s['perm']) ?>" class="mobile-nav-item"><span class="mobile-nav-ico"><?= $s['ico'] ?></span><span><?= e($s['label']) ?></span></a>
    <?php endforeach; ?>
  </nav>
  <div class="mobile-nav-footer">
    <a href="#" onclick="Auth.logout();return false;" class="mobile-nav-item mobile-nav-signout"><span class="mobile-nav-ico">⏎</span><span>Sign out</span></a>
  </div>
</aside>

<main class="page" id="page">
  <?php if (!empty($crumbs)): ?>
    <div class="crumbs"><a href="<?= e(base_url('index.php')) ?>">Home</a>
      <?php foreach ($crumbs as $label => $href): ?>
        <span class="sep">/</span><?php if ($href): ?><a href="<?= e(base_url($href)) ?>"><?= e($label) ?></a><?php else: ?><span><?= e($label) ?></span><?php endif; ?>
      <?php endforeach; ?>
    </div>
  <?php endif; ?>
  <div class="page-header">
    <div class="page-title">
      <h1 id="pageH1"><?= e($pageTitle) ?></h1>
      <p id="pageSub"><?= e($pageSub) ?></p>
    </div>
    <div class="page-actions" id="pageActions"></div>
  </div>
<?php endif; ?>
