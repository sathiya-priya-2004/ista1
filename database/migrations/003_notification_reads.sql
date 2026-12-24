-- Notification read state, per user.
-- Notifications themselves are derived from the live records (open complaint, QC failed, overdue follow-up…), so they can never
-- be duplicated or go stale; only "which ones has this user already opened" needs storing. notif_key is the stable key of a
-- notification (for example  cmp:dsp_xxx:2026-10-20T10:00:00.000Z ).
CREATE TABLE notification_reads (
  user_id  VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  notif_key VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  read_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, notif_key),
  KEY ix_notification_reads_at (read_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
