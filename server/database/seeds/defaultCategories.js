export const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Salary', color: '#0d9488', icon: 'briefcase' },
  { name: 'Business', color: '#0284c7', icon: 'building-2' },
  { name: 'Freelancing', color: '#10b981', icon: 'laptop' },
  { name: 'Allowance', color: '#14b8a6', icon: 'wallet' },
  { name: 'Other income', color: '#6366f1', icon: 'plus-circle' },
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food', color: '#f97316', icon: 'utensils' },
  { name: 'Transportation', color: '#3b82f6', icon: 'car' },
  { name: 'Shopping', color: '#ec4899', icon: 'shopping-bag' },
  { name: 'Education', color: '#8b5cf6', icon: 'graduation-cap' },
  { name: 'Bills', color: '#eab308', icon: 'receipt' },
  { name: 'Healthcare', color: '#ef4444', icon: 'heart-pulse' },
  { name: 'Entertainment', color: '#06b6d4', icon: 'film' },
  { name: 'Rent', color: '#64748b', icon: 'home' },
  { name: 'Other expenses', color: '#94a3b8', icon: 'circle-ellipsis' },
];

export function seedDefaultCategoriesForUser(db, userId) {
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO categories (user_id, name, normalized_name, type, color, icon, is_default)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  const insertMany = db.transaction(() => {
    for (const item of DEFAULT_INCOME_CATEGORIES) {
      insertStmt.run(
        userId,
        item.name,
        item.name.trim().toLowerCase(),
        'income',
        item.color,
        item.icon
      );
    }

    for (const item of DEFAULT_EXPENSE_CATEGORIES) {
      insertStmt.run(
        userId,
        item.name,
        item.name.trim().toLowerCase(),
        'expense',
        item.color,
        item.icon
      );
    }
  });

  insertMany();
}
