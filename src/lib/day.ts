/** Calendar days as YYYY-MM-DD, for looking at one past day in the Feed. */
import type { DayTotals, Detection } from '../types/birdweather';

const pad = (n: number) => String(n).padStart(2, '0');

/** A moment's calendar date on the phone's clock. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today's date in the station's timezone, or on the phone's clock when that is missing or unknown. */
export function todayIn(timezone?: string, now = new Date()): string {
  if (timezone) {
    try {
      // en-US prints MM/DD/YYYY whatever the phone's language is.
      const [m, d, y] = new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: timezone,
      })
        .format(now)
        .split('/');
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Intl throws for an unrecognised timezone.
    }
  }
  return localDay(now);
}

/** The date `n` days after `day` (before it when negative). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** The phone's midnight at the start of `day`. */
export function startOfDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function totalsOf(records: Detection[]): DayTotals {
  return { records: records.length, species: new Set(records.map((r) => r.scientificName || r.commonName)).size };
}

/** The calendar day and hour of a timestamp; null when it cannot be read. */
export type Clock = (timestamp: string) => { day: string; hour: number } | null;

/** A clock in the station's timezone, or the phone's when that is missing or unknown. */
export function clockIn(timezone?: string): Clock {
  let format: Intl.DateTimeFormat | undefined;
  if (timezone) {
    try {
      format = new Intl.DateTimeFormat('en-US', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', timeZone: timezone,
      });
    } catch {
      // Intl throws for an unrecognised timezone.
    }
  }
  return (timestamp) => {
    const at = new Date(timestamp);
    if (Number.isNaN(at.getTime())) return null;
    // "12/27/2026, 09"; some engines print midnight as 24.
    const m = format && /(\d+)\/(\d+)\/(\d+)\D+(\d+)/.exec(format.format(at));
    return m ? { day: `${m[3]}-${m[1]}-${m[2]}`, hour: Number(m[4]) % 24 } : { day: localDay(at), hour: at.getHours() };
  };
}
