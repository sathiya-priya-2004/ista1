<?php
/**
 * Generic record API used by assets/js/core/store.js (the DB object).
 *
 *   GET  ?action=list&c=<collection>            -> {data:[...]}
 *   GET  ?action=get&c=<collection>&id=<id>     -> {data:{...}|null}
 *   GET  ?action=snapshot                       -> {data:{collection:[...], ...}}
 *   GET  ?action=doc&name=settings              -> {data:{...}|null}
 *   POST {action:'create', c, record}           -> {data:record}
 *   POST {action:'update', c, id, patch}        -> {data:record, previous:record}
 *   POST {action:'put',    c, record}           -> {data:record}          (full replace; used to undo a failed multi-step change)
 *   POST {action:'remove', c, id}               -> {data:true, previous:record|null}
 *   POST {action:'save_doc', name, value}       -> {data:value}
 *   POST {action:'next', key}                   -> {data:n}               (atomic document-number counter)
 *
 * Every call needs a signed-in user; writes also need the matching permission (config/roles.php) and the CSRF header.
 */
require_once __DIR__ . '/../includes/bootstrap.php';

/** Which permissions allow writing each collection (any one is enough). */
function write_perms($coll)
{
    $merge = 'companies.merge';   // merging two companies re-points records in many collections
    $quote = array('quotations.create', 'quotations.edit', 'quotations.send', 'quotations.approve', 'quotations.delete');
    $calls = array('calls.create', 'calls.edit', 'calls.delete');
    $enq = array('enquiries.create', 'enquiries.edit', 'enquiries.delete');
    $prod = array('production.edit', 'production.qc');
    $disp = array('dispatch.create', 'dispatch.edit', 'dispatch.override');
    switch ($coll) {
        case 'users': return array('settings.users');
        case 'leadSources': case 'units': return array('settings.edit');
        case 'categories': case 'specFields': case 'products': return array('products.edit', 'settings.edit');
        case 'importBatches': return array('leads.import');
        case 'leads': return array('leads.create', 'leads.edit', 'leads.delete', 'leads.import', $merge);
        case 'companies': return array_merge(array('companies.create', 'companies.edit', 'companies.delete', $merge, 'leads.edit'), $calls);
        case 'enquiries': return array_merge($enq, $calls, $quote, array('orders.create', 'leads.edit', $merge));
        case 'calls': return array_merge($calls, array($merge, 'leads.edit'));
        case 'followUps': return array_merge($calls, $enq, array('orders.create', 'leads.edit', $merge));
        case 'quotations': return array_merge($quote, array('orders.create', 'leads.edit', $merge));
        case 'orders': return array_merge(array('orders.create', 'orders.edit', 'orders.status', 'orders.cancel', 'leads.edit'), $prod, $disp, array($merge));
        case 'batches': return array_merge($prod, $disp, array('leads.edit', $merge));
        case 'dispatches': return array_merge($disp, array('leads.edit', $merge));
    }
    return array();
}

function any_write_perm()
{
    return array('leads.create', 'companies.create', 'enquiries.create', 'calls.create', 'quotations.create', 'orders.create', 'production.edit', 'dispatch.create', 'dispatch.edit');
}

/** An enquiry has exactly one kind of customer: a company OR a lead (a lead enquiry needs no company). */
function check_enquiry_customer($rec, $isCreate)
{
    Repository::deriveCustomerType($rec);
    $type = isset($rec->customerType) ? $rec->customerType : '';
    // new enquiries are raised for Hotels only (Customer → Convert to Hotel → Enquiry); existing customer enquiries stay editable
    if ($isCreate && $type === 'lead') throw new ApiError(422, 'New enquiries are created for a hotel. Convert the customer to a hotel first.', 'HOTEL_REQUIRED');
    if ($type === 'company') {
        if (empty($rec->companyId)) throw new ApiError(422, 'Select the company for this enquiry.', 'CUSTOMER_REQUIRED');
    } elseif ($type === 'lead') {
        if (empty($rec->leadId)) throw new ApiError(422, 'Select the customer for this enquiry.', 'CUSTOMER_REQUIRED');
        if (!empty($rec->companyId)) throw new ApiError(422, 'A customer enquiry cannot also have a company. Convert the customer to a company instead.', 'CUSTOMER_CONFLICT');
        $lead = Repository::get('leads', $rec->leadId);
        if (!$lead) throw new ApiError(409, 'That customer no longer exists.', 'BAD_REFERENCE');
        if ($isCreate && $lead->status === 'Converted') throw new ApiError(409, 'This customer has been converted to a hotel. Select the hotel instead.', 'LEAD_CONVERTED');
    } else {
        throw new ApiError(422, 'Choose who the enquiry is for: a customer or a company.', 'CUSTOMER_REQUIRED');
    }
}

