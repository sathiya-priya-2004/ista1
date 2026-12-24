<?php
$current = 'activity'; $pageTitle = 'Activity Log'; $pageSub = 'Every create, update, status change, override and import — who and when';
$perm = 'activity.view'; $crumbs = array('Settings' => '', 'Activity Log' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="aT"></div>
<?php $pageScript = 'activity'; require __DIR__ . '/includes/footer.php'; ?>
