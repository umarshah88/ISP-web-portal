import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowDownToLine, ArrowUpFromLine, BarChart3 } from 'lucide-react';
import {
  aggregateDailyBandwidth,
  aggregateMonthlyBandwidth,
  computeBandwidthSummary,
  formatGbValue,
} from '../shared/bandwidth';
import type { RadiusSession } from '../shared/types';

interface BandwidthUsageChartsProps {
  sessions: RadiusSession[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

type ViewMode = 'daily' | 'monthly';

interface ChartTooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ChartTooltipEntry[];
  label?: string;
}

const BandwidthTooltip: React.FC<CustomTooltipProps> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((acc, item) => {
    const n = typeof item.value === 'number' ? item.value : Number(item.value ?? 0);
    return acc + (Number.isFinite(n) ? n : 0);
  }, 0);

  return (
    <div className="bg-slate-950 text-white border border-slate-800 rounded-lg px-3 py-2.5 shadow-lg text-xs space-y-1.5">
      <div className="font-semibold text-slate-100 border-b border-slate-800 pb-1">{label}</div>
      {payload.map((entry) => {
        const val = typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0);
        return (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: entry.color || '#3b82f6' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {formatGbValue(val)}
            </span>
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800 text-slate-300">
        <span>Total</span>
        <span className="font-mono font-bold text-amber-300 tabular-nums">
          {formatGbValue(total)}
        </span>
      </div>
    </div>
  );
};

export const BandwidthUsageCharts: React.FC<BandwidthUsageChartsProps> = ({
  sessions,
  title = 'Bandwidth Consumption Analytics',
  subtitle = 'Daily and monthly download/upload usage from RADIUS accounting sessions.',
  compact = false,
}) => {
  const [view, setView] = useState<ViewMode>('daily');

  const dailyData = useMemo(() => aggregateDailyBandwidth(sessions, 30), [sessions]);
  const monthlyData = useMemo(() => aggregateMonthlyBandwidth(sessions, 12), [sessions]);
  const summary = useMemo(() => computeBandwidthSummary(sessions), [sessions]);

  const activeData = view === 'daily' ? dailyData : monthlyData;
  const hasData = activeData.length > 0;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-700 shrink-0" />
            {title}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>

        <div
          role="tablist"
          aria-label="Bandwidth period"
          className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'daily'}
            onClick={() => setView('daily')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              view === 'daily'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daily Usage
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'monthly'}
            onClick={() => setView('monthly')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              view === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly Usage
          </button>
        </div>
      </div>

      {/* Bandwidth KPI Summary Strip */}
      <div className={`grid grid-cols-2 ${compact ? 'lg:grid-cols-4' : 'lg:grid-cols-4'} gap-3`}>
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
            <Activity className="w-3 h-3 text-slate-400" /> Total Transferred
          </div>
          <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
            {formatGbValue(summary.totalGb)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {summary.activeSessions} active session{summary.activeSessions === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-blue-50/60 border border-blue-100 rounded-lg p-3.5">
          <div className="text-[11px] font-medium text-blue-700 flex items-center gap-1">
            <ArrowDownToLine className="w-3 h-3" /> Download
          </div>
          <div className="mt-1 font-mono text-base font-bold text-blue-900 tabular-nums">
            {formatGbValue(summary.totalDownloadGb)}
          </div>
          <div className="text-[11px] text-blue-700/80">Downstream volume</div>
        </div>

        <div className="bg-amber-50/60 border border-amber-100 rounded-lg p-3.5">
          <div className="text-[11px] font-medium text-amber-800 flex items-center gap-1">
            <ArrowUpFromLine className="w-3 h-3" /> Upload
          </div>
          <div className="mt-1 font-mono text-base font-bold text-amber-950 tabular-nums">
            {formatGbValue(summary.totalUploadGb)}
          </div>
          <div className="text-[11px] text-amber-800/80">Upstream volume</div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Peak Day</div>
          <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
            {formatGbValue(summary.peakDayGb)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {summary.peakDayLabel} · Avg {formatGbValue(summary.avgDailyGb)}/day
          </div>
        </div>
      </div>

      {/* Chart Canvas */}
      {!hasData ? (
        <div className="h-56 border border-dashed border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center justify-center text-center px-6">
          <BarChart3 className="w-7 h-7 text-slate-300 mb-2" />
          <p className="text-sm font-medium text-slate-700">No bandwidth data recorded yet</p>
          <p className="text-xs text-slate-500 mt-1 max-w-sm">
            Once FreeRADIUS accounting sessions are logged for this account or branch, daily and
            monthly usage graphs will appear here automatically.
          </p>
        </div>
      ) : (
        <div className={compact ? 'h-60 w-full min-w-0' : 'h-64 w-full min-w-0'}>
          <ResponsiveContainer width="100%" height="100%">
            {view === 'daily' ? (
              <AreaChart
                data={dailyData}
                margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="nexgenDownloadGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="nexgenUploadGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d97706" stopOpacity={0.26} />
                    <stop offset="95%" stopColor="#d97706" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                  tickFormatter={(v) => `${v} GB`}
                />
                <Tooltip content={<BandwidthTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  iconType="circle"
                />
                <Area
                  type="monotone"
                  dataKey="downloadGb"
                  name="Download"
                  stroke="#1d4ed8"
                  strokeWidth={2.25}
                  fill="url(#nexgenDownloadGrad)"
                  activeDot={{ r: 4 }}
                />
                <Area
                  type="monotone"
                  dataKey="uploadGb"
                  name="Upload"
                  stroke="#d97706"
                  strokeWidth={2}
                  fill="url(#nexgenUploadGrad)"
                  activeDot={{ r: 4 }}
                />
              </AreaChart>
            ) : (
              <BarChart
                data={monthlyData}
                margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                  minTickGap={12}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                  tickFormatter={(v) => `${v} GB`}
                />
                <Tooltip content={<BandwidthTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  iconType="circle"
                />
                <Bar
                  dataKey="downloadGb"
                  name="Download"
                  fill="#1d4ed8"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                />
                <Bar
                  dataKey="uploadGb"
                  name="Upload"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
};