/** Hotels are never created directly: the only way is converting a customer, so the new record must name its (existing, not Not Relevant, not yet converted) source customer. */
function check_hotel_from_customer($rec)
{
    $from = isset($rec->convertedFromId) ? $rec->convertedFromId : '';
    $lead = is_string($from) && $from !== '' ? Repository::get('leads', $from) : null;
    if (!$lead) throw new ApiError(403, 'Hotels are created by converting a customer. Use "Convert to Hotel" in Customers.', 'HOTEL_VIA_CONVERT');
    if ($lead->status === 'Not Relevant') throw new ApiError(409, 'A customer marked Not Relevant cannot be converted to a hotel.', 'LEAD_NOT_RELEVANT');
    if (!empty($lead->companyId)) throw new ApiError(409, 'This customer has already been converted to a hotel.', 'LEAD_CONVERTED');
}

/** A Not Relevant lead can never become Converted. New / Contacted / Qualified leads may — "Create Enquiry" matches or creates the company and converts the lead in one step. */
function check_lead_conversion($prev, $cur)
{
    if ($cur->status === 'Converted' && $prev->status === 'Not Relevant') {
        throw new ApiError(409, 'A customer marked Not Relevant cannot be converted to a company. Change its status first.', 'LEAD_NOT_RELEVANT');
    }
}

/** Customers / hotels and everything that belongs to them are limited to their Account Owner (see includes/Visibility.php). */
function owned_coll($c) { return in_array($c, array('companies', 'leads', 'enquiries', 'quotations', 'orders', 'batches', 'dispatches', 'calls', 'followUps'), true); }

/** When an admin moves a customer / hotel to another Account Owner, the customer and its hotel (and the open work on them) follow. History (calls, notes, logs) is left as it was. */
function sync_owner_change($c, $id, $newOwner)
{
    if ($c === 'leads') {
        $r = Database::q('SELECT company_id FROM leads WHERE id = ?', array($id))->fetch();
        $co = $r ? $r['company_id'] : null;
        if ($co) Database::q('UPDATE companies SET owner_id = ? WHERE id = ?', array($newOwner, $co));
        $lead = $id;
    } else {
        Database::q('UPDATE leads SET owner_id = ? WHERE company_id = ?', array($newOwner, $id));
        $co = $id; $lead = null;
    }
    foreach (array('enquiries', 'quotations', 'orders', 'follow_ups') as $t) {
        if ($co) Database::q("UPDATE `$t` SET owner_id = ? WHERE company_id = ?", array($newOwner, $co));
        if ($lead) Database::q("UPDATE `$t` SET owner_id = ? WHERE lead_id = ?", array($newOwner, $lead));
    }
    Visibility::reset();
}

/**
 * Orders, batches and dispatch records need the matching permission for what is actually being changed. (write_perms() is only
 * the coarse first gate: it also lets "edit customers" / "merge" through, which exist so that converting or merging a customer
 * can move its records to the hotel. That is all those two may do here.) Which customers a user may touch is checked separately.
 */
