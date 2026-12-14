import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { getAiProviderStatus } from './aiService.js';
import { extractTextFromDocumentBuffer, parseFinancialDocumentText, suggestCategoryNameFromText } from './ocrService.js';
import {
  CLASSIFICATIONS,
  DOCUMENT_TYPES,
  PAYMENT_STATUSES,
  TRANSACTION_TYPES,
  redactSensitiveFinancialStrings,
  validateExtractedReceiptPayload,
} from '../validators/scannerValidator.js';
import { PAYMENT_METHODS } from '../validators/transactionValidator.js';

let customVisionOverride = null;

export function setCustomVisionHandler(handler) {
  customVisionOverride = handler;
}

const SCANNER_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    documentType: { type: 'string', enum: DOCUMENT_TYPES },
    transactionType: { type: 'string', enum: TRANSACTION_TYPES },
    paymentStatus: { type: 'string', enum: PAYMENT_STATUSES },
    classification: { type: 'string', enum: CLASSIFICATIONS },
    merchant: { type: ['string', 'null'] },
    merchantOrSender: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    amount: { type: ['number', 'null'] },
    currency: { type: ['string', 'null'] },
    currencySymbol: { type: ['string', 'null'] },
    date: { type: ['string', 'null'] },
    time: { type: ['string', 'null'] },
    category: { type: ['string', 'null'] },
    paymentMethod: { type: ['string', 'null'] },
    referenceNumber: { type: ['string', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          amount: { type: ['number', 'null'] },
          category: { type: ['string', 'null'] },
          uncertain: { type: 'boolean' },
        },
        required: ['name', 'amount'],
      },
    },
    confidence: { type: 'number' },
    confidenceDetails: {
      type: 'object',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'number' },
        transactionType: { type: 'number' },
      },
    },
    uncertainFields: { type: 'array', items: { type: 'string' } },
    rawTextSummary: { type: 'string' },
  },
  required: ['documentType', 'transactionType', 'paymentStatus', 'items', 'confidence', 'uncertainFields'],
};

function buildVisionPrompt(userCategories = [], hint = '') {
  const expenseCatList = userCategories
    .filter((c) => c.type === 'expense')
    .map((c) => c.name)
    .join(', ');
  const incomeCatList = userCategories
    .filter((c) => c.type === 'income')
    .map((c) => c.name)
    .join(', ');

  return (
    'Analyze this uploaded receipt, handwritten expense note, UPI/GPay/PhonePe/Paytm screenshot, bank alert, or order invoice.\n' +
    'Return strict JSON only following the provided schema.\n' +
    'CRITICAL RULES:\n' +
    '1. INDIAN RUPEE (₹) RECOGNITION: Accurately read ₹ (Indian Rupee symbol) and variants (₹1, ₹ 100, ₹1,000, ₹1,250.50, ₹25,000, Rs. 500, INR 100, 100 INR, 100/-). Never confuse the ₹ symbol with digit 7, digit 1, letter R, or decorative icons. Preserve exact decimal paise and set currency="INR", currencySymbol="₹".\n' +
    '2. AMOUNT ACCURACY: Extract ONLY the prominent primary transaction amount from the payment confirmation area or bill total. Never mistake phone numbers, UPI IDs, dates, timestamps, UTR/reference numbers, account/card digits, cashback scratchcards, or available balances for the transaction amount.\n' +
    '3. GROUNDED HONESTY: Extract ONLY actual visible text. If a digit, ₹ symbol, or handwritten amount is blurry or unclear, set uncertain:true / lower confidenceDetails and add the field name ("amount", "currency", "date", "items") to uncertainFields rather than guessing.\n' +
    '4. DIRECTION & STATUS: Distinguish transactionType strictly: INCOME ("From <Name>", "Received ₹...", "Money received", "Credited"), EXPENSE ("Paid to <Name>", "Sent ₹...", "Debited", bill/receipt), REFUND ("Refund received", "Refunded", "Reversal"). Set paymentStatus strictly: SUCCESS, PENDING, FAILED, CANCELLED, UNKNOWN.\n' +
    '5. MULTI-ITEM NOTES: If the image lists multiple purchases (e.g. Milk ₹40, Vegetables ₹120), list EVERY purchase in items.\n' +
    '6. PRIVACY & SECURITY: NEVER extract OTPs, UPI PINs, MPINs, CVVs, or full bank/card numbers.\n' +
    `7. CATEGORIES: For expenses prefer: ${expenseCatList || 'Food, Transportation, Shopping, Bills, Healthcare, Education, Entertainment, Rent, Other expenses'}. For income/refunds prefer: ${incomeCatList || 'Salary, Business, Freelancing, Allowance, Other income'}.\n` +
    `8. paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')} or null. Use ISO date YYYY-MM-DD when visible, otherwise null.\n` +
    (hint ? `User note/hint: ${hint}\n` : '')
  );
}

