import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, localDay, todayIn, totalsOf } from '../src/lib/day';
import { formatDay } from '../src/lib/formatDate';
import { createBirdNetGoAdapter } from '../src/api/adapters/birdnetgo';
import { createBirdNetPiAdapter, parseClipName } from '../src/api/adapters/birdnetpi';
import { createBirdWeatherAdapter } from '../src/api/adapters/birdweather';
import { dayFrom, FALLBACK_DAYS } from '../src/api/adapters/remoteFallback';
import type { Detection } from '../src/types/birdweather';
import { fixture, mockFetch } from './helpers';

describe('calendar days', () => {
  it('steps over month, year and leap day borders', () => {
    assert.equal(addDays('2026-01-01', -1), '2025-12-31');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    // Clocks change on this day in Europe: it still is one step.
    assert.equal(addDays('2026-03-29', 1), '2026-03-30');
  });

  it("knows the station's date, and falls back to the phone's", () => {
    const now = new Date('2026-12-26T20:00:00Z');
    assert.equal(todayIn('Australia/Brisbane', now), '2026-12-27');
    assert.equal(todayIn('America/New_York', now), '2026-12-26');
    assert.equal(todayIn('Not/AZone', now), localDay(now));
    assert.equal(todayIn(undefined, now), localDay(now));
  });

  it('prints weekday and date', () => {
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(new Date('2026-12-03T12:00:00Z'));
    assert.equal(formatDay('2026-12-03'), `${weekday}, 03.12.2026`);
  });
});

describe('a past day from BirdWeather', () => {
  it("asks for the station's day and takes its totals", async () => {
    const requested = mockFetch([
      { match: '/graphql', body: JSON.stringify({ data: { dailyDetectionCounts: [{ date: '2026-12-24', total: 450, counts: [{ count: 400 }, { count: 50 }] }] } }) },
      { match: '/detections?', body: fixture('bw-detections.json') },
    ]);
    const page = await createBirdWeatherAdapter('2000').fetchDay('2026-12-24');
    const query = new URL(requested.find((u) => u.includes('/detections?'))!).searchParams;
    assert.equal(query.get('from'), '2026-12-24');
    assert.equal(query.get('to'), '2026-12-25');
    assert.deepEqual(page.totals, { records: 450, species: 2 });
    assert.ok(page.records.length > 0);
  });

  it('still lists the day when the totals fail', async () => {
    mockFetch([
      { match: '/graphql', body: '{}', status: 500 },
      { match: '/detections?', body: fixture('bw-detections.json') },
    ]);
    const page = await createBirdWeatherAdapter('2000').fetchDay('2026-12-24');
    assert.equal(page.totals, undefined);
    assert.ok(page.records.length > 0);
  });
});

describe('a past day from BirdNET-Go', () => {
  const timezone = process.env.TZ;
  beforeEach(() => { process.env.TZ = 'Asia/Kolkata'; });
  afterEach(() => {
    if (timezone === undefined) delete process.env.TZ;
    else process.env.TZ = timezone;
  });
  const row = (id: number, timestamp: string, sci = 'Parus major') => ({ id, timestamp, commonName: sci, scientificName: sci, confidence: 0.9 });
  const go = (rows: ReturnType<typeof row>[], newest = rows[0]!) =>
    mockFetch([
      { match: 'limit=1&', body: JSON.stringify({ data: [newest], total: 1, limit: 1, offset: 0 }) },
      { match: 'offset=0', body: JSON.stringify({ data: rows.slice(0, 3), total: rows.length, limit: 3, offset: 0 }) },
      { match: 'offset=3', body: JSON.stringify({ data: rows.slice(3), total: rows.length, limit: 3, offset: 3 }) },
    ]);

  it('loads all pages of the day and counts them', async () => {
    const requested = go([
      row(5, '2026-12-24T22:00:00+05:30'), row(4, '2026-12-24T12:00:00+05:30', 'Turdus merula'),
      row(3, '2026-12-24T11:00:00+05:30'), row(2, '2026-12-24T00:10:00+05:30'),
    ]);
    const page = await createBirdNetGoAdapter('http://go.local').fetchDay('2026-12-24');
    assert.deepEqual(page.records.map((r) => r.id), ['5', '4', '3', '2']);
    assert.deepEqual(page.totals, { records: 4, species: 2 });
    assert.equal(page.cursor, undefined);
    assert.ok(requested.slice(1).every((u) => u.includes('start_date=2026-12-24&end_date=2026-12-24')));
  });

  it("asks a station on UTC for both of its dates and keeps the phone's day", async () => {
    const requested = go([
      row(3, '2026-12-24T18:29:59Z'), row(2, '2026-12-23T18:30:00Z'), row(1, '2026-12-23T18:29:59Z'),
    ]);
    const page = await createBirdNetGoAdapter('http://go.local').fetchDay('2026-12-24');
    assert.ok(requested[1]!.includes('start_date=2026-12-23&end_date=2026-12-24'));
    assert.deepEqual(page.records.map((r) => r.id), ['3', '2']);
  });

  it('is empty for a station without detections', async () => {
    mockFetch([{ match: '/detections?', body: JSON.stringify({ data: [], total: 0, limit: 1, offset: 0 }) }]);
    const page = await createBirdNetGoAdapter('http://go.local').fetchDay('2026-12-24');
    assert.deepEqual(page, { records: [], totals: { records: 0, species: 0 } });
  });
});

