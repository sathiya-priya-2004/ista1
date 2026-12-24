<?php
/**
 * Maps each application collection to its SQL table and typed columns.
 *
 * A record is stored as: its promoted properties -> real columns, everything else -> the `data` JSON column.
 * Column types:  s string   fk id-reference ('' becomes NULL)   i integer   d decimal   b boolean (NULL = unset)
 *                date YYYY-MM-DD   dt ISO-8601 instant (stored UTC, returned as ...Z)
 * Flags: req (must be present), max (max characters), ref (collection a fk points at)
 *
 * This must stay in step with database/migrations/*.sql.
 */
class Schema
{
    public static function all()
    {
        static $s = null;
        if ($s !== null) return $s;
        $s = array(
            'users' => array('table' => 'users', 'cols' => array(
                'username' => array('username', 's', array('req' => 1, 'max' => 64)),
                'name' => array('name', 's', array('req' => 1, 'max' => 150)),
                'role' => array('role', 's', array('req' => 1, 'max' => 32)),
                'email' => array('email', 's', array('max' => 190)),
                'phone' => array('phone', 's', array('max' => 40)),
                'active' => array('active', 'b'),
                'mustChangePassword' => array('must_change_password', 'b'),
                'lastLoginAt' => array('last_login_at', 'dt'),
            )),
            'leadSources' => array('table' => 'lead_sources', 'cols' => array(
                'name' => array('name', 's', array('max' => 150)),
                'active' => array('active', 'b'),
                'sort' => array('sort', 'i'),
            )),
            'units' => array('table' => 'units', 'cols' => array(
                'name' => array('name', 's', array('max' => 100)),
                'active' => array('active', 'b'),
            )),
            'categories' => array('table' => 'categories', 'cols' => array(
                'name' => array('name', 's', array('max' => 150)),
                'icon' => array('icon', 's', array('max' => 32)),
                'active' => array('active', 'b'),
                'sort' => array('sort', 'i'),
            )),
            'specFields' => array('table' => 'spec_fields', 'cols' => array(
                'key' => array('field_key', 's', array('max' => 64)),
                'label' => array('label', 's', array('max' => 150)),
                'type' => array('type', 's', array('max' => 32)),
                'required' => array('required', 'b'),
                'active' => array('active', 'b'),
                'sort' => array('sort', 'i'),
                'system' => array('is_system', 'b'),
            )),
            'products' => array('table' => 'products', 'cols' => array(
                'name' => array('name', 's', array('max' => 190)),
                'categoryId' => array('category_id', 'fk', array('ref' => 'categories')),
                'unit' => array('unit', 's', array('max' => 40)),
                'sku' => array('sku', 's', array('max' => 64)),
                'active' => array('active', 'b'),
            )),
            'importBatches' => array('table' => 'import_batches', 'cols' => array(
                'fileName' => array('file_name', 's', array('max' => 255)),
                'total' => array('total', 'i'),
                'imported' => array('imported', 'i'),
                'skipped' => array('skipped', 'i'),
                'duplicates' => array('duplicates', 'i'),
                'errorCount' => array('error_count', 'i'),
                'byUser' => array('by_user', 's', array('max' => 150)),
            )),
            'companies' => array('table' => 'companies', 'cols' => array(
                'code' => array('code', 's', array('req' => 1, 'max' => 64)),
                'name' => array('name', 's', array('req' => 1, 'max' => 255)),
                'type' => array('type', 's', array('max' => 40)),
                'industry' => array('industry', 's', array('max' => 100)),
                'status' => array('status', 's', array('max' => 40)),
                'email' => array('email', 's', array('max' => 190)),
                'gstin' => array('gstin', 's', array('max' => 32)),
                'pipeline' => array('pipeline', 's', array('max' => 40)),
                'sourceId' => array('source_id', 'fk', array('ref' => 'leadSources')),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
            )),
            'leads' => array('table' => 'leads', 'cols' => array(
                'leadNo' => array('lead_no', 's', array('req' => 1, 'max' => 64)),
                'companyName' => array('company_name', 's', array('req' => 1, 'max' => 255)),
                'companyType' => array('company_type', 's', array('max' => 40)),
                'contactName' => array('contact_name', 's', array('max' => 190)),
                'email' => array('email', 's', array('max' => 190)),
                'city' => array('city', 's', array('max' => 100)),
                'state' => array('state', 's', array('max' => 100)),
                'status' => array('status', 's', array('max' => 40)),
                'sourceId' => array('source_id', 'fk', array('ref' => 'leadSources')),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'importBatchId' => array('import_batch_id', 'fk', array('ref' => 'importBatches')),
            )),
            'enquiries' => array('table' => 'enquiries', 'cols' => array(
                'enqNo' => array('enq_no', 's', array('req' => 1, 'max' => 64)),
                'customerType' => array('customer_type', 's', array('max' => 10)),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'contactId' => array('contact_id', 's', array('max' => 64)),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'status' => array('status', 's', array('max' => 40)),
                'pipeline' => array('pipeline', 's', array('max' => 40)),
                'isDraft' => array('is_draft', 'b'),
                'orderId' => array('order_id', 'fk', array('ref' => 'orders')),
            )),
            'calls' => array('table' => 'calls', 'cols' => array(
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'enquiryId' => array('enquiry_id', 'fk', array('ref' => 'enquiries')),
                'contactId' => array('contact_id', 's', array('max' => 64)),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'outcome' => array('outcome', 's', array('max' => 100)),
                'pipeline' => array('pipeline', 's', array('max' => 40)),
            )),
            'followUps' => array('table' => 'follow_ups', 'cols' => array(
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'enquiryId' => array('enquiry_id', 'fk', array('ref' => 'enquiries')),
                'contactId' => array('contact_id', 's', array('max' => 64)),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'dueDate' => array('due_date', 'date'),
                'status' => array('status', 's', array('max' => 32)),
                'createdFromCallId' => array('created_from_call_id', 'fk', array('ref' => 'calls')),
                'doneCallId' => array('done_call_id', 'fk', array('ref' => 'calls')),
            )),
            'quotations' => array('table' => 'quotations', 'cols' => array(
                'quoteNo' => array('quote_no', 's', array('req' => 1, 'max' => 64)),
                'enquiryId' => array('enquiry_id', 'fk', array('ref' => 'enquiries')),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'contactId' => array('contact_id', 's', array('max' => 64)),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'status' => array('status', 's', array('max' => 32)),
                'currentRev' => array('current_rev', 'i'),
                'acceptedRev' => array('accepted_rev', 'i'),
                'orderId' => array('order_id', 'fk', array('ref' => 'orders')),
            )),
            'orders' => array('table' => 'orders', 'cols' => array(
                'orderNo' => array('order_no', 's', array('req' => 1, 'max' => 64)),
                'quotationId' => array('quotation_id', 'fk', array('ref' => 'quotations')),
                'enquiryId' => array('enquiry_id', 'fk', array('ref' => 'enquiries')),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'contactId' => array('contact_id', 's', array('max' => 64)),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'status' => array('status', 's', array('max' => 40)),
                'manualStatus' => array('manual_status', 's', array('max' => 40)),
                'poRef' => array('po_ref', 's', array('max' => 120)),
            )),
            'batches' => array('table' => 'batches', 'cols' => array(
                'batchNo' => array('batch_no', 's', array('req' => 1, 'max' => 64)),
                'orderId' => array('order_id', 'fk', array('ref' => 'orders')),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'ownerId' => array('owner_id', 'fk', array('ref' => 'users')),
                'stage' => array('stage', 's', array('max' => 32)),
                'qty' => array('qty', 'd'),
                'isSample' => array('is_sample', 'b'),
            )),
            'dispatches' => array('table' => 'dispatches', 'cols' => array(
                'dspNo' => array('dsp_no', 's', array('req' => 1, 'max' => 64)),
                'orderId' => array('order_id', 'fk', array('ref' => 'orders')),
                'batchId' => array('batch_id', 'fk', array('ref' => 'batches')),
                'companyId' => array('company_id', 'fk', array('ref' => 'companies')),
                'leadId' => array('lead_id', 'fk', array('ref' => 'leads')),
                'status' => array('status', 's', array('max' => 40)),
                'lrNo' => array('lr_no', 's', array('max' => 120)),
                'qty' => array('qty', 'd'),
            )),
            'activity' => array('table' => 'activity', 'cols' => array(
                'at' => array('at', 'dt'),
                'userId' => array('user_id', 's', array('max' => 64)),
                'userName' => array('user_name', 's', array('max' => 150)),
                'entity' => array('entity', 's', array('max' => 40)),
                'entityId' => array('entity_id', 's', array('max' => 64)),
                'action' => array('action', 's', array('max' => 40)),
                'summary' => array('summary', 's', array('max' => 15000)),
                'companyId' => array('company_id', 's', array('max' => 64)),
            )),
        );
        return $s;
    }

    /** Collections in dependency order (parents first) — import order. Wipe uses the reverse. */
    public static function order()
    {
        return array('users', 'leadSources', 'units', 'categories', 'specFields', 'products', 'importBatches',
            'companies', 'leads', 'enquiries', 'calls', 'followUps', 'quotations', 'orders', 'batches', 'dispatches', 'activity');
    }

    /** Collections that hold configuration/master data and survive "clear transaction data". */
    public static function masters()
    {
        return array('users', 'leadSources', 'units', 'categories', 'specFields', 'products');
    }

    public static function exists($c) { $a = self::all(); return isset($a[$c]); }
}
