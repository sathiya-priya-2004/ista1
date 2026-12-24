<?php
$t = isset($_GET['tab']) ? $_GET['tab'] : '';
$current = $t === 'users' ? 'users' : ($t === 'backup' ? 'backup' : 'settings');
$pageTitle = 'Settings'; $pageSub = 'Company profile, numbering, masters, users, roles and backups';
$perm = 'dashboard.view'; $crumbs = array('Settings' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="sTabs"></div>
<div id="sBody"></div>
<?php $pageScript = 'settings'; require __DIR__ . '/includes/footer.php'; ?>