function withTimeout(promise, timeoutMs) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Vision request timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function parseJsonFromLlmText(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callGeminiVision({ buffer, mimeType, userCategories, hint }) {
  const client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const base64Data = buffer.toString('base64');
  const prompt = buildVisionPrompt(userCategories, hint);

  const mediaBlock =
    mimeType === 'application/pdf'
      ? { type: 'document', data: base64Data, mime_type: 'application/pdf' }
      : { type: 'image', data: base64Data, mime_type: mimeType };

  const interaction = await withTimeout(
    client.interactions.create({
      model: env.GEMINI_MODEL,
      system_instruction:
        'You are a careful financial OCR & receipt extraction engine. Output valid JSON strictly grounded in visual evidence.',
      input: [{ type: 'text', text: prompt }, mediaBlock],
      response_mime_type: 'application/json',
      response_format: SCANNER_RESPONSE_SCHEMA,
      store: false,
    }),
    env.AI_TIMEOUT_MS
  );

  const text = interaction?.output_text;
  if (!text) {
    throw new Error('Gemini vision returned empty response.');
  }
  return parseJsonFromLlmText(text);
}

async function callOpenAiVision({ buffer, mimeType, userCategories, hint }) {
  if (mimeType === 'application/pdf') {
    throw new Error('OpenAI image endpoint requires raster image; falling back to local PDF parser.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);

  try {
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    const response = await fetch(`${env.OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'You are a careful financial OCR extraction engine returning strict JSON only.',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: buildVisionPrompt(userCategories, hint) },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI vision error (${response.status})`);
    }
    const json = await response.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('OpenAI vision returned empty output.');
    }
    return parseJsonFromLlmText(content);
  } finally {
    clearTimeout(timer);
  }
}

export async function extractStructuredExpenseData({
  buffer,
  mimeType,
  userCategories = [],
  hint = '',
}) {
  let rawStructured = null;
  let providerMode = 'local-ocr-fallback';
  let model = 'windows-winrt-ocr';
  let fallbackUsed = false;
  let fallbackReason = null;

  if (customVisionOverride) {
    try {
      rawStructured = await customVisionOverride({ buffer, mimeType, userCategories, hint });
      providerMode = 'custom-vision';
      model = 'custom-vision-model';
    } catch (err) {
      fallbackUsed = true;
      fallbackReason = err.message || 'Configured vision provider failed.';
    }
  } else {
    const status = getAiProviderStatus();
    if (status.hasApiKey) {
      try {
        if (status.configuredProvider === 'gemini') {
          rawStructured = await callGeminiVision({ buffer, mimeType, userCategories, hint });
          providerMode = 'gemini-vision';
          model = status.activeModel;
        } else if (status.configuredProvider === 'openai') {
          rawStructured = await callOpenAiVision({ buffer, mimeType, userCategories, hint });
          providerMode = 'openai-vision';
          model = status.activeModel;
        }
      } catch (err) {
        fallbackUsed = true;
        fallbackReason = err.message || 'AI provider failed; switched to local OCR fallback.';
      }
    }
  }

  let ocrErrorReason = null;

  if (!rawStructured) {
    const ocrResult = await extractTextFromDocumentBuffer({ buffer, mimeType, hint });
    model = ocrResult.ocrEngine || 'local-ocr';
    ocrErrorReason = ocrResult.errorReason || null;
    rawStructured = parseFinancialDocumentText(ocrResult.rawText, userCategories);
  }

  // Redact sensitive strings before Zod validation
  const merchantOrSenderRaw = rawStructured.merchantOrSender || rawStructured.merchant || null;
  const sanitizedPayload = {
    ...rawStructured,
    merchant: merchantOrSenderRaw ? redactSensitiveFinancialStrings(merchantOrSenderRaw) : null,
    merchantOrSender: merchantOrSenderRaw ? redactSensitiveFinancialStrings(merchantOrSenderRaw) : null,
    description: rawStructured.description
      ? redactSensitiveFinancialStrings(rawStructured.description)
      : null,
    referenceNumber: rawStructured.referenceNumber
      ? redactSensitiveFinancialStrings(rawStructured.referenceNumber)
      : null,
    rawTextSummary: redactSensitiveFinancialStrings(rawStructured.rawTextSummary || ''),
  };

  const validated = validateExtractedReceiptPayload(sanitizedPayload);
  const resolvedMerchantOrSender = validated.merchantOrSender || validated.merchant || null;
  const resolvedClassification =
    validated.classification ||
    (validated.paymentStatus === 'FAILED' ||
    validated.paymentStatus === 'PENDING' ||
    validated.paymentStatus === 'CANCELLED'
      ? validated.paymentStatus
      : validated.transactionType);

  const resolvedCurrency = validated.currency || (validated.amount ? 'INR' : null);
  const resolvedCurrencySymbol =
    validated.currencySymbol ||
    (resolvedCurrency === 'INR' && !validated.uncertainFields.includes('currency') ? '₹' : null);

  const resolvedConfidenceDetails = validated.confidenceDetails || {
    amount: validated.uncertainFields.includes('amount')
      ? Math.min(0.6, validated.confidence)
      : validated.confidence,
    currency: validated.uncertainFields.includes('currency')
      ? Math.min(0.6, validated.confidence)
      : resolvedCurrency === 'INR'
        ? Math.max(0.95, validated.confidence)
        : validated.confidence,
    transactionType: validated.transactionType === 'UNKNOWN' ? 0.55 : Math.max(0.85, validated.confidence),
  };

  // Ensure every item & top-level category cleanly resolves against user categories for transactionType
  const resolvedCategory =
    validated.category ||
    suggestCategoryNameFromText(
      `${resolvedMerchantOrSender || ''} ${validated.description || ''} ${validated.rawTextSummary || ''}`,
      userCategories,
      validated.transactionType
    );

  return {
    extracted: {
      ...validated,
      classification: resolvedClassification,
      merchant: resolvedMerchantOrSender,
      merchantOrSender: resolvedMerchantOrSender,
      currency: resolvedCurrency,
      currencySymbol: resolvedCurrencySymbol,
      confidenceDetails: resolvedConfidenceDetails,
      category: resolvedCategory,
      items: validated.items.map((item) => ({
        ...item,
        category: item.category || suggestCategoryNameFromText(item.name, userCategories, validated.transactionType),
      })),
    },
    provider: {
      providerMode,
      model,
      fallbackUsed,
      fallbackReason,
      ocrErrorReason,
    },
  };
}
