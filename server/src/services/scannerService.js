import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabase } from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorMiddleware.js';
import { listCategoriesByUser } from '../repositories/categoryRepository.js';
import {
  createScannedDocument,
  findScannedDocumentByIdForUser,
  listScannedDocumentsForUser,
  updateScannedDocumentExtraction,
  updateScannedDocumentStatus,
} from '../repositories/scannedDocumentRepository.js';
import { evaluateDuplicateCandidate } from './duplicateDetectionService.js';
import { validateAndPrepareDocument } from './imageProcessingService.js';
import { extractStructuredExpenseData } from './receiptAiService.js';
import { addUserTransaction } from './transactionService.js';
import { validateConfirmScanPayload } from '../validators/scannerValidator.js';

export function getReceiptsStorageDirectory() {
  const configured = process.env.RECEIPTS_DIR?.trim();
  const dir = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.resolve(env.SERVER_ROOT, configured)
    : env.RECEIPTS_DIR;

  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err) {
    throw new AppError(
      `Receipt storage directory is not writable or inaccessible (${err.code || err.message}).`,
      500,
      'RECEIPT_STORAGE_UNAVAILABLE'
    );
  }
  return dir;
}

function ensureUserReceiptDir(userId) {
  const safeUserId = String(userId);
  if (!/^\d+$/.test(safeUserId)) {
    throw new AppError('Invalid receipt owner scope.', 400, 'INVALID_RECEIPT_OWNER');
  }
  const baseDir = getReceiptsStorageDirectory();
  const dir = path.join(baseDir, safeUserId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveUserReceiptFilePath(userId, storedFilename) {
  const safeUserId = String(userId);
  if (!/^\d+$/.test(safeUserId) || !storedFilename || typeof storedFilename !== 'string') {
    return null;
  }
  const baseDir = getReceiptsStorageDirectory();
  const userDir = path.resolve(baseDir, safeUserId);
  const fullPath = path.resolve(userDir, storedFilename);
  if (!fullPath.startsWith(`${userDir}${path.sep}`)) {
    return null;
  }
  return fullPath;
}

function getExtensionForMime(mimeType) {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'jpg';
}

function resolveSourceTypeForDocType(documentType) {
  if (['HANDWRITTEN_NOTE', 'HANDWRITTEN_BILL'].includes(documentType)) {
    return 'handwritten_scan';
  }
  if (
    ['GPAY_SCREENSHOT', 'PHONEPE_SCREENSHOT', 'PAYTM_SCREENSHOT', 'UPI_TRANSACTION'].includes(
      documentType
    )
  ) {
    return 'upi_screenshot';
  }
  if (documentType === 'BANK_TRANSACTION') {
    return 'bank_screenshot';
  }
  if (documentType === 'PDF_DOCUMENT') {
    return 'pdf_scan';
  }
  return 'receipt_scan';
}

function mapCategoryNameToId(suggestedName, userCategories = [], targetCategoryType = 'expense') {
  const pool = userCategories.filter((c) => c.type === targetCategoryType);
  if (pool.length === 0) return null;

  const target = String(suggestedName || '').trim().toLowerCase();
  const exact = pool.find((c) => c.name.toLowerCase() === target);
  if (exact) return exact.id;

  const aliasMap =
    targetCategoryType === 'income'
      ? {
          refund: ['Other income'],
          transfer: ['Other income'],
          other: ['Other income'],
        }
      : {
          groceries: ['Groceries', 'Food'],
          medical: ['Medical', 'Healthcare'],
          fuel: ['Fuel', 'Transportation'],
          'personal care': ['Personal Care', 'Shopping'],
          other: ['Other expenses'],
        };

  for (const fallbackName of aliasMap[target] || []) {
    const match = pool.find((c) => c.name.toLowerCase() === fallbackName.toLowerCase());
    if (match) return match.id;
  }

  const defaultName = targetCategoryType === 'income' ? 'other income' : 'other expenses';
  return pool.find((c) => c.name.toLowerCase() === defaultName)?.id || pool[0].id;
}

function toPaiseSafe(amountRupees) {
  if (typeof amountRupees !== 'number' || !Number.isFinite(amountRupees) || amountRupees <= 0) {
    return null;
  }
  const paise = Math.round(amountRupees * 100);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

function removePhysicalReceiptFile(userId, storedFilename) {
  const fullPath = resolveUserReceiptFilePath(userId, storedFilename);
  if (!fullPath) return;
  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch {
    // Ignore cleanup race errors
  }
}

function buildReviewResponse({
  document,
  extracted,
  provider,
  userId,
  userCategories,
  imageMeta = {},
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const warnings = [];
  const baseSourceType = resolveSourceTypeForDocType(extracted.documentType);
  const sourceType =
    extracted.transactionType === 'REFUND'
      ? 'refund_scan'
      : extracted.transactionType === 'INCOME'
        ? 'income_scan'
        : baseSourceType;

  const isBlockedStatus = ['FAILED', 'PENDING', 'CANCELLED'].includes(extracted.paymentStatus);
  let shouldSuggestAsExpense = !isBlockedStatus;
  const shouldSuggestAsIncome = !isBlockedStatus && extracted.transactionType === 'INCOME';
  const shouldSuggestAsRefund = !isBlockedStatus && extracted.transactionType === 'REFUND';

  if (['FAILED', 'CANCELLED'].includes(extracted.paymentStatus)) {
    shouldSuggestAsExpense = false;
    warnings.push(
      `Payment status detected as ${extracted.paymentStatus}. Failed or cancelled payments are not added to expense totals.`
    );
  } else if (extracted.paymentStatus === 'PENDING') {
    shouldSuggestAsExpense = false;
    warnings.push(
      'Transaction status is PENDING. Wait for settlement confirmation before adding to completed totals.'
    );
  }

  if (extracted.transactionType === 'REFUND') {
    shouldSuggestAsExpense = false;
    warnings.push(
      'Refund detected. Confirmed refunds are recorded as Refund credits (income-side reversal) instead of expenses.'
    );
  } else if (extracted.transactionType === 'INCOME') {
    shouldSuggestAsExpense = false;
    warnings.push(
      'Incoming money detected. Prepared as Income (not Expense) so your total income updates accurately.'
    );
  } else if (extracted.transactionType === 'TRANSFER') {
    shouldSuggestAsExpense = false;
    warnings.push('Internal transfer detected. Review transaction type before confirming.');
  }

  if (extracted.uncertainFields.length > 0) {
    warnings.push(
      `Some fields could not be read cleanly (${extracted.uncertainFields.join(', ')}). Verify or correct values before saving.`
    );
  }

  if (extracted.amountStatus === 'POTENTIALLY_CORRUPTED') {
    warnings.push(
      'Amount digits appeared blurry or partially corrupted during OCR (e.g. leading zero anomaly). Please verify and enter the exact amount manually.'
    );
  } else if (extracted.amountStatus === 'MULTIPLE_CANDIDATES') {
    warnings.push(
      'Multiple competing totals were detected in this document. Please confirm the correct final transaction amount before saving.'
    );
  } else if (extracted.amount === null && extracted.items.length === 0) {
    warnings.push(
      'No clear monetary amount could be extracted from the image. Please verify image quality or fill in values manually.'
    );
  }

  if (provider.fallbackUsed && provider.fallbackReason) {
    warnings.push(`External AI unavailable (${provider.fallbackReason}); local OCR fallback used.`);
  }
  if (provider.ocrErrorReason) {
    warnings.push(provider.ocrErrorReason);
  }

  const effectiveDate = extracted.date || todayIso;
  const effectiveMethod = extracted.paymentMethod || 'UPI';

  const candidateRowType =
    extracted.transactionType === 'REFUND'
      ? 'refund'
      : extracted.transactionType === 'INCOME'
        ? 'income'
        : 'expense';
  const targetCategoryType = candidateRowType === 'expense' ? 'expense' : 'income';

  const mainAmountPaise = toPaiseSafe(extracted.amount);
  const mainCategoryId = mapCategoryNameToId(extracted.category, userCategories, targetCategoryType);
  const mainCategoryName =
    userCategories.find((c) => c.id === mainCategoryId)?.name ||
    extracted.category ||
    (targetCategoryType === 'income' ? 'Other income' : 'Other expenses');

  const mainDupCheck = evaluateDuplicateCandidate({
    userId,
    referenceNumber: extracted.referenceNumber,
    amountPaise: mainAmountPaise,
    transactionDate: effectiveDate,
    merchant: extracted.merchantOrSender || extracted.merchant,
    description: extracted.description,
  });

  if (mainDupCheck.isDuplicateLikely) {
    warnings.push(
      `Potential duplicate transaction detected: ${mainDupCheck.matches[0]?.reason}`
    );
  } else if (mainDupCheck.hasPotentialMatch) {
    warnings.push(
      `Existing transaction shares the same amount and date (${mainDupCheck.matches[0]?.description || 'entry'}). Confirm this is a separate purchase before saving.`
    );
  }

  const isAmbiguousAmount =
    Boolean(extracted.requiresUserConfirmation) ||
    extracted.uncertainFields.includes('amount') ||
    (extracted.amountStatus && extracted.amountStatus !== 'CONFIRMED');

  const canSelectMainCandidate =
    !isBlockedStatus &&
    !isAmbiguousAmount &&
    Boolean(mainAmountPaise) &&
    !mainDupCheck.isDuplicateLikely &&
    extracted.transactionType !== 'TRANSFER';

  const partyName = extracted.merchantOrSender || extracted.merchant || '';
  const combinedCandidate = {
    id: 'combined-1',
    type: candidateRowType,
    currency: extracted.currency || 'INR',
    currencySymbol: extracted.currencySymbol || (extracted.currency === 'INR' ? '₹' : null),
    description:
      extracted.description ||
      partyName ||
      (candidateRowType === 'income'
        ? 'Scanned income'
        : candidateRowType === 'refund'
          ? 'Scanned refund'
          : 'Scanned expense'),
    merchant: partyName,
    merchantOrSender: partyName,
    amountRupees: extracted.amount,
    amountPaise: mainAmountPaise,
    categoryId: mainCategoryId,
    categoryName: mainCategoryName,
    paymentMethod: effectiveMethod,
    transactionDate: effectiveDate,
    referenceNumber: extracted.referenceNumber,
    uncertain:
      extracted.uncertainFields.includes('amount') ||
      extracted.uncertainFields.includes('currency') ||
      extracted.uncertainFields.includes('date'),
    selectedForSave: canSelectMainCandidate,
    duplicateCheck: mainDupCheck,
  };

  const itemizedCandidates = extracted.items.map((item, idx) => {
    const itemPaise = toPaiseSafe(item.amount);
    const catId = mapCategoryNameToId(item.category, userCategories, targetCategoryType);
    const catName =
      userCategories.find((c) => c.id === catId)?.name ||
      item.category ||
      (targetCategoryType === 'income' ? 'Other income' : 'Other expenses');
    const itemDesc =
      partyName && !['HANDWRITTEN_NOTE', 'HANDWRITTEN_BILL'].includes(extracted.documentType)
        ? `${partyName} - ${item.name}`
        : item.name;
    const itemDup = evaluateDuplicateCandidate({
      userId,
      referenceNumber: extracted.items.length === 1 ? extracted.referenceNumber : null,
      amountPaise: itemPaise,
      transactionDate: effectiveDate,
      merchant: partyName,
      description: itemDesc,
    });

    return {
      id: `item-${idx + 1}`,
      type: candidateRowType,
      currency: extracted.currency || 'INR',
      currencySymbol: extracted.currencySymbol || '₹',
      description: itemDesc,
      merchant: partyName,
      merchantOrSender: partyName,
      itemName: item.name,
      amountRupees: item.amount,
      amountPaise: itemPaise,
      categoryId: catId,
      categoryName: catName,
      paymentMethod: effectiveMethod,
      transactionDate: effectiveDate,
      referenceNumber: extracted.items.length === 1 ? extracted.referenceNumber : null,
      uncertain: Boolean(item.uncertain) || !itemPaise,
      selectedForSave: !isBlockedStatus && Boolean(itemPaise) && !itemDup.isDuplicateLikely,
      duplicateCheck: itemDup,
    };
  });

  // Prefer itemized multi-expense mode automatically when handwritten list or >=2 distinct itemized rows exist
  const defaultSaveMode =
    itemizedCandidates.length >= 2 ? 'itemized' : 'combined';

  return {
    document: {
      id: document.id,
      originalFilename: document.originalFilename,
      mimeType: document.mimeType,
      fileSizeBytes: document.fileSizeBytes,
      status: document.status,
      previewUrl: `/api/scanner/documents/${document.id}/preview`,
      ...imageMeta,
    },
    extraction: {
      ...extracted,
      sourceType,
      shouldSuggestAsExpense,
      shouldSuggestAsIncome,
      shouldSuggestAsRefund,
      provider,
      warnings,
      defaultSaveMode,
      combinedCandidate,
      itemizedCandidates,
    },
  };
}

export async function analyzeUploadedDocument({
  userId,
  buffer,
  mimeType = '',
  filename = 'receipt',
  hint = '',
}) {
  const prepared = await validateAndPrepareDocument({ buffer, mimeType, filename });
  const sha256Hash = crypto.createHash('sha256').update(prepared.buffer).digest('hex');

  const userDir = ensureUserReceiptDir(userId);
  const storedFilename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${getExtensionForMime(
    prepared.mimeType
  )}`;
  const fullPath = path.join(userDir, storedFilename);
  fs.writeFileSync(fullPath, prepared.buffer);

  const docRecord = createScannedDocument({
    userId,
    originalFilename: prepared.originalFilename,
    storedFilename,
    mimeType: prepared.mimeType,
    fileSizeBytes: prepared.optimizedSizeBytes,
    sha256Hash,
    status: 'pending_review',
  });

  try {
    const userCategories = listCategoriesByUser(userId);
    const { extracted, provider } = await extractStructuredExpenseData({
      buffer: prepared.buffer,
      mimeType: prepared.mimeType,
      userCategories,
      hint,
    });

    const updatedDoc = updateScannedDocumentExtraction({
      id: docRecord.id,
      userId,
      documentType: extracted.documentType,
      processingProvider: provider.providerMode,
      extractedSummaryJson: JSON.stringify({
        documentType: extracted.documentType,
        transactionType: extracted.transactionType,
        paymentStatus: extracted.paymentStatus,
        merchant: extracted.merchant,
        amount: extracted.amount,
        date: extracted.date,
        confidence: extracted.confidence,
      }),
      status: 'pending_review',
    });

    return buildReviewResponse({
      document: updatedDoc,
      extracted,
      provider,
      userId,
      userCategories,
      imageMeta: {
        optimized: prepared.optimized,
        width: prepared.width,
        height: prepared.height,
        originalSizeBytes: prepared.originalSizeBytes,
      },
    });
  } catch (err) {
    updateScannedDocumentStatus({ id: docRecord.id, userId, status: 'failed' });
    throw err;
  }
}

export async function reanalyzeExistingDocument({ userId, documentId, hint = '' }) {
  const doc = findScannedDocumentByIdForUser(documentId, userId);
  if (!doc || doc.status === 'deleted' || !doc.storedFilename) {
    throw new AppError('Scanned document not found or its image was deleted.', 404, 'DOCUMENT_NOT_FOUND');
  }

  const fullPath = resolveUserReceiptFilePath(userId, doc.storedFilename);
  if (!fullPath || !fs.existsSync(fullPath)) {
    throw new AppError('Stored document file is no longer available on disk.', 404, 'DOCUMENT_FILE_MISSING');
  }

  const buffer = fs.readFileSync(fullPath);
  const userCategories = listCategoriesByUser(userId);
  const { extracted, provider } = await extractStructuredExpenseData({
    buffer,
    mimeType: doc.mimeType,
    userCategories,
    hint,
  });

  const updatedDoc = updateScannedDocumentExtraction({
    id: doc.id,
    userId,
    documentType: extracted.documentType,
    processingProvider: provider.providerMode,
    extractedSummaryJson: JSON.stringify({
      documentType: extracted.documentType,
      transactionType: extracted.transactionType,
      paymentStatus: extracted.paymentStatus,
      merchant: extracted.merchant,
      amount: extracted.amount,
      date: extracted.date,
      confidence: extracted.confidence,
    }),
    status: 'pending_review',
  });

  return buildReviewResponse({
    document: updatedDoc,
    extracted,
    provider,
    userId,
    userCategories,
  });
}

export function getPrivateDocumentPreview({ userId, documentId }) {
  const doc = findScannedDocumentByIdForUser(documentId, userId);
  if (!doc || doc.status === 'deleted' || !doc.storedFilename) {
    throw new AppError('Scanned document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }

  const fullPath = resolveUserReceiptFilePath(userId, doc.storedFilename);
  if (!fullPath || !fs.existsSync(fullPath)) {
    throw new AppError('Document preview file not found.', 404, 'DOCUMENT_FILE_MISSING');
  }

  return {
    filePath: fullPath,
    mimeType: doc.mimeType,
    originalFilename: doc.originalFilename,
  };
}

export function deletePrivateDocument({ userId, documentId }) {
  const doc = findScannedDocumentByIdForUser(documentId, userId);
  if (!doc || doc.status === 'deleted') {
    throw new AppError('Scanned document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }

  removePhysicalReceiptFile(userId, doc.storedFilename);
  updateScannedDocumentStatus({
    id: doc.id,
    userId,
    status: 'deleted',
    clearStoredFile: true,
  });

  return { deleted: true, documentId: doc.id };
}

export function confirmAndSaveScannedExpenses({ userId, body }) {
  const payload = validateConfirmScanPayload(body);
  let doc = null;

  if (payload.documentId) {
    doc = findScannedDocumentByIdForUser(payload.documentId, userId);
    if (!doc) {
      throw new AppError('Referenced scanned document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }
  }

  if (!payload.allowDuplicates) {
    const conflicts = [];
    for (const item of payload.items) {
      const check = evaluateDuplicateCandidate({
        userId,
        referenceNumber: item.referenceNumber,
        amountPaise: item.amountPaise,
        transactionDate: item.transactionDate,
        description: item.description,
      });
      if (check.isDuplicateLikely) {
        conflicts.push({
          description: item.description,
          amountPaise: item.amountPaise,
          matches: check.matches,
        });
      }
    }
    if (conflicts.length > 0) {
      throw new AppError(
        'Potential duplicate transaction detected. Review existing records or confirm duplicate save.',
        409,
        'DUPLICATE_TRANSACTION_DETECTED',
        conflicts
      );
    }
  }

  const db = getDatabase();
  const createdTransactions = [];

  const saveTx = db.transaction(() => {
    for (const item of payload.items) {
      const requestedType = item.type || 'expense';
      const isRefund = requestedType === 'refund';
      const ledgerType = requestedType === 'expense' ? 'expense' : 'income';
      const resolvedDescription =
        isRefund && !/\brefund\b/i.test(item.description)
          ? `Refund: ${item.description}`
          : item.description;
      const resolvedSourceType = isRefund
        ? 'refund_scan'
        : requestedType === 'income' && payload.sourceType !== 'income_scan'
          ? 'income_scan'
          : payload.sourceType;

      const tx = addUserTransaction(userId, {
        type: ledgerType,
        amountPaise: item.amountPaise,
        categoryId: item.categoryId,
        description: resolvedDescription,
        paymentMethod: item.paymentMethod,
        transactionDate: item.transactionDate,
        sourceType: resolvedSourceType,
        sourceDocumentId: doc?.id ?? null,
        extractionConfidence: payload.extractionConfidence ?? null,
        referenceNumber: item.referenceNumber || null,
        verificationStatus: item.verificationStatus || 'user_confirmed',
      });
      createdTransactions.push(tx);
    }

    if (doc) {
      if (payload.deleteSourceImageAfterSave) {
        removePhysicalReceiptFile(userId, doc.storedFilename);
      }
      updateScannedDocumentStatus({
        id: doc.id,
        userId,
        status: 'saved',
        clearStoredFile: Boolean(payload.deleteSourceImageAfterSave),
      });
    }
  });

  saveTx();

  return {
    savedCount: createdTransactions.length,
    transactions: createdTransactions,
    documentDeleted: Boolean(payload.deleteSourceImageAfterSave && doc),
  };
}

export function getUserScanHistory(userId) {
  return listScannedDocumentsForUser(userId, 20);
}

export function getScannedDocumentById({ userId, documentId }) {
  const doc = findScannedDocumentByIdForUser(documentId, userId);
  if (!doc || doc.status === 'deleted') {
    throw new AppError('Scanned document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }
  return {
    id: doc.id,
    originalFilename: doc.originalFilename,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    documentType: doc.documentType,
    processingProvider: doc.processingProvider,
    status: doc.status,
    extractedSummary: doc.extractedSummary,
    previewUrl: doc.storedFilename ? `/api/scanner/documents/${doc.id}/preview` : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
