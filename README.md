# ISTA Textile CRM (v1.1.0 — MySQL edition)

Customized Textile CRM & Manufacturing software for ISTA, built by adapting the
**PrintPark** source (same topbar, KPI cards, pipeline matrix, kanban, modals,
status pills, tables) and re-purposing it for the textile workflow:

Lead → Company → Enquiry → Calls & Follow-ups → Quotation → Approval → Order →
Production → Design → Packing → QC → Dispatch → Delivery → Feedback.

**Stack:** Core PHP (7.0+ syntax) · **MySQL / MariaDB** (PDO, prepared statements) · HTML5 · CSS3 ·
Bootstrap 5 (CSS only, vendored) · vanilla JavaScript. Records, users, sessions' identity, counters and
attachment metadata all live in the SQL database; attachment bytes live on the server's disk (outside the web root).

> **Upgrading from the browser-only version?** All data used to live in one browser (localStorage + IndexedDB).
> Do **not** just open the new version and start typing — first export that data, see [§4](#4-migrate-the-data-from-the-old-browser-version).

---

## 1. Which SQL database, and why MySQL

**MySQL 5.7+/8.x or MariaDB 10.3+** (developed and tested on MariaDB 10.4 / XAMPP). PostgreSQL would also have worked
technically, but this project is PHP on cPanel/Webuzo/XAMPP hosting where MySQL/MariaDB is the standard, always-available
and supported engine, `pdo_mysql` is already enabled, and the previous README planned for MySQL.

## 2. Configuration (environment variables only)

Nothing secret is stored in source code. Settings come from **real environment variables**, or — for development and simple
cPanel installs — a `.env` file in the project root (copy `.env.example`; `.env` is git-ignored and blocked by `.htaccess`).
Real environment variables always override `.env`.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | `mysql://user:password@host:3306/dbname` (optional; URL-encode special characters). Overrides the parts below |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` | the individual connection settings |
| `DB_SSL_CA` | CA bundle path for TLS to a managed/remote database (optional) |
| `DB_PERSISTENT` | `1` reuses connections between requests (a per-worker "pool"). Default: on when `APP_ENV=production` |
| `DB_TIMEOUT` | connect timeout, seconds (default 5) |
| `DB_MIGRATE_USER` `DB_MIGRATE_PASSWORD` | optional schema-owner account used **only** by `bin/migrate.php`, so the web app can run with just SELECT/INSERT/UPDATE/DELETE |
| `FILES_DIR` | where uploaded images/PDFs are stored (default `storage/uploads`; in production use a folder **outside** the web root) |
| `APP_ENV` | `development` or `production` (production: no error output, browser first-run setup disabled; session cookies are always Secure over HTTPS) |
| `APP_DEBUG` `APP_TIMEZONE` | debugging (development only) / timezone (default `Asia/Kolkata`) |
| `SEED_ADMIN_PASSWORD` `SEED_ONLY_ADMIN` `ALLOW_WEB_SETUP` | first-run seeding, see §3 |

The browser never receives any of these: it only talks to `api/*.php` with a session cookie. Database errors are logged
without credentials and shown to users only as a generic message (a branded "temporarily unavailable" page for page loads, HTTP 503 for the API).

## 3. Set up a new installation

Requirements: PHP 7.0+ with `pdo_mysql`, `mbstring`, `fileinfo` (all standard), Apache with `.htaccess` (or equivalent rules, see §6).

```bash
# 1. Create the database and a least-privilege account (once, as a privileged MySQL user; edit the password first)
mysql -u root -p < database/setup-database.sql
#    cPanel/shared hosting: create the DB + user in the panel and grant SELECT, INSERT, UPDATE, DELETE
#    (grant ALL for the first install too if the app account will also run the migrations)

# 2. Configure
cp .env.example .env            # then edit DB_NAME / DB_USER / DB_PASSWORD (or set real env vars)

# 3. Create all tables (safe to re-run; only new migrations are applied)
php bin/migrate.php

# 4. Master data: users, lead sources, units, categories, spec fields, starter products (only on an EMPTY database)
SEED_ADMIN_PASSWORD='choose-a-strong-one' SEED_ONLY_ADMIN=1 php bin/seed.php

# 5. Run
php -S 127.0.0.1:8000           # development; on Apache/cPanel the folder is simply served
```

Open `/login.php`. On a **development** install with an empty database the login page offers the old first-run choice:
*Set up with demo data* (six hospitals/hotels walking through every stage) or *Start empty*. In **production** that screen
is disabled (`APP_ENV=production`) — use `php bin/seed.php`, so an unconfigured server can never hand out an admin account.

Default users when seeded without `SEED_ONLY_ADMIN`:

| User | Password | Role |
|---|---|---|
| admin | admin123 (or `SEED_ADMIN_PASSWORD`) | Admin |
| priya / arun | sales123 | Sales |
| ravi | prod123 | Production |
| kumar | dispatch123 | Dispatch |
| md | view123 | Management (read-only) |

Change these in **Settings → Users** / *My account* before real use; the admin is prompted to. Remove demo data with
**Settings → Backup & restore → Clear transaction data** (keeps masters/users).

**Upload limits:** attachments are ≤ 15 MB. `.htaccess` (mod_php) and `.user.ini` (PHP-FPM) set `upload_max_filesize=16M`,
`post_max_size=24M`; if your host ignores both, raise them in its PHP settings. A backup *restore* uploads files one by one, so it is not limited by `post_max_size` for the files,
but the records part of a backup (JSON, no files) must fit in it.

## 4. Migrate the data from the old browser version

The old version stored everything in one browser, which a server cannot read. Export it first, **from the same browser and the
same address you used before** (browser storage is per address, e.g. `http://localhost/ista1/`):

1. Open **`/legacy-export.html`** (shipped with this version; it only *reads* the browser's storage and changes nothing) → *Download backup file* → `ista-browser-data.json`.
   (Alternative: the old *Settings → Backup & restore → Download backup*, tick "Include images & documents".)
2. Create the database and tables (§3 steps 1–3). **Do not run `bin/seed.php`** — the import brings your own users and masters.
3. Preview, then import:
   ```bash
   php bin/import-local-data.php ista-browser-data.json --dry-run     # report only; everything is rolled back
   php bin/import-local-data.php ista-browser-data.json               # merge: adds/updates by id, deletes nothing
   ```
4. Sign in with your **existing usernames and passwords**. The old SHA-256 hashes are accepted and silently upgraded to bcrypt at each user's first sign-in.
5. Check the data, then delete `legacy-export.html` and keep the JSON as an archive. Your browser's old data is **never deleted** by any of this.

What the importer does (all in **one transaction** — any error rolls everything back):
ids and relationships are preserved; a repeated id keeps its last copy; a reference to a record that is not in the file is set to empty and
reported; a duplicate human number (lead/company/enquiry/quotation/order/batch/dispatch number, username) gets a `-DUP<n>` suffix and is reported; blank required text gets a visible
placeholder and is reported; timestamps are kept (UTC); document counters are carried over and never lowered, so numbers are not reused. It is **re-runnable**: matching is by id, so a second run
duplicates nothing (`--replace --yes` is the only mode that empties business tables, and is never the default).
The in-app **Restore** button uses the same importer (replace mode) for backups made by this version.

## 5. Production checklist

* `APP_ENV=production`; serve over **HTTPS** (session cookie becomes `Secure`; HttpOnly + SameSite=Lax always).
* Database account with only `SELECT, INSERT, UPDATE, DELETE` on the one schema; migrations via `DB_MIGRATE_USER`. Restrict the MySQL port to the app server (or use `DB_SSL_CA`).
* Secrets only in the server environment (Apache `SetEnv`, php-fpm `env[]`, panel "environment variables") or a `.env` that is not web-readable. Never commit `.env`.
* `FILES_DIR` outside the web root (and in your backups), writable by the web server only.
* Run `php bin/seed.php` (with `SEED_ONLY_ADMIN=1` and `SEED_ADMIN_PASSWORD`) instead of the web first-run screen.
* Back up the database (`mysqldump --single-transaction ista_crm`) **and** `FILES_DIR`. *Settings → Backup & restore* gives a portable JSON copy as well.
* Make sure `config/ includes/ database/ bin/ storage/ .env` are not downloadable. The shipped `.htaccess` does this on Apache; on Nginx add
  `location ~ ^/(config|includes|database|bin|storage|tests)/ { deny all; }` and `location ~ /\.(env|git|user\.ini) { deny all; }`.
* Delete `legacy-export.html` after the migration.

**Security model:** every API call needs a server session; every write is checked against `config/roles.php` on the server (the browser's hiding of buttons is cosmetic);
all SQL uses prepared statements and fixed table/column names; passwords are bcrypt; sign-in is throttled per user/IP (8 failures → 15 minutes); state-changing requests need the CSRF token issued with the page;
the audit log is append-only and its user is taken from the session; uploads are accepted by content (magic bytes), stored under random names outside the web root and streamed only to signed-in users.
Known limit: the "sales users see only their own records" setting filters in the browser (as before); the server does not yet scope reads by owner, so treat all signed-in users as able to read all business records.

## 6. Database design

One table per collection of the old store. Everything filtered, joined, sorted, unique or listed is a real typed column with keys and indexes;
the nested parts that are always read and written together with their parent (company phones/contacts/addresses, quotation revisions and items, order items/history, batch stage blocks…) are kept in a JSON column `data`.
The JSON documents can be normalised into child tables later without touching the rest.

| Table | Key columns / relations |
|---|---|
| `users` | `username` UNIQUE, `role`, `password_hash` (bcrypt), `active`, `last_login_at` |
| `lead_sources`, `units`, `categories`, `spec_fields` | masters (`spec_fields.field_key`) |
| `products` | `category_id` → `categories` (RESTRICT), `sku` |
| `companies` | `code` UNIQUE, `name`, `status`, `gstin`, `source_id` → lead_sources, `owner_id` → users |
| `leads` | `lead_no` UNIQUE, `company_id` → companies, `source_id`, `owner_id`, `import_batch_id` → import_batches |
| `import_batches` | lead-import history |
| `enquiries` | `enq_no` UNIQUE, `customer_type` (`lead`/`company`), `company_id` → companies (empty for a lead enquiry), `lead_id` → leads, `owner_id`, `order_id` → orders |
| `calls`, `follow_ups` | → companies **or leads** / enquiries / users; `follow_ups.due_date` DATE, indexed with `status` |
| `quotations` | `quote_no` UNIQUE, → enquiries, companies / leads; `order_id` → orders; revisions in `data` |
| `orders` | `order_no` UNIQUE, → quotations, enquiries, companies / leads; items/totals/history in `data` |
| `batches` | `batch_no` UNIQUE, `order_id` → orders, company / lead, `stage`, `qty` DECIMAL |
| `dispatches` | `dsp_no` UNIQUE, → orders, batches, companies / leads; `lr_no`, `status`, `qty` |
| `activity` | audit trail, **no foreign keys on purpose** (log lines must outlive what they describe) |
| `files` | attachment metadata (`owner_type`/`owner_id` polymorphic, so no FK), `mime`, `size`, `sha256`, `storage_path` |
| `counters` | atomic document numbers per kind and financial year |
| `app_documents` | `settings` and one-time flags |
| `login_attempts`, `schema_migrations` | throttling; applied migrations |

Foreign keys use `RESTRICT` where the app already refuses the delete (companies with linked records, enquiries with quotations, categories with products)
and `SET NULL` elsewhere. Every table has `created_at`/`updated_at` (DATETIME(3), UTC) and an insertion-order `seq`.
Schema changes go in a **new** `database/migrations/NNN_name.sql` file; `php bin/migrate.php` applies only what is new.

### Lead-first workflow (a lead needs no conversion to get an enquiry)

`Lead → Enquiry → Calls & Follow-ups → Quotation → Order → Production → Dispatch → Feedback` works without ever creating a company.
Converting the lead to a company stays optional and can happen at any time (it still requires the lead to be **Qualified**).

* **New Enquiry → Customer type [ Lead | Company ].** *Lead* lists every lead that is not Converted and not Not Relevant (any of New / Contacted / Qualified), searchable by number, name, contact or phone; picking one fills the contact, phone/email/billing card and "Handled by" from the lead. *Company* behaves as before. The Leads table has a **Create Enquiry** button per lead (opens the form with the lead pre-selected); several enquiries per lead are allowed. The lead's status is never changed by an enquiry.
* **Data model.** An enquiry has `customerType` `lead` or `company`: lead → `leadId` set, `companyId` empty; company → `companyId` set. Calls, follow-ups, quotations, orders, batches and dispatches carry the same `companyId`/`leadId` pair; every page names the customer through `Svc.custKey(record)` (company id, else lead id). A lead's contact and billing address are presented to quotations/orders as stand-ins (`lead_contact`, `lead_billing`).
* **On conversion** (`Svc.convertLead`, inside the rollback-protected transaction) every enquiry, call, follow-up, quotation, order, batch and dispatch of the lead is re-pointed at the company (`customerType` → `company`, placeholder contact/address → the company's real ones). The lead id stays on those records as history; document numbers never change; activity lines made while it was a lead appear in the company timeline.
* **Rules, enforced in the browser *and* by `api/data.php`:** an enquiry needs a lead or a company (never neither, never both); the referenced lead/company must exist; a *new* enquiry cannot target an already-Converted lead; a lead that has enquiries but no company yet cannot be deleted (bulk delete included).
* **Existing data:** migration `002_enquiry_customer_lead.sql` backfills `customer_type = 'company'` for every existing enquiry; older backups / browser exports import unchanged (the type is derived).

### Order, production and dispatch flow

The Order page shows one simple bar — **Confirmed → Production → QC → Dispatch → Delivered** — and a "where is it now / what next" panel. The bar is derived from the batches and dispatches
(`Svc.computeOrderStatus`), never typed in. A manual Hold / Cancel does not move it.

* **Inside Production** every batch runs **Batch created → Design / Diagram → Production → Packing → QC**; *Ready for dispatch* and *Dispatched* belong to Dispatch.
* **One next action.** `Svc.batchNext(batch)` names the single valid next step (Start Design / Diagram → Complete Design [records who approved] → Start Production → Start Packing → Start QC → Record QC result → Mark Ready for Dispatch → Create Dispatch). The old "Move to" dropdown is gone; the same button appears on the Order page, in the batch dialog and (for QC fail) as **Send for Rework**. The Production board still lets you drag a card one step forward under the same rules.
* **One source of truth.** `batch.stage` decides the design / production / packing statuses (`Svc.sectionsFor`), so they cannot contradict each other; those status fields are read-only in the batch dialog. Design is approved only through *Complete Design*; QC Pass / Conditional (or an admin override) is still required for Ready for Dispatch.
* **QC fail → rework → QC again.** *Send for Rework* returns the batch to Production or Packing, resets the QC result to Pending and keeps the failed inspection in the history.
* **Partial dispatch** is calculated from quantities (ordered vs dispatched): "Partially Dispatched — 1 of 3 pcs", then Dispatched, then Delivered once every shipment is confirmed. There is no permanent "Part dispatched" stage.
* **Tabs:** Overview (customer, order/quotation refs, PO, expected delivery, items, totals, addresses, terms) · Production · Dispatch & Delivery (dispatch records, LR copy, delivery confirmation, feedback, remarks) · Documents (invoices, PO, product / design / packing / QC / LR files) · History (status, activity, change requests, revisions). Old links such as `?tab=billing` still open the right tab.
* **Existing data:** nothing is deleted. A one-time step (`Seed.realignBatches`, flag `migr.batchFlow2`, run by a user who may edit production) moves old batches that were "in Production" with the design not approved back to Design / Diagram (and "at Design" with an approved design forward to Production), makes their statuses agree, adds a history line and re-derives the order status.
* Optional text that is empty (or the literal text "null") is shown as "Not provided" / hidden instead of the raw value.

## 7. Important notes

* **Atomicity.** A multi-step workflow action (convert lead, create order, create dispatch, merge companies…) is several requests; if one fails, the earlier steps
  are reversed (`DB.tx` in `assets/js/core/store.js`). Document numbers that were handed out are not reused (gaps possible, duplicates impossible — the counter is a single atomic SQL statement).
  Only a server or network crash *in the middle* of a rollback can leave a partial change; moving these rules into server-side SQL transactions is the next hardening step.
* **Reports/dashboard** still compute in the browser from one `snapshot` request (the activity log is capped to the latest 5,000 lines there). Fine for thousands of records; for very large data move the heavy reports into SQL.
* **PDF quotations** use the browser's *Print → Save as PDF*. **Invoicing** is not generated — invoice numbers/amounts and invoice/PO scans are recorded on the order.
* Lists a user is *shown* (filters, sort, search) are applied in the browser over the records the API returns.
* Filter/period choices on the dashboard and reports are remembered per browser tab in `sessionStorage` (UI convenience only, no business data).

## 8. Module map

| Module | Page(s) |
|---|---|
| Dashboard | `index.php` — 8 KPIs, period filter, pipeline matrix, conversion, charts, follow-ups, activity |
| Leads | `leads.php` — CRUD, filters, bulk assign/status/delete, duplicate check, CSV/XLSX import wizard with history & error report, convert to company |
| Companies, billing & addresses | `companies.php`, `company-form.php`, `company.php` — multiple phones, contacts (each with phones), billing/delivery addresses, GSTIN, merge duplicates, full timeline |
| Product catalogue & specifications | `products.php` — categories, products with standard specs & images, category-scoped custom spec fields |
| Enquiries | `enquiries.php`, `enquiry-form.php`, `enquiry.php` — many products per enquiry, Standard vs Customized, per-line and per-enquiry reference images, drafts |
| Calls & follow-ups | `calls.php` — pipeline board (Quotation Status / Future / Current / Not Relevant), follow-up queues, calendar, call history |
| Quotations | `quotations.php`, `quotation-form.php`, `quotation.php` — builder with CGST/SGST vs IGST, immutable sent revisions, acceptance against a specific revision, evidence upload, print |
| Order confirmation | `orders.php`, `order.php` — snapshot of accepted terms, PO, invoices, change requests, logged line revisions, hold/cancel |
| Production, design, packing, QC | `production.php` — kanban board + queues; batch dialog with stage history, design files/approval, packing photos, QC checklist/inspections |
| Dispatch, LR copies, feedback | `dispatch.php` — QC-gated ready queue, partial dispatch, LR register, delivery status, proof of delivery, ratings & complaints |
| Reports | `reports.php` — 11 reports, date range, CSV/XLSX export, print |
| Users & settings | `settings.php`, `activity.php` — company/tax defaults, numbering, masters, users, role matrix, backup/restore, audit log |

Business rules (in `assets/js/core/services.js`): duplicate warnings; only an **accepted** quotation converts to an order (once); sent revisions are locked;
post-confirmation changes need a reason and are logged; batches cannot exceed ordered qty; **Ready for Dispatch and dispatch are blocked unless QC is Pass/Conditional**
or an admin records an override with a reason; dispatch qty cannot exceed what is left; order status is derived from batches and dispatches.

## 9. Code layout

```
config/config.php          constants + environment (no secrets)        config/roles.php   role → permission table (server + browser)
includes/                  PHP: Env, Database (PDO), Schema, Repository (all SQL), Auth (sessions, bcrypt, permissions), FileStore,
                           Importer (backup/restore + legacy import), Seeder, Migrator, bootstrap, header/footer/functions (views)
api/                       data.php (records, counters, settings) · auth.php · files.php · system.php (backup, wipe, stats)
database/migrations/       001_initial_schema.sql …        database/setup-database.sql   create DB + least-privilege user
bin/                       migrate.php · seed.php · import-local-data.php      (CLI only)
storage/uploads/           default attachment folder (denied by .htaccess; configure FILES_DIR outside the web root in production)
assets/js/core/            util · api (HTTP client) · store (DB layer) · files · auth · ui · services · seed · shell
assets/js/pages/           one script per page (+ prodkit.js shared production/dispatch dialogs)
legacy-export.html         one-off exporter for the old browser data (delete after migrating)
tests/                     api_test.php · client_test.js · Playwright UI tests (python)
```

## 10. Tests

Always against a **throw-away database**, never production.

```bash
# create an empty test database + account, then (env vars pointing at it)
php bin/migrate.php
php -S 127.0.0.1:8099 -t .

# a) browser code against the real API: first-run, full demo workflow, rollback, counters, files, backup/restore (needs an EMPTY migrated DB)
node tests/client_test.js http://127.0.0.1:8099
# b) API: auth, CSRF, role checks, constraints, SQL-injection attempts, uploads, backup round-trip (needs a seeded DB: php bin/seed.php)
php tests/api_test.php http://127.0.0.1:8099
# c) Playwright UI tests (pip install playwright; playwright install chromium); start from an EMPTY migrated DB; set ISTA_BASE if not :8088
python3 tests/test_pages.py ; python3 tests/test_workflow.py ; python3 tests/test_roles.py
```

## 11. Troubleshooting

* **"The system is temporarily unavailable" / API 503** — the database cannot be reached or is not configured: check `.env` / environment, that MySQL is running, and that `php bin/migrate.php` succeeds. Details are in the PHP error log (never in the browser).
* **`Access denied` for the app user** — grant it `SELECT, INSERT, UPDATE, DELETE` on the schema (`database/setup-database.sql`).
* **Local XAMPP: `ERROR 1030 ... Aria` / `Index for table 'db' is corrupt` when creating users or grants** — the MariaDB grant tables (`mysql.db`, `mysql.tables_priv`) are damaged
  (usually after an unclean shutdown). Stop MySQL, run `C:\xampp\mysql\bin\aria_chk.exe -r C:\xampp\mysql\data\mysql\db C:\xampp\mysql\data\mysql\tables_priv` (take a copy of `mysql\data` first), start MySQL again. Until then the local `.env` uses XAMPP's `root`.
* **Uploads fail with "too large for this server"** — raise `upload_max_filesize` / `post_max_size` (see §3).
* **Locked out by throttling** — wait 15 minutes, or `DELETE FROM login_attempts;`.
