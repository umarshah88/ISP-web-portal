import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateDailyBandwidth,
  aggregateMonthlyBandwidth,
  computeBandwidthSummary,
  formatGbValue,
} from './bandwidth.ts';
import type { RadiusSession } from './types.ts';

const sampleSessions: RadiusSession[] = [
  {
    id: 1,
    customerId: 1,
    branchId: 1,
    username: 'user_a',
    sessionStart: '2026-10-12T08:00:00Z',
    sessionEnd: '2026-10-12T18:00:00Z',
    bytesInGb: 10.5,
    bytesOutGb: 2.25,
    nasIp: '10.10.0.1',
    status: 'closed',
  },
  {
    id: 2,
    customerId: 1,
    branchId: 1,
    username: 'user_a',
    sessionStart: '2026-12-20T04:12:00Z',
    sessionEnd: null,
    bytesInGb: 20.1,
    bytesOutGb: 4.4,
    nasIp: '10.10.0.1',
    status: 'active',
  },
  {
    id: 3,
    customerId: 2,
    branchId: 2,
    username: 'user_b',
    sessionStart: '2026-12-20 18:05:00',
    sessionEnd: null,
    bytesInGb: 9.9,
    bytesOutGb: 1.6,
    nasIp: '10.20.0.1',
    status: 'active',
  },
  {
    id: 4,
    customerId: 2,
    branchId: 2,
    username: 'user_b',
    sessionStart: '2026-11-05T10:00:00Z',
    sessionEnd: '2026-11-05T20:00:00Z',
    bytesInGb: 15,
    bytesOutGb: 3,
    nasIp: '10.20.0.1',
    status: 'closed',
  },
];

describe('bandwidth aggregation', () => {
  it('aggregates daily consumption chronologically and merges ISO + MySQL dates', () => {
    const daily = aggregateDailyBandwidth(sampleSessions);
    assert.equal(daily.length, 3);
    assert.equal(daily[0].date, '2026-10-12');
    assert.equal(daily[0].label, 'Oct 12');
    assert.equal(daily[1].date, '2026-11-05');
    assert.equal(daily[2].date, '2026-12-20');
    assert.equal(daily[2].downloadGb, 30);
    assert.equal(daily[2].uploadGb, 6);
    assert.equal(daily[2].totalGb, 36);
    assert.equal(daily[2].sessions, 2);
  });

  it('aggregates monthly consumption chronologically', () => {
    const monthly = aggregateMonthlyBandwidth(sampleSessions);
    assert.equal(monthly.length, 3);
    assert.equal(monthly[0].month, '2026-10');
    assert.equal(monthly[0].label, 'Oct 2026');
    assert.equal(monthly[1].month, '2026-11');
    assert.equal(monthly[2].month, '2026-12');
    assert.equal(monthly[2].totalGb, 36);
  });

  it('computes accurate summary KPIs and handles empty sessions', () => {
    const summary = computeBandwidthSummary(sampleSessions);
    assert.equal(summary.totalDownloadGb, 55.5);
    assert.equal(summary.totalUploadGb, 11.25);
    assert.equal(summary.totalGb, 66.75);
    assert.equal(summary.activeSessions, 2);
    assert.equal(summary.peakDayGb, 36);
    assert.equal(summary.peakDayLabel, 'Dec 20');
    assert.equal(summary.daysTracked, 3);

    const empty = computeBandwidthSummary([]);
    assert.equal(empty.totalGb, 0);
    assert.equal(empty.peakDayLabel, '—');
    assert.equal(empty.daysTracked, 0);
  });

  it('formats GB and TB cleanly and trims maxDays window', () => {
    assert.equal(formatGbValue(0), '0 GB');
    assert.equal(formatGbValue(42.5), '42.50 GB');
    assert.equal(formatGbValue(1250), '1.25 TB');
    assert.equal(aggregateDailyBandwidth(sampleSessions, 2).length, 2);
    assert.equal(aggregateDailyBandwidth(sampleSessions, 2)[0].date, '2026-11-05');
  });
});
