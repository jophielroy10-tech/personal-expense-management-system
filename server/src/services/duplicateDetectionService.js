import { findDuplicateTransactionCandidates } from '../repositories/transactionRepository.js';

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function computeDescriptionSimilarity(a, b) {
  const tokensA = new Set(tokenize(a));
  const tokensB = new Set(tokenize(b));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }
  return overlap / Math.max(tokensA.size, tokensB.size);
}

/**
 * Checks whether a candidate extracted expense matches an existing SQLite record for the same user.
 * Never rejects solely on amount+date match; classifies severity cleanly so user can review.
 */
export function evaluateDuplicateCandidate({
  userId,
  referenceNumber = null,
  amountPaise = null,
  transactionDate = null,
  merchant = null,
  description = null,
}) {
  if (!userId) {
    return { isDuplicateLikely: false, severity: 'none', matches: [] };
  }

  const rawMatches = findDuplicateTransactionCandidates({
    userId,
    referenceNumber,
    amountPaise,
    transactionDate,
  });

  if (rawMatches.length === 0) {
    return { isDuplicateLikely: false, severity: 'none', matches: [] };
  }

  const targetText = `${merchant || ''} ${description || ''}`.trim();
  const annotated = rawMatches.map((row) => {
    const refMatch =
      Boolean(referenceNumber && row.referenceNumber) &&
      referenceNumber.trim().toLowerCase() === row.referenceNumber.trim().toLowerCase();

    const similarity = computeDescriptionSimilarity(targetText, row.description);
    const sameMerchantSubstring =
      Boolean(merchant && row.description) &&
      row.description.toLowerCase().includes(merchant.trim().toLowerCase());

    let confidenceLevel = 'possible';
    let reason = `Matches existing ₹${(row.amountPaise / 100).toFixed(2)} entry on ${row.transactionDate}.`;

    if (refMatch) {
      confidenceLevel = 'strong';
      reason = `Exact reference number match (${row.referenceNumber}).`;
    } else if (similarity >= 0.4 || sameMerchantSubstring) {
      confidenceLevel = 'strong';
      reason = `Same amount, date (${row.transactionDate}), and matching description/merchant ("${row.description}").`;
    }

    return {
      ...row,
      confidenceLevel,
      reason,
    };
  });

  const hasStrong = annotated.some((m) => m.confidenceLevel === 'strong');
  return {
    isDuplicateLikely: hasStrong,
    hasPotentialMatch: annotated.length > 0,
    severity: hasStrong ? 'warning' : 'info',
    matches: annotated,
  };
}
