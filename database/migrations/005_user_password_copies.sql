-- Optional "view saved password" feature for the built-in Admin (see includes/PasswordVault.php).
-- One row per user: an AES-256-GCM encrypted copy of the password as last set. The key is NOT in the database
-- (PASSWORD_VIEW_KEY in the environment). Sign-in still uses only users.password_hash. Not part of backups.
CREATE TABLE IF NOT EXISTS user_password_copies (
  user_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  iv       VARBINARY(12) NOT NULL,
  tag      VARBINARY(16) NOT NULL,
  cipher   VARBINARY(4200) NOT NULL,
  set_at   DATETIME NOT NULL,
  PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
