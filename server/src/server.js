import app from './app.js';
import { env } from './config/env.js';
import { closeDatabase, initDatabase } from './config/database.js';
import { getBackupsDirectory } from './services/backupService.js';
import { getReceiptsStorageDirectory } from './services/scannerService.js';

try {
  getReceiptsStorageDirectory();
  getBackupsDirectory();
  initDatabase();
} catch (err) {
  console.error(`Startup storage/database initialization failed: ${err.message}`);
  closeDatabase();
  process.exit(1);
}

const server = app.listen(env.PORT, env.HOST, () => {
  const address = server.address();
  const host = typeof address === 'object' && address ? address.address : env.HOST;
  const port = typeof address === 'object' && address ? address.port : env.PORT;
  console.log(`Express API listening on http://${host}:${port} (${env.NODE_ENV})`);
});

let isShuttingDown = false;

function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down API server cleanly...`);
  const forceTimer = setTimeout(() => {
    closeDatabase();
    process.exit(1);
  }, 8000);
  forceTimer.unref();

  server.close((err) => {
    clearTimeout(forceTimer);
    closeDatabase();
    process.exit(err ? 1 : 0);
  });
  server.closeIdleConnections?.();
}

server.on('error', (err) => {
  console.error(`HTTP server bind/runtime error on ${env.HOST}:${env.PORT}:`, err.message);
  closeDatabase();
  process.exit(1);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
