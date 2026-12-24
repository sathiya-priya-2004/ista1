<?php
$current = 'companies'; $pageTitle = 'Hotel'; $pageSub = '';
$perm = 'companies.view'; $crumbs = array('Sales' => '', 'Hotels' => 'companies.php', 'Edit' => null);
require __DIR__ . '/includes/header.php';
?>
<form id="coForm" novalidate></form>
<?php $pageScript = 'company-form'; require __DIR__ . '/includes/footer.php'; ?>
