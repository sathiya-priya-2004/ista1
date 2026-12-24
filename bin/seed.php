<?php
/**
 * Create the master data (users, lead sources, units, categories, spec fields, starter products) on an EMPTY database.
 *   php bin/seed.php
 * Environment: SEED_ADMIN_PASSWORD (min 8 chars), SEED_ONLY_ADMIN=1 (admin account only — recommended for production).
 * Refuses to run when any user already exists, so it can never overwrite live data.
 * Sample "hospitals & hotels" demo data is only available from the first-run screen of a development install.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';

try {
    if (!Seeder::needed()) { fwrite(STDOUT, 'Database already has users - nothing to do.' . PHP_EOL); exit(0); }
    Seeder::masters();
    $n = (int)Database::q('SELECT COUNT(*) FROM users')->fetchColumn();
    fwrite(STDOUT, "Seeded master data and $n user(s)." . PHP_EOL);
    if (!Env::get('SEED_ADMIN_PASSWORD')) fwrite(STDOUT, 'Admin login: admin / admin123 (you will be asked to change it). Set SEED_ADMIN_PASSWORD to choose another.' . PHP_EOL);
} catch (DbUnavailable $e) {
    fwrite(STDERR, 'Cannot connect to the database: ' . $e->getMessage() . PHP_EOL . 'Run "php bin/migrate.php" first and check your DB_* settings.' . PHP_EOL);
    exit(2);
} catch (Exception $e) {
    fwrite(STDERR, 'Seeding failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
