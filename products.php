<?php
$current = (isset($_GET['tab']) && $_GET['tab'] === 'fields') ? 'specs' : 'products';
$pageTitle = 'Product Catalogue'; $pageSub = 'Categories, products with standard specifications, and customizable specification fields';
$perm = 'products.view'; $crumbs = array('Settings' => '', 'Product Catalogue' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="catTabs"></div>
<div id="catBody"></div>
<?php $pageScript = 'products'; require __DIR__ . '/includes/footer.php'; ?>
