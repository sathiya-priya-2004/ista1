<?php
$t = isset($_GET['tab']) ? $_GET['tab'] : '';
$current = 'orders';
$pageTitle = 'Dispatch history'; $pageSub = 'Read-only record of shipments, LR copies, delivery status and feedback from before dispatch left the workflow';
$perm = 'dispatch.view'; $crumbs = array('Orders' => 'orders.php', 'Dispatch history' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="kpi-grid" id="dKpis"></div>
<div id="dTabs"></div>
<div id="dBody"></div>
<?php $pageScript = array('prodkit', 'dispatch'); require __DIR__ . '/includes/footer.php'; ?>
