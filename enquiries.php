<?php
$current = 'enquiries'; $pageTitle = 'Enquiries'; $pageSub = 'Customer requirements — products, custom specifications and reference images';
$perm = 'enquiries.view'; $crumbs = array('Sales' => '', 'Enquiries' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="enq-stats" id="enqStats"></div>
<div id="enqTable"></div>
<?php $pageScript = 'enquiries'; require __DIR__ . '/includes/footer.php'; ?>