describe('a past day from BirdNET-Pi', () => {
  const BASE = 'http://pi.local';
  const list = (...names: string[]) => JSON.stringify(names.map((name) => ({ name, is_dir: name.endsWith('/') })));
  const routes = (page: string) => [
    { match: 'play.php?date=2026-09-28', body: page },
    { match: /By_Date\/2026-09-28\/$/, body: list('Blue_Jay/', 'Annas_Hummingbird/') },
    { match: /Blue_Jay\/$/, body: list('Blue_Jay-76-2026-09-28-birdnet-17:14:58.mp3', 'Blue_Jay-76-2026-09-28-birdnet-17:14:58.mp3.png') },
    { match: /Annas_Hummingbird\/$/, body: list('Annas_Hummingbird-86-2026-09-28-birdnet-RTSP_1-18:52:44.mp3') },
    { match: '/api/v1/image/', body: JSON.stringify({ data: { image_url: 'https://live.staticflickr.com/1/2_b.jpg' } }) },
    { match: 'wikipedia.org', body: '{}' },
  ];

  it('reads recording names', () => {
    assert.deepEqual(parseClipName('Black-capped_Chickadee-95-2026-09-28-birdnet-17:03:51.mp3'), {
      species: 'Black-capped_Chickadee', confidence: 0.95, date: '2026-09-28', time: '17:03:51',
    });
    assert.equal(parseClipName('Blue_Jay-76-2026-09-28-birdnet-17:14:58.mp3.png'), null);
  });

  it('lists the recordings newest first, with names and counts from the species page (Nachtzuster)', async () => {
    mockFetch(routes(fixture('pi-nachtzuster-date.html')));
    const page = await createBirdNetPiAdapter(BASE).fetchDay('2026-09-28');
    assert.deepEqual(page.records.map((r) => [r.commonName, r.scientificName, r.timestamp, r.confidence]), [
      ["Anna's Hummingbird", 'Calypte anna', '2026-09-28T18:52:44', 0.86],
      ['Blue Jay', 'Cyanocitta cristata', '2026-09-28T17:14:58', 0.76],
    ]);
    assert.equal(page.records[1]!.soundscapeUrl, `${BASE}/By_Date/2026-09-28/Blue_Jay/Blue_Jay-76-2026-09-28-birdnet-17:14:58.mp3`);
    assert.deepEqual(page.totals, { records: 95, species: 5 });
  });

  it('counts recordings where the station prints no counts (mcguirepr89)', async () => {
    mockFetch(routes(fixture('pi-mcguirepr89-date.html')));
    const page = await createBirdNetPiAdapter(BASE).fetchDay('2026-09-28');
    assert.equal(page.records.length, 2);
    assert.deepEqual(page.totals, { records: 2, species: 2 });
  });

  it('opens a detection of a past day', async () => {
    mockFetch(routes(fixture('pi-nachtzuster-date.html')));
    const adapter = createBirdNetPiAdapter(BASE);
    for (const r of (await adapter.fetchDay('2026-09-28')).records) {
      assert.deepEqual(await adapter.fetchRecord(r.id), r);
    }
  });

  it('is empty when nothing was saved that day, and fails when the station does not list folders', async () => {
    mockFetch([{ match: 'play.php', body: '<table></table>' }, { match: 'By_Date', body: '', status: 404 }]);
    assert.deepEqual(await createBirdNetPiAdapter(BASE).fetchDay('2026-09-28'), { records: [], totals: { records: 0, species: 0 } });
    mockFetch([{ match: 'play.php', body: '<table></table>' }, { match: 'By_Date', body: '<html></html>' }]);
    await assert.rejects(createBirdNetPiAdapter(BASE).fetchDay('2026-09-28'));
  });
});

describe('a past day from Wildlife Network', () => {
  const now = new Date(2026, 11, 23, 10, 0).getTime();
  const at = (d: Date): Detection => ({
    id: d.toISOString(), speciesId: 'x', commonName: 'x', scientificName: 'x', confidence: 1, timestamp: d.toISOString(),
  });
  it('picks the day, and refuses days it does not cover', () => {
    const records = [at(new Date(2026, 11, 22, 8)), at(new Date(2026, 11, 22, 9)), at(new Date(2026, 11, 21, 23))];
    const page = dayFrom(records, '2026-12-22', now);
    assert.deepEqual(page.records, [records[1], records[0]]);
    assert.deepEqual(page.totals, totalsOf(page.records));
    assert.throws(() => dayFrom(records, addDays('2026-12-23', -FALLBACK_DAYS), now));
  });
});
