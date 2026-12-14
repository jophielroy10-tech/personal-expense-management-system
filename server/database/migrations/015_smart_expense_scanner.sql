CREATE TABLE IF NOT EXISTS scanned_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'OTHER_FINANCIAL_DOCUMENT',
  processing_provider TEXT NOT NULL DEFAULT 'local-ocr-fallback',
  extracted_summary_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN ('pending_review', 'saved', 'cancelled', 'deleted', 'failed')
  ),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_scanned_documents_user
  ON scanned_documents(user_id, created_at DESC);

ALTER TABLE transactions
  ADD COLUMN source_type TEXT NOT NULL DEFAULT 'manual';

ALTER TABLE transactions
  ADD COLUMN source_document_id INTEGER REFERENCES scanned_documents(id) ON DELETE SET NULL;

ALTER TABLE transactions
  ADD COLUMN extraction_confidence REAL;

ALTER TABLE transactions
  ADD COLUMN reference_number TEXT;

ALTER TABLE transactions
  ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS idx_transactions_user_ref
  ON transactions(user_id, reference_number)
  WHERE reference_number IS NOT NULL AND reference_number != '';

CREATE INDEX IF NOT EXISTS idx_transactions_user_amount_date
  ON transactions(user_id, amount_paise, transaction_date DESC);
