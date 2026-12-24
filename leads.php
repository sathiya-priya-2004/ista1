<?php
$current = 'leads'; $pageTitle = 'Customers'; $pageSub = 'Customers, calls and follow-ups in one place — won customers become hotels';
$perm = 'leads.view'; $crumbs = array('Sales' => '', 'Customers' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="leadTabs"></div>
<div class="tab-panel active" data-panel="list"><div id="leadStats"></div><div id="leadTable"></div></div>
<div class="tab-panel" data-panel="followups"><div id="fuWrap"></div></div>
<div class="tab-panel" data-panel="calendar"><div id="cal"></div></div>
<div class="tab-panel" data-panel="history"><div id="callTable"></div></div>
<div class="tab-panel" data-panel="imports"><div id="importTable"></div></div>
<?php $pageScript = array('leads'); require __DIR__ . '/includes/footer.php'; ?>
