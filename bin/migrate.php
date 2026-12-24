<?php
/**
 * Create / update the database schema.   php bin/migrate.php
 * Safe to re-run: only new migration files are applied.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';

try {
    $done = Migrator::run(function ($m) { fwrite(STDOUT, $m . PHP_EOL); });
    fwrite(STDOUT, ($done ? 'Applied ' . count($done) . ' migration(s).' : 'Database schema is up to date.') . PHP_EOL);
} catch (DbUnavailable $e) {
    fwrite(STDERR, 'Cannot connect to the database: ' . $e->getMessage() . PHP_EOL . 'Check DATABASE_URL or DB_HOST / DB_PORT / DB_NAME / DB_USER / DB_PASSWORD, and that the database exists.' . PHP_EOL);
    exit(2);
} catch (Exception $e) {
    fwrite(STDERR, 'Migration failed: ' . ($e instanceof PDOException && isset($e->errorInfo[2]) ? $e->errorInfo[2] : $e->getMessage()) . PHP_EOL);
    exit(1);
}
