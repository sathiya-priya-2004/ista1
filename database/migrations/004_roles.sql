-- Roles are data now: an admin can add, rename, deactivate, delete roles and choose their permissions (Settings > Users > Manage roles).
-- users.role holds the role id (the same ids as before: admin, sales, production, dispatch, viewer), so existing users keep their roles.
-- The five built-in roles are seeded with the permissions they always had (config/roles.php); wildcard grants are written out in full
-- by the role editor when a role is saved. Role names, status and permissions are then edited in the application, not in code.
CREATE TABLE roles (
  id          VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  seq         INT NOT NULL AUTO_INCREMENT,
  name        VARCHAR(60) NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  color       VARCHAR(16) NOT NULL DEFAULT 'navy',
  permissions MEDIUMTEXT NOT NULL,
  active      TINYINT(1) NOT NULL DEFAULT 1,
  is_builtin  TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY ux_roles_seq (seq),
  UNIQUE KEY ux_roles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES ('admin', 'Admin', 'Full access, users, settings, overrides', 'bad', '["*"]', 1, 1);
INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES ('sales', 'Sales / Customer Executive', 'Customers, companies, enquiries, calls, quotations', 'open', '["dashboard.view","leads.*","companies.*","enquiries.*","calls.*","quotations.*","orders.view","orders.create","orders.edit","production.view","dispatch.view","reports.view","reports.export","products.view"]', 1, 1);
INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES ('production', 'Production Manager', 'Production stages, design, packing, QC', 'warn', '["dashboard.view","companies.view","enquiries.view","orders.view","orders.status","production.*","dispatch.view","products.view","reports.view","reports.export","records.all"]', 1, 1);
INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES ('dispatch', 'Dispatch / Logistics', 'Dispatch, LR copies, delivery, feedback', 'info', '["dashboard.view","companies.view","orders.view","production.view","dispatch.*","reports.view","reports.export","records.all"]', 1, 1);
INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES ('viewer', 'Management / Viewer', 'Read-only dashboards and reports', 'navy', '["*.view","reports.export","records.all"]', 1, 1);
