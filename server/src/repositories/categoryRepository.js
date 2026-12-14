import { getDatabase } from '../config/database.js';

export function listCategoriesByUser(userId, type = null) {
  const db = getDatabase();
  if (type) {
    return db
      .prepare(
        `
        SELECT id, user_id AS userId, name, type, color, icon, is_default AS isDefault,
               created_at AS createdAt
        FROM categories
        WHERE user_id = ? AND type = ?
        ORDER BY is_default DESC, name COLLATE NOCASE ASC
        `
      )
      .all(userId, type);
  }

  return db
    .prepare(
      `
      SELECT id, user_id AS userId, name, type, color, icon, is_default AS isDefault,
             created_at AS createdAt
      FROM categories
      WHERE user_id = ?
      ORDER BY type ASC, is_default DESC, name COLLATE NOCASE ASC
      `
    )
    .all(userId);
}

export function findCategoryByIdForUser(categoryId, userId) {
  const db = getDatabase();
  return db
    .prepare(
      `
      SELECT id, user_id AS userId, name, type, color, icon, is_default AS isDefault
      FROM categories
      WHERE id = ? AND user_id = ?
      `
    )
    .get(categoryId, userId);
}

export function findCategoryByNameAndType(userId, type, name) {
  const db = getDatabase();
  const normalized = name.trim().toLowerCase();
  return db
    .prepare(
      `
      SELECT id, user_id AS userId, name, type, color, icon, is_default AS isDefault
      FROM categories
      WHERE user_id = ? AND type = ? AND normalized_name = ?
      `
    )
    .get(userId, type, normalized);
}

export function createCategoryForUser({ userId, name, type, color = '#0d9488', icon = 'tag' }) {
  const db = getDatabase();
  const trimmedName = name.trim();
  const normalizedName = trimmedName.toLowerCase();

  const result = db
    .prepare(
      `
      INSERT INTO categories (user_id, name, normalized_name, type, color, icon, is_default)
      VALUES (?, ?, ?, ?, ?, ?, 0)
      `
    )
    .run(userId, trimmedName, normalizedName, type, color, icon);

  return findCategoryByIdForUser(Number(result.lastInsertRowid), userId);
}
