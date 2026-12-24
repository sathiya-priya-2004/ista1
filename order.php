<?php
$current = 'orders'; $pageTitle = 'Order'; $perm = 'orders.view';
$crumbs = array('Orders' => 'orders.php', 'Order' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="ord"></div>
<?php $pageScript = array('prodkit', 'order'); require __DIR__ . '/includes/footer.php'; ?>
