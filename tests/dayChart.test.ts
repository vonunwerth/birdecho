import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clockIn } from '../src/lib/day';
import { countToday, heatStep, speciesByHour } from '../src/lib/dayChart';
import type { Detection } from '../src/types/birdweather';

const det = (id: string, name: string, timestamp: string): Detection => ({
  id, speciesId: name, commonName: name, scientificName: name, timestamp, confidence: 0.9,
});

describe('day chart', () => {
  it("counts per species and hour on the station's clock, most detected first", () => {
    const rows = speciesByHour(
      [
        det('1', 'Pica pica', '2026-12-27T10:59:00Z'),
        det('2', 'Pica pica', '2026-12-27T10:01:00Z'),
        det('2', 'Pica pica', '2026-12-27T10:01:00Z'),
        det('3', 'Turdus iliacus', '2026-12-26T23:30:00Z'),
        det('4', 'Turdus iliacus', 'nonsense'),
      ],
      clockIn('Europe/Berlin'),
    );
    assert.deepEqual(rows.map((r) => [r.name, r.total]), [['Pica pica', 2], ['Turdus iliacus', 1]]);
    assert.equal(rows[0]!.hours[11], 2);
    assert.equal(rows[1]!.hours[0], 1);
    assert.equal(rows[0]!.hours.length, 24);
  });

  it("reads a station's local time without offset as it is", () => {
    assert.deepEqual(clockIn()('2026-12-27T08:15:00'), { day: '2026-12-27', hour: 8 });
    assert.deepEqual(clockIn('Not/AZone')('2026-12-27T00:15:00'), { day: '2026-12-27', hour: 0 });
  });

  it('steps from a single detection to the busiest hour', () => {
    assert.equal(heatStep(1, 100, 5), 0);
    assert.equal(heatStep(100, 100, 5), 4);
    assert.equal(heatStep(1, 1, 5), 4);
    assert.ok(heatStep(7, 22, 5) < heatStep(22, 22, 5));
  });

  it("knows where today's detections end, once they are all loaded", () => {
    const clock = clockIn();
    const today = [det('3', 'a', '2026-12-27T09:00:00'), det('2', 'a', '2026-12-27T08:00:00')];
    const older = det('1', 'a', '2026-12-26T22:00:00');
    assert.equal(countToday(today, '2026-12-27', clock, true), undefined);
    assert.equal(countToday(today, '2026-12-27', clock, false), 2);
    assert.equal(countToday([...today, older], '2026-12-27', clock, true), 2);
    assert.equal(countToday([older], '2026-12-27', clock, true), 0);
  });
});
