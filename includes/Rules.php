<?php
/**
 * Server-side business rules. The browser (assets/js/core/services.js, pages/*.js) applies the same checks to give instant
 * feedback, but nothing relies on that: every write through api/data.php passes through here, so a hand-made API request
 * cannot store an invalid phone number, a company without a billing address, an over-sized batch, a changed customer rating…
 * Each check throws ApiError(422|409, <safe message>, <code>); messages are shown to the user as they are.
 */
class Rules
{
    const DELIVERY_STATUSES = array('Pending', 'In Transit', 'Delivered', 'Delivery Issue', 'Returned');
    const QC_RESULTS = array('Pending', 'Pass', 'Fail', 'Conditional');
    /** Batch workflow: Batch created -> Production -> Packing -> Packing Complete. Older records may still hold design / qc / ready / dispatched; Repository::decode maps them. */
    const STAGES = array('queued', 'production', 'packing', 'packed');
    const LEGACY_STAGES = array('design' => 'queued', 'qc' => 'packed', 'ready' => 'packed', 'dispatched' => 'packed');
    /** Order statuses of the earlier workflow that are shown under their new names. Delivered / Dispatched / Partially Dispatched are history and stay as they are. */
    const LEGACY_ORDER_STATUS = array('Pending Production' => 'Batch', 'In Production' => 'Production', 'QC Pending' => 'Packing Complete', 'Ready for Dispatch' => 'Packing Complete');
    const COMPLAINT_STATUSES = array('Open', 'Resolved');
    const COMPANY_TYPES = array('Hospital', 'Hotel', 'Institutional', 'Other');
    /** The allowed business types: the list saved in Settings (companyTypes), or the built-in four. */
    public static function companyTypes()
    {
        $doc = Repository::getDoc('settings');
        if ($doc && isset($doc->companyTypes) && is_array($doc->companyTypes) && count($doc->companyTypes)) return array_values(array_map('strval', $doc->companyTypes));
        return self::COMPANY_TYPES;
    }

    /* ── small helpers ────────────────────────────────────────────── */
    public static function txt($v) { return is_string($v) ? trim($v) : (is_scalar($v) ? trim((string)$v) : ''); }
    /** "null" / "undefined" typed or saved by mistake are treated as empty. */
    public static function clean($v)
    {
        $t = self::txt($v);
        return preg_match('/^(null|undefined)$/i', $t) ? '' : $t;
    }
    public static function get($o, $k, $d = null) { return (is_object($o) && isset($o->$k)) ? $o->$k : $d; }
    public static function num($v) { return is_numeric($v) ? (float)$v : 0.0; }
    private static function fail($msg, $code = 'VALIDATION', $status = 422) { throw new ApiError($status, $msg, $code); }

    /** Phone number rule — keep identical to U.phoneError() in assets/js/core/util.js. Returns an error text or ''. */
    public static function phoneError($s)
    {
        $s = trim((string)$s);
        if ($s === '') return '';
        if (!preg_match('/^\+?[0-9][0-9\s\-()]*$/', $s)) return 'Phone numbers can contain only digits, spaces, - ( ) and a leading + for the country code.';
        $d = preg_replace('/\D/', '', $s);
        if ($s[0] === '+') {
            if (strpos($d, '91') === 0) return strlen($d) === 12 ? '' : 'An Indian (+91) number needs exactly 10 digits after the country code.';
            return (strlen($d) >= 8 && strlen($d) <= 15) ? '' : 'An international number needs 8 to 15 digits including the country code.';
        }
        return (strlen($d) >= 8 && strlen($d) <= 13) ? '' : 'Enter a valid phone number (10-digit mobile, or landline with area code).';
    }
    public static function phone($s, $label = 'Phone number')
    {
        $e = self::phoneError($s);
        if ($e !== '') self::fail($label . ' "' . mb_substr((string)$s, 0, 25, 'UTF-8') . '": ' . $e, 'BAD_PHONE');
    }
    /** [{label, number}] */
    public static function phones($list, $label = 'Phone number')
    {
        if ($list === null) return;
        if (!is_array($list)) self::fail($label . 's must be a list.');
        foreach ($list as $p) {
            $n = is_object($p) ? (isset($p->number) ? $p->number : '') : $p;
            self::phone($n, $label);
        }
    }
    public static function email($s, $label = 'Email')
    {
        $s = trim((string)$s);
        if ($s === '') return;
        if (self::hasEmoji($s) || !preg_match('/^[a-zA-Z0-9.!#$%&\'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/', $s)) {
            self::fail('Please enter a valid email address.', 'BAD_EMAIL');
        }
    }
    public static function date($s, $label)
    {
        $s = trim((string)$s);
        if ($s === '') return;
        $d = DateTime::createFromFormat('Y-m-d', substr($s, 0, 10));
        if (!$d || $d->format('Y-m-d') !== substr($s, 0, 10)) self::fail($label . ' is not a valid date.', 'BAD_DATE');
    }
    public static function nonNegative($v, $label)
    {
        if ($v === null || $v === '') return 0.0;
        if (!is_numeric($v) || (float)$v < 0) self::fail($label . ' must be a number that is not negative.', 'BAD_NUMBER');
        return (float)$v;
    }

