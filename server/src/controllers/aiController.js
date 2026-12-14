import { AppError } from '../middleware/errorMiddleware.js';
import { recordUserActivity } from '../repositories/activityLogRepository.js';
import {
  getAlertsList,
  setAlertDismissed,
  setAlertRead,
  setAllAlertsRead,
  syncAndGetSmartAlerts,
} from '../services/alertService.js';
import {
  getChatSessionHistory,
  getUserChatSessions,
  processFinancialChatTurn,
  removeChatSession,
} from '../services/aiChatService.js';
import {
  checkAiConnectivity,
  generateExecutiveSummary,
  getAiProviderStatus,
} from '../services/aiService.js';
import {
  applyApprovedBudgetRecommendation,
  generateBudgetRecommendations,
} from '../services/budgetRecommendationService.js';
import { analyzeUserFinances } from '../services/financialAnalysisService.js';
import { generateExpensePredictions } from '../services/predictionService.js';
import {
  validateAiQuery,
  validateApplyBudgetPayload,
  validateChatPayload,
} from '../validators/aiValidator.js';

function parsePositiveId(rawId, label = 'ID') {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
  return id;
}

export async function getAiStatus(req, res) {
  if (req.query.ping === 'true') {
    const pingResult = await checkAiConnectivity();
    return res.json({ success: true, data: pingResult });
  }

  const status = getAiProviderStatus();
  return res.json({
    success: true,
    data: {
      connected: status.hasApiKey,
      providerMode: status.configuredProvider === 'fallback' ? 'local-fallback' : status.configuredProvider,
      model: status.activeModel,
      message: status.hasApiKey
        ? `Configured for ${status.configuredProvider} (${status.activeModel}).`
        : 'Using local deterministic analytical engine (no external AI key required).',
    },
  });
}

export async function getAdvisorOverview(req, res) {
  const query = validateAiQuery(req.query);
  const analysis = analyzeUserFinances(req.user.id, query);
  const predictions = generateExpensePredictions(req.user.id, analysis.scope.activeMonth);
  const budgetAdvice = generateBudgetRecommendations(req.user.id, analysis.scope.activeMonth);
  const alertsData = syncAndGetSmartAlerts(req.user.id, analysis, predictions, budgetAdvice);

  const executiveSummary = await generateExecutiveSummary({
    analysis,
    predictions,
    budgetAdvice,
    includeLlm: query.includeLlm !== 'false',
  });

  res.json({
    success: true,
    data: {
      generatedAt: new Date().toISOString(),
      providerStatus: getAiProviderStatus(),
      executiveSummary,
      analysis,
      predictions,
      budgetAdvice,
      alerts: alertsData,
    },
  });
}

export function getPredictions(req, res) {
  const query = validateAiQuery(req.query);
  const analysis = analyzeUserFinances(req.user.id, query);
  const predictions = generateExpensePredictions(req.user.id, analysis.scope.activeMonth);

  res.json({
    success: true,
    data: predictions,
  });
}

export function getBudgetAdvice(req, res) {
  const query = validateAiQuery(req.query);
  const analysis = analyzeUserFinances(req.user.id, query);
  const advice = generateBudgetRecommendations(req.user.id, analysis.scope.activeMonth);

  res.json({
    success: true,
    data: advice,
  });
}

export function applyBudgetRecommendation(req, res) {
  const payload = validateApplyBudgetPayload(req.body);
  const updatedBudget = applyApprovedBudgetRecommendation(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'AI_BUDGET_APPLIED',
    category: 'ai',
    details: `Applied AI budget (${updatedBudget.categoryName} for ${updatedBudget.month})`,
    req,
  });

  res.json({
    success: true,
    data: updatedBudget,
    message: `Applied approved monthly budget (${updatedBudget.categoryName} for ${updatedBudget.month}).`,
  });
}

export function getAlerts(req, res) {
  const query = validateAiQuery(req.query);
  if (req.query.sync !== 'false') {
    const analysis = analyzeUserFinances(req.user.id, query);
    const predictions = generateExpensePredictions(req.user.id, analysis.scope.activeMonth);
    const budgetAdvice = generateBudgetRecommendations(req.user.id, analysis.scope.activeMonth);
    const synced = syncAndGetSmartAlerts(req.user.id, analysis, predictions, budgetAdvice);
    return res.json({ success: true, data: synced });
  }

  return res.json({ success: true, data: getAlertsList(req.user.id) });
}

export function markAlertRead(req, res) {
  const id = parsePositiveId(req.params.id, 'alert ID');
  const updated = setAlertRead(id, req.user.id);
  if (!updated) {
    throw new AppError('Alert not found.', 404, 'ALERT_NOT_FOUND');
  }
  res.json({ success: true, data: { id, isRead: true } });
}

export function dismissAlert(req, res) {
  const id = parsePositiveId(req.params.id, 'alert ID');
  const dismissed = setAlertDismissed(id, req.user.id);
  if (!dismissed) {
    throw new AppError('Alert not found.', 404, 'ALERT_NOT_FOUND');
  }
  res.json({ success: true, data: { id, isDismissed: true } });
}

export function markAllAlertsRead(req, res) {
  setAllAlertsRead(req.user.id);
  res.json({ success: true, data: getAlertsList(req.user.id) });
}

export function listChatSessionsHandler(req, res) {
  const sessions = getUserChatSessions(req.user.id);
  res.json({ success: true, data: sessions });
}

export function getChatSessionHandler(req, res) {
  const sessionId = parsePositiveId(req.params.id, 'chat session ID');
  const history = getChatSessionHistory(sessionId, req.user.id);
  res.json({ success: true, data: history });
}

export function deleteChatSessionHandler(req, res) {
  const sessionId = parsePositiveId(req.params.id, 'chat session ID');
  const result = removeChatSession(sessionId, req.user.id);
  res.json({ success: true, data: result });
}

export async function postChatMessage(req, res) {
  const payload = validateChatPayload(req.body);
  const result = await processFinancialChatTurn(req.user.id, payload);
  recordUserActivity({
    userId: req.user.id,
    actorEmail: req.user.email,
    action: 'AI_CHAT_MESSAGE',
    category: 'ai',
    details: `Asked AI: "${payload.message.slice(0, 120)}"`,
    req,
  });

  res.status(201).json({
    success: true,
    data: result,
  });
}
