<?php
/**
 * First-run master data: users, lead sources, units, product categories, specification fields, starter products.
 * Used by bin/seed.php (recommended in production) and by the one-time "first run" screen of a fresh install.
 *
 *   SEED_ADMIN_PASSWORD   password for the admin user (default admin123 + forced change prompt)
 *   SEED_ONLY_ADMIN=1     create only the admin account (recommended for production)
 */
class Seeder
{
    public static function needed()
    {
        return (int)Database::q('SELECT COUNT(*) FROM users')->fetchColumn() === 0;
    }

    public static function masters()
    {
        if (!self::needed()) throw new ApiError(409, 'Already set up.', 'ALREADY_SETUP');
        Database::transaction(function () {
            $adminPw = Env::get('SEED_ADMIN_PASSWORD');
            if ($adminPw !== null && strlen($adminPw) < 8) throw new ApiError(422, 'SEED_ADMIN_PASSWORD must be at least 8 characters');
            $users = array(
                array('Admin', 'admin', $adminPw ? $adminPw : 'admin123', 'admin'),
                array('Priya Sundar', 'priya', 'sales123', 'sales'), array('Arun Kumar', 'arun', 'sales123', 'sales'),
                array('Ravi Shankar', 'ravi', 'prod123', 'production'), array('Kumaravel M', 'kumar', 'dispatch123', 'dispatch'),
                array('Management', 'md', 'view123', 'viewer'),
            );
            if (Env::bool('SEED_ONLY_ADMIN', false)) $users = array_slice($users, 0, 1);
            foreach ($users as $u) {
                Repository::create('users', (object)array('id' => Repository::newId('usr'), 'name' => $u[0], 'username' => $u[1], 'password' => $u[2], 'role' => $u[3],
                    'email' => $u[1] . '@ista.local', 'phone' => '', 'active' => true, 'mustChangePassword' => ($u[1] === 'admin' && !$adminPw)), 6);   // demo accounts keep the passwords documented in the README
            }
            foreach (array('Data Scraping', 'Social Media', 'Manual Entry', 'Referral', 'Website', 'Exhibition', 'Phone', 'Trade India', 'Other') as $i => $n) {
                Repository::create('leadSources', (object)array('id' => Repository::newId('src'), 'name' => $n, 'active' => true, 'sort' => $i));
            }
            foreach (array('Piece', 'Set', 'Pair', 'Dozen', 'Metre', 'Kg') as $n) {
                Repository::create('units', (object)array('id' => Repository::newId('unt'), 'name' => $n, 'active' => true));
            }
            $cats = array();
            $catNames = array(array('linen', 'Bed Linen / Bed Dress', '🧺'), array('pcover', 'Pillow Cover / Pillow Dress', '🪡'), array('blanket', 'Blanket', '🧣'), array('towel', 'Towel', '🧖'));
            foreach ($catNames as $i => $c) {
                $cats[$c[0]] = Repository::create('categories', (object)array('id' => Repository::newId('cat'), 'name' => $c[1], 'icon' => $c[2], 'active' => true, 'sort' => $i))->id;
            }
            $ALL = array_values($cats);
            $TEX = array($cats['linen'], $cats['pcover'], $cats['blanket'], $cats['towel']);
            $fields = array(
                array('color', 'Colour(s)', 'text', array(), $ALL, 'e.g. White, Sky Blue'),
                array('size', 'Size / Dimensions', 'text', array(), $ALL, 'e.g. 60" × 90"'),
                array('gsm', 'GSM', 'number', array(), $TEX, 'Fabric weight'),
                array('tc', 'TC (Thread Count)', 'number', array(), array($cats['linen'], $cats['pcover']), ''),
                array('fabric', 'Fabric / Material', 'select', array('100% Cotton', 'Poly-Cotton (PC)', 'Satin Stripe Cotton', 'Microfibre', 'Terry Cotton', 'Waffle Cotton', 'Polar Fleece', 'Mink', 'Other'), $TEX, ''),
                array('sheetType', 'Sheet Type', 'select', array('Flat', 'Fitted', 'Duvet Cover', 'Bed Runner'), array($cats['linen']), ''),
                array('towelType', 'Towel Type', 'select', array('Bath', 'Hand', 'Face', 'Bath Mat', 'Pool'), array($cats['towel']), ''),
                array('logo', 'Logo Customisation', 'select', array('None', 'Embroidered', 'Printed', 'Woven Label', 'Jacquard'), $TEX, ''),
                array('embroidery', 'Embroidery Details', 'textarea', array(), $TEX, 'Thread colour, placement, size'),
                array('pattern', 'Print / Pattern', 'text', array(), $TEX, ''),
                array('stitching', 'Stitching / Finishing', 'text', array(), $TEX, 'e.g. Double hem, piping'),
            );
            foreach ($fields as $i => $f) {
                Repository::create('specFields', (object)array('id' => Repository::newId('fld'), 'key' => $f[0], 'label' => $f[1], 'type' => $f[2], 'options' => $f[3],
                    'categoryIds' => $f[4], 'help' => $f[5], 'required' => false, 'active' => true, 'sort' => $i, 'system' => true));
            }
            $P = array(
                array('linen', 'Flat Bed Sheet', 'Piece', array('sheetType' => 'Flat', 'fabric' => '100% Cotton', 'tc' => 180, 'color' => 'White')),
                array('linen', 'Fitted Bed Sheet', 'Piece', array('sheetType' => 'Fitted', 'fabric' => '100% Cotton', 'tc' => 200)),
                array('linen', 'Duvet Cover', 'Piece', array('sheetType' => 'Duvet Cover', 'fabric' => 'Satin Stripe Cotton', 'tc' => 300)),
                array('pcover', 'Pillow Cover – Envelope', 'Piece', array('fabric' => '100% Cotton', 'tc' => 180, 'size' => '18" × 28"')),
                array('pcover', 'Pillow Cover – Zip', 'Piece', array('fabric' => 'Poly-Cotton (PC)', 'tc' => 144)),
                array('blanket', 'Polar Fleece Blanket', 'Piece', array('fabric' => 'Polar Fleece', 'gsm' => 300, 'size' => '60" × 90"')),
                array('blanket', 'Cotton Waffle Blanket', 'Piece', array('fabric' => 'Waffle Cotton', 'gsm' => 450)),
                array('towel', 'Bath Towel', 'Piece', array('towelType' => 'Bath', 'fabric' => 'Terry Cotton', 'gsm' => 500, 'size' => '30" × 60"')),
                array('towel', 'Hand Towel', 'Piece', array('towelType' => 'Hand', 'fabric' => 'Terry Cotton', 'gsm' => 450, 'size' => '16" × 30"')),
                array('towel', 'Face Towel', 'Piece', array('towelType' => 'Face', 'fabric' => 'Terry Cotton', 'gsm' => 400, 'size' => '12" × 12"')),
            );
            foreach ($P as $i => $p) {
                Repository::create('products', (object)array('id' => Repository::newId('prd'), 'name' => $p[1], 'categoryId' => $cats[$p[0]], 'unit' => $p[2],
                    'defaults' => (object)$p[3], 'description' => '', 'active' => true, 'sku' => 'IST-' . str_pad((string)($i + 1), 3, '0', STR_PAD_LEFT)));
            }
            Repository::setDoc('flag.seeded', 'masters');
            Repository::setDoc('flag.migr.textileScope', true);   // new installs already have the textile-only catalogue
        });
    }
}
