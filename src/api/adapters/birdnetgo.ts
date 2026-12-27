/**
 * BirdNET-Go direct HTTP adapter.
 *
 * Talks to a locally-hosted BirdNET-Go instance via its public /api/v2 REST API.
 * Most read endpoints require no authentication, so no token is needed.
 *
 * API reference: https://github.com/tphakala/birdnet-go/blob/main/internal/api/v2/README.md
 */

import { ApiError } from '../../lib/apiClient';
import { fetchWithTimeout } from '../../lib/reachability';
import type { StationAdapter } from '../adapter';
import { addDays, localDay, startOfDay, totalsOf } from '../../lib/day';
import type { DayPage, Detection, RecordsPage, Species, Stats } from '../../types/birdweather';
import { t } from '../../i18n';

// ── BirdNET-Go DTO types ────────────────────────────────────────────────────

interface BngDetection {
  id: number;
  timestamp: string;
  commonName: string;
  scientificName: string;
  speciesCode?: string;
  confidence: number;
  clipName?: string;
}

interface BngPaginated {
  data: BngDetection[];
  total: number;
  limit: number;
  offset: number;
}

interface BngSpeciesSummary {
  scientific_name: string;
  common_name: string;
  species_code?: string;
  count: number;
  thumbnail_url?: string;
}

// /api/v2/analytics/time/daily requires a start_date (and optional end_date) and
// returns { start_date, end_date, data: [{date, count}], total }. There is NO
// `days` parameter — sending one yields a 400.
interface BngDailyResponse {
  start_date: string;
  end_date: string;
  data: { date: string; count: number }[];
  total: number;
}

// ── Low-level fetch ─────────────────────────────────────────────────────────

async function bngFetch<T>(base: string, path: string): Promise<T> {
  const url = `${base}/api/v2${path}`;
  let response: Response;
  try {
    // Short timeout: a station out of reach (for example a private address over mobile data) never answers.
    response = await fetchWithTimeout(url);
  } catch {
    throw new Error(t('api.goUnreachable'));
  }
  if (!response.ok) {
    throw new ApiError(response.status, `BirdNET-Go error ${response.status}`);
  }
  const ct = response.headers.get('content-type') ?? '';
  if (!ct.includes('application/json')) {
    throw new Error(t('api.goUnexpected'));
  }
  return response.json() as Promise<T>;
}

// ── Mapping helpers ─────────────────────────────────────────────────────────

function speciesId(d: BngDetection): string {
  return d.speciesCode ?? d.scientificName;
}

function mapDetection(d: BngDetection, base: string): Detection {
  return {
    id: String(d.id),
    speciesId: speciesId(d),
    commonName: d.commonName,
    scientificName: d.scientificName,
    timestamp: d.timestamp,
    confidence: d.confidence,
    // Serve the clip by detection id. /media/audio/{clipName} 404s because the
    // API reports only the clip's base name while clips are stored in
    // year/month subfolders.
    soundscapeUrl: d.clipName ? `${base}/api/v2/audio/${d.id}` : undefined,
    imageUrl: `${base}/api/v2/media/image/${encodeURIComponent(d.scientificName)}`,
  };
}

function mapSpecies(s: BngSpeciesSummary, base: string): Species {
  return {
    id: s.species_code ?? s.scientific_name,
    commonName: s.common_name,
    scientificName: s.scientific_name,
    // Always use the media/image proxy (same endpoint detection rows use and
    // which loads reliably). The summary's thumbnail_url is often an unloadable
    // value, and `?? ` wouldn't catch an empty/relative string, so don't use it.
    imageUrl: `${base}/api/v2/media/image/${encodeURIComponent(s.scientific_name)}`,
    count: s.count,
  };
}

/** Local calendar date as YYYY-MM-DD (BirdNET-Go analytics are keyed by date). */
/**
 * Detections at or after `since`, counted from their timestamps (which carry the station's UTC offset).
 * BirdNET-Go's daily totals use the station's own calendar date, which can differ from the phone's: a station
 * on UTC still reports "yesterday" at 2 AM in India. Pages newest first and stops at the first older detection.
 */
