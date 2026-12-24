<?php
$current = 'orders'; $pageTitle = 'Orders'; $pageSub = 'Confirmed sales orders — batch, production and delivery status';
$perm = 'orders.view'; $crumbs = array('Orders' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="kpi-grid" id="oKpis"></div>
<div id="oTable"></div>
<?php $pageScript = 'orders'; require __DIR__ . '/includes/footer.php'; ?>
