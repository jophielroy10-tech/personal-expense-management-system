import { getDatabase } from '../config/database.js';

export function createScannedDocument({
  userId,
  originalFilename,
  storedFilename = '',
  mimeType,
  fileSizeBytes,
  sha256Hash,
  documentType = 'OTHER_FINANCIAL_DOCUMENT',
  processingProvider = 'local-ocr-fallback',
  extractedSummaryJson = null,
  status = 'pending_review',
}) {
  const db = getDatabase();
  const result = db
    .prepare(
      `
      INSERT INTO scanned_documents (
        user_id,
        original_filename,
        stored_filename,
        mime_type,
        file_size_bytes,
        sha256_hash,
        document_type,
        processing_provider,
        extracted_summary_json,
        status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(
      userId,
      originalFilename,
      storedFilename,
      mimeType,
      fileSizeBytes,
      sha256Hash,
      documentType,
      processingProvider,
      extractedSummaryJson,
      status
    );

  return findScannedDocumentByIdForUser(Number(result.lastInsertRowid), userId);
}

export function findScannedDocumentByIdForUser(id, userId) {
  const db = getDatabase();
  const row = db
    .prepare(
      `
      SELECT
        id,
        user_id AS userId,
        original_filename AS originalFilename,
        stored_filename AS storedFilename,
        mime_type AS mimeType,
        file_size_bytes AS fileSizeBytes,
        sha256_hash AS sha256Hash,
        document_type AS documentType,
        processing_provider AS processingProvider,
        extracted_summary_json AS extractedSummaryJson,
        status,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM scanned_documents
      WHERE id = ? AND user_id = ?
      `
    )
    .get(id, userId);

  if (!row) return null;
  return {
    ...row,
    extractedSummary: row.extractedSummaryJson ? JSON.parse(row.extractedSummaryJson) : null,
  };
}

export function updateScannedDocumentExtraction({
  id,
  userId,
  documentType,
  processingProvider,
  extractedSummaryJson,
  status = 'pending_review',
}) {
  const db = getDatabase();
  db.prepare(
    `
    UPDATE scanned_documents
    SET document_type = ?,
        processing_provider = ?,
        extracted_summary_json = ?,
        status = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND user_id = ?
    `
  ).run(documentType, processingProvider, extractedSummaryJson, status, id, userId);

  return findScannedDocumentByIdForUser(id, userId);
}

export function updateScannedDocumentStatus({ id, userId, status, clearStoredFile = false }) {
  const db = getDatabase();
  if (clearStoredFile) {
    db.prepare(
      `
      UPDATE scanned_documents
      SET status = ?,
          stored_filename = '',
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    ).run(status, id, userId);
  } else {
    db.prepare(
      `
      UPDATE scanned_documents
      SET status = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND user_id = ?
      `
    ).run(status, id, userId);
  }
  return findScannedDocumentByIdForUser(id, userId);
}

export function listScannedDocumentsForUser(userId, limit = 20) {
  const db = getDatabase();
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  return db
    .prepare(
      `
      SELECT
        id,
        original_filename AS originalFilename,
        mime_type AS mimeType,
        file_size_bytes AS fileSizeBytes,
        document_type AS documentType,
        processing_provider AS processingProvider,
        status,
        created_at AS createdAt
      FROM scanned_documents
      WHERE user_id = ? AND status != 'deleted'
      ORDER BY id DESC
      LIMIT ?
      `
    )
    .all(userId, safeLimit);
}