export async function countDetectionsSince(base: string, since: Date, maxPages = 20): Promise<number> {
  const cutoff = since.getTime();
  let count = 0;
  for (let page = 0, offset = 0; page < maxPages; page++) {
    const data = await bngFetch<BngPaginated>(base, `/detections?limit=100&offset=${offset}&order=desc`);
    const rows = data.data ?? [];
    for (const d of rows) {
      const t = Date.parse(d.timestamp);
      if (!Number.isFinite(t)) throw new Error('detection without a parsable timestamp');
      if (t < cutoff) return count;
      count++;
    }
    offset += rows.length;
    if (rows.length === 0 || offset >= data.total) return count;
  }
  return count;
}

/** Minutes the station's clock is ahead of the phone's, from a timestamp's UTC offset; 0 when it carries none. */
function clockDifference(timestamp: string): number {
  const m = /(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(timestamp);
  if (!m) return 0;
  const station = m[1] ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return station + new Date(timestamp).getTimezoneOffset();
}

const DAY_PAGE_SIZE = 250;

/**
 * All detections of one day on the phone's calendar, like today's count. BirdNET-Go filters by its own calendar, so
 * on a station set to another timezone the dates it is asked for are shifted and may be two.
 */
async function fetchWholeDay(base: string, day: string, maxPages = 40): Promise<DayPage> {
  const start = startOfDay(day).getTime();
  const end = startOfDay(addDays(day, 1)).getTime();
  const newest = (await bngFetch<BngPaginated>(base, `/detections?limit=1&offset=0&order=desc`)).data?.[0];
  if (!newest) return { records: [], totals: { records: 0, species: 0 } };
  const shift = clockDifference(newest.timestamp) * 60_000;
  const range = `start_date=${localDay(new Date(start + shift))}&end_date=${localDay(new Date(end - 1 + shift))}`;

  const records: Detection[] = [];
  let complete = false;
  for (let page = 0, offset = 0; page < maxPages && !complete; page++) {
    const data = await bngFetch<BngPaginated>(
      base,
      `/detections?${range}&sortBy=date_desc&limit=${DAY_PAGE_SIZE}&offset=${offset}`,
    );
    const rows = data.data ?? [];
    for (const d of rows) {
      const at = Date.parse(d.timestamp);
      if (at >= start && at < end) records.push(mapDetection(d, base));
    }
    offset += rows.length;
    // A server that ignores the dates starts at the newest detection: stop once past the day.
    complete = rows.length === 0 || offset >= data.total || Date.parse(rows[rows.length - 1]!.timestamp) < start;
  }
  return { records, totals: complete ? totalsOf(records) : undefined };
}

function localMidnight(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ── Adapter factory ─────────────────────────────────────────────────────────

export function createBirdNetGoAdapter(hostUrl: string): StationAdapter {
  const base = hostUrl.replace(/\/$/, '');

  async function resolveScientificName(id: string): Promise<string> {
    // Species codes are single tokens ("amerob"); scientific names have a space.
    if (id.includes(' ')) return id;
    try {
      const summary = await bngFetch<BngSpeciesSummary[]>(base, `/analytics/species/summary`);
      return summary.find((s) => s.species_code === id)?.scientific_name ?? id;
    } catch {
      return id;
    }
  }

  return {
    cacheKey: `bng:${base}`,

    async fetchRecentRecords(cursor?: string): Promise<RecordsPage> {
      const offset = cursor ? parseInt(cursor, 10) : 0;
      const limit = 50;
      const data = await bngFetch<BngPaginated>(
        base,
        `/detections?limit=${limit}&offset=${offset}&order=desc`,
      );
      const records = (data.data ?? []).map((d) => mapDetection(d, base));
      const nextOffset = offset + records.length;
      return {
        records,
        cursor: nextOffset < data.total ? String(nextOffset) : undefined,
      };
    },

    fetchDay: (day: string) => fetchWholeDay(base, day),

    async fetchRecord(id: string): Promise<Detection> {
      const data = await bngFetch<BngDetection>(base, `/detections/${id}`);
      return mapDetection(data, base);
    },

    async fetchRecordsForSpecies(speciesId: string, limit = 10): Promise<Detection[]> {
      // The species filter matches the scientific name exactly, while our ids
      // are eBird species codes where the station provides them.
      const scientificName = await resolveScientificName(speciesId);
      const params = new URLSearchParams({
        queryType: 'species',
        species: scientificName,
        limit: String(limit),
      });
      const data = await bngFetch<BngPaginated>(base, `/detections?${params}`);
      // Older servers ignore filters they don't know and return every species.
      return (data.data ?? [])
        .filter((d) => d.scientificName === scientificName)
        .map((d) => mapDetection(d, base));
    },

    async fetchTopSpecies(limit: number): Promise<Species[]> {
      const data = await bngFetch<BngSpeciesSummary[]>(
        base,
        `/analytics/species/summary?limit=${limit}`,
      );
      return data.map((s) => mapSpecies(s, base));
    },

    async fetchSpecies(id: string): Promise<Species> {
      const data = await bngFetch<BngSpeciesSummary[]>(base, `/analytics/species/summary`);
      const match = data.find((s) => s.species_code === id || s.scientific_name === id);
      if (!match) throw new Error(`Species not found: ${id}`);
      return mapSpecies(match, base);
    },

    async fetchStats(): Promise<Stats> {
      const today = ymd(new Date());
      const [summaryResult, dailyResult, localResult] = await Promise.allSettled([
        bngFetch<BngSpeciesSummary[]>(base, `/analytics/species/summary`),
        bngFetch<BngDailyResponse>(
          base,
          `/analytics/time/daily?start_date=${today}&end_date=${today}`,
        ),
        countDetectionsSince(base, localMidnight()),
      ]);
      // Surface error only if both calls failed — partial data is better than an error screen.
      if (summaryResult.status === 'rejected' && dailyResult.status === 'rejected') {
        throw summaryResult.reason;
      }
      const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : [];
      // Today on the phone's calendar; the station's daily `total` is only a fallback (it uses the station's date).
      const recordsToday =
        localResult.status === 'fulfilled' ? localResult.value : dailyResult.status === 'fulfilled' ? dailyResult.value.total : 0;
      return {
        totalRecords: summary.reduce((n, s) => n + s.count, 0),
        uniqueSpecies: summary.length,
        recordsToday,
      };
    },

    async fetchDailyCounts(days: number): Promise<{ date: string; count: number }[]> {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - (days - 1));
      let res: BngDailyResponse;
      try {
        res = await bngFetch<BngDailyResponse>(
          base,
          `/analytics/time/daily?start_date=${ymd(start)}&end_date=${ymd(end)}`,
        );
      } catch {
        return [];
      }
      // Zero-fill missing days so the chart shows a continuous series.
      const counts: Record<string, number> = {};
      for (const d of res.data ?? []) counts[d.date] = d.count;
      return Array.from({ length: days }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const key = ymd(d);
        return { date: key, count: counts[key] ?? 0 };
      });
    },
  };
}

/**
 * Verify a BirdNET-Go host is reachable by calling GET /api/v2/ping.
 * Resolves with the host's station name (from /api/v2/settings/dashboard) if available,
 * or undefined on success without a name.
 *
 * Uses a raw fetch for the liveness probe — /api/v2/ping returns plain text ("pong"),
 * not JSON, so bngFetch (which enforces Content-Type: application/json) would throw a
 * false "Unexpected response" error even when the station is perfectly reachable.
 */
export async function pingBirdNetGo(hostUrl: string): Promise<string | undefined> {
  const base = hostUrl.replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetchWithTimeout(`${base}/api/v2/ping`);
  } catch {
    throw new Error(
      t('api.goPing'),
    );
  }
  if (!response.ok) {
    throw new Error(
      t('api.goStatus', { status: response.status }),
    );
  }
  // Best-effort: try to get an instance name from dashboard settings (public JSON endpoint)
  try {
    const settings = await bngFetch<{ node_name?: string }>(base, `/settings/dashboard`);
    return settings.node_name ?? undefined;
  } catch {
    return undefined;
  }
}
