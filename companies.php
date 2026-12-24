<?php
$current = 'companies'; $pageTitle = 'Hotels'; $pageSub = 'Hotels and their contacts, phones, billing & delivery addresses';
$perm = 'companies.view'; $crumbs = array('Sales' => '', 'Hotels' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="kpi-grid kpi-grid-clients" id="coKpis"></div>
<div id="coTable"></div>
<?php $pageScript = 'companies'; require __DIR__ . '/includes/footer.php'; ?>
