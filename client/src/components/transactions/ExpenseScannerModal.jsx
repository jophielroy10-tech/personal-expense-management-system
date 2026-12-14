import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  analyzeReceiptDocument,
  confirmScannedExpenses,
  deleteScannedDocument,
  reanalyzeReceiptDocument,
  resolveApiUrl,
} from '../../services/api';
import { formatINR, rupeesToPaise } from '../../utils/currency';
import { formatDate, getTodayISO } from '../../utils/date';
import Button from '../common/Button';
import ErrorMessage from '../common/ErrorMessage';

const SCAN_HINTS = [
  { id: '', label: 'Auto Detect' },
  { id: 'handwritten', label: 'Handwritten Note' },
  { id: 'upi', label: 'UPI / Bank Screenshot' },
  { id: 'receipt', label: 'Printed Shop / Grocery Bill' },
];

const PROCESSING_MESSAGES = [
  'Reading your handwritten expenses...',
  'Analyzing transaction screenshot...',
  'Detecting merchant and payment details...',
  'Checking for duplicate transactions...',
  'Review your extracted expenses before saving.',
];

const PAYMENT_METHODS = ['UPI', 'Cash', 'Debit card', 'Credit card', 'Bank transfer', 'Other'];
const CURRENCY_OPTIONS = [
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'GBP', label: 'GBP (£)' },
];

const TRANSACTION_TYPE_OPTIONS = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'refund', label: 'Refund' },
];

const TYPE_LABEL_MAP = {
  EXPENSE: 'Expense',
  INCOME: 'Income',
  REFUND: 'Refund',
  TRANSFER: 'Transfer',
  UNKNOWN: 'Unknown',
};

const PAYMENT_STATUS_LABEL_MAP = {
  SUCCESS: 'Successful',
  PENDING: 'Pending',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  UNKNOWN: 'Unknown',
};

const STATUS_BADGE_MAP = {
  SUCCESS:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300',
  PENDING:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300',
  FAILED:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300',
  CANCELLED:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300',
  UNKNOWN:
    'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function parseFlexibleAmountToPaise(input) {
  if (input === null || input === undefined) return null;
  const normalized = String(input)
    .replace(/[₹₨$,\s]/g, '')
    .replace(/\/-$/g, '')
    .replace(/^(?:rs\.?|inr)\s*/i, '')
    .trim();
  return rupeesToPaise(normalized);
}

function formatLongDisplayDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Not detected';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatAnalysisMethodLabel(provider) {
  const mode = provider?.providerMode || '';
  const model = provider?.model || '';
  if (mode === 'gemini-vision') {
    return `Gemini AI Vision (${model || 'gemini'})`;
  }
  if (mode === 'openai-vision') {
    return `OpenAI Vision AI (${model || 'gpt-4o-mini'})`;
  }
  if (mode === 'custom-vision') {
    return 'Configured AI Vision Provider';
  }
  if (model === 'tesseract-js-portable') {
    return 'Tesseract.js OCR (Local Non-AI Fallback)';
  }
  if (model === 'windows-winrt-ocr' || model === 'windows-winrt-pdf-ocr') {
    return 'Windows Local OCR (Non-AI)';
  }
  if (model === 'pdf-text-extractor') {
    return 'PDF Text Parser (Non-AI)';
  }
  if (
    model === 'tesseract-js-unavailable' ||
    model === 'tesseract-js-webp-unsupported' ||
    model === 'pdf-image-linux-requires-vision'
  ) {
    return 'OCR / AI Unavailable (Manual Entry Required)';
  }
  return 'Local OCR Fallback (Non-AI)';
}

function buildEditableRow(candidate, defaultExpenseCatId, defaultIncomeCatId, fallbackDate) {
  const rowType = ['income', 'refund', 'expense'].includes(candidate.type) ? candidate.type : 'expense';
  const fallbackCat = rowType === 'expense' ? defaultExpenseCatId : defaultIncomeCatId;
  const amtNum =
    typeof candidate.amountRupees === 'number' && Number.isFinite(candidate.amountRupees)
      ? candidate.amountRupees
      : candidate.amountPaise
        ? candidate.amountPaise / 100
        : '';
  return {
    id: candidate.id || `row-${Math.random().toString(36).slice(2, 8)}`,
    selected: Boolean(candidate.selectedForSave),
    type: rowType,
    currency: candidate.currency || 'INR',
    merchant: candidate.merchantOrSender || candidate.merchant || '',
    description: candidate.description || candidate.itemName || '',
    amountInput: amtNum !== '' ? String(amtNum) : '',
    categoryId: String(candidate.categoryId || fallbackCat || ''),
    paymentMethod: candidate.paymentMethod || 'UPI',
    transactionDate: candidate.transactionDate || fallbackDate || getTodayISO(),
    referenceNumber: candidate.referenceNumber || '',
    uncertain: Boolean(candidate.uncertain),
    edited: false,
    duplicateCheck: candidate.duplicateCheck || { hasPotentialMatch: false, isDuplicateLikely: false, matches: [] },
  };
}

