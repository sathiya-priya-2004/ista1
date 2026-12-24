<?php
/**
 * Make sure the customer sources "Instagram" and "Trade India" exist (needed by the Customer import template).
 *   php bin/add-customer-sources.php
 * Safe to re-run: a source that already exists (any letter case) is left alone. Nothing else is touched.
 * Run it only when you want these two sources in the database that the environment points at (DB_NAME ...).
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';

$have = array();
foreach (Database::q('SELECT name FROM lead_sources')->fetchAll(PDO::FETCH_COLUMN) as $n) $have[strtolower(str_replace(' ', '', $n))] = true;
$next = (int)Database::q('SELECT COALESCE(MAX(sort), 0) FROM lead_sources')->fetchColumn();
foreach (array('Instagram', 'Trade India') as $n) {
    if (isset($have[strtolower(str_replace(' ', '', $n))])) { fwrite(STDOUT, "exists  $n" . PHP_EOL); continue; }
    Repository::create('leadSources', (object)array('id' => Repository::newId('src'), 'name' => $n, 'active' => true, 'sort' => ++$next));
    fwrite(STDOUT, "added   $n" . PHP_EOL);
}
