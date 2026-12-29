import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Info,
  Wrench,
  X,
} from 'lucide-react';
import type { NewsAnnouncement } from '../shared/types';

interface NewsTickerBarProps {
  announcements: NewsAnnouncement[];
  onSelectAnnouncement?: (item: NewsAnnouncement) => void;
  autoRotateMs?: number;
}

const SEVERITY_META = {
  info: {
    wrap: 'bg-blue-50 border-blue-200 text-blue-950 dark:bg-blue-950/60 dark:border-blue-800 dark:text-blue-100',
    badge: 'bg-blue-700 text-white',
    dot: 'bg-blue-300',
    ring: 'ring-blue-400/50',
    label: 'Notice',
    Icon: Info,
  },
  update: {
    wrap: 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-100',
    badge: 'bg-emerald-700 text-white',
    dot: 'bg-emerald-300',
    ring: 'ring-emerald-400/50',
    label: 'Update',
    Icon: BellRing,
  },
  alert: {
    wrap: 'bg-red-50 border-red-300 text-red-950 dark:bg-red-950/70 dark:border-red-800 dark:text-red-100',
    badge: 'bg-red-700 text-white',
    dot: 'bg-amber-200',
    ring: 'ring-red-400/60',
    label: 'Alert',
    Icon: AlertTriangle,
  },
  maintenance: {
    wrap: 'bg-amber-50 border-amber-300 text-amber-950 dark:bg-amber-950/65 dark:border-amber-800 dark:text-amber-100',
    badge: 'bg-amber-600 text-white',
    dot: 'bg-white',
    ring: 'ring-amber-400/60',
    label: 'Maintenance',
    Icon: Wrench,
  },
} as const;

export const NewsTickerBar: React.FC<NewsTickerBarProps> = ({
  announcements,
  onSelectAnnouncement,
  autoRotateMs = 6000,
}) => {
  const [dismissedIds, setDismissedIds] = useState<number[]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const visible = useMemo(
    () => announcements.filter((item) => item.isActive && !dismissedIds.includes(item.id)),
    [announcements, dismissedIds]
  );

  useEffect(() => {
    if (visible.length <= 1 || paused) return;
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % visible.length);
    }, autoRotateMs);
    return () => window.clearInterval(id);
  }, [visible.length, paused, autoRotateMs]);

  if (visible.length === 0) return null;

  const safeIdx = index % visible.length;
  const active = visible[safeIdx];
  const meta = SEVERITY_META[active.severity] ?? SEVERITY_META.info;
  const Icon = meta.Icon;
  const isUrgent = active.severity === 'alert' || active.severity === 'maintenance';

  return (
    <div
      role="region"
      aria-label="Latest News and Flashing Alerts"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`relative overflow-hidden border-b px-4 sm:px-6 py-2 text-xs transition-colors no-print ${meta.wrap} ${
        isUrgent ? 'shadow-inner' : ''
      }`}
    >
      {/* Subtle animated flashing sheen bar across urgent alerts */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${
          active.severity === 'alert'
            ? 'bg-red-600 animate-pulse motion-reduce:animate-none'
            : active.severity === 'maintenance'
              ? 'bg-amber-500 animate-pulse motion-reduce:animate-none'
              : active.severity === 'update'
                ? 'bg-emerald-500 animate-pulse motion-reduce:animate-none'
                : 'bg-blue-600 animate-pulse motion-reduce:animate-none'
        }`}
      />

      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectAnnouncement?.(active)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
          title={
            active.blogPostSlug
              ? 'Open full article in Blog'
              : 'View full announcement details'
          }
        >
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-semibold uppercase tracking-wide text-[10px] shrink-0 ring-2 ${meta.badge} ${meta.ring} animate-pulse motion-reduce:animate-none`}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className={`animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full opacity-75 ${meta.dot}`}
              />
              <span className={`relative inline-flex rounded-full h-2 w-2 ${meta.dot}`} />
            </span>
            <Icon className="w-3 h-3" />
            {meta.label}
          </span>

          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="truncate transition-transform duration-300 group-hover:translate-x-0.5">
              <span className="font-bold mr-1.5 group-hover:underline">{active.title}:</span>
              <span className="opacity-90">{active.message}</span>
              <span className="hidden md:inline opacity-65 ml-2 text-[11px]">
                — {active.createdByName} ({active.createdAt.slice(0, 10)})
              </span>
            </div>
          </div>

          <span className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 font-semibold text-[10px] shrink-0 group-hover:bg-black/10 dark:group-hover:bg-white/20 transition-colors">
            {active.blogPostSlug ? 'Read Blog' : 'Details'}
            <ArrowUpRight className="w-3 h-3" />
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {visible.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous announcement"
                onClick={() => setIndex((prev) => (prev - 1 + visible.length) % visible.length)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[10px] px-1 opacity-75 tabular-nums">
                {safeIdx + 1}/{visible.length}
              </span>
              <button
                type="button"
                aria-label="Next announcement"
                onClick={() => setIndex((prev) => (prev + 1) % visible.length)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Dismiss announcement"
            onClick={() => setDismissedIds((prev) => [...prev, active.id])}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
