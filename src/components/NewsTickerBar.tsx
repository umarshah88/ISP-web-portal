import React, { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, ChevronLeft, ChevronRight, Info, Wrench, X } from 'lucide-react';
import type { NewsAnnouncement } from '../shared/types';

interface NewsTickerBarProps {
  announcements: NewsAnnouncement[];
}

const SEVERITY_META = {
  info: {
    wrap: 'bg-blue-50 border-blue-200 text-blue-950',
    badge: 'bg-blue-700 text-white',
    label: 'Notice',
    Icon: Info,
  },
  update: {
    wrap: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    badge: 'bg-emerald-700 text-white',
    label: 'Update',
    Icon: BellRing,
  },
  alert: {
    wrap: 'bg-red-50 border-red-200 text-red-950',
    badge: 'bg-red-700 text-white',
    label: 'Alert',
    Icon: AlertTriangle,
  },
  maintenance: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-950',
    badge: 'bg-amber-600 text-white',
    label: 'Maintenance',
    Icon: Wrench,
  },
} as const;

export const NewsTickerBar: React.FC<NewsTickerBarProps> = ({ announcements }) => {
  const [dismissedIds, setDismissedIds] = useState<number[]>([]);
  const [index, setIndex] = useState(0);

  const visible = useMemo(
    () => announcements.filter((item) => item.isActive && !dismissedIds.includes(item.id)),
    [announcements, dismissedIds]
  );

  if (visible.length === 0) return null;

  const safeIdx = index % visible.length;
  const active = visible[safeIdx];
  const meta = SEVERITY_META[active.severity] ?? SEVERITY_META.info;
  const Icon = meta.Icon;

  return (
    <div
      role="region"
      aria-label="Latest News and Announcements"
      className={`border-b px-4 sm:px-6 py-2 text-xs transition-colors no-print ${meta.wrap}`}
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold uppercase tracking-wide text-[10px] shrink-0 ${meta.badge}`}
          >
            <Icon className="w-3 h-3" />
            {meta.label}
          </span>
          <div className="min-w-0 truncate">
            <span className="font-bold mr-1.5">{active.title}:</span>
            <span className="opacity-90">{active.message}</span>
            <span className="hidden md:inline opacity-60 ml-2 text-[11px]">
              — {active.createdByName} ({active.createdAt.slice(0, 10)})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {visible.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous announcement"
                onClick={() => setIndex((prev) => (prev - 1 + visible.length) % visible.length)}
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[10px] px-1 opacity-75">
                {safeIdx + 1}/{visible.length}
              </span>
              <button
                type="button"
                aria-label="Next announcement"
                onClick={() => setIndex((prev) => (prev + 1) % visible.length)}
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Dismiss announcement"
            onClick={() => setDismissedIds((prev) => [...prev, active.id])}
            className="p-1 rounded hover:bg-black/5 cursor-pointer ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
