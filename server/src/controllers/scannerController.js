import fs from 'node:fs';
import { AppError } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import {
  analyzeUploadedDocument,
  confirmAndSaveScannedExpenses,
  deletePrivateDocument,
  getPrivateDocumentPreview,
  getScannedDocumentById,
  getUserScanHistory,
  reanalyzeExistingDocument,
} from '../services/scannerService.js';

function parseDocId(raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError('Invalid scanned document ID.', 400, 'INVALID_ID');
  }
  return id;
}

export async function analyzeReceiptUpload(req, res) {
  let buffer;
  let mimeType = '';
  let filename = 'receipt';
  let hint = '';

  if (req.uploadedFile && Buffer.isBuffer(req.uploadedFile.buffer)) {
    buffer = req.uploadedFile.buffer;
    mimeType = req.uploadedFile.mimeType || '';
    filename = req.uploadedFile.originalFilename || 'receipt';
    hint = String(req.uploadFields?.hint || req.get('x-scan-hint') || '').slice(0, 120);
  } else if (Buffer.isBuffer(req.body)) {
    buffer = req.body;
    mimeType = String(req.get('content-type') || '');
    filename = String(req.get('x-filename') || 'receipt');
    hint = String(req.get('x-scan-hint') || '').slice(0, 120);
  } else if (req.body && typeof req.body === 'object' && typeof req.body.dataBase64 === 'string') {
    const rawBase64 = req.body.dataBase64.replace(/^data:[^;]+;base64,/, '');
    buffer = Buffer.from(rawBase64, 'base64');
    mimeType = String(req.body.mimeType || '');
    filename = String(req.body.filename || 'receipt');
    hint = String(req.body.hint || '').slice(0, 120);
  } else {
    throw new AppError(
      'Upload an image (JPG, JPEG, PNG, WEBP) or PDF document to analyze.',
      400,
      'INVALID_UPLOAD_BODY'
    );
  }

  const result = await analyzeUploadedDocument({
    userId: req.user.id,
    buffer,
    mimeType,
    filename,
    hint,
  });

  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'RECEIPT_ANALYZED',
    category: 'scanner',
    details: `Analyzed ${result.extraction.documentType} (${result.extraction.provider.providerMode})`,
    req,
  });

  res.status(201).json({
    success: true,
    data: result,
  });
}

export async function reanalyzeReceiptDocument(req, res) {
  const documentId = parseDocId(req.params.id);
  const hint = typeof req.body?.hint === 'string' ? req.body.hint.slice(0, 120) : '';
  const result = await reanalyzeExistingDocument({
    userId: req.user.id,
    documentId,
    hint,
  });

  res.json({
    success: true,
    data: result,
  });
}

export function previewReceiptDocument(req, res, next) {
  const documentId = parseDocId(req.params.id);
  const { filePath, mimeType } = getPrivateDocumentPreview({
    userId: req.user.id,
    documentId,
  });

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = fs.createReadStream(filePath);
  stream.on('error', next);
  stream.pipe(res);
}

export function removeReceiptDocument(req, res) {
  const documentId = parseDocId(req.params.id);
  const result = deletePrivateDocument({
    userId: req.user.id,
    documentId,
  });

  res.json({
    success: true,
    data: result,
    message: 'Uploaded source document removed cleanly.',
  });
}

export function confirmScannedExpenses(req, res) {
  const result = confirmAndSaveScannedExpenses({
    userId: req.user.id,
    body: req.body,
  });

  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'SCANNED_EXPENSES_SAVED',
    category: 'transaction',
    details: `Confirmed and saved ${result.savedCount} scanned expense(s)`,
    req,
  });

  res.status(201).json({
    success: true,
    data: result,
    message: `Saved ${result.savedCount} verified expense${result.savedCount === 1 ? '' : 's'}.`,
  });
}

export function listScanHistory(req, res) {
  const items = getUserScanHistory(req.user.id);
  res.json({
    success: true,
    data: items,
  });
}

export function getReceiptDocumentDetails(req, res) {
  const documentId = parseDocId(req.params.id);
  const data = getScannedDocumentById({ userId: req.user.id, documentId });
  res.json({
    success: true,
    data,
  });
}
