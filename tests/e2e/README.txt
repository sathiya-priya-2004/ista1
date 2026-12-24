Browser end-to-end tests (Node 22 + Chrome, no npm packages). Run ONLY against a throw-away database:
  1. DB_NAME=ista_test php bin/migrate.php && DB_NAME=ista_test php bin/seed.php      (see tests/api_test.php for the env)
  2. DB_NAME=ista_test php -S 127.0.0.1:8099 -t .
  3. clear throttling:  DELETE FROM login_attempts;   then   BASE=http://127.0.0.1:8099 node tests/e2e/t_e2e.js   (also t_e2e2.js, t_order.js)
They create companies, orders, batches, dispatches and feedback, so never point them at live data.
