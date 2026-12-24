<?php
/**
 * Encrypted, REVERSIBLE copies of user passwords so the built-in Admin can view them. This is a deliberate business
 * choice and weaker than hashing alone: whoever has an Admin session, or both the database and PASSWORD_VIEW_KEY,
 * can read the saved passwords.
 *
 *  - Off unless PASSWORD_VIEW_KEY (base64, 32 bytes) is set AND the table exists (php bin/enable-password-view.php).
 *  - Sign-in never reads this: authentication stays on users.password_hash.
 *  - One row per user id; the id is bound into the encryption (GCM additional data), so one user's row cannot be
 *    decrypted as another's.
 *  - A copy is only ever returned if it still matches the user's current hash.
 *  - Passwords set before the feature was switched on are not available (they exist only as hashes).
 */
class PasswordVault
{
    private static $ready = null;

    private static function key()
    {
        $k = Env::get('PASSWORD_VIEW_KEY');
        if (!$k) return null;
        $b = base64_decode($k, true);
        return ($b !== false && strlen($b) === 32) ? $b : null;
    }

    public static function enabled()
    {
        if (self::$ready === null) {
            self::$ready = false;
            if (self::key() !== null && version_compare(PHP_VERSION, '7.1.0', '>=') && function_exists('openssl_encrypt')) {
                try { Database::q('SELECT 1 FROM user_password_copies LIMIT 1'); self::$ready = true; } catch (Exception $e) {}
            }
        }
        return self::$ready;
    }

    /** Called after a password has been hashed and saved. A failure here never blocks the password change. */
    public static function store($userId, $password)
    {
        if (!self::enabled()) return;
        try {
            $iv = random_bytes(12);
            $tag = '';
            $cipher = openssl_encrypt((string)$password, 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, $iv, $tag, (string)$userId, 16);
            if ($cipher === false) throw new RuntimeException('encryption failed');
            Database::q('REPLACE INTO user_password_copies (user_id, iv, tag, cipher, set_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())', array($userId, $iv, $tag, $cipher));
        } catch (Exception $e) {
            error_log('ISTA: a password copy could not be saved (' . get_class($e) . ')');
            self::remove($userId);
        }
    }

    /** The user's current password, or null if no valid copy exists. */
    public static function reveal($userId)
    {
        if (!self::enabled()) return null;
        $row = Database::q('SELECT c.iv, c.tag, c.cipher, u.password_hash FROM user_password_copies c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?', array($userId))->fetch();
        if (!$row) return null;
        $plain = openssl_decrypt($row['cipher'], 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, $row['iv'], $row['tag'], (string)$userId);
        return ($plain !== false && password_verify($plain, $row['password_hash'])) ? $plain : null;
    }

    public static function remove($userId)
    {
        if (!self::enabled()) return;
        try { Database::q('DELETE FROM user_password_copies WHERE user_id = ?', array($userId)); } catch (Exception $e) {}
    }

    public static function clear()
    {
        try { Database::q('DELETE FROM user_password_copies'); } catch (Exception $e) {}
    }
}
