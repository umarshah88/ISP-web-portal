import type { RadiusSession } from './types.ts';

export interface DailyBandwidthPoint {
  date: string; // YYYY-MM-DD
  label: string; // e.g. Dec 20
  downloadGb: number;
  uploadGb: number;
  totalGb: number;
  sessions: number;
}

export interface MonthlyBandwidthPoint {
  month: string; // YYYY-MM
  label: string; // e.g. Dec 2026
  downloadGb: number;
  uploadGb: number;
  totalGb: number;
  sessions: number;
}

export interface BandwidthSummary {
  totalDownloadGb: number;
  totalUploadGb: number;
  totalGb: number;
  activeSessions: number;
  peakDayGb: number;
  peakDayLabel: string;
  avgDailyGb: number;
  daysTracked: number;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function roundGb(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

function extractDateKey(isoOrSql: string): string | null {
  const trimmed = String(isoOrSql ?? '').trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const [, dateStr] = match;
  const [, mStr, dStr] = dateStr.split('-');
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return dateStr;
}

export function formatDayLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthName = MONTH_NAMES[monthIdx] ?? parts[1];
  return `${monthName} ${day}`;
}

export function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const monthName = MONTH_NAMES[monthIdx] ?? parts[1];
  return `${monthName} ${year}`;
}

export function formatGbValue(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 GB';
  if (value >= 1000) return `${(value / 1000).toFixed(2)} TB`;
  return `${value.toFixed(value >= 100 ? 1 : 2)} GB`;
}

export function aggregateDailyBandwidth(
  sessions: RadiusSession[],
  maxDays = 30
): DailyBandwidthPoint[] {
  const buckets = new Map<
    string,
    { downloadGb: number; uploadGb: number; sessions: number }
  >();

  for (const s of sessions) {
    const dateKey = extractDateKey(s.sessionStart);
    if (!dateKey) continue;
    const dl = Number.isFinite(s.bytesInGb) && s.bytesInGb > 0 ? s.bytesInGb : 0;
    const ul = Number.isFinite(s.bytesOutGb) && s.bytesOutGb > 0 ? s.bytesOutGb : 0;
    const current = buckets.get(dateKey) ?? { downloadGb: 0, uploadGb: 0, sessions: 0 };
    current.downloadGb += dl;
    current.uploadGb += ul;
    current.sessions += 1;
    buckets.set(dateKey, current);
  }

  const sorted = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => {
      const downloadGb = roundGb(agg.downloadGb);
      const uploadGb = roundGb(agg.uploadGb);
      return {
        date,
        label: formatDayLabel(date),
        downloadGb,
        uploadGb,
        totalGb: roundGb(downloadGb + uploadGb),
        sessions: agg.sessions,
      };
    });

  if (maxDays > 0 && sorted.length > maxDays) {
    return sorted.slice(sorted.length - maxDays);
  }
  return sorted;
}

export function aggregateMonthlyBandwidth(
  sessions: RadiusSession[],
  maxMonths = 12
): MonthlyBandwidthPoint[] {
  const buckets = new Map<
    string,
    { downloadGb: number; uploadGb: number; sessions: number }
  >();

  for (const s of sessions) {
    const dateKey = extractDateKey(s.sessionStart);
    if (!dateKey) continue;
    const monthKey = dateKey.slice(0, 7);
    const dl = Number.isFinite(s.bytesInGb) && s.bytesInGb > 0 ? s.bytesInGb : 0;
    const ul = Number.isFinite(s.bytesOutGb) && s.bytesOutGb > 0 ? s.bytesOutGb : 0;
    const current = buckets.get(monthKey) ?? { downloadGb: 0, uploadGb: 0, sessions: 0 };
    current.downloadGb += dl;
    current.uploadGb += ul;
    current.sessions += 1;
    buckets.set(monthKey, current);
  }

  const sorted = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, agg]) => {
      const downloadGb = roundGb(agg.downloadGb);
      const uploadGb = roundGb(agg.uploadGb);
      return {
        month,
        label: formatMonthLabel(month),
        downloadGb,
        uploadGb,
        totalGb: roundGb(downloadGb + uploadGb),
        sessions: agg.sessions,
      };
    });

  if (maxMonths > 0 && sorted.length > maxMonths) {
    return sorted.slice(sorted.length - maxMonths);
  }
  return sorted;
}

export function computeBandwidthSummary(sessions: RadiusSession[]): BandwidthSummary {
  const daily = aggregateDailyBandwidth(sessions, 0);
  let totalDownload = 0;
  let totalUpload = 0;
  let activeSessions = 0;
  let peakDayGb = 0;
  let peakDayLabel = '—';

  for (const s of sessions) {
    if (Number.isFinite(s.bytesInGb) && s.bytesInGb > 0) totalDownload += s.bytesInGb;
    if (Number.isFinite(s.bytesOutGb) && s.bytesOutGb > 0) totalUpload += s.bytesOutGb;
    if (s.status === 'active') activeSessions += 1;
  }

  for (const day of daily) {
    if (day.totalGb > peakDayGb) {
      peakDayGb = day.totalGb;
      peakDayLabel = day.label;
    }
  }

  const totalDownloadGb = roundGb(totalDownload);
  const totalUploadGb = roundGb(totalUpload);
  const totalGb = roundGb(totalDownloadGb + totalUploadGb);
  const daysTracked = daily.length;
  const avgDailyGb = daysTracked > 0 ? roundGb(totalGb / daysTracked) : 0;

  return {
    totalDownloadGb,
    totalUploadGb,
    totalGb,
    activeSessions,
    peakDayGb: roundGb(peakDayGb),
    peakDayLabel,
    avgDailyGb,
    daysTracked,
  };
}
