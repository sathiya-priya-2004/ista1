<?php
$current = 'quotations'; $pageTitle = 'Quotation builder'; $perm = 'quotations.view';
$crumbs = array('Sales' => '', 'Quotations' => 'quotations.php', 'Builder' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="form-layout"><div id="qb"></div><aside class="summary-col" id="qSum"></aside></div>
<?php $pageScript = 'quotation-form'; require __DIR__ . '/includes/footer.php'; ?>
