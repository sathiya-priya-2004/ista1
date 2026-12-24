<?php if (empty($bare)): ?>
  <div class="footer"><?= e(APP_NAME) ?> · v<?= e(APP_VERSION) ?> · Data is stored in the company database — download a portable copy from <a href="<?= e(base_url('settings.php?tab=backup')) ?>">Backup &amp; Restore</a>.</div>
</main>
<?php endif; ?>
<div class="toast-stack" id="toastStack" aria-live="polite"></div>
<script src="<?= e(asset_url('assets/js/core/shell.js')) ?>"></script>
<?php if (!empty($pageScript)): foreach ((array)$pageScript as $ps): ?>
<script src="<?= e(asset_url('assets/js/pages/' . $ps . '.js')) ?>"></script>
<?php endforeach; endif; ?>
</body>
</html>
