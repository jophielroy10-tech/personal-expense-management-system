import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import {
  closeDatabase,
  createOnlineBackup,
  getDatabase,
  initDatabase,
  restoreFromValidatedBackup,
} from '../src/config/database.js';

const serverCwd = 'd:/expenser/server';
const repoRoot = 'd:/expenser';
const testSecret = crypto.randomBytes(32).toString('hex');
const testSaPw = 'TestOnly#SuperAdmin!2026';

test('Part B persistence fail-safe: production refuses missing, ephemeral, relative, in-memory, or unwritable storage', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-persist-failsafe-'));
  const collisionFile = path.join(tmpDir, 'blocked-mount');
  fs.writeFileSync(collisionFile, 'not-a-directory');

  try {
    const validBaseEnv = {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '3194',
      CLIENT_ORIGIN: 'https://finance.example.pages.dev',
      SESSION_SECRET: testSecret,
      SUPERADMIN_PASSWORD: testSaPw,
      REQUIRE_PERSISTENT_STORAGE: 'true',
      DB_PATH: path.join(tmpDir, 'var-data', 'personal_finance.db'),
      RECEIPTS_DIR: path.join(tmpDir, 'var-data', 'receipts'),
      BACKUPS_DIR: path.join(tmpDir, 'var-data', 'backups'),
    };

    const envFailures = [
      { name: 'missing DB_PATH', extra: { DB_PATH: '' }, pattern: /DB_PATH/ },
      { name: 'missing RECEIPTS_DIR', extra: { RECEIPTS_DIR: '' }, pattern: /RECEIPTS_DIR/ },
      { name: 'missing BACKUPS_DIR', extra: { BACKUPS_DIR: '' }, pattern: /BACKUPS_DIR/ },
      { name: 'relative DB_PATH', extra: { DB_PATH: './database/personal_finance.db' }, pattern: /DB_PATH/ },
      { name: 'relative RECEIPTS_DIR', extra: { RECEIPTS_DIR: './storage/receipts' }, pattern: /RECEIPTS_DIR/ },
      {
        name: 'ephemeral workspace path',
        extra: { BACKUPS_DIR: path.join(serverCwd, 'storage', 'backups') },
        pattern: /BACKUPS_DIR/,
      },
      { name: 'in-memory DB_PATH in prod', extra: { DB_PATH: ':memory:' }, pattern: /DB_PATH|:memory:/ },
      {
        name: 'colliding RECEIPTS_DIR and BACKUPS_DIR',
        extra: {
          RECEIPTS_DIR: path.join(tmpDir, 'shared-dir'),
          BACKUPS_DIR: path.join(tmpDir, 'shared-dir'),
        },
        pattern: /distinct directories/i,
      },
      {
        name: 'RENDER=true without explicit persistent DB_PATH',
        extra: { REQUIRE_PERSISTENT_STORAGE: '', RENDER: 'true', DB_PATH: '' },
        pattern: /DB_PATH/,
      },
    ];

    for (const tc of envFailures) {
      const res = spawnSync(process.execPath, ['--input-type=module', '-e', "import './src/config/env.js';"], {
        cwd: serverCwd,
        env: { ...validBaseEnv, ...tc.extra },
        encoding: 'utf8',
        timeout: 15000,
      });
      assert.ifError(res.error);
      assert.notEqual(res.status, 0, `Expected non-zero exit for ${tc.name}`);
      const output = `${res.stderr || ''}\n${res.stdout || ''}`;
      assert.match(output, tc.pattern, `Unexpected output for ${tc.name}: ${output}`);
      assert.ok(!output.includes(testSecret), 'Must not leak SESSION_SECRET');
      assert.ok(!output.includes(testSaPw), 'Must not leak SUPERADMIN_PASSWORD');
    }

    // Unwritable persistent storage paths (RECEIPTS_DIR & DB_PATH) fail startup BEFORE listening
    for (const badMount of [
      {
        label: 'blocked RECEIPTS_DIR',
        extra: { RECEIPTS_DIR: collisionFile },
        pattern: /RECEIPT_STORAGE_UNAVAILABLE|Startup storage\/database initialization failed|not writable/i,
      },
      {
        label: 'blocked DB_PATH',
        extra: { DB_PATH: path.join(collisionFile, 'personal_finance.db') },
        pattern: /Startup storage\/database initialization failed|EEXIST|ENOTDIR|mkdir/i,
      },
    ]) {
      const startupFail = spawnSync(process.execPath, ['src/server.js'], {
        cwd: serverCwd,
        env: {
          ...validBaseEnv,
          ...badMount.extra,
        },
        encoding: 'utf8',
        timeout: 15000,
      });
      assert.ifError(startupFail.error);
      assert.notEqual(startupFail.status, 0, `${badMount.label} must fail startup`);
      assert.match(
        `${startupFail.stderr || ''}\n${startupFail.stdout || ''}`,
        badMount.pattern,
        `${badMount.label} produced unexpected output`
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Part B SQLite persistence: creates simulated /var/data directories, enforces WAL/FK/busy_timeout, runs idempotent migrations, and checkpoints WAL cleanly', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfm-var-data-'));
  const varDataRoot = path.join(tmpDir, 'var-data');
  const dbPath = path.join(varDataRoot, 'personal_finance.db');
  const receiptsDir = path.join(varDataRoot, 'receipts');
  const backupsDir = path.join(varDataRoot, 'backups');

  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: serverCwd,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '3197',
      CLIENT_ORIGIN: 'https://finance.example.pages.dev',
      SESSION_SECRET: testSecret,
      SUPERADMIN_PASSWORD: testSaPw,
      REQUIRE_PERSISTENT_STORAGE: 'true',
      DB_PATH: dbPath,
      RECEIPTS_DIR: receiptsDir,
      BACKUPS_DIR: backupsDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));

  t.after(async () => {
    if (child.exitCode === null) {
      const waited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([waited, new Promise((r) => setTimeout(r, 2000))]);
    }
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  let health = null;
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Simulated Render server exited early (${child.exitCode}): ${stderr || stdout}`);
    }
    try {
      const res = await fetch('http://127.0.0.1:3197/api/health');
      if (res.status === 200) {
        health = await res.json();
        break;
      }
    } catch {
      // Waiting for listener
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  assert.ok(health && health.success && health.database === 'connected', 'Health check should succeed');
  assert.ok(fs.existsSync(dbPath), 'SQLite DB should be created under persistent dir');
  assert.ok(fs.existsSync(receiptsDir), 'RECEIPTS_DIR should be created automatically on startup');
  assert.ok(fs.existsSync(backupsDir), 'BACKUPS_DIR should be created automatically on startup');
  assert.ok(!stdout.includes(testSecret) && !stderr.includes(testSecret));
  assert.ok(!stdout.includes(testSaPw) && !stderr.includes(testSaPw));

  // Stop child process before direct SQLite pragma + idempotency + WAL checkpoint verification
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);

  // Verify SQLite WAL mode, FK enforcement, busy_timeout, idempotent migrations, and online WAL backup/restore
  const db1 = initDatabase(dbPath, { superadminPassword: testSaPw });
  assert.equal(db1.pragma('journal_mode', { simple: true }), 'wal');
  assert.equal(db1.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(db1.pragma('busy_timeout', { simple: true }), 5000);
  const migCountBefore = db1.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c;
  assert.ok(migCountBefore >= 15);

  closeDatabase();
  const db2 = initDatabase(dbPath, { superadminPassword: testSaPw });
  const migCountAfter = db2.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c;
  assert.equal(migCountAfter, migCountBefore, 'Migrations must be strictly idempotent on restarts');

  // Write uncommitted WAL frame via normal transaction, create online backup (includes WAL), then close & verify WAL truncation
  const superadmin = db2.prepare("SELECT id FROM users WHERE lower(role) = 'superadmin'").get();
  const foodCat = db2
    .prepare("SELECT id FROM categories WHERE user_id = ? AND type = 'expense' LIMIT 1")
    .get(superadmin.id);
  db2
    .prepare(
      `INSERT INTO transactions (user_id, category_id, type, amount_paise, description, payment_method, transaction_date)
       VALUES (?, ?, 'expense', 45000, 'WAL Persistence Verification', 'UPI', '2026-12-14')`
    )
    .run(superadmin.id, foodCat.id);

  const backupPath = path.join(backupsDir, 'verify-wal-backup.db');
  const recoveryPath = path.join(backupsDir, 'verify-wal-recovery.db');
  await createOnlineBackup(backupPath);

  // Verify online backup independently captures WAL transaction even before main DB closes
  const checkBk = new Database(backupPath, { readonly: true, fileMustExist: true });
  assert.equal(checkBk.pragma('integrity_check', { simple: true }), 'ok');
  const bkTx = checkBk
    .prepare("SELECT description, amount_paise FROM transactions WHERE description = 'WAL Persistence Verification'")
    .get();
  checkBk.close();
  assert.equal(bkTx?.amount_paise, 45000);

  // Test isolated restore flow cleanly
  await restoreFromValidatedBackup(backupPath, recoveryPath);
  const restoredTx = getDatabase()
    .prepare("SELECT amount_paise FROM transactions WHERE description = 'WAL Persistence Verification'")
    .get();
  assert.equal(restoredTx?.amount_paise, 45000);

  // Graceful close must flush & truncate WAL cleanly
  closeDatabase();
  const walAfterClose = `${dbPath}-wal`;
  if (fs.existsSync(walAfterClose)) {
    assert.equal(fs.statSync(walAfterClose).size, 0, 'closeDatabase should truncate WAL cleanly');
  }
});

test('Part B single-instance Render Blueprint: render.yaml enforces numInstances=1, autoscaling disabled, and /var/data mount', () => {
  const renderYamlPath = path.join(repoRoot, 'render.yaml');
  assert.ok(fs.existsSync(renderYamlPath), 'render.yaml Blueprint file must exist at repo root');
  const yaml = fs.readFileSync(renderYamlPath, 'utf8');

  assert.match(yaml, /type:\s*web/);
  assert.match(yaml, /runtime:\s*node/);
  assert.match(yaml, /rootDir:\s*server/);
  assert.match(yaml, /plan:\s*starter/);
  assert.match(yaml, /numInstances:\s*1/);
  assert.doesNotMatch(yaml, /^\s*scaling:/m, 'Autoscaling block must not be enabled for SQLite Persistent Disk');
  assert.match(yaml, /mountPath:\s*\/var\/data/);
  assert.match(yaml, /DB_PATH[\s\S]*\/var\/data\/personal_finance\.db/);
  assert.match(yaml, /RECEIPTS_DIR[\s\S]*\/var\/data\/receipts/);
  assert.match(yaml, /BACKUPS_DIR[\s\S]*\/var\/data\/backups/);
  assert.match(yaml, /REQUIRE_PERSISTENT_STORAGE[\s\S]*"true"/);
  assert.match(yaml, /healthCheckPath:\s*\/api\/health/);

  for (const secretKey of ['SESSION_SECRET', 'SUPERADMIN_PASSWORD', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) {
    const pattern = new RegExp(`key:\\s*${secretKey}\\s*\\r?\\n\\s*sync:\\s*false`);
    assert.match(yaml, pattern, `${secretKey} must use sync: false with no hardcoded value in render.yaml`);
  }
});
