<?php
$current = 'production';
$pageTitle = 'Production'; $pageSub = 'Batches through production and delivery';
$perm = 'production.view'; $crumbs = array('Production' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="kpi-grid kpi-grid-prod" id="pKpis"></div>
<div id="pTabs"></div>
<div id="pBody"></div>
<?php $pageScript = array('prodkit', 'production'); require __DIR__ . '/includes/footer.php'; ?>
