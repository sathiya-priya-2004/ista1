<?php
/**
 * Switch on "view saved password" for the Admin:   php bin/enable-password-view.php
 * Adds ONLY the user_password_copies table (no other pending migration) and, if none exists, a PASSWORD_VIEW_KEY in
 * .env. Safe to re-run; an existing key is never replaced. To switch off again, remove the key from .env.
 * Keep the key: without it the saved copies cannot be read (sign-in is not affected).
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';

try {
    echo 'Database: ', Database::q('SELECT DATABASE()')->fetchColumn(), PHP_EOL;
    $file = __DIR__ . '/../database/migrations/005_user_password_copies.sql';
    $sql = file_get_contents($file);
    $pdo = Migrator::connection();
    $pdo->exec(trim(preg_replace('/^\s*--.*$/m', '', $sql), " \r\n\t;"));
    $ins = $pdo->prepare('INSERT IGNORE INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, UTC_TIMESTAMP())');
    $ins->execute(array(basename($file, '.sql'), hash('sha256', $sql)));
    echo 'Table user_password_copies is ready.', PHP_EOL;

    if (Env::get('PASSWORD_VIEW_KEY')) {
        echo 'PASSWORD_VIEW_KEY already set; left unchanged.', PHP_EOL;
    } else {
        $line = PHP_EOL . '# Key for the saved password copies (view saved password). Keep it private and keep a copy.' . PHP_EOL
            . 'PASSWORD_VIEW_KEY=' . base64_encode(random_bytes(32)) . PHP_EOL;
        if (file_put_contents(__DIR__ . '/../.env', $line, FILE_APPEND | LOCK_EX) === false) throw new RuntimeException('Could not write .env');
        echo 'A new PASSWORD_VIEW_KEY was added to .env.', PHP_EOL;
    }
} catch (Exception $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
