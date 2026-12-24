-- Enquiries (and everything created from them) may belong to a LEAD instead of a company.
--   enquiries.customer_type  'company' | 'lead'  (existing rows are all company enquiries)
--   enquiries.company_id     set when customer_type = 'company', NULL for a lead enquiry
--   enquiries.lead_id        set when customer_type = 'lead'; kept after conversion as the link back to the lead
-- Calls, follow-ups, quotations, orders, batches and dispatches carry the same lead_id so that, when the lead is
-- converted later, every one of them can be re-pointed at the new company without losing anything.

ALTER TABLE enquiries ADD COLUMN customer_type VARCHAR(10) NULL AFTER enq_no;

UPDATE enquiries SET customer_type = 'company' WHERE customer_type IS NULL AND company_id IS NOT NULL;

UPDATE enquiries SET customer_type = 'lead' WHERE customer_type IS NULL AND company_id IS NULL AND lead_id IS NOT NULL;

ALTER TABLE enquiries ADD KEY ix_enquiries_customer_type (customer_type);

ALTER TABLE calls ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_calls_lead (lead_id), ADD CONSTRAINT fk_calls_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;

ALTER TABLE follow_ups ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_follow_ups_lead (lead_id), ADD CONSTRAINT fk_follow_ups_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;

ALTER TABLE quotations ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_quotations_lead (lead_id), ADD CONSTRAINT fk_quotations_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;

ALTER TABLE orders ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_orders_lead (lead_id), ADD CONSTRAINT fk_orders_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;

ALTER TABLE batches ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_batches_lead (lead_id), ADD CONSTRAINT fk_batches_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;

ALTER TABLE dispatches ADD COLUMN lead_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER company_id, ADD KEY ix_dispatches_lead (lead_id), ADD CONSTRAINT fk_dispatches_lead FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL;