export default function ExpenseScannerModal({ isOpen, onClose, categories = [], onSaved }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [scanHint, setScanHint] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [error, setError] = useState('');

  const [scanResult, setScanResult] = useState(null);
  const [saveMode, setSaveMode] = useState('combined'); // 'combined' | 'itemized'
  const [rows, setRows] = useState([]);
  const [allowDuplicateSave, setAllowDuplicateSave] = useState(false);
  const [deleteAfterSave, setDeleteAfterSave] = useState(false);
  const [showRawText, setShowRawText] = useState(false);
  const [saving, setSaving] = useState(false);

  const browseInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.type === 'income'),
    [categories]
  );

  const defaultExpenseCatId = expenseCategories[0]?.id ? String(expenseCategories[0].id) : '';
  const defaultIncomeCatId =
    (incomeCategories.find((c) => c.name.toLowerCase() === 'other income') || incomeCategories[0])?.id
      ? String(
          (incomeCategories.find((c) => c.name.toLowerCase() === 'other income') || incomeCategories[0]).id
        )
      : '';

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  useEffect(() => {
    if (!uploading) {
      setStageIndex(0);
      return undefined;
    }
    const timer = setInterval(() => {
      setStageIndex((prev) => (prev + 1) % (PROCESSING_MESSAGES.length - 1));
    }, 1100);
    return () => clearInterval(timer);
  }, [uploading]);

  const resetAllState = () => {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    setSelectedFile(null);
    setLocalPreviewUrl('');
    setUploadProgress(0);
    setUploading(false);
    setError('');
    setScanResult(null);
    setRows([]);
    setAllowDuplicateSave(false);
    setDeleteAfterSave(false);
    setShowRawText(false);
  };

  const applyExtractionToRows = (resultData, mode) => {
    const ext = resultData?.extraction;
    if (!ext) return;

    const today = getTodayISO();
    if (mode === 'itemized' && Array.isArray(ext.itemizedCandidates) && ext.itemizedCandidates.length > 0) {
      setRows(
        ext.itemizedCandidates.map((item) =>
          buildEditableRow(item, defaultExpenseCatId, defaultIncomeCatId, today)
        )
      );
    } else if (ext.combinedCandidate) {
      setRows([
        buildEditableRow(ext.combinedCandidate, defaultExpenseCatId, defaultIncomeCatId, today),
      ]);
    } else {
      setRows([]);
    }
  };

  const startAnalysisForFile = async (file, hintOverride = scanHint) => {
    setError('');
    setUploading(true);
    setUploadProgress(0);
    try {
      const res = await analyzeReceiptDocument(file, {
        hint: hintOverride,
        onUploadProgress: (pct) => setUploadProgress(pct),
      });
      const data = res.data;
      setScanResult(data);
      const nextMode = data?.extraction?.defaultSaveMode || 'combined';
      setSaveMode(nextMode);
      applyExtractionToRows(data, nextMode);
    } catch (err) {
      setError(err.message || 'Unable to analyze uploaded file.');
    } finally {
      setUploading(false);
    }
  };

  const handleSelectFile = (file) => {
    if (!file) return;
    setError('');
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds the 10 MB size limit. Choose a smaller photo or receipt.');
      return;
    }

    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    setSelectedFile(file);
    setLocalPreviewUrl(isPdf ? '' : URL.createObjectURL(file));
    setScanResult(null);
    setRows([]);
    startAnalysisForFile(file);
  };

  const handleRetryAnalysis = async () => {
    setError('');
    if (scanResult?.document?.id) {
      setUploading(true);
      try {
        const res = await reanalyzeReceiptDocument(scanResult.document.id, scanHint);
        const data = res.data;
        setScanResult(data);
        const nextMode = data?.extraction?.defaultSaveMode || 'combined';
        setSaveMode(nextMode);
        applyExtractionToRows(data, nextMode);
      } catch (err) {
        setError(err.message || 'Retry analysis failed.');
      } finally {
        setUploading(false);
      }
    } else if (selectedFile) {
      await startAnalysisForFile(selectedFile);
    }
  };

  const handleRemoveOrCancel = async () => {
    const docId = scanResult?.document?.id;
    if (docId) {
      try {
        await deleteScannedDocument(docId);
      } catch {
        // Non-blocking cleanup
      }
    }
    resetAllState();
    onClose?.();
  };

  const handleClearImageOnly = async () => {
    const docId = scanResult?.document?.id;
    if (docId) {
      try {
        await deleteScannedDocument(docId);
      } catch {
        // Ignore cleanup failure
      }
    }
    resetAllState();
  };

  const handleModeSwitch = (nextMode) => {
    setSaveMode(nextMode);
    applyExtractionToRows(scanResult, nextMode);
  };

  const updateRowField = (index, field, value) => {
    setRows((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'type') {
          const nextPool = value === 'expense' ? expenseCategories : incomeCategories;
          const keepCat = nextPool.some((c) => String(c.id) === String(row.categoryId));
          const fallbackCat = value === 'expense' ? defaultExpenseCatId : defaultIncomeCatId;
          return {
            ...row,
            type: value,
            categoryId: keepCat ? row.categoryId : fallbackCat,
            edited: true,
            uncertain: false,
          };
        }
        return {
          ...row,
          [field]: value,
          ...(field !== 'selected' ? { edited: true, uncertain: false } : {}),
        };
      })
    );
  };

  const handleRemoveRow = (index) => {
    setRows((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddEmptyRow = () => {
    const today = scanResult?.extraction?.date || getTodayISO();
    const method = scanResult?.extraction?.paymentMethod || 'UPI';
    const defaultType =
      scanResult?.extraction?.transactionType === 'INCOME'
        ? 'income'
        : scanResult?.extraction?.transactionType === 'REFUND'
          ? 'refund'
          : 'expense';
    setRows((prev) => [
      ...prev,
      buildEditableRow(
        {
          id: `manual-${Date.now()}`,
          selectedForSave: true,
          type: defaultType,
          currency: scanResult?.extraction?.currency || 'INR',
          merchant: scanResult?.extraction?.merchantOrSender || '',
          description: '',
          amountRupees: '',
          paymentMethod: method,
          transactionDate: today,
        },
        defaultExpenseCatId,
        defaultIncomeCatId,
        today
      ),
    ]);
  };

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const selectedTotalPaise = useMemo(
    () =>
      selectedRows.reduce((acc, r) => {
        const paise = parseFlexibleAmountToPaise(r.amountInput);
        return acc + (paise || 0);
      }, 0),
    [selectedRows]
  );

  const hasAnyDuplicateWarning = useMemo(
    () =>
      rows.some(
        (r) =>
          r.selected &&
          (r.duplicateCheck?.isDuplicateLikely || r.duplicateCheck?.hasPotentialMatch)
      ),
    [rows]
  );

  const handleConfirmSave = async () => {
    setError('');
    if (selectedRows.length === 0) {
      setError('Select at least one transaction row to save.');
      return;
    }

    const preparedItems = [];
    for (const row of selectedRows) {
      if (row.currency !== 'INR') {
        setError(
          `Account ledger stores INR (₹) paise. Convert the ${row.currency} amount for "${row.description || row.merchant || 'selected row'}" to INR and select INR (₹) before saving.`
        );
        return;
      }
      const amountPaise = parseFlexibleAmountToPaise(row.amountInput);
      if (!amountPaise) {
        setError(`Enter a valid positive INR amount for "${row.description || row.merchant || 'selected row'}".`);
        return;
      }
      const effectiveDesc = row.description.trim() || row.merchant.trim();
      if (!effectiveDesc) {
        setError('Every selected row must have a description or merchant/sender name.');
        return;
      }
      if (!row.categoryId) {
        setError(`Select a category for "${effectiveDesc}".`);
        return;
      }
      if (!row.transactionDate) {
        setError(`Choose a valid ISO date for "${effectiveDesc}".`);
        return;
      }

      preparedItems.push({
        type: row.type || 'expense',
        currency: row.currency || 'INR',
        amountPaise,
        categoryId: Number(row.categoryId),
        description: effectiveDesc,
        paymentMethod: row.paymentMethod,
        transactionDate: row.transactionDate,
        referenceNumber: row.referenceNumber ? row.referenceNumber.trim() : null,
        verificationStatus: row.edited ? 'user_edited' : 'user_confirmed',
      });
    }

    setSaving(true);
    try {
      const res = await confirmScannedExpenses({
        documentId: scanResult?.document?.id || null,
        sourceType: scanResult?.extraction?.sourceType || 'receipt_scan',
        extractionConfidence: scanResult?.extraction?.confidence ?? null,
        deleteSourceImageAfterSave: deleteAfterSave,
        allowDuplicates: allowDuplicateSave,
        items: preparedItems,
      });
      resetAllState();
      onSaved?.(res.data);
      onClose?.();
    } catch (err) {
      if (err.code === 'DUPLICATE_TRANSACTION_DETECTED') {
        setError(
          `${err.message} Enable "Save anyway as separate purchase" below if you still want to add it.`
        );
      } else {
        setError(err.message || 'Could not save scanned expenses.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const extraction = scanResult?.extraction;
  const isPdfDoc =
    scanResult?.document?.mimeType === 'application/pdf' ||
    selectedFile?.name?.toLowerCase().endsWith('.pdf');
  const previewSrc = scanResult?.document?.previewUrl
    ? resolveApiUrl(scanResult.document.previewUrl)
    : localPreviewUrl;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={handleRemoveOrCancel}
      />

      <div className="relative z-10 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600/10 text-teal-600 dark:bg-teal-400/10 dark:text-teal-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="scanner-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                AI Smart Expense Scanner
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scan printed receipts, handwritten expense lists, UPI/bank screenshots, or PDF bills
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRemoveOrCancel}
            aria-label="Close scanner"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error ? <ErrorMessage title="Scanner Attention" message={error} /> : null}

          {!scanResult ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Document Hint:
                </span>
                {SCAN_HINTS.map((h) => (
                  <button
                    key={h.id || 'auto'}
                    type="button"
                    onClick={() => setScanHint(h.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      scanHint === h.id
                        ? 'border-teal-600 bg-teal-600 text-white dark:border-teal-500 dark:bg-teal-500 dark:text-slate-950'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {h.label}
                  </button>
                ))}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer?.files?.[0];
                  if (file) handleSelectFile(file);
                }}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                  dragActive
                    ? 'border-teal-500 bg-teal-50/60 dark:bg-teal-950/30'
                    : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40'
                }`}
              >
                {uploading ? (
                  <div className="w-full max-w-md space-y-3">
                    <Loader2 className="mx-auto h-9 w-9 animate-spin text-teal-600 dark:text-teal-400" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {PROCESSING_MESSAGES[stageIndex]}
                    </p>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all duration-300"
                        style={{ width: `${Math.max(15, uploadProgress)}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Upload {uploadProgress}% &middot; Optimizing image and extracting structured expense details securely
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600/10 text-teal-600 dark:text-teal-400">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Drop your receipt, handwritten note, or UPI screenshot here
                    </h3>
                    <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                      Supports JPG, JPEG, PNG, WEBP, and PDF up to 10 MB. Uploaded images stay private to your account and are never made public.
                    </p>

                    <input
                      ref={browseInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleSelectFile(f);
                      }}
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleSelectFile(f);
                      }}
                    />

                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                      <Button leftIcon={ScanLine} onClick={() => browseInputRef.current?.click()}>
                        Browse Image / PDF
                      </Button>
                      <Button
                        variant="outline"
                        leftIcon={Camera}
                        onClick={() => cameraInputRef.current?.click()}
                      >
                        Capture with Camera
                      </Button>
                    </div>
                  </>
                )}
              </div>

              {selectedFile && !uploading ? (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    Selected: {selectedFile.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" leftIcon={RefreshCw} onClick={handleRetryAnalysis}>
                      Retry Analysis
                    </Button>
                    <Button size="sm" variant="ghost" leftIcon={Trash2} onClick={handleClearImageOnly}>
                      Remove
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left Column: Preview & Document Metadata */}
              <div className="space-y-4 lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-800">
                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                      {scanResult.document.originalFilename}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearImageOnly}
                      className="inline-flex items-center gap-1 font-medium text-rose-600 hover:underline dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>

                  {isPdfDoc ? (
                    <div className="flex h-48 flex-col items-center justify-center gap-2 p-4 text-slate-500 dark:text-slate-400">
                      <FileText className="h-10 w-10 text-teal-600 dark:text-teal-400" />
                      <span className="text-xs font-medium">PDF Financial Document Uploaded</span>
                    </div>
                  ) : previewSrc ? (
                    <img
                      src={previewSrc}
                      alt="Uploaded expense document preview"
                      className="max-h-72 w-full object-contain bg-white dark:bg-slate-950"
                    />
                  ) : null}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Document Classification
                    </span>
                    <span className="rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {extraction.documentType}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Type / Payment Status</span>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300">
                        {extraction.transactionType}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          STATUS_BADGE_MAP[extraction.paymentStatus] || STATUS_BADGE_MAP.UNKNOWN
                        }`}
                      >
                        {extraction.paymentStatus}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Overall Confidence</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {Math.round((extraction.confidence || 0) * 100)}%
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Analysis Method</span>
                    <div className="text-right">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatAnalysisMethodLabel(extraction.provider)}
                      </span>
                      {extraction.provider?.fallbackUsed ? (
                        <span className="block text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          Primary AI unavailable — non-AI fallback used
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {extraction.confidenceDetails ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
                      <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Amount {Math.round((extraction.confidenceDetails.amount || 0) * 100)}%
                      </span>
                      <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Currency {Math.round((extraction.confidenceDetails.currency || 0) * 100)}%
                      </span>
                      <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Direction {Math.round((extraction.confidenceDetails.transactionType || 0) * 100)}%
                      </span>
                    </div>
                  ) : null}

                  {extraction.merchantOrSender || extraction.merchant ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {extraction.transactionType === 'INCOME' ? 'Sender' : 'Merchant / Party'}
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {extraction.merchantOrSender || extraction.merchant}
                      </span>
                    </div>
                  ) : null}

                  {extraction.referenceNumber ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Reference ID</span>
                      <code className="font-mono text-slate-800 dark:text-slate-200">
                        {extraction.referenceNumber}
                      </code>
                    </div>
                  ) : null}

                  {extraction.rawTextSummary ? (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowRawText((p) => !p)}
                        className="text-[11px] font-semibold text-teal-600 hover:underline dark:text-teal-400"
                      >
                        {showRawText ? 'Hide Extracted Text' : 'Inspect Extracted Text'}
                      </button>
                      {showRawText ? (
                        <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                          {extraction.rawTextSummary}
                        </pre>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={deleteAfterSave}
                    onChange={(e) => setDeleteAfterSave(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Delete uploaded receipt image immediately after saving (Privacy Mode)
                </label>
              </div>

              {/* Right Column: Editable Transaction Review */}
              <div className="space-y-4 lg:col-span-7">
                {/* Structured Detection Overview Card */}
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Currency
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {extraction.currency
                        ? `${extraction.currency} (${extraction.currencySymbol || '₹'})`
                        : 'Unclear'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Detected Amount
                    </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {typeof extraction.amount === 'number'
                        ? extraction.currency === 'INR' || !extraction.currency
                          ? formatINR(Math.round(extraction.amount * 100))
                          : `${extraction.currencySymbol || ''} ${extraction.amount.toFixed(2)}`
                        : 'Needs review'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Transaction Type
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {TYPE_LABEL_MAP[extraction.transactionType] || extraction.transactionType}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Status
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {PAYMENT_STATUS_LABEL_MAP[extraction.paymentStatus] || extraction.paymentStatus}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-2">
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Date {extraction.time ? '& Time' : ''}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatLongDisplayDate(extraction.date)}
                      {extraction.time ? ` · ${extraction.time}` : ''}
                    </span>
                  </div>
                </div>

                {(extraction.warnings || []).length > 0 ? (
                  <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      Review Notices Before Saving
                    </div>
                    <ul className="list-disc space-y-1 pl-5">
                      {extraction.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {Array.isArray(extraction.itemizedCandidates) &&
                extraction.itemizedCandidates.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Save Format ({extraction.itemizedCandidates.length} detected items):
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('itemized')}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          saveMode === 'itemized'
                            ? 'bg-teal-600 text-white'
                            : 'bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        Individual Expenses ({extraction.itemizedCandidates.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('combined')}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          saveMode === 'combined'
                            ? 'bg-teal-600 text-white'
                            : 'bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        Single Combined Total
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Editable Extracted Transactions ({selectedRows.length} selected)
                    </h4>
                    <Button size="sm" variant="outline" leftIcon={Plus} onClick={handleAddEmptyRow}>
                      Add Row
                    </Button>
                  </div>

                  {rows.map((row, idx) => {
                    const rowCategories = row.type === 'expense' ? expenseCategories : incomeCategories;
                    const rowBadgeLabel =
                      row.type === 'income'
                        ? 'Income'
                        : row.type === 'refund'
                          ? 'Refund'
                          : 'Expense';
                    return (
                    <div
                      key={row.id}
                      className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                        row.uncertain
                          ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700 dark:bg-amber-950/20'
                          : row.selected
                            ? 'border-teal-300 bg-white dark:border-teal-800 dark:bg-slate-900'
                            : 'border-slate-200 bg-slate-50/60 opacity-75 dark:border-slate-800 dark:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) => updateRowField(idx, 'selected', e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                          />
                          Include {rowBadgeLabel} #{idx + 1}
                          {row.uncertain ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              Verify Amount / Symbol
                            </span>
                          ) : null}
                        </label>
                        {rows.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(idx)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
                            title="Remove row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Transaction Type
                          </label>
                          <select
                            value={row.type}
                            onChange={(e) => updateRowField(idx, 'type', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {TRANSACTION_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Currency
                          </label>
                          <select
                            value={row.currency}
                            onChange={(e) => updateRowField(idx, 'currency', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {CURRENCY_OPTIONS.map((curr) => (
                              <option key={curr.code} value={curr.code}>
                                {curr.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Amount ({row.currency === 'INR' ? '₹' : row.currency})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.amountInput}
                            onChange={(e) => updateRowField(idx, 'amountInput', e.target.value)}
                            placeholder="0.00"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Category
                          </label>
                          <select
                            value={row.categoryId}
                            onChange={(e) => updateRowField(idx, 'categoryId', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {rowCategories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Merchant / Sender
                          </label>
                          <input
                            type="text"
                            value={row.merchant}
                            onChange={(e) => updateRowField(idx, 'merchant', e.target.value)}
                            placeholder="Merchant or sender"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                        <div className="sm:col-span-8">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Description
                          </label>
                          <input
                            type="text"
                            value={row.description}
                            onChange={(e) => updateRowField(idx, 'description', e.target.value)}
                            placeholder="Transaction description"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>

                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Date
                          </label>
                          <input
                            type="date"
                            value={row.transactionDate}
                            onChange={(e) => updateRowField(idx, 'transactionDate', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Payment Method
                          </label>
                          <select
                            value={row.paymentMethod}
                            onChange={(e) => updateRowField(idx, 'paymentMethod', e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            {PAYMENT_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Ref / UTR ID
                          </label>
                          <input
                            type="text"
                            value={row.referenceNumber}
                            onChange={(e) => updateRowField(idx, 'referenceNumber', e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      {row.duplicateCheck?.hasPotentialMatch ? (
                        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <ShieldAlert className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            {row.duplicateCheck.isDuplicateLikely
                              ? 'Duplicate Transaction Warning'
                              : 'Similar Existing Transaction'}
                          </div>
                          {row.duplicateCheck.matches.slice(0, 2).map((m) => (
                            <p key={m.id} className="mt-1 text-[11px]">
                              Existing #{m.id}: {m.description} &middot; {formatINR(m.amountPaise)} on{' '}
                              {formatDate(m.transactionDate)} ({m.categoryName}) — {m.reason}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                  })}
                </div>

                {hasAnyDuplicateWarning ? (
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50/60 px-3.5 py-2.5 text-xs font-medium text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200">
                    <input
                      type="checkbox"
                      checked={allowDuplicateSave}
                      onChange={(e) => setAllowDuplicateSave(e.target.checked)}
                      className="h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    I reviewed the existing transaction above — save anyway as a separate purchase
                  </label>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            {scanResult ? (
              <span>
                Selected Total:{' '}
                <strong className="text-sm text-slate-900 dark:text-slate-100">
                  {formatINR(selectedTotalPaise)}
                </strong>{' '}
                ({selectedRows.length} item{selectedRows.length === 1 ? '' : 's'})
              </span>
            ) : (
              <span>Results require your review and confirmation before saving.</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handleRemoveOrCancel} disabled={saving || uploading}>
              Cancel Upload
            </Button>
            {scanResult ? (
              <>
                <Button
                  variant="secondary"
                  leftIcon={RefreshCw}
                  onClick={handleRetryAnalysis}
                  disabled={saving || uploading}
                >
                  Retry Analysis
                </Button>
                <Button
                  leftIcon={CheckCircle2}
                  onClick={handleConfirmSave}
                  loading={saving}
                  disabled={uploading || selectedRows.length === 0}
                >
                  Confirm &amp; Save{' '}
                  {selectedRows.length === 1
                    ? selectedRows[0].type === 'income'
                      ? 'Income'
                      : selectedRows[0].type === 'refund'
                        ? 'Refund'
                        : 'Expense'
                    : 'Transactions'}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
