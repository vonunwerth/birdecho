import { t } from '../i18n';
/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return t('time.justNow');
  if (min < 60) return t('fresh.minAgo', { count: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('fresh.hoursAgo', { count: h });
  return t('fresh.daysAgo', { count: Math.floor(h / 24) });
}

/**
 * How fresh the Wildlife Network copy of an out-of-reach station is: when its newest detection was made and when
 * the app last asked. Empty when nothing is known yet.
 */
export function freshnessNote(newest: string | undefined, checkedAt: number, now = Date.now()): string {
  const parts: string[] = [];
  const at = newest ? Date.parse(newest) : NaN;
  if (Number.isFinite(at)) parts.push(t('fresh.newest', { ago: ago(now - at) }));
  if (checkedAt > 0) parts.push(t('fresh.checked', { ago: ago(now - checkedAt) }));
  if (!parts.length) return '';
  const s = parts.join(', ');
  return `${s[0]!.toUpperCase()}${s.slice(1)}.`;
}