    /* ── addresses / companies ────────────────────────────────────── */
    public static function hasEmoji($s)
    {
        return (bool)preg_match('/[\x{1F300}-\x{1F9FF}\x{1F600}-\x{1F64F}\x{1F680}-\x{1F6FF}\x{1F700}-\x{1F77F}\x{1F780}-\x{1F7FF}\x{1F800}-\x{1F8FF}\x{1FA00}-\x{1FAFF}\x{2600}-\x{26FF}\x{2700}-\x{27BF}\x{1F1E6}-\x{1F1FF}\x{FE00}-\x{FE0F}\x{200D}\x{20E3}]/u', (string)$s);
    }
    public static function cleanEmoji($s)
    {
        return preg_replace('/[\x{1F300}-\x{1F9FF}\x{1F600}-\x{1F64F}\x{1F680}-\x{1F6FF}\x{1F700}-\x{1F77F}\x{1F780}-\x{1F7FF}\x{1F800}-\x{1F8FF}\x{1FA00}-\x{1FAFF}\x{2600}-\x{26FF}\x{2700}-\x{27BF}\x{1F1E6}-\x{1F1FF}\x{FE00}-\x{FE0F}\x{200D}\x{20E3}]/u', '', (string)$s);
    }
    public static function checkCity($s, $label = 'City')
    {
        $s = trim((string)$s);
        if ($s === '') return;
        if (self::hasEmoji($s) || preg_match('/\d/', $s) || !preg_match('/^[\p{L}\s.\-\']{2,}$/u', $s)) {
            self::fail($label . ' must be a valid city name (letters only, no emojis or special characters).', 'BAD_CITY');
        }
    }
    public static function checkState($s, $label = 'State')
    {
        $s = trim((string)$s);
        if ($s === '') return;
        if (self::hasEmoji($s) || preg_match('/\d/', $s) || !preg_match('/^[\p{L}\s.\-\']{2,}$/u', $s)) {
            self::fail($label . ' must be a valid state name (letters only, no emojis or numbers).', 'BAD_STATE');
        }
    }
    public static function checkPersonName($s, $label = 'Name')
    {
        $s = trim((string)$s);
        if ($s === '') return;
        if (self::hasEmoji($s)) {
            self::fail($label . ' cannot contain emojis.', 'BAD_NAME');
        }
        if (!preg_match('/^[\p{L}\s.\-\']{2,100}$/u', $s) || !preg_match('/[\p{L}]/u', $s)) {
            self::fail($label . ' must be a valid name (letters, spaces, dots or hyphens only; no emojis or special characters).', 'BAD_NAME');
        }
    }
    public static function checkMeaningfulText($s, $label = 'Text')
    {
        $s = trim((string)$s);
        if ($s === '') return;
        if (self::hasEmoji($s)) {
            self::fail($label . ' cannot contain emojis.', 'BAD_TEXT');
        }
        if (!preg_match('/[\p{L}\p{N}]/u', $s)) {
            self::fail($label . ' must contain meaningful text.', 'BAD_TEXT');
        }
    }
    public static function validPin($pin, $country)
    {
        $pin = trim((string)$pin);
        if (preg_match('/^india$/i', trim((string)($country ?: 'India')))) return (bool)preg_match('/^[0-9]{6}$/', $pin);
        return (bool)preg_match('/^[A-Za-z0-9][A-Za-z0-9 -]{1,8}[A-Za-z0-9]$/', $pin);
    }
    /** No address field is mandatory; whatever is filled in must be valid. Returns an error text or ''. */
    public static function billingError($a)
    {
        $line1 = trim((string)self::get($a, 'line1', ''));
        if ($line1 !== '' && (self::hasEmoji($line1) || !preg_match('/[\p{L}\p{N}]/u', $line1) || !preg_match('/^[\p{L}\p{N}\s,.\/\-#&\'()]+$/u', $line1))) {
            return 'Enter a valid address (no emojis).';
        }
        $city = trim((string)self::get($a, 'city', ''));
        if ($city !== '' && (self::hasEmoji($city) || preg_match('/\d/', $city) || !preg_match('/^[\p{L}\s.\-\']{2,}$/u', $city))) {
            return 'Enter a valid city name (letters only, no emojis or special characters).';
        }
        $state = trim((string)self::get($a, 'state', ''));
        if ($state !== '' && (self::hasEmoji($state) || preg_match('/\d/', $state) || !preg_match('/^[\p{L}\s.\-\']{2,}$/u', $state))) {
            return 'Enter a valid state name (letters only, no emojis or numbers).';
        }
        if (self::clean(self::get($a, 'pincode', '')) !== '' && !self::validPin(self::get($a, 'pincode', ''), self::get($a, 'country', 'India'))) {
            return preg_match('/^india$/i', trim((string)self::get($a, 'country', 'India'))) ? 'Billing PIN code must be 6 digits (e.g. 641001).' : 'Enter a valid billing postal code.';
        }
        return '';
    }
    public static function normName($s)
    {
        return preg_replace('/\s+/', ' ', mb_strtolower(trim((string)$s), 'UTF-8'));
    }

    /** A contact person needs a name and at least one valid typed phone. Designation, department and email are optional. */
    public static function contactComplete($ct, $i)
    {
        $who = 'Contact person #' . ($i + 1);
        if (self::clean(self::get($ct, 'name', '')) === '') self::fail($who . ' needs a name.', 'REQUIRED');
        $n = 0;
        foreach ((array)self::get($ct, 'phones', array()) as $p) {
            $num = is_object($p) ? trim((string)self::get($p, 'number', '')) : trim((string)$p);
            if ($num === '') continue;
            if (is_object($p) && trim((string)self::get($p, 'label', '')) === '') self::fail($who . ': select the phone type for ' . $num . '.', 'BAD_PHONE');
            $n++;
        }
        if ($n < 1) self::fail($who . ' needs at least one phone number.', 'PHONE_REQUIRED');
    }

    /** At least one typed phone for a customer / hotel record. Email is optional (its format is checked when given). */
    public static function requireContactInfo($cur, $what)
    {
        $n = 0;
        foreach ((array)self::get($cur, 'phones', array()) as $p) {
            $num = is_object($p) ? trim((string)self::get($p, 'number', '')) : trim((string)$p);
            if ($num === '') continue;
            if (is_object($p) && trim((string)self::get($p, 'label', '')) === '') self::fail('Select the phone type (Mobile, Office…) for ' . $num . '.', 'BAD_PHONE');
            $n++;
        }
        if ($n < 1) self::fail('At least one ' . strtolower($what) . ' phone number is required.', 'PHONE_REQUIRED');
    }

