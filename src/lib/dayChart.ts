/** One day's detections per species and hour, for the chart below the Feed's list. */
import type { Detection } from '../types/birdweather';
import type { Clock } from './day';

export interface SpeciesHours {
  key: string;
  name: string;
  total: number;
  /** Detections in each hour of the day, 0 to 23. */
  hours: number[];
}

/** Most detected species first. A detection listed twice (pages shift while new ones arrive) counts once. */
export function speciesByHour(records: Detection[], clock: Clock): SpeciesHours[] {
  const seen = new Set<string>();
  const by = new Map<string, SpeciesHours>();
  for (const r of records) {
    const at = clock(r.timestamp);
    if (!at || seen.has(r.id)) continue;
    seen.add(r.id);
    const key = r.scientificName || r.commonName;
    let s = by.get(key);
    if (!s) by.set(key, (s = { key, name: r.commonName, total: 0, hours: Array<number>(24).fill(0) }));
    s.total++;
    s.hours[at.hour]!++;
  }
  return [...by.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Colour step 0 to `steps` - 1 for a count; the square root keeps single detections apart from the busiest hour. */
export function heatStep(count: number, max: number, steps: number): number {
  return Math.min(steps - 1, Math.max(0, Math.ceil(Math.sqrt(count / max) * steps) - 1));
}

/**
 * How many of these detections (newest first) are from `today`, or undefined while older pages may hold more of them.
 */
export function countToday(records: Detection[], today: string, clock: Clock, hasMore: boolean): number | undefined {
  const older = records.findIndex((r) => (clock(r.timestamp)?.day ?? today) < today);
  if (older >= 0) return older;
  return hasMore ? undefined : records.length;
}
