<?php
// Calls & follow-ups now live in the Customers page. Old links (bookmarks, notifications, "Log call" buttons) are forwarded there.
$q = array();
if (isset($_GET['tab']) && $_GET['tab'] === 'followups') $q['tab'] = 'followups';
if (isset($_GET['tab']) && $_GET['tab'] === 'calendar') $q['tab'] = 'calendar';
if (isset($_GET['tab']) && $_GET['tab'] === 'history') $q['tab'] = 'history';
foreach (array('log', 'company', 'enquiry') as $k) if (isset($_GET[$k])) $q[$k] = (string)$_GET[$k];
header('Location: leads.php' . ($q ? '?' . http_build_query($q) : ''));
exit;
