<?php
$current = 'reports'; $pageTitle = 'Reports'; $pageSub = 'Track sales, calls, production and business performance';
$perm = 'reports.view'; $crumbs = array('Reports' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="rPick"></div>
<div class="period-filter no-print" id="rFilter"></div>
<div id="rOut"></div>
<?php $pageScript = 'reports'; require __DIR__ . '/includes/footer.php'; ?>
