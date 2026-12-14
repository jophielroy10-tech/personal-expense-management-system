import { getDatabase } from '../config/database.js';

export function getSystemSettings() {
  const db = getDatabase();
  const row = db
    .prepare(
      `
      SELECT
        allow_registration AS allowRegistration,
        maintenance_mode AS maintenanceMode,
        maintenance_message AS maintenanceMessage,
        session_max_age_hours AS sessionMaxAgeHours,
        updated_by AS updatedBy,
        updated_at AS updatedAt
      FROM system_settings
      WHERE id = 1
      `
    )
    .get();

  return {
    allowRegistration: row ? row.allowRegistration === 1 : true,
    maintenanceMode: row ? row.maintenanceMode === 1 : false,
    maintenanceMessage:
      row?.maintenanceMessage ||
      'System maintenance is in progress. Only Superadmin can access the system right now.',
    sessionMaxAgeHours: row?.sessionMaxAgeHours || 168,
    updatedBy: row?.updatedBy ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

export function updateSystemSettings({
  allowRegistration,
  maintenanceMode,
  maintenanceMessage,
  sessionMaxAgeHours,
  updatedBy,
}) {
  const db = getDatabase();
  const current = getSystemSettings();

  const nextAllowReg =
    typeof allowRegistration === 'boolean' ? allowRegistration : current.allowRegistration;
  const nextMaintenance =
    typeof maintenanceMode === 'boolean' ? maintenanceMode : current.maintenanceMode;
  const nextMessage =
    typeof maintenanceMessage === 'string' && maintenanceMessage.trim()
      ? maintenanceMessage.trim().slice(0, 240)
      : current.maintenanceMessage;
  const nextSessionHours =
    Number.isSafeInteger(sessionMaxAgeHours) && sessionMaxAgeHours >= 1 && sessionMaxAgeHours <= 720
      ? sessionMaxAgeHours
      : current.sessionMaxAgeHours;

  db.prepare(
    `
    INSERT INTO system_settings (
      id, allow_registration, maintenance_mode, maintenance_message, session_max_age_hours, updated_by, updated_at
    )
    VALUES (1, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(id) DO UPDATE SET
      allow_registration = excluded.allow_registration,
      maintenance_mode = excluded.maintenance_mode,
      maintenance_message = excluded.maintenance_message,
      session_max_age_hours = excluded.session_max_age_hours,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
    `
  ).run(
    nextAllowReg ? 1 : 0,
    nextMaintenance ? 1 : 0,
    nextMessage,
    nextSessionHours,
    updatedBy ?? null
  );

  return getSystemSettings();
}
