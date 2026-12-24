<?php
/**
 * Import the data of the old browser-only version (localStorage + IndexedDB) into MySQL.
 *
 *   1. In the OLD browser, open  legacy-export.html  (same address as the app) and download the backup JSON,
 *      or use the old Settings -> Backup & restore -> "Download backup" (tick "Include images & documents").
 *   2. php bin/import-local-data.php path/to/ista-backup.json --dry-run     (report only, changes nothing)
 *   3. php bin/import-local-data.php path/to/ista-backup.json               (merge: adds/updates by id, deletes nothing)
 *
 * Options:  --dry-run   run everything in a transaction and roll it back
 *           --replace   empty the business tables first, then import (needs --yes). Never the default.
 *           --no-files  skip attachments
 * Re-running the same import is safe: records are matched by id, so nothing is duplicated.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';

$args = array_slice($argv, 1);
$file = null; $dry = false; $replace = false; $yes = false; $files = true;
foreach ($args as $a) {
    if ($a === '--dry-run') $dry = true;
    elseif ($a === '--replace') $replace = true;
    elseif ($a === '--yes') $yes = true;
    elseif ($a === '--no-files') $files = false;
    elseif ($a[0] !== '-') $file = $a;
    else { fwrite(STDERR, "Unknown option $a\n"); exit(64); }
}
if (!$file || !is_file($file)) { fwrite(STDERR, "Usage: php bin/import-local-data.php <backup.json> [--dry-run] [--replace --yes] [--no-files]\n"); exit(64); }
if ($replace && !$yes && !$dry) { fwrite(STDERR, "--replace deletes the current business data first. Add --yes to confirm (or use --dry-run to preview).\n"); exit(64); }

$say = function ($m) { fwrite(STDOUT, $m . PHP_EOL); };
try {
    $raw = file_get_contents($file);
    $data = json_decode($raw);
    unset($raw);
    if (!is_object($data)) throw new RuntimeException('The file is not valid JSON.');
    $say(($dry ? '[dry run] ' : '') . 'Importing ' . basename($file) . ' (' . ($replace ? 'replace' : 'merge') . ' mode)');

    $pdo = Database::pdo();
    if ($dry) $pdo->beginTransaction();
    $report = Importer::import($data, $replace ? 'replace' : 'merge');

    foreach ($report['imported'] as $c => $n) $say(sprintf('  %-14s %6d', $c, $n));
    foreach ($report['warnings'] as $w) $say('  warning: ' . $w);
    if ($report['integrity']) { $say('  INTEGRITY PROBLEMS: ' . json_encode($report['integrity'])); throw new RuntimeException('Foreign keys are inconsistent after import.'); }

    $nf = 0; $skipped = 0;
    if ($files && !$dry && !empty($data->files) && is_array($data->files)) {
        foreach ($data->files as $m) {
            if (!is_object($m) || empty($m->id) || empty($m->data) || !is_string($m->data)) { $skipped++; continue; }
            if (FileStore::find($m->id)) { $skipped++; continue; }
            if (!preg_match('#^data:[^;,]*;base64,(.+)$#s', $m->data, $mm)) { $skipped++; continue; }
            $tmp = tempnam(sys_get_temp_dir(), 'ista');
            file_put_contents($tmp, base64_decode($mm[1]));
            try {
                FileStore::add($tmp, array('id' => $m->id, 'ownerType' => $m->ownerType, 'ownerId' => $m->ownerId, 'parentType' => isset($m->parentType) ? $m->parentType : null,
                    'parentId' => isset($m->parentId) ? $m->parentId : null, 'caption' => isset($m->caption) ? $m->caption : '', 'accept' => 'any', 'name' => isset($m->name) ? $m->name : 'file',
                    'uploadedBy' => isset($m->uploadedBy) ? $m->uploadedBy : '', 'createdAt' => isset($m->createdAt) ? $m->createdAt : null));
                $nf++;
            } catch (Exception $e) {
                $say('  warning: file ' . $m->id . ' skipped: ' . $e->getMessage());
                $skipped++;
            }
            @unlink($tmp);
        }
        $say("  files          $nf stored, $skipped skipped");
    }

    if ($dry) { $pdo->rollBack(); $say('Dry run finished - nothing was written (attachments are not processed in a dry run).'); }
    else $say('Import finished.');
} catch (DbUnavailable $e) {
    fwrite(STDERR, 'Cannot connect to the database: ' . $e->getMessage() . PHP_EOL);
    exit(2);
} catch (Exception $e) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, 'Import failed and was rolled back: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