function require_record_write($c, $mode, $prev, $cur)
{
    if (!in_array($c, array('orders', 'batches', 'dispatches'), true)) return;
    $deny = function ($what) { throw new ApiError(403, 'You do not have permission to ' . $what . '.', 'FORBIDDEN'); };
    $any = function ($perms) { foreach ($perms as $p) if (Auth::can($p)) return true; return false; };
    $prod = array('production.edit', 'production.qc');
    if ($mode === 'create') {
        $need = array('orders' => array('orders.create'), 'batches' => $prod, 'dispatches' => array('dispatch.create'));
        if (!$any($need[$c])) $deny('create this record');
        return;
    }
    if ($mode === 'remove') {
        $need = array('orders' => array('orders.create', 'orders.cancel'), 'batches' => $prod, 'dispatches' => array('dispatch.edit'));
        if (!$any($need[$c])) $deny('delete this record');
        return;
    }
    $a = $prev ? get_object_vars($prev) : array();
    $b = $cur ? get_object_vars($cur) : array();
    $blank = function ($v) { return $v === null || $v === ''; };
    $changed = array();
    foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
        if ($k === 'updatedAt') continue;
        $x = isset($a[$k]) ? $a[$k] : null; $y = isset($b[$k]) ? $b[$k] : null;
        if (($blank($x) && $blank($y)) || json_encode($x) === json_encode($y)) continue;
        $changed[] = $k;
    }
    if (!$changed) return;
    $link = array('companyId', 'leadId', 'contactId', 'billingAddrId', 'deliveryAddrId');
    if (!array_diff($changed, $link) && $any(array('leads.edit', 'companies.merge'))) return;   // moving records to the hotel
    if ($c === 'batches') { if (!$any($prod)) $deny('change production batches'); return; }
    if ($c === 'dispatches') { if (!$any(array('dispatch.edit', 'dispatch.override'))) $deny('change delivery records'); return; }
    // orders
    $was = isset($a['manualStatus']) ? $a['manualStatus'] : null; $now = isset($b['manualStatus']) ? $b['manualStatus'] : null;
    $cancels = ($was !== $now && ($was === 'Cancelled' || $now === 'Cancelled'))
        || (in_array('status', $changed, true) && isset($b['status']) && $b['status'] === 'Cancelled');
    if ($cancels && !Auth::can('orders.cancel')) $deny('cancel orders');
    if (!$cancels && (string)$was !== (string)$now && !$any(array('orders.status', 'orders.cancel'))) $deny('change the order status');
    // status / history / delivered date follow automatically from the batches; everything else is an order edit
    if (array_diff($changed, array('status', 'history', 'deliveredAt', 'manualStatus'))) { if (!Auth::can('orders.edit')) $deny('edit orders'); return; }
    if (!$any(array_merge($prod, array('orders.create', 'orders.edit', 'orders.status', 'orders.cancel')))) $deny('change orders');
}

/**
 * A user can be removed only while nothing names them. Deleting the row would otherwise blank "Assigned To" on their customers
 * and hotels, and the person on their calls, follow-ups and batches (the database sets these links to empty), with no way back.
 * Such accounts are reassigned first or simply made inactive.
 */
function user_not_in_use($id)
{
    $what = array('companies' => array('hotel', 'hotels'), 'leads' => array('customer', 'customers'), 'enquiries' => array('enquiry', 'enquiries'),
        'quotations' => array('quotation', 'quotations'), 'orders' => array('order', 'orders'), 'batches' => array('production batch', 'production batches'),
        'calls' => array('call', 'calls'), 'follow_ups' => array('follow-up', 'follow-ups'));
    $used = array();
    foreach ($what as $t => $w) {
        $n = (int)Database::q("SELECT COUNT(*) FROM `$t` WHERE owner_id = ?", array($id))->fetchColumn();
        if ($n) $used[] = $n . ' ' . $w[$n === 1 ? 0 : 1];
    }
    if ($used) throw new ApiError(409, 'This user cannot be removed because they are linked to ' . implode(', ', $used) . '. Reassign those first, or untick "Active" to stop the user signing in.', 'USER_IN_USE');
}