    /** Companies: create always; update only the parts the patch touches (so system updates such as "last contact" never trip over old data). */
    public static function company($cur, $prev, $patchKeys, $isCreate)
    {
        $touch = function ($k) use ($patchKeys, $isCreate) { return $isCreate || in_array($k, $patchKeys, true); };
        if ($touch('name')) {
            $name = self::clean(self::get($cur, 'name', ''));
            if ($name === '') self::fail('Company name is required.', 'REQUIRED');
            $dup = Database::q('SELECT code FROM companies WHERE LOWER(TRIM(name)) = ? AND id <> ? LIMIT 1', array(self::normName($name), (string)self::get($cur, 'id', '')))->fetchColumn();
            if ($dup) self::fail('A company named "' . $name . '" already exists (' . $dup . '). Open that company instead of creating a duplicate.', 'DUPLICATE_NAME', 409);
        }
        if ($touch('type') && self::clean(self::get($cur, 'type', '')) !== '' && !in_array($cur->type, self::companyTypes(), true)) self::fail('Choose a valid company type.', 'BAD_TYPE');
        if ($isCreate && self::clean(self::get($cur, 'type', '')) === '') self::fail('Company type is required.', 'REQUIRED');
        if ($touch('email')) self::email(self::get($cur, 'email', ''), 'Company email');
        if (($isCreate && self::clean(self::get($cur, 'convertedFromId', '')) === '') || in_array('email', $patchKeys, true) || in_array('phones', $patchKeys, true)) self::requireContactInfo($cur, 'Hotel');
        if ($touch('gstin')) {
            $g = strtoupper(trim((string)self::get($cur, 'gstin', '')));
            if ($g !== '' && !preg_match('/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $g)) self::fail('GSTIN "' . $g . '" is not in the correct 15-character format.', 'BAD_GSTIN');
        }
        if ($touch('phones')) self::phones(self::get($cur, 'phones', array()), 'Company phone number');
        if ($touch('contacts')) {
            $old = array(); $fromLead = ($isCreate && self::clean(self::get($cur, 'convertedFromId', '')) !== '') || in_array('mergedFromId', $patchKeys, true);   // conversion copies a customer's contacts as they are
            foreach ((array)self::get($prev, 'contacts', array()) as $oc) $old[(string)self::get($oc, 'id', '')] = json_encode($oc);
            foreach ((array)self::get($cur, 'contacts', array()) as $i => $ct) {
                $oid = (string)self::get($ct, 'id', '');
                if (!$fromLead && (!isset($old[$oid]) || $old[$oid] !== json_encode($ct))) self::contactComplete($ct, $i);   // saved contacts that were not touched are left alone
                if (self::clean(self::get($ct, 'name', '')) === '') self::fail('Contact person #' . ($i + 1) . ' needs a name.', 'REQUIRED');
                self::email(self::get($ct, 'email', ''), 'Email of contact "' . self::get($ct, 'name', '') . '"');
                self::phones(self::get($ct, 'phones', array()), 'Phone number of contact "' . self::get($ct, 'name', '') . '"');
            }
        }
        if ($touch('addresses')) {
            foreach ((array)self::get($cur, 'addresses', array()) as $a) {
                $p = trim((string)self::get($a, 'pincode', ''));
                if ($p !== '' && !self::validPin($p, self::get($a, 'country', 'India'))) self::fail('PIN code "' . $p . '" is not valid.', 'BAD_PIN');
                $e = self::billingError($a);
                if ($e !== '') self::fail($e, 'BAD_ADDRESS');
            }
        }
    }

    public static function lead($cur, $patchKeys, $isCreate)
    {
        $touch = function ($k) use ($patchKeys, $isCreate) { return $isCreate || in_array($k, $patchKeys, true); };
        if ($touch('companyName')) {
            $cn = self::clean(self::get($cur, 'companyName', ''));
            if ($cn === '') self::fail('Company name is required.', 'REQUIRED');
            if (self::hasEmoji($cn)) self::fail('Company name cannot contain emojis.', 'BAD_NAME');
        }
        if ($touch('city')) self::checkCity(self::get($cur, 'city', ''), 'City');
        if ($touch('state')) self::checkState(self::get($cur, 'state', ''), 'State');
        if ($touch('sourceDetails')) {
            $sd = trim((string)self::get($cur, 'sourceDetails', ''));
            if ($sd !== '') {
                if (self::hasEmoji($sd)) self::fail('Source details cannot contain emojis.', 'BAD_SOURCE');
                if (!preg_match('/[\p{L}\p{N}]/u', $sd)) self::fail('Source details must contain meaningful text.', 'BAD_SOURCE');
            }
        }
        if ($touch('contactName')) {
            $ct = trim((string)self::get($cur, 'contactName', ''));
            if ($ct !== '' && self::hasEmoji($ct)) self::fail('Contact person cannot contain emojis.', 'BAD_NAME');
        }
        if ($touch('designation')) {
            $desig = trim((string)self::get($cur, 'designation', ''));
            if ($desig !== '' && self::hasEmoji($desig)) self::fail('Designation cannot contain emojis.', 'BAD_DESIGNATION');
        }
        if ($touch('email')) self::email(self::get($cur, 'email', ''));
        if ($touch('phones')) self::phones(self::get($cur, 'phones', array()));
        if ((($isCreate && self::clean(self::get($cur, 'importBatchId', '')) === '')) || in_array('email', $patchKeys, true) || in_array('phones', $patchKeys, true)) self::requireContactInfo($cur, 'Customer');
        // the shared Customer / Hotel form also sends gstin, website, contacts[] and addresses[] — same checks as a hotel gets
        if ($touch('gstin')) {
            $g = strtoupper(trim((string)self::get($cur, 'gstin', '')));
            if ($g !== '' && !preg_match('/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $g)) self::fail('GSTIN "' . $g . '" is not in the correct 15-character format.', 'BAD_GSTIN');
        }
        if ($touch('website') && self::hasEmoji((string)self::get($cur, 'website', ''))) self::fail('Website cannot contain emojis.', 'BAD_WEBSITE');
        if ($touch('contacts')) {
            foreach ((array)self::get($cur, 'contacts', array()) as $i => $ct) {
                self::contactComplete($ct, $i);
                if (self::clean(self::get($ct, 'name', '')) === '') self::fail('Contact person #' . ($i + 1) . ' needs a name.', 'REQUIRED');
                self::email(self::get($ct, 'email', ''), 'Email of contact "' . self::get($ct, 'name', '') . '"');
                self::phones(self::get($ct, 'phones', array()), 'Phone number of contact "' . self::get($ct, 'name', '') . '"');
            }
        }
        if ($touch('addresses')) {
            foreach ((array)self::get($cur, 'addresses', array()) as $a) {
                $p = trim((string)self::get($a, 'pincode', ''));
                if ($p !== '' && !self::validPin($p, self::get($a, 'country', 'India'))) self::fail('PIN code "' . $p . '" is not valid.', 'BAD_PIN');
                $e = self::billingError($a);
                if ($e !== '') self::fail($e, 'BAD_ADDRESS');
            }
        }
        if ($touch('billing')) {
            $b = self::get($cur, 'billing');
            if ($b && is_object($b)) {
                $e = self::billingError($b);
                if ($e !== '') self::fail($e, 'BAD_ADDRESS');
            }
        }
    }

    public static function user($cur, $patchKeys, $isCreate)
    {
        if ($isCreate || in_array('phone', $patchKeys, true)) self::phone(self::get($cur, 'phone', ''), 'Phone number');
        if ($isCreate || in_array('email', $patchKeys, true)) self::email(self::get($cur, 'email', ''));
        if (($isCreate || in_array('name', $patchKeys, true)) && self::clean(self::get($cur, 'name', '')) === '') self::fail('Full name is required.', 'REQUIRED');
    }

    public static function call($cur, $isCreate)
    {
        if ($isCreate && self::clean(self::get($cur, 'outcome', '')) === '') self::fail('Pick the call outcome.', 'REQUIRED');
        $ph = self::clean(self::get($cur, 'phone', ''));
        if ($ph !== '') {
            if (!preg_match('/^[6-9][0-9]{9}$/', $ph)) {
                self::fail('Number called must be a 10-digit mobile number starting with 6-9.', 'BAD_PHONE');
            }
        }
    }

    /* ── enquiries / quotations / orders ──────────────────────────── */
    public static function enquiry($cur, $patchKeys, $isCreate, $prev = null)
    {
        if (!$isCreate && !in_array('items', $patchKeys, true)) return;
        $items = self::get($cur, 'items', array());
        if (!is_array($items)) self::fail('Enquiry items must be a list.');
        if (!empty($cur->isDraft)) {   // a draft may be incomplete, but never nonsensical
            foreach ($items as $i => $it) { $q = self::get($it, 'qty', 0); if ($q !== null && $q !== '' && (!is_numeric($q) || (float)$q < 0)) self::fail('Enquiry line ' . ($i + 1) . ': quantity cannot be negative.', 'BAD_QTY'); }
            return;
        }
        foreach ($items as $i => $it) {
            $q = self::get($it, 'qty', null);
            if ($q === null || $q === '' || !is_numeric($q) || (float)$q <= 0) self::fail('Enquiry line ' . ($i + 1) . ': quantity must be more than 0.', 'BAD_QTY');
            // Customized products need customer notes and at least one reference image (a line already saved as Customized before is left alone)
            if (self::get($it, 'mode', '') === 'Customized') {
                $was = false;
                foreach ((array)self::get($prev, 'items', array()) as $pi) if (self::get($pi, 'id', '') === self::get($it, 'id', '') && self::get($pi, 'mode', '') === 'Customized') $was = true;
                if (!$was) {
                    if (self::clean(self::get($it, 'customerNotes', '')) === '') self::fail('Customer notes are required.', 'NOTES_REQUIRED');
                    $n = (int)Database::q("SELECT COUNT(*) FROM files WHERE owner_type = 'enquiryItem' AND owner_id = ?", array((string)self::get($it, 'id', '')))->fetchColumn();
                    if ($n < 1) self::fail('Please upload at least one reference image.', 'IMAGE_REQUIRED');
                }
            }
            self::customisationSpecs($it, 'Enquiry line ' . ($i + 1) . ': ');
        }
    }

    /** Customized lines must carry Logo Customisation, Embroidery Details and Print / Pattern (when the product's category has those fields). */
    public static function customisationSpecs($it, $prefix)
    {
        if (self::get($it, 'mode', '') !== 'Customized') return;
        $cat = (string)self::get($it, 'categoryId', '');
        $specs = self::get($it, 'specs', null);
        foreach (Repository::listAll('specFields') as $f) {
            $key = self::get($f, 'key', '');
            if (!in_array($key, array('logo', 'embroidery', 'pattern'), true) || self::get($f, 'active', true) === false) continue;
            $cats = (array)self::get($f, 'categoryIds', array());
            if ($cat === '' || !in_array($cat, $cats, true)) continue;
            $v = is_object($specs) ? self::get($specs, $key, '') : '';
            if (!is_scalar($v) || trim((string)$v) === '' || trim((string)$v) === '—') self::fail($prefix . self::get($f, 'label', $key) . ' is required for customized products.', 'SPEC_REQUIRED');
        }
    }
    public static function quotation($cur, $patchKeys, $isCreate, $prev = null)
    {
        if (!$isCreate && !in_array('revisions', $patchKeys, true)) return;
        $revs = (array)self::get($cur, 'revisions', array()); $lastRev = end($revs);
        $oldGst = array();   // GST rates already saved on a line (by line id): historical values are kept, never newly set
        foreach ((array)self::get($prev, 'revisions', array()) as $pr) foreach ((array)self::get($pr, 'items', array()) as $pit) $oldGst[(string)self::get($pit, 'lineId', '') . '|' . (float)self::get($pit, 'taxPct', 0)] = true;
        foreach ((array)self::get($cur, 'revisions', array()) as $rev) {
            foreach ((array)self::get($rev, 'items', array()) as $i => $it) {
                $line = 'Quotation R' . self::get($rev, 'rev', '?') . ' line ' . ($i + 1) . ': ';
                if (!is_numeric(self::get($it, 'qty', 0)) || (float)self::get($it, 'qty', 0) <= 0) self::fail($line . 'quantity must be more than 0.', 'BAD_QTY');
                foreach (array('rate' => 'unit price', 'discountPct' => 'discount %', 'taxPct' => 'GST %') as $k => $lbl) {
                    $v = self::get($it, $k, 0);
                    if ($v !== null && $v !== '' && (!is_numeric($v) || (float)$v < 0)) self::fail($line . $lbl . ' cannot be negative.', 'BAD_NUMBER');
                }
                if ((float)self::get($it, 'discountPct', 0) > 100) self::fail($line . 'discount cannot be more than 100%.', 'BAD_NUMBER');
                $tp = (float)self::get($it, 'taxPct', 0);
                if (!in_array($tp, array(0.0, 5.0, 18.0), true) && !isset($oldGst[(string)self::get($it, 'lineId', '') . '|' . $tp])) self::fail($line . 'GST must be 0%, 5% or 18%.', 'BAD_GST');
                if ($rev === $lastRev) self::customisationSpecs($it, $line);
            }
        }
    }
    public static function order($cur, $isCreate)
    {
        if (!$isCreate) return;
        $g = self::get($cur, 'gstPct', null);
        if ($g === null || $g === '') self::fail('Select a GST percentage to confirm the order.', 'GST_REQUIRED');
        if (!is_numeric($g) || !in_array((float)$g, array(0.0, 5.0, 18.0), true)) self::fail('GST must be one of 0%, 5% or 18%.', 'BAD_GST');
        self::advanceCheck($cur, true);
        $items = self::get($cur, 'items', array());
        if (!is_array($items) || !count($items)) self::fail('An order needs at least one line.', 'REQUIRED');
        foreach ($items as $i => $it) {
            if (!is_numeric(self::get($it, 'qty', 0)) || (float)self::get($it, 'qty', 0) <= 0) self::fail('Order line ' . ($i + 1) . ': quantity must be more than 0.', 'BAD_QTY');
        }
        if (empty($cur->companyId) && empty($cur->leadId)) self::fail('An order needs a customer.', 'REQUIRED');
        if (self::hasEmoji(self::get($cur, 'poRef', ''))) self::fail('Customer PO / reference cannot contain emojis.', 'BAD_INPUT');
    }

    /** Advance Amount Paid: a number, not negative, not more than the order value. Absent / empty counts as 0. */
    public static function advanceCheck($cur, $required = false)
    {
        $a = self::get($cur, 'advancePaid', null);
        if ($a === null || $a === '') { if ($required) self::fail('Enter the advance amount paid (0 if none).', 'ADVANCE_REQUIRED'); return; }
        if (!is_numeric($a)) self::fail('Advance amount must be a number.', 'BAD_ADVANCE');
        if ((float)$a < 0) self::fail('Advance amount cannot be negative.', 'BAD_ADVANCE');
        $t = self::get(self::get($cur, 'totals'), 'total', null);
        if ($t !== null && is_numeric($t) && round((float)$a, 2) > round((float)$t, 2)) self::fail('Advance amount cannot be more than the order value.', 'BAD_ADVANCE');
    }
    /** Order edits: only the GST % / advance touched by the patch are checked, so older orders are never blocked. */
    public static function orderUpdate($cur, $patchKeys)
    {
        if (in_array('gstPct', $patchKeys, true)) {
            $g = self::get($cur, 'gstPct', null);
            if ($g !== null && $g !== '' && (!is_numeric($g) || !in_array((float)$g, array(0.0, 5.0, 18.0), true))) self::fail('GST must be one of 0%, 5% or 18%.', 'BAD_GST');
        }
        if (in_array('advancePaid', $patchKeys, true)) self::advanceCheck($cur, true);
    }

    /* ── production batches ───────────────────────────────────────── */
    public static function qcCleared($b)
    {
        $qc = self::get($b, 'qc');
        $res = self::get($qc, 'result', '');
        $ov = self::get($qc, 'override');
        return $res === 'Pass' || $res === 'Conditional' || ($ov && self::clean(self::get($ov, 'reason', '')) !== '');
    }

    /** Units already placed in batches for each order line (optionally ignoring one batch). */
    public static function batchedByLine($orderId, $exceptId = null)
    {
        $used = array();
        foreach (Database::q('SELECT id, data FROM batches WHERE order_id = ?', array($orderId))->fetchAll() as $r) {
            if ($exceptId !== null && $r['id'] === $exceptId) continue;
            $d = json_decode($r['data']);
            foreach ((array)self::get($d, 'lines', array()) as $l) {
                $k = (string)self::get($l, 'lineId', '');
                $used[$k] = (isset($used[$k]) ? $used[$k] : 0) + self::num(self::get($l, 'qty', 0));
            }
        }
        return $used;
    }

    public static function batchCreate($rec)
    {
        $orderId = self::get($rec, 'orderId', '');
        $row = $orderId ? Database::q('SELECT * FROM orders WHERE id = ? FOR UPDATE', array($orderId))->fetch() : null;
        if (!$row) self::fail('Pick an order for the batch.', 'REQUIRED');
        $ord = Repository::decode('orders', $row);
        if (in_array(self::get($ord, 'manualStatus', ''), array('Cancelled', 'On Hold'), true)) self::fail('Order ' . $ord->orderNo . ' is ' . $ord->manualStatus . ' — resume it before creating a batch.', 'ORDER_BLOCKED', 409);
        $lines = self::get($rec, 'lines', null);
        if (!is_array($lines) || !count($lines)) self::fail('Enter a quantity for at least one line.', 'REQUIRED');
        $items = array();
        foreach ((array)$ord->items as $it) $items[(string)self::get($it, 'lineId', '')] = $it;
        $used = self::batchedByLine($orderId);
        $total = 0.0; $seen = array();
        foreach ($lines as $l) {
            $lid = (string)self::get($l, 'lineId', '');
            if (!isset($items[$lid])) self::fail('A batch line does not belong to this order.', 'BAD_REFERENCE');
            if (isset($seen[$lid])) self::fail('The same order line appears twice in the batch.', 'BAD_QTY');
            $seen[$lid] = true;
            $q = self::get($l, 'qty', 0);
            if (!is_numeric($q) || (float)$q <= 0) self::fail('Batch quantities must be more than 0.', 'BAD_QTY');
            $left = self::num(self::get($items[$lid], 'qty', 0)) - (isset($used[$lid]) ? $used[$lid] : 0);
            if ((float)$q > $left + 1e-9) self::fail(self::get($items[$lid], 'productName', 'Line') . ': only ' . rtrim(rtrim(number_format(max(0, $left), 3, '.', ''), '0'), '.') . ' left to put into batches (ordered ' . self::get($items[$lid], 'qty', 0) . ').', 'OVER_PRODUCTION', 409);
            $total += (float)$q;
        }
        $rec->qty = $total;   // never trust a client-supplied total
        $sd = self::clean(self::get($rec, 'startDate', '')); $ed = self::clean(self::get($rec, 'expectedDate', ''));
        self::date($sd, 'Start date'); self::date($ed, 'Expected completion date');
        if ($sd !== '' && $ed !== '' && $ed < $sd) self::fail('Expected completion is before the start date.', 'BAD_DATE');
    }

    public static function batchUpdate($prev, $cur, $patchKeys)
    {
        $qc = null;   // QC is no longer part of the workflow (old inspections stay readable but are not edited)
        if ($qc) {
            $res = self::get($qc, 'result', 'Pending');
            if (!in_array($res, self::QC_RESULTS, true)) self::fail('QC result must be Pass, Fail or Conditional.', 'BAD_QC');
            if (in_array('qc', $patchKeys, true)) {
                $pq = self::get($prev, 'qc');
                $pres = self::get($pq, 'result', 'Pending');
                $stageSame = self::get($cur, 'stage') === self::get($prev, 'stage');
                $detailsChanged = false;
                foreach (array('inspector', 'date', 'checklist', 'defects', 'corrective', 'remarks') as $k) {
                    if (!self::sameJson(self::get($qc, $k), self::get($pq, $k))) $detailsChanged = true;
                }
                // "Save inspection" without choosing a result, or flipping a recorded result back to Pending, is not allowed
                // (a stage change that resets QC for re-inspection is a different thing and still goes through)
                if ($res === 'Pending' && $stageSame && ($detailsChanged || ($pres !== 'Pending' && self::stageIndex(self::get($cur, 'stage')) >= self::stageIndex('qc')))) {
                    self::fail('QC result is required — choose Pass, Fail or Conditional.', 'QC_REQUIRED');
                }
                if ($res === 'Fail' && $res !== $pres && self::clean(self::get($qc, 'defects', '')) === '') self::fail('Describe the defects for a failed QC.', 'REQUIRED');
            }
            $ovNew = self::get($qc, 'override'); $ovOld = self::get(self::get($prev, 'qc'), 'override');
            if ($ovNew && json_encode($ovNew) !== json_encode($ovOld)) Auth::requirePerm(array('dispatch.override'));
        }
        $st = self::get($cur, 'stage', 'queued');
        if (isset(self::LEGACY_STAGES[$st])) $st = self::LEGACY_STAGES[$st];
        if (!in_array($st, self::STAGES, true)) self::fail('Unknown production stage.', 'BAD_STAGE');
        $pst = self::get($prev, 'stage', 'queued');
        if (isset(self::LEGACY_STAGES[$pst])) $pst = self::LEGACY_STAGES[$pst];
        if ($st !== $pst) {
            if (self::stageIndex($st) > self::stageIndex($pst) + 1) self::fail('Move one stage at a time — the next stage after ' . $pst . ' is ' . self::STAGES[self::stageIndex($pst) + 1] . '.', 'BAD_STAGE', 409);
            if ($st === 'packed' && self::clean(self::get($cur, 'packedAt', '')) === '') self::fail('Packing Complete records the date and time (packedAt).', 'BAD_STAGE', 409);
        }
        $cp = self::get($cur, 'completion');
        if ($cp && in_array('completion', $patchKeys, true)) {
            $c = self::nonNegative(self::get($cp, 'completedQty', 0), 'Completed quantity');
            $r = self::nonNegative(self::get($cp, 'rejectedQty', 0), 'Damaged / rejected quantity');
            if ($c + $r > self::num(self::get($cur, 'qty', 0)) + 1e-9) self::fail('Completed + damaged/rejected cannot exceed the batch quantity (' . self::get($cur, 'qty', 0) . ').', 'BAD_QTY');
        }
        $pk = self::get($cur, 'packing');
        if ($pk && self::get($pk, 'packageCount') !== null && self::get($pk, 'packageCount') !== '') self::nonNegative($pk->packageCount, 'Packages');
        if ($pk && in_array('packing', $patchKeys, true)) {
            $qcc = self::clean(self::get($pk, 'qcCheck', ''));
            if ($qcc !== '' && !in_array($qcc, array('Yes', 'No'), true)) self::fail('QC check must be Yes or No.', 'BAD_QC_CHECK');
            $don = self::clean(self::get($pk, 'dispatchOn', ''));
            if ($don !== '') self::date($don, 'Dispatch on date');
            $pon = self::clean(self::get($pk, 'packedOn', ''));
            if ($pon !== '') self::date($pon, 'Packed on');
        }
        // Delivery: packages / cartons (a whole number, 1 or more) and the QC check are mandatory when a batch completes delivery or its packing data is saved while in Delivery
        if ($st === 'packed' || (in_array('packing', $patchKeys, true) && $st === 'packing')) {
            $pcn = self::get($pk, 'packageCount', null);
            if ($pcn === null || $pcn === '' || !is_numeric($pcn) || (float)$pcn < 1 || (float)$pcn != floor((float)$pcn)) self::fail('Enter the number of packages / cartons (a whole number, 1 or more).', 'PACKAGES_REQUIRED');
            $qcm = self::clean(self::get($pk, 'qcCheck', ''));
            if ($qcm !== 'Yes' && $qcm !== 'No') self::fail('Select the QC check (Yes or No).', 'QC_CHECK_REQUIRED');
        }
        $ds = self::get($cur, 'design');
        if ($ds && in_array('design', $patchKeys, true)) {
            $apBy = self::clean(self::get($ds, 'approvedBy', ''));
            if ($apBy !== '') self::checkPersonName($apBy, 'Approved by (customer)');
        }
        $prod = self::get($cur, 'production');
        if ($prod && in_array('production', $patchKeys, true)) {
            $pst2 = self::clean(self::get($prod, 'status', ''));
            if ($pst2 !== '' && !in_array($pst2, array('Not Started', 'Queued', 'In Progress', 'On Hold', 'Completed'), true)) self::fail('Choose a valid production status.', 'BAD_STATUS');
            $startedAt = self::clean(self::get($prod, 'startedAt', ''));
            $completedAt = self::clean(self::get($prod, 'completedAt', ''));
            if ($pst2 === 'Completed' && $completedAt === '') self::fail('Select the production completion date.', 'COMPLETED_DATE_REQUIRED');
            if ($startedAt !== '') self::date($startedAt, 'Production started date');
            if ($completedAt !== '') self::date($completedAt, 'Production completed date');
            if ($startedAt !== '' && $completedAt !== '') {
                $sYmd = substr($startedAt, 0, 10);
                $cYmd = substr($completedAt, 0, 10);
                if ($cYmd < $sYmd) self::fail('Production completed date cannot be earlier than started date.', 'BAD_DATE');
            }
            $delayNote = self::clean(self::get($prod, 'delayNote', ''));
            if ($delayNote !== '') self::checkMeaningfulText($delayNote, 'Delay details');
            $remarks = self::clean(self::get($prod, 'remarks', ''));
            if ($remarks !== '') self::checkMeaningfulText($remarks, 'Remarks');
        }
    }
    public static function stageIndex($k) { $i = array_search($k, self::STAGES, true); return $i === false ? -1 : $i; }

    /* ── dispatch & delivery ──────────────────────────────────────── */
    /** Pieces of a batch that can still be dispatched (same maths as Svc.batchDispatchable). */
    public static function dispatchable($batch, $exceptDispatchId = null)
    {
        $cq = self::num(self::get(self::get($batch, 'completion'), 'completedQty', 0));
        $base = $cq > 0 ? $cq : self::num(self::get($batch, 'qty', 0));
        $sent = 0.0;
        foreach (Database::q("SELECT id, qty FROM dispatches WHERE batch_id = ? AND (status IS NULL OR status <> 'Returned')", array($batch->id))->fetchAll() as $r) {
            if ($exceptDispatchId !== null && $r['id'] === $exceptDispatchId) continue;
            $sent += (float)$r['qty'];
        }
        return max(0.0, $base - $sent);
    }

    public static function dispatchCreate($rec)
    {
        self::fail('Dispatch is no longer part of the order workflow, so new dispatch records cannot be created. Existing dispatches stay available to view.', 'DISPATCH_DISABLED', 409);
        $bid = self::get($rec, 'batchId', '');
        $brow = $bid ? Database::q('SELECT * FROM batches WHERE id = ? FOR UPDATE', array($bid))->fetch() : null;
        if (!$brow) self::fail('Pick a production batch to dispatch.', 'REQUIRED');
        $b = Repository::decode('batches', $brow);
        if (self::stageIndex($b->stage) < self::stageIndex('packing')) self::fail($b->batchNo . ' is still at ' . $b->stage . ' — it must reach Packing first.', 'BAD_STAGE', 409);
        if (!self::qcCleared($b)) self::fail('QC for ' . $b->batchNo . ' is "' . self::get(self::get($b, 'qc'), 'result', 'Pending') . '". Dispatch is blocked until QC passes or an admin records an override.', 'QC_REQUIRED', 409);
        $q = self::get($rec, 'qty', null);
        if ($q === null || $q === '' || !is_numeric($q) || (float)$q <= 0) self::fail('Dispatch quantity must be more than 0.', 'BAD_QTY');
        $avail = self::dispatchable($b);
        if ((float)$q > $avail + 1e-9) self::fail('Only ' . rtrim(rtrim(number_format($avail, 3, '.', ''), '0'), '.') . ' pcs of ' . $b->batchNo . ' are left to dispatch.', 'OVER_DISPATCH', 409);
        $ord = Database::q('SELECT * FROM orders WHERE id = ?', array($b->orderId))->fetch();
        if ($ord && in_array($ord['manual_status'], array('Cancelled', 'On Hold'), true)) self::fail('Order is ' . $ord['manual_status'] . ' — resume it before dispatching.', 'ORDER_BLOCKED', 409);
        if (self::clean(self::get($rec, 'transporter', '')) === '') self::fail('Transporter / courier is required.', 'REQUIRED');
        $d = self::clean(self::get($rec, 'date', '')); if ($d === '') self::fail('Dispatch date is required.', 'REQUIRED'); self::date($d, 'Dispatch date');
        $st = self::get($rec, 'status', 'In Transit');
        if (!in_array($st, array('Pending', 'In Transit'), true)) self::fail('A new dispatch is either Pending or In Transit.', 'BAD_STATUS');
        $pc = self::get($rec, 'packageCount', null); if ($pc !== null && $pc !== '') self::nonNegative($pc, 'Packages');
        // customer feedback can only be recorded after delivery, never when the dispatch is created
        $rec->feedback = null; $rec->complaint = null;
    }

    public static function sameJson($a, $b) { return json_encode($a) === json_encode($b); }

    /**
     * Delivery / feedback / complaint rules on an existing dispatch. $user = the signed-in user (stamps who did what).
     * Mutates $cur: server-side stamps (feedback.at/by, complaint.raisedAt/resolvedAt, deliveredQty).
     */
    public static function dispatchUpdate($prev, $cur, $user)
    {
        self::fail('Dispatch records are read-only now — they are kept for history and cannot be changed.', 'DISPATCH_DISABLED', 409);
        $status = self::get($cur, 'status', 'Pending');
        if (!in_array($status, self::DELIVERY_STATUSES, true)) self::fail('Unknown delivery status.', 'BAD_STATUS');
        $pstatus = self::get($prev, 'status', 'Pending');
        if ($status !== $pstatus) {
            $ok = array('Pending' => array('In Transit', 'Delivered', 'Delivery Issue', 'Returned'), 'In Transit' => array('Delivered', 'Delivery Issue', 'Returned'),
                'Delivery Issue' => array('In Transit', 'Delivered', 'Returned'), 'Delivered' => array('Delivery Issue', 'Returned'), 'Returned' => array());
            if (!in_array($status, isset($ok[$pstatus]) ? $ok[$pstatus] : array(), true)) self::fail('A ' . $pstatus . ' dispatch cannot move to ' . $status . '.', 'BAD_TRANSITION', 409);
        }
        $qty = self::num(self::get($cur, 'qty', 0));
        $short = self::nonNegative(self::get($cur, 'shortQty', 0), 'Short quantity');
        $dmg = self::nonNegative(self::get($cur, 'damagedQty', 0), 'Damaged quantity');
        if ($short + $dmg > $qty + 1e-9) self::fail('Short + damaged (' . ($short + $dmg) . ') cannot exceed the dispatched quantity (' . $qty . ').', 'BAD_QTY');
        if (($short > 0 || $dmg > 0) && self::clean(self::get($cur, 'issueNote', '')) === '') self::fail('Add a note explaining the short / damaged quantity.', 'REQUIRED');
        // delivery reference: at least one of Received By / LR number / Tracking number
        $deliveryTouched = $status !== $pstatus
            || self::clean(self::get($prev, 'receivedBy', '')) !== self::clean(self::get($cur, 'receivedBy', ''))
            || self::clean(self::get($prev, 'lrNo', '')) !== self::clean(self::get($cur, 'lrNo', ''))
            || self::clean(self::get($prev, 'trackingNo', '')) !== self::clean(self::get($cur, 'trackingNo', ''))
            || self::clean(self::get($prev, 'deliveredAt', '')) !== self::clean(self::get($cur, 'deliveredAt', ''))
            || self::num(self::get($prev, 'shortQty', 0)) != $short || self::num(self::get($prev, 'damagedQty', 0)) != $dmg
            || self::clean(self::get($prev, 'issueNote', '')) !== self::clean(self::get($cur, 'issueNote', ''));
        if ($deliveryTouched && self::clean(self::get($cur, 'receivedBy', '')) === '' && self::clean(self::get($cur, 'lrNo', '')) === '' && self::clean(self::get($cur, 'trackingNo', '')) === '') {
            self::fail('Please provide at least one of Received By, LR Number, or Tracking Number.', 'DELIVERY_REF_REQUIRED');
        }
        $da = self::clean(self::get($cur, 'deliveredAt', ''));
        if ($da !== '') {
            self::date($da, 'Delivered on');
            if ($da < substr((string)self::get($cur, 'date', ''), 0, 10)) self::fail('Delivered date cannot be before the dispatch date.', 'BAD_DATE');
            if ($da > gmdate('Y-m-d', time() + 86400 * 2)) self::fail('Delivered date cannot be in the future.', 'BAD_DATE');
        }
        if ($status === 'Delivered') {
            if ($deliveryTouched && $da === '') self::fail('Delivered on date is required for a delivered dispatch.', 'REQUIRED');
            if ($deliveryTouched) $cur->deliveredQty = max(0, $qty - $short - $dmg);
        }

        /* feedback & complaint */
        $pfb = self::get($prev, 'feedback'); $fb = self::get($cur, 'feedback');
        $pcp = self::get($prev, 'complaint'); $cp = self::get($cur, 'complaint');
        $fbChanged = !self::sameJson($pfb, $fb); $cpChanged = !self::sameJson($pcp, $cp);
        $oldRating = (int)self::get($pfb, 'rating', 0);
        $newRating = self::get($fb, 'rating', null);
        if ($newRating !== null && $newRating !== '' && $newRating !== 0) {
            if (!is_numeric($newRating) || (int)$newRating != $newRating || $newRating < 1 || $newRating > 5) self::fail('Rating must be a whole number from 1 to 5.', 'BAD_RATING');
        }
        if ($oldRating > 0 && (int)$newRating !== $oldRating) {
            self::fail('The customer rating (' . $oldRating . ' ★) has already been submitted and cannot be changed.', 'RATING_LOCKED', 409);
        }
        if (($fbChanged || $cpChanged)) {
            if ($status !== 'Delivered' && $pstatus !== 'Delivered' && $oldRating === 0) self::fail('Feedback can be recorded once the dispatch is Delivered.', 'NOT_DELIVERED', 409);
        }
        if ($fb && $fbChanged) {
            $comments = self::clean(self::get($fb, 'comments', ''));
            if (mb_strlen($comments, 'UTF-8') > 2000) self::fail('Comments are too long (max 2000 characters).', 'TOO_LONG');
            $fb->comments = $comments;
            $fb->at = gmdate('Y-m-d\TH:i:s.000\Z'); $fb->by = $user->name;
            if ($oldRating === 0 && ($newRating === null || $newRating === '' || (int)$newRating === 0) && $comments === '' && !$cp) {
                self::fail('Select a rating, add comments or record a complaint before saving feedback.', 'REQUIRED');
            }
            if ($newRating !== null && (int)$newRating > 0) $fb->rating = (int)$newRating;
            elseif (isset($fb->rating) && !$fb->rating) $fb->rating = null;
        }
        if ($cp && $cpChanged) {
            $text = self::clean(self::get($cp, 'text', ''));
            $cs = self::clean(self::get($cp, 'status', '')) ?: 'Open';
            $res = self::clean(self::get($cp, 'resolution', ''));
            if ($text === '') {
                if ($res !== '' || self::clean(self::get($cp, 'status', '')) !== '') self::fail('Describe the complaint / issue before setting its status or resolution.', 'REQUIRED');
            } else {
                if (mb_strlen($text, 'UTF-8') > 2000 || mb_strlen($res, 'UTF-8') > 2000) self::fail('Complaint text is too long (max 2000 characters).', 'TOO_LONG');
                if (!in_array($cs, self::COMPLAINT_STATUSES, true)) self::fail('Complaint status must be Open or Resolved.', 'BAD_STATUS');
                if ($cs === 'Resolved' && $res === '') self::fail('Enter the resolution before marking the complaint Resolved.', 'RESOLUTION_REQUIRED');
                $cp->text = $text; $cp->status = $cs; $cp->resolution = $res;
                $wasOpen = $pcp && self::clean(self::get($pcp, 'text', '')) !== '' && self::get($pcp, 'status', 'Open') === 'Open';
                $now = gmdate('Y-m-d\TH:i:s.000\Z');
                if ($cs === 'Open' && !$wasOpen) { $cp->raisedAt = $now; $cp->raisedBy = $user->name; unset($cp->resolvedAt, $cp->resolvedBy); }
                elseif ($cs === 'Open') { $cp->raisedAt = self::get($pcp, 'raisedAt', $now); $cp->raisedBy = self::get($pcp, 'raisedBy', $user->name); }
                if ($cs === 'Resolved') {
                    $cp->raisedAt = self::get($pcp, 'raisedAt', $now); $cp->raisedBy = self::get($pcp, 'raisedBy', $user->name);
                    if (!$pcp || self::get($pcp, 'status') !== 'Resolved') { $cp->resolvedAt = $now; $cp->resolvedBy = $user->name; }
                }
            }
        }
    }
}
