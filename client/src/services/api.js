function normalizeApiBaseUrl(rawValue) {
  const trimmed = String(rawValue || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '/api';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL);

/**
 * Resolves an API endpoint or backend-returned `/api/...` path (such as receipt previews
 * or export links) against the configured VITE_API_BASE_URL or same-origin `/api` proxy.
 */
export function resolveApiUrl(endpoint = '') {
  const raw = String(endpoint || '').trim();
  if (!raw) {
    return API_BASE_URL;
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith('blob:') || raw.startsWith('data:')) {
    return raw;
  }
  const normalizedPath = raw.startsWith('/') ? raw : `/${raw}`;
  if (normalizedPath === '/api' || normalizedPath.startsWith('/api/')) {
    if (API_BASE_URL === '/api') {
      return normalizedPath;
    }
    const originBase = API_BASE_URL.replace(/\/api$/, '');
    return `${originBase}${normalizedPath}`;
  }
  return `${API_BASE_URL}${normalizedPath}`;
}

let csrfTokenCache = null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfTokenCache = token || null;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

async function ensureCsrfToken() {
  if (csrfTokenCache) {
    return csrfTokenCache;
  }
  const response = await fetch(resolveApiUrl('/auth/status'), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = await response.json().catch(() => null);
  if (payload?.csrfToken) {
    csrfTokenCache = payload.csrfToken;
  }
  return csrfTokenCache;
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export async function apiRequest(endpoint, options = {}) {
  const url = resolveApiUrl(endpoint);
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);

  if (isMutating && !csrfTokenCache) {
    await ensureCsrfToken();
  }

  const executeFetch = async () => {
    const isBinaryBody = options.body instanceof ArrayBuffer || options.body instanceof Uint8Array;
    const headers = {
      ...(isBinaryBody ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    };

    if (isMutating && csrfTokenCache) {
      headers['X-CSRF-Token'] = csrfTokenCache;
    }

    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 15000;
    const controller = new AbortController();
    const timeoutId = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let response;
    try {
      response = await fetch(url, {
        ...options,
        method,
        credentials: 'include',
        headers,
        signal: options.signal || controller.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        const timeoutErr = new Error(
          'Request timed out while waiting for the server. Click Retry or ensure the Express backend is running.'
        );
        timeoutErr.code = 'REQUEST_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : null;

    if (payload?.csrfToken) {
      csrfTokenCache = payload.csrfToken;
    }

    return { response, payload };
  };

  let { response, payload } = await executeFetch();

  if (
    isMutating &&
    response.status === 403 &&
    payload?.error?.code?.startsWith('CSRF_TOKEN')
  ) {
    csrfTokenCache = null;
    await ensureCsrfToken();
    ({ response, payload } = await executeFetch());
  }

  if (!response.ok) {
    if (response.status === 401 && unauthorizedHandler && !endpoint.startsWith('/auth/')) {
      unauthorizedHandler(payload);
    }
    const message =
      payload?.error?.message || payload?.message || `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = payload?.error?.code;
    error.details = payload?.error?.details;
    error.payload = payload;
    throw error;
  }

  return payload;
}

async function downloadBinaryFile(endpoint, fallbackFilename) {
  const url = resolveApiUrl(endpoint);
  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    if (response.status === 401 && unauthorizedHandler) {
      unauthorizedHandler(payload);
    }
    throw new Error(payload?.error?.message || `Download failed with status ${response.status}`);
  }

  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);

  return filename;
}

export function getSystemHealth() {
  return apiRequest('/health');
}

export function getAuthStatus() {
  return apiRequest('/auth/status');
}

export function getCurrentUser() {
  return apiRequest('/auth/me');
}

export function setupAccount(data) {
  return apiRequest('/auth/setup', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function registerAccount(data) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function requestForgotPassword(email) {
  return apiRequest('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function resetPasswordWithCode(data) {
  return apiRequest('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function changeAccountPassword(data) {
  return apiRequest('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function loginUser(data) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function logoutUser() {
  return apiRequest('/auth/logout', {
    method: 'POST',
  });
}

export function updateThemeSetting(theme) {
  return apiRequest('/auth/theme', {
    method: 'PUT',
    body: JSON.stringify({ theme }),
  });
}

export function getCategories(type = null) {
  return apiRequest(`/categories${buildQueryString(type ? { type } : {})}`);
}

export function createCategory(data) {
  return apiRequest('/categories', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getTransactions(params = {}) {
  return apiRequest(`/transactions${buildQueryString(params)}`);
}

export function createTransaction(data) {
  return apiRequest('/transactions', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateTransaction(id, data) {
  return apiRequest(`/transactions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteTransaction(id) {
  return apiRequest(`/transactions/${id}`, {
    method: 'DELETE',
  });
}

export function getDashboardSummary(params = {}) {
  return apiRequest(`/dashboard/summary${buildQueryString(params)}`);
}

export function getMonthlyAnalytics(params = {}) {
  return apiRequest(`/analytics/monthly${buildQueryString(params)}`);
}

export function getCategoryAnalytics(params = {}) {
  return apiRequest(`/analytics/categories${buildQueryString(params)}`);
}

export function getSmartSuggestions() {
  return apiRequest('/suggestions');
}

export function getBudgets(month = null) {
  return apiRequest(`/budgets${buildQueryString(month ? { month } : {})}`);
}

export function createBudget(data) {
  return apiRequest('/budgets', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateBudget(id, data) {
  return apiRequest(`/budgets/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteBudget(id) {
  return apiRequest(`/budgets/${id}`, {
    method: 'DELETE',
  });
}

export function updateBudgetThresholds(data) {
  return apiRequest('/budgets/thresholds', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function getMonthlyBudget(month = null) {
  return apiRequest(`/budgets/monthly${buildQueryString(month ? { month } : {})}`);
}

export function updateMonthlyBudget(data) {
  return apiRequest('/budgets/monthly', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function getGoals() {
  return apiRequest('/goals');
}

export function getGoalDetails(goalId) {
  return apiRequest(`/goals/${goalId}`);
}

export function createGoal(data) {
  return apiRequest('/goals', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateGoal(goalId, data) {
  return apiRequest(`/goals/${goalId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteGoal(goalId) {
  return apiRequest(`/goals/${goalId}`, {
    method: 'DELETE',
  });
}

export function addGoalContribution(goalId, data) {
  return apiRequest(`/goals/${goalId}/contributions`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateGoalContribution(goalId, contributionId, data) {
  return apiRequest(`/goals/${goalId}/contributions/${contributionId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteGoalContribution(goalId, contributionId) {
  return apiRequest(`/goals/${goalId}/contributions/${contributionId}`, {
    method: 'DELETE',
  });
}

export function downloadExcelReport(params = {}) {
  return downloadBinaryFile(
    `/reports/excel${buildQueryString(params)}`,
    'personal-finance-report.xlsx'
  );
}

export function downloadPdfReport(params = {}) {
  return downloadBinaryFile(
    `/reports/pdf${buildQueryString(params)}`,
    'personal-finance-report.pdf'
  );
}

export function getBackups() {
  return apiRequest('/backup');
}

export function createBackup() {
  return apiRequest('/backup', {
    method: 'POST',
  });
}

export function downloadBackupFile(filename) {
  return downloadBinaryFile(`/backup/download/${encodeURIComponent(filename)}`, filename);
}

export function restoreSavedBackup(filename) {
  return apiRequest('/backup/restore', {
    method: 'POST',
    body: JSON.stringify({ filename }),
  });
}

export async function restoreUploadedBackup(file) {
  const buffer = await file.arrayBuffer();
  return apiRequest('/backup/restore-upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
    },
    body: buffer,
  });
}

export function getAiStatus(ping = false) {
  return apiRequest(`/ai/status${ping ? '?ping=true' : ''}`);
}

export function getAiAdvisorOverview(params = {}) {
  return apiRequest(`/ai/advisor${buildQueryString(params)}`);
}

export function getAiPredictions(params = {}) {
  return apiRequest(`/ai/predictions${buildQueryString(params)}`);
}

export function getAiBudgetRecommendations(params = {}) {
  return apiRequest(`/ai/budget-recommendations${buildQueryString(params)}`);
}

export function applyAiBudgetRecommendation(data) {
  return apiRequest('/ai/budget-recommendations/apply', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getAiAlerts(sync = true) {
  return apiRequest(`/ai/alerts${sync ? '' : '?sync=false'}`);
}

export function markAiAlertRead(id) {
  return apiRequest(`/ai/alerts/${id}/read`, { method: 'PATCH' });
}

export function dismissAiAlert(id) {
  return apiRequest(`/ai/alerts/${id}/dismiss`, { method: 'PATCH' });
}

export function markAllAiAlertsRead() {
  return apiRequest('/ai/alerts/mark-all-read', { method: 'POST' });
}

export function getAiChatSessions() {
  return apiRequest('/ai/chat/sessions');
}

export function getAiChatSessionHistory(sessionId) {
  return apiRequest(`/ai/chat/sessions/${sessionId}`);
}

export function deleteAiChatSession(sessionId) {
  return apiRequest(`/ai/chat/sessions/${sessionId}`, { method: 'DELETE' });
}

export function sendAiChatMessage(data) {
  return apiRequest('/ai/chat', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getAdminOverview() {
  return apiRequest('/admin/overview');
}

export function getAdminUsers(params = {}) {
  return apiRequest(`/admin/users${buildQueryString(params)}`);
}

export function createAdminUser(data) {
  return apiRequest('/admin/users', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function getAdminUserProfile(userId) {
  return apiRequest(`/admin/users/${userId}`);
}

export function updateAdminUserProfile(userId, data) {
  return apiRequest(`/admin/users/${userId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function updateAdminUserRole(userId, role) {
  return apiRequest(`/admin/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function updateAdminUserStatus(userId, status) {
  return apiRequest(`/admin/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function adminResetUserPassword(userId, payload) {
  return apiRequest(`/admin/users/${userId}/password`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function adminGenerateResetCode(userId) {
  return apiRequest(`/admin/users/${userId}/reset-code`, {
    method: 'POST',
  });
}

export function adminRevokeUserSessions(userId) {
  return apiRequest(`/admin/users/${userId}/revoke-sessions`, {
    method: 'POST',
  });
}

export function getAdminRolesMatrix() {
  return apiRequest('/admin/roles');
}

export function updateAdminRolePermissions(permissions) {
  return apiRequest('/admin/roles/admin/permissions', {
    method: 'PUT',
    body: JSON.stringify({ permissions }),
  });
}

export function getAdminAuditLogs(params = {}) {
  return apiRequest(`/admin/audit-logs${buildQueryString(params)}`);
}

export function getAdminLoginAttempts(params = {}) {
  return apiRequest(`/admin/login-attempts${buildQueryString(params)}`);
}

export function getAdminSecurityCenter() {
  return apiRequest('/admin/security');
}

export function getAdminSystemSettings() {
  return apiRequest('/admin/system-settings');
}

export function updateAdminSystemSettings(data) {
  return apiRequest('/admin/system-settings', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function getAdminSystemSettingByKey(key) {
  return apiRequest(`/admin/system-settings/${encodeURIComponent(key)}`);
}

export function updateAdminSystemSettingByKey(key, value) {
  return apiRequest(`/admin/system-settings/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });
}

export async function analyzeReceiptDocument(file, { hint = '', onUploadProgress = null } = {}) {
  const token = await ensureCsrfToken();

  const buildFormData = () => {
    const formData = new FormData();
    formData.append('receipt', file, file.name || 'receipt');
    if (hint) {
      formData.append('hint', hint);
    }
    return formData;
  };

  const sendWithXhr = (csrfToken) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', resolveApiUrl('/scanner/analyze'), true);
      xhr.withCredentials = true;
      xhr.timeout = 45000;
      if (csrfToken) {
        xhr.setRequestHeader('X-CSRF-Token', csrfToken);
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && typeof onUploadProgress === 'function') {
          onUploadProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.ontimeout = () => {
        const err = new Error('Upload or AI analysis timed out. Please retry.');
        err.code = 'REQUEST_TIMEOUT';
        reject(err);
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading image for expense analysis.'));
      };

      xhr.onload = () => {
        let payload = null;
        try {
          payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          payload = null;
        }

        if (payload?.csrfToken) {
          csrfTokenCache = payload.csrfToken;
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(payload);
          return;
        }

        const message =
          payload?.error?.message || payload?.message || `Upload failed with status ${xhr.status}`;
        const err = new Error(message);
        err.status = xhr.status;
        err.code = payload?.error?.code;
        err.details = payload?.error?.details;
        err.payload = payload;
        reject(err);
      };

      xhr.send(buildFormData());
    });

  try {
    return await sendWithXhr(token);
  } catch (err) {
    if (err.status === 403 && err.code?.startsWith('CSRF_TOKEN')) {
      csrfTokenCache = null;
      const refreshedToken = await ensureCsrfToken();
      return sendWithXhr(refreshedToken);
    }
    if (err.status === 401 && unauthorizedHandler) {
      unauthorizedHandler(err.payload);
    }
    throw err;
  }
}

export function reanalyzeReceiptDocument(documentId, hint = '') {
  return apiRequest(`/scanner/documents/${documentId}/reanalyze`, {
    method: 'POST',
    body: JSON.stringify({ hint }),
    timeoutMs: 45000,
  });
}

export function deleteScannedDocument(documentId) {
  return apiRequest(`/scanner/documents/${documentId}`, {
    method: 'DELETE',
  });
}

export function confirmScannedExpenses(payload) {
  return apiRequest('/scanner/confirm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getScanHistory() {
  return apiRequest('/scanner/history');
}
