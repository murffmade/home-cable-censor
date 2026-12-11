import { safeUrl } from './media-details.js';
export function editMovie(item, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected movie details.');
  const next = { ...item }, locked = new Set(item.lockedFields || []);
  const limits = { title: 300, description: 10000, posterUrl: 2000, contentRating: 100 };
  for (const [field, max] of Object.entries(limits)) if (field in input) {
    if (typeof input[field] !== 'string' || input[field].length > max) throw Error(`Invalid ${field}.`);
    const value = input[field].trim();
    if (field === 'title' && !value) throw Error('Give this movie a title.');
    if (field === 'posterUrl' && value && !safeUrl(value)) throw Error('Use a local media path or HTTP(S) poster URL.');
    next[field] = value; locked.add(field);
  }
  if ('year' in input) { if (input.year !== null && (!Number.isInteger(input.year) || input.year < 1800 || input.year > 2100)) throw Error('Enter a year between 1800 and 2100.'); next.year = input.year; locked.add('year'); }
  for (const field of ['genres', 'directors', 'cast']) if (field in input) {
    if (!Array.isArray(input[field]) || input[field].length > 50 || input[field].some(v => typeof v !== 'string' || v.length > 200)) throw Error(`Invalid ${field}.`);
    next[field] = input[field].map(v => v.trim()).filter(Boolean); locked.add(field);
  }
  if ('title' in input) next.titleSource = 'manual';
  next.lockedFields = [...locked]; next.metadataEditVersion = (item.metadataEditVersion || 0) + 1;
  return next;
}
