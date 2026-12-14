import { generateSmartSuggestions } from '../services/suggestionService.js';

export function getSuggestions(req, res) {
  const data = generateSmartSuggestions(req.user.id);
  res.json({
    success: true,
    data,
  });
}
