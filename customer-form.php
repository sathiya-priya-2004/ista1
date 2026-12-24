<?php
$current = 'leads'; $pageTitle = 'Customer'; $pageSub = '';
$perm = 'leads.view'; $crumbs = array('Sales' => '', 'Customers' => 'leads.php', 'Customer' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="custRel"></div>
<form id="custForm" novalidate></form>
<?php $pageScript = 'customer-form'; require __DIR__ . '/includes/footer.php'; ?>
