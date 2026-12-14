import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import session from 'express-session';
import { env } from './config/env.js';
import { checkDatabaseHealth, SQLiteSessionStore } from './config/database.js';
import { AppError, errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import transactionRoutes, { categoryRouter } from './routes/transactionRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import budgetRoutes from './routes/budgetRoutes.js';
import goalRoutes from './routes/goalRoutes.js';
import suggestionRoutes from './routes/suggestionRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import backupRoutes from './routes/backupRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import scannerRoutes from './routes/scannerRoutes.js';

const app = express();
app.set('trust proxy', env.TRUST_PROXY);

const allowedOrigins = new Set(
  [
    env.CLIENT_ORIGIN,
    ...(env.NODE_ENV !== 'production'
      ? [
          'http://127.0.0.1:5173',
          'http://localhost:5173',
          'http://127.0.0.1:3000',
          'http://localhost:3000',
          `http://127.0.0.1:${env.PORT}`,
          `http://localhost:${env.PORT}`,
        ]
      : []),
    ...env.ALLOWED_ORIGINS,
  ].filter(Boolean)
);

const CLOUDFLARE_QUICK_TUNNEL_ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;

function isOriginAllowed(origin) {
  if (!origin) {
    return true;
  }
  const normalized = origin.trim();
  if (allowedOrigins.has(normalized)) {
    return true;
  }
  if (env.ALLOW_CLOUDFLARE_QUICK_TUNNEL && CLOUDFLARE_QUICK_TUNNEL_ORIGIN_RE.test(normalized)) {
    return true;
  }
  return false;
}

const cspDirectives = {
  ...helmet.contentSecurityPolicy.getDefaultDirectives(),
  'upgrade-insecure-requests': null,
};

app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: cspDirectives,
    },
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new AppError('Origin not allowed by CORS policy.', 403, 'CORS_ORIGIN_DENIED'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Filename',
      'X-Scan-Hint',
      'X-Requested-With',
    ],
    exposedHeaders: ['Content-Disposition'],
    optionsSuccessStatus: 204,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    name: env.SESSION_COOKIE_NAME,
    secret: env.SESSION_SECRET,
    store: new SQLiteSessionStore(),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: env.COOKIE_SAMESITE,
      secure: env.COOKIE_SECURE,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

app.get('/api/health', (_req, res) => {
  const dbHealthy = checkDatabaseHealth();
  res.json({
    success: true,
    status: 'ok',
    service: 'personal-finance-manager-api',
    host: env.HOST,
    port: env.PORT,
    database: dbHealthy ? 'connected' : 'disconnected',
    capabilities: [
      'multi-user',
      'superadmin',
      'password-reset',
      'activity-audit',
      'advanced-superadmin',
      'rbac-matrix',
      'security-center',
      'system-settings',
      'smart-expense-scanner',
    ],
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/categories', categoryRouter);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/goals', goalRoutes);
app.use('/api/suggestions', suggestionRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/scanner', scannerRoutes);
app.use('/api/admin', adminRoutes);

const clientDistPath = path.resolve(env.SERVER_ROOT, '..', 'client', 'dist');
if (
  (env.NODE_ENV === 'production' || process.argv.includes('--serve-client')) &&
  fs.existsSync(clientDistPath)
) {
  app.use(express.static(clientDistPath));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    }
    return next();
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
