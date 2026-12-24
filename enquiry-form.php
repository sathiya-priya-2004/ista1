<?php
$current = 'enquiries'; $pageTitle = 'New Enquiry'; $pageSub = '';
$perm = 'enquiries.view'; $crumbs = array('Sales' => '', 'Enquiries' => 'enquiries.php', 'Form' => null);
require __DIR__ . '/includes/header.php';
?>
<div class="form-layout">
  <form id="enqForm" novalidate></form>
  <aside class="summary-col" id="enqSummary"></aside>
</div>
<?php $pageScript = 'enquiry-form'; require __DIR__ . '/includes/footer.php'; ?>
