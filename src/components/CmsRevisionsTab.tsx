import React, { useState } from 'react';
import {
  ArrowUpCircle,
  Clock,
  History,
  RotateCcw,
} from 'lucide-react';
import { bumpSemver } from '../shared/siteCms';
import type { SiteCmsConfig, SiteCmsRevision } from '../shared/types';

export type CmsRevisionMeta = Omit<SiteCmsRevision, 'snapshot'>;

interface CmsRevisionsTabProps {
  draft: SiteCmsConfig;
  revisions: CmsRevisionMeta[];
  loading: boolean;
  saving: boolean;
  onPublishUpgrade: (bumpType: 'patch' | 'minor' | 'major', releaseNote: string) => Promise<void>;
  onRestoreRevision: (id: number, version: string) => Promise<void>;
}

export const CmsRevisionsTab: React.FC<CmsRevisionsTabProps> = ({
  draft,
  revisions,
  loading,
  saving,
  onPublishUpgrade,
  onRestoreRevision,
}) => {
  const [bumpType, setBumpType] = useState<'patch' | 'minor' | 'major'>('minor');
  const [releaseNote, setReleaseNote] = useState('');
  const [confirmRestore, setConfirmRestore] = useState<CmsRevisionMeta | null>(null);

  const currentVersion = draft.meta?.version ?? '1.0.0';
  const nextPreview = bumpSemver(currentVersion, bumpType);

  const handlePublish = async () => {
    await onPublishUpgrade(bumpType, releaseNote.trim());
    setReleaseNote('');
  };

  return (
    <div className="space-y-5">
      {/* Live Version & Upgrade Release Panel */}
      <div className="bg-slate-950 text-white rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-amber-400 text-slate-950">
              LIVE v{currentVersion}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {(draft.customModules ?? []).length} custom modules · {revisions.length} stored revisions
            </span>
          </div>
          <h3 className="font-display text-base font-bold">
            CMS Version Control &amp; Upgrade Releases
          </h3>
          <p className="text-xs text-slate-300">
            Last published by <span className="text-white font-semibold">{draft.meta?.updatedBy || 'Admin'}</span>:{' '}
            {draft.meta?.lastReleaseNote || 'Initial configuration.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 w-full lg:w-auto">
          <div className="flex-1 sm:min-w-[240px]">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Release / Upgrade Note
            </label>
            <input
              type="text"
              value={releaseNote}
              onChange={(e) => setReleaseNote(e.target.value)}
              placeholder="e.g. Added promo module & AdSense update"
              className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Upgrade Level
            </label>
            <select
              value={bumpType}
              onChange={(e) => setBumpType(e.target.value as 'patch' | 'minor' | 'major')}
              className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              <option value="patch">Patch → v{bumpSemver(currentVersion, 'patch')}</option>
              <option value="minor">Minor → v{bumpSemver(currentVersion, 'minor')}</option>
              <option value="major">Major → v{bumpSemver(currentVersion, 'major')}</option>
            </select>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handlePublish}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" /> Publish v{nextPreview}
          </button>
        </div>
      </div>

      {/* Confirm Restore Dialog */}
      {confirmRestore && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-950">
            <strong>Restore v{confirmRestore.version}?</strong> Your current live CMS (v
            {currentVersion}) will automatically be saved as a safety backup revision before
            rolling back.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmRestore(null)}
              className="px-3 py-1.5 text-xs font-semibold border border-amber-400 rounded-lg text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const target = confirmRestore;
                setConfirmRestore(null);
                await onRestoreRevision(target.id, target.version);
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-950 text-white rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Confirm Restore
            </button>
          </div>
        </div>
      )}

      {/* Revision History Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
            <History className="w-4 h-4 text-amber-600" />
            Revision History (Last 40 Snapshots)
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading revision history...</div>
        ) : revisions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No saved revisions yet. Publish a change above to record your first snapshot.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {(Array.isArray(revisions) ? revisions : []).map((rev, idx) => {
              const changedSections = Array.isArray(rev.changedSections) ? rev.changedSections : [];
              const parsedDate = rev.createdAt ? new Date(rev.createdAt) : null;
              const dateLabel =
                parsedDate && !Number.isNaN(parsedDate.getTime())
                  ? parsedDate.toLocaleString()
                  : String(rev.createdAt || 'Recently');
              const isRestore = Boolean(rev.isRestorePoint);
              return (
              <div
                key={rev.id ?? `${rev.version}-${idx}`}
                className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/60"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                        idx === 0 && !isRestore
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                          : isRestore
                            ? 'bg-slate-100 text-slate-700 border border-slate-300'
                            : 'bg-slate-900 text-amber-300'
                      }`}
                    >
                      v{rev.version || '1.0.0'}
                    </span>
                    {idx === 0 && !isRestore && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                        Current
                      </span>
                    )}
                    {isRestore && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Safety Backup
                      </span>
                    )}
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {rev.releaseNote || 'CMS update'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {dateLabel}
                    </span>
                    <span>By {rev.authorName || 'Super Admin'}</span>
                    <span>{Number(rev.moduleCount ?? 0)} custom modules</span>
                  </div>
                  {changedSections.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {changedSections.map((sec) => (
                        <span
                          key={sec}
                          className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                        >
                          {sec}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {!(idx === 0 && !isRestore) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmRestore(rev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors cursor-pointer shrink-0 disabled:opacity-50 self-start md:self-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore v{rev.version || '1.0.0'}
                  </button>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
