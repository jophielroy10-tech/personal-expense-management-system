const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'cookie',
  'origin',
  'x-csrf-token',
  'x-filename',
  'x-requested-with',
  'x-scan-hint',
];

const FORWARDED_RESPONSE_HEADERS = [
  'cache-control',
  'content-disposition',
  'content-type',
  'etag',
  'expires',
  'last-modified',
  'pragma',
  'retry-after',
  'vary',
  'x-content-type-options',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
];

function jsonErrorResponse(status, code, message) {
  return new Response(
    JSON.stringify({
      success: false,
      error: {
        code,
        message,
      },
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}

function isBlockedPrivateOrMetadataHost(hostname) {
  const lower = String(hostname || '').toLowerCase();
  if (!lower) return true;
  if (lower === '0.0.0.0' || lower === 'metadata.google.internal') return true;
  if (/^169\.254\.\d+\.\d+$/.test(lower)) return true;
  return false;
}

export function validateBackendUrl(rawUrl, env = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'BACKEND_URL is not configured.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'BACKEND_URL is not a valid URL.' };
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { valid: false, reason: 'BACKEND_URL must be a clean origin without credentials or query.' };
  }

  if (parsed.pathname && parsed.pathname !== '/') {
    return { valid: false, reason: 'BACKEND_URL must not contain a sub-path.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedPrivateOrMetadataHost(host)) {
    return { valid: false, reason: 'BACKEND_URL host is not permitted.' };
  }

  const isLocalDevHost = host === '127.0.0.1' || host === 'localhost';
  const allowLocalHttp =
    env?.ALLOW_LOCAL_HTTP_BACKEND === 'true' || env?.NODE_ENV === 'development';

  if (parsed.protocol === 'https:') {
    if (isLocalDevHost && !allowLocalHttp) {
      return { valid: false, reason: 'Loopback BACKEND_URL is disabled in production.' };
    }
    return { valid: true, origin: parsed.origin };
  }

  if (parsed.protocol === 'http:' && isLocalDevHost && allowLocalHttp) {
    return { valid: true, origin: parsed.origin };
  }

  return { valid: false, reason: 'BACKEND_URL must use HTTPS in production.' };
}

function sanitizeSetCookieForProxy(cookieHeader) {
  return String(cookieHeader || '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !/^domain=/i.test(part))
    .join('; ');
}

function buildUpstreamHeaders(request) {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const val = request.headers.get(name);
    if (val !== null && val !== '') {
      headers.set(name, val);
    }
  }
  return headers;
}

function buildClientResponseHeaders(upstreamHeaders) {
  const headers = new Headers();

  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const val = upstreamHeaders.get(name);
    if (val !== null) {
      headers.set(name, val);
    }
  }

  const setCookies =
    typeof upstreamHeaders.getSetCookie === 'function'
      ? upstreamHeaders.getSetCookie()
      : upstreamHeaders.has('set-cookie')
        ? [upstreamHeaders.get('set-cookie')]
        : [];

  for (const rawCookie of setCookies) {
    const sanitized = sanitizeSetCookieForProxy(rawCookie);
    if (sanitized) {
      headers.append('Set-Cookie', sanitized);
    }
  }

  return headers;
}

export async function onRequest(context) {
  const { request, env = {} } = context;
  const incomingUrl = new URL(request.url);

  // Never intercept non-API routes (SPA navigation or static assets)
  if (incomingUrl.pathname !== '/api' && !incomingUrl.pathname.startsWith('/api/')) {
    return typeof context.next === 'function'
      ? context.next()
      : jsonErrorResponse(404, 'NOT_FOUND', 'Route not found.');
  }

  const method = request.method.toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return jsonErrorResponse(405, 'METHOD_NOT_ALLOWED', `Method ${method} is not allowed.`);
  }

  const backendCheck = validateBackendUrl(env.BACKEND_URL, env);
  if (!backendCheck.valid) {
    return jsonErrorResponse(
      502,
      'PROXY_MISCONFIGURED',
      'Backend service configuration is missing or invalid.'
    );
  }

  const upstreamUrl = `${backendCheck.origin}${incomingUrl.pathname}${incomingUrl.search}`;
  const timeoutMsRaw = Number(env.PROXY_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeoutMsRaw) && timeoutMsRaw >= 50 ? Math.min(timeoutMsRaw, 120000) : 55000;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const hasBody = method !== 'GET' && method !== 'HEAD';
    const fetchInit = {
      method,
      headers: buildUpstreamHeaders(request),
      redirect: 'manual',
      signal: controller.signal,
    };

    if (hasBody && request.body !== null && request.body !== undefined) {
      fetchInit.body = request.body;
      fetchInit.duplex = 'half';
    }

    const upstreamResponse = await fetch(upstreamUrl, fetchInit);
    const responseHeaders = buildClientResponseHeaders(upstreamResponse.headers);

    return new Response(method === 'HEAD' ? null : upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      return jsonErrorResponse(
        504,
        'GATEWAY_TIMEOUT',
        'Upstream backend request timed out. Please retry.'
      );
    }
    return jsonErrorResponse(
      502,
      'BAD_GATEWAY',
      'Unable to reach backend service right now. Please try again shortly.'
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
