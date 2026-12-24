-- Run ONCE as a privileged MySQL/MariaDB account (root / your hosting panel), after replacing the two placeholders:
--     mysql -u root -p < database/setup-database.sql
--
-- Creates the database and a least-privilege application account. The web app only ever needs
-- SELECT, INSERT, UPDATE and DELETE; schema changes are made by bin/migrate.php with a privileged account
-- (set DB_MIGRATE_USER / DB_MIGRATE_PASSWORD in the environment for that command only).
--
--   __DB_PASSWORD__   a long random password (store it in the server environment, not in code)
--   For a remote app server replace 'localhost' with that server's address (or '%' behind a firewall).
--
-- On shared hosting (cPanel) create the database and user in the control panel instead and grant the user
-- SELECT, INSERT, UPDATE, DELETE (plus ALL on first install if you let the app account run the migrations).

CREATE DATABASE IF NOT EXISTS `ista_crm` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'ista_app'@'localhost' IDENTIFIED BY '__DB_PASSWORD__';

GRANT SELECT, INSERT, UPDATE, DELETE ON `ista_crm`.* TO 'ista_app'@'localhost';

FLUSH PRIVILEGES;
