<?php
$current = 'quotations'; $pageTitle = 'Quotations'; $pageSub = 'Revisions, sending, customer approval and conversion to orders';
$perm = 'quotations.view'; $crumbs = array('Sales' => '', 'Quotations' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="kpi-grid" id="qKpis"></div>
<div id="qTable"></div>
<?php $pageScript = 'quotations'; require __DIR__ . '/includes/footer.php'; ?>