api_run(function () {
    $user = Auth::requireUser();
    $isPost = $_SERVER['REQUEST_METHOD'] === 'POST';
    $b = $isPost ? api_body() : null;
    $action = $isPost ? (isset($b->action) ? $b->action : '') : (isset($_GET['action']) ? $_GET['action'] : '');
    $get = function ($k) use ($b, $isPost) {
        if ($isPost) return isset($b->$k) ? $b->$k : null;
        return isset($_GET[$k]) ? $_GET[$k] : null;
    };

    switch ($action) {
        case 'list':
            return array('data' => Visibility::filter($get('c'), Repository::listAll($get('c'), $get('c') === 'activity' ? 5000 : null)));
        case 'get':
            $one = Repository::get($get('c'), $get('id'));
            return array('data' => ($one && !Visibility::visible($get('c'), $one)) ? null : $one);
        case 'snapshot':
            return array('data' => Visibility::filterSnapshot(Repository::snapshot()));
        case 'doc':
            return array('data' => Repository::getDoc($get('name')));
    }
    if (!$isPost) throw new ApiError(400, 'Unknown action');

    $c = isset($b->c) ? $b->c : null;
    switch ($action) {
        case 'create':
            if ($c === 'activity') {
                // anyone signed in may append to the audit log, but identity always comes from the session, never the client
                $rec = Repository::toObject($b->record);
                $rec->userId = $user->id;
                $rec->userName = $user->name;
                if (isset($rec->summary) && is_string($rec->summary)) $rec->summary = mb_substr($rec->summary, 0, 2000, 'UTF-8');
                return array('data' => Repository::create('activity', $rec));
            }
            Auth::requirePerm(write_perms($c));
            require_record_write($c, 'create', null, null);
            if (owned_coll($c) && !Visibility::seesAll()) {
                $nr = Repository::toObject($b->record);
                if ($c === 'leads') $b->record->ownerId = $user->id;                       // a customer you add is yours; only an admin assigns another owner
                elseif ($c === 'companies') {
                    $src = isset($nr->convertedFromId) ? Repository::get('leads', $nr->convertedFromId) : null;
                    if ($src) { Visibility::requireVisible('leads', $src); $b->record->ownerId = $src->ownerId ? $src->ownerId : $user->id; } else $b->record->ownerId = $user->id;
                } else Visibility::requireVisible($c, $nr);
            }
            if ($c === 'enquiries') check_enquiry_customer(Repository::toObject($b->record), true);
            if ($c === 'companies') check_hotel_from_customer(Repository::toObject($b->record));
            if ($c === 'leads' && isset($b->record->status) && $b->record->status === 'Converted') throw new ApiError(409, 'A customer can only become Converted by converting it to a company.', 'LEAD_NOT_QUALIFIED');
            $cg = null;
            $newRec = Repository::toObject($b->record);
            $cg = function ($rec) use ($c) {
                switch ($c) {
                    case 'companies': Rules::company($rec, null, array(), true); break;
                    case 'leads': Rules::lead($rec, array(), true); break;
                    case 'users': Rules::user($rec, array(), true); break;
                    case 'calls': Rules::call($rec, true); break;
                    case 'enquiries': Rules::enquiry($rec, array(), true); break;
                    case 'quotations': Rules::quotation($rec, array(), true); break;
                    case 'orders': Rules::order($rec, true); break;
                    case 'batches': Rules::batchCreate($rec); break;
                    case 'dispatches': Rules::dispatchCreate($rec); break;
                }
            };
            // an imported customer is re-checked as it is saved: the number may have been added since the review step
            if ($c === 'leads' && !empty($newRec->importBatchId)) {
                return array('data' => PhoneCheck::oneAtATime(function () use ($c, $newRec, $cg) {
                    return Repository::create($c, $newRec, 8, function ($rec) use ($cg) { PhoneCheck::requireFree($rec); $cg($rec); });
                }));
            }
            return array('data' => Repository::create($c, $newRec, 8, $cg));
        case 'update':
            if ($c === 'activity') throw new ApiError(403, 'The audit log cannot be edited.', 'FORBIDDEN');
            Auth::requirePerm(write_perms($c));
            $patchKeys = array_keys(get_object_vars(Repository::toObject($b->patch)));
            $ownerBefore = null;
            if (owned_coll($c)) {
                $pv = Repository::get($c, $b->id);
                if ($pv) {
                    Visibility::requireVisible($c, $pv);
                    $ownerBefore = isset($pv->ownerId) ? $pv->ownerId : null;
                    if (($c === 'leads' || $c === 'companies') && in_array('ownerId', $patchKeys, true) && !Visibility::seesAll() && ($b->patch->ownerId ?: null) !== ($ownerBefore ?: null)) throw new ApiError(403, 'Only an admin can change who a customer is assigned to.', 'OWNER_ADMIN_ONLY');
                }
            }
            $guard = function ($prev, $cur) use ($c, $patchKeys, $user) {
                if (owned_coll($c)) Visibility::requireVisible($c, $cur);   // a record cannot be re-pointed at someone else's customer
                require_record_write($c, 'update', $prev, $cur);
                switch ($c) {
                    case 'enquiries': check_enquiry_customer($cur, false); Rules::enquiry($cur, $patchKeys, false, $prev); break;
                    case 'leads': check_lead_conversion($prev, $cur); Rules::lead($cur, $patchKeys, false); break;
                    case 'companies': Rules::company($cur, $prev, $patchKeys, false); break;
                    case 'calls': Rules::call($cur, false); break;
                    case 'users': Rules::user($cur, $patchKeys, false); break;
                    case 'quotations': Rules::quotation($cur, $patchKeys, false, $prev); break;
                    case 'orders': Rules::orderUpdate($cur, $patchKeys); break;
                    case 'batches': Rules::batchUpdate($prev, $cur, $patchKeys); break;
                    case 'dispatches': Rules::dispatchUpdate($prev, $cur, $user); break;
                }
            };
            list($new, $prev) = Repository::update($c, $b->id, $b->patch, $guard);
            if (($c === 'leads' || $c === 'companies') && in_array('ownerId', $patchKeys, true) && Visibility::seesAll() && ($new->ownerId ?: null) !== ($ownerBefore ?: null)) sync_owner_change($c, $b->id, $new->ownerId ?: null);
            return array('data' => $new, 'previous' => $prev);
        case 'put':
            if ($c === 'activity' || $c === 'users') throw new ApiError(403, 'Not allowed.', 'FORBIDDEN');
            Auth::requirePerm(write_perms($c));
            if ($c === 'dispatches') throw new ApiError(409, 'Dispatch records are read-only — they are kept for history.', 'DISPATCH_DISABLED');
            if (in_array($c, array('orders', 'batches'), true)) {
                $stored = isset($b->record->id) ? Repository::get($c, $b->record->id) : null;
                require_record_write($c, $stored ? 'update' : 'create', $stored, Repository::toObject($b->record));
            }
            if (owned_coll($c) && !Visibility::seesAll()) {
                $old = isset($b->record->id) ? Repository::get($c, $b->record->id) : null;
                Visibility::requireVisible($c, $old);
                Visibility::requireVisible($c, Repository::toObject($b->record));
                if ($old && ($c === 'leads' || $c === 'companies') && (isset($b->record->ownerId) ? $b->record->ownerId : null) !== (isset($old->ownerId) ? $old->ownerId : null)) throw new ApiError(403, 'Only an admin can change who a customer is assigned to.', 'OWNER_ADMIN_ONLY');
            }
            if ($c === 'dispatches' && isset($b->record->id)) {
                // an "undo" must never be a way around the locked customer rating
                $old = Repository::get('dispatches', $b->record->id);
                $oldR = $old && isset($old->feedback->rating) ? (int)$old->feedback->rating : 0;
                $newR = isset($b->record->feedback->rating) ? (int)$b->record->feedback->rating : 0;
                if ($oldR > 0 && $newR !== $oldR) throw new ApiError(409, 'The customer rating has already been submitted and cannot be changed.', 'RATING_LOCKED');
            }
            return array('data' => Repository::put($c, $b->record));
        case 'remove':
            if ($c === 'activity') throw new ApiError(403, 'The audit log cannot be edited.', 'FORBIDDEN');
            Auth::requirePerm(write_perms($c));
            require_record_write($c, 'remove', null, null);
            if (owned_coll($c)) Visibility::requireVisible($c, Repository::get($c, $b->id));
            if (in_array($c, array('companies', 'leads', 'enquiries', 'quotations', 'calls'), true)) Auth::requirePerm(array($c === 'quotations' ? 'quotations.delete' : ($c === 'calls' ? 'calls.delete' : $c . '.delete'), 'settings.users'));            if ($c === 'leads') {
                $n = (int)Database::q('SELECT COUNT(*) FROM enquiries WHERE lead_id = ? AND company_id IS NULL', array($b->id))->fetchColumn();
                if ($n) throw new ApiError(409, 'This customer has ' . $n . ' enquir' . ($n === 1 ? 'y' : 'ies') . ' and no company yet, so it cannot be deleted. Convert it to a company or remove the enquiries first.', 'IN_USE');
            }
            if ($c === 'dispatches') throw new ApiError(409, 'Dispatch records are read-only — they are kept for history and cannot be deleted.', 'DISPATCH_DISABLED');
            if ($c === 'users' && $b->id === $user->id) throw new ApiError(409, 'You cannot delete your own account.');
            if ($c === 'users') user_not_in_use($b->id);
            if ($c === 'leadSources' && (int)Database::q('SELECT (SELECT COUNT(*) FROM leads WHERE source_id = ?) + (SELECT COUNT(*) FROM companies WHERE source_id = ?)', array($b->id, $b->id))->fetchColumn()) {
                throw new ApiError(409, 'This source is used by customers or hotels, so it cannot be deleted. Deactivate it instead.', 'IN_USE');   // deleting would blank it on those records
            }
            return array('data' => true, 'previous' => Repository::remove($c, $b->id));
        case 'save_doc':
            $name = api_str(isset($b->name) ? $b->name : null, 'name');
            if ($name === 'settings') {
                Auth::requirePerm(array('settings.edit'));
                if (isset($b->value) && is_object($b->value) && isset($b->value->companyTypes)) {
                    $ct = $b->value->companyTypes; $seen = array();
                    if (!is_array($ct) || !count($ct) || count($ct) > 30) throw new ApiError(422, 'Business types: keep between 1 and 30 types.');
                    foreach ($ct as $t) {
                        $t = is_string($t) ? trim($t) : '';
                        if ($t === '' || mb_strlen($t) > 40 || Rules::hasEmoji($t)) throw new ApiError(422, 'Business type names must be 1-40 characters with no emojis.');
                        if (isset($seen[mb_strtolower($t)])) throw new ApiError(422, 'Business type "' . $t . '" appears twice.');
                        $seen[mb_strtolower($t)] = 1;
                    }
                    if (!isset($seen['other'])) throw new ApiError(422, 'The business type "Other" must stay in the list.');
                    foreach (Database::q('SELECT type FROM companies WHERE type <> "" UNION SELECT company_type FROM leads WHERE company_type <> ""')->fetchAll(PDO::FETCH_COLUMN) as $used) {
                        if (!isset($seen[mb_strtolower($used)])) throw new ApiError(409, 'The business type "' . $used . '" is used by customers or hotels, so it cannot be removed.', 'IN_USE');
                    }
                }
                if (isset($b->value) && is_object($b->value) && isset($b->value->company) && is_object($b->value->company)) {
                    $co = $b->value->company;
                    if (isset($co->email) && trim((string)$co->email) !== '') Rules::email($co->email, 'Company email');
                    if (isset($co->name) && Rules::hasEmoji($co->name)) throw new ApiError(422, 'Company name cannot contain emojis.');
                    if (isset($co->gstin)) {
                        $g = strtoupper(trim((string)$co->gstin));
                        if ($g !== '' && (Rules::hasEmoji($g) || !preg_match('/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $g))) {
                            throw new ApiError(422, 'GSTIN format looks wrong (15 characters)');
                        }
                    }
                    if (isset($co->website) && Rules::hasEmoji($co->website)) throw new ApiError(422, 'Website cannot contain emojis.');
                }
            }
            elseif (!preg_match('/^flag\.(lastBackupAt|seeded|demo|migr\.[A-Za-z0-9_]{1,40})$/', $name)) throw new ApiError(403, 'Not allowed.', 'FORBIDDEN');
            return array('data' => Repository::setDoc($name, isset($b->value) ? $b->value : null));
        case 'next':
            Auth::requirePerm(any_write_perm());
            $nk = isset($b->key) ? $b->key : null;
            if (!is_string($nk) || !preg_match('/^(lead|company|enquiry|quotation|order|batch|dispatch)(:\d{4}-\d{2})?$/', $nk)) throw new ApiError(400, 'Invalid counter key');
            return array('data' => Repository::nextNumber($nk));
    }
    throw new ApiError(400, 'Unknown action');
});
