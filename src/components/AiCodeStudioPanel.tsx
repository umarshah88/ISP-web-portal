import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  FileCode2,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type { AiCodePlanResponse } from '../shared/codeManager';
import type { User } from '../shared/types';

interface RepoFileEntry {
  path: string;
  sizeBytes: number;
  readOnly: boolean;
  category: 'frontend' | 'shared' | 'backend' | 'hostinger-php' | 'database' | 'config';
}

interface CodeSnapshotMeta {
  id: string;
  createdAt: string;
  actorName: string;
  summary: string;
  source: 'ai_apply' | 'manual_edit' | 'rollback';
  files: Array<{ path: string; existedBefore: boolean; backupKey: string }>;
}

type StudioTab = 'planner' | 'editor' | 'history';

const QUICK_COMMANDS = [
  'Analyze the selected files and propose the top 3 high-impact architecture upgrades.',
  'Refactor duplicated validation logic and improve error messages in the selected file.',
  'Review invoice printing and billing automation for missing edge cases or UX improvements.',
  'Suggest security hardening and performance upgrades for the Hostinger PHP bridge.',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const AiCodeStudioPanel: React.FC<{
  activeUser: User;
  onRefresh?: () => Promise<void>;
}> = ({ activeUser, onRefresh }) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('planner');
  const [files, setFiles] = useState<RepoFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [fileFilter, setFileFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedContextPaths, setSelectedContextPaths] = useState<string[]>([]);

  // Direct Editor state
  const [activeFilePath, setActiveFilePath] = useState<string>('');
  const [editorContent, setEditorContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [activeFileReadOnly, setActiveFileReadOnly] = useState(false);
  const [activeFileNeedsRestart, setActiveFileNeedsRestart] = useState(false);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editSummary, setEditSummary] = useState('');

  // AI Planner state
  const [prompt, setPrompt] = useState('');
  const [planLoading, setPlanLoading] = useState(false);
  const [plan, setPlan] = useState<AiCodePlanResponse | null>(null);
  const [checkedEditPaths, setCheckedEditPaths] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);

  // History / Rollback state
  const [snapshots, setSnapshots] = useState<CodeSnapshotMeta[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  // Inline feedback banner
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const loadFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const res = await apiRequest<{ files: RepoFileEntry[] }>(
        '/api/admin/code/files',
        { method: 'GET' },
        activeUser.id
      );
      setFiles(res.files ?? []);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not load project files.',
      });
    } finally {
      setFilesLoading(false);
    }
  }, [activeUser.id]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiRequest<{ snapshots: CodeSnapshotMeta[] }>(
        '/api/admin/code/history',
        { method: 'GET' },
        activeUser.id
      );
      setSnapshots(res.snapshots ?? []);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not load snapshot history.',
      });
    } finally {
      setHistoryLoading(false);
    }
  }, [activeUser.id]);

  useEffect(() => {
    void loadFiles();
    void loadHistory();
  }, [loadFiles, loadHistory]);

  const openFileInEditor = async (relPath: string) => {
    setEditorLoading(true);
    setBanner(null);
    setStudioTab('editor');
    try {
      const res = await apiRequest<{
        path: string;
        content: string;
        readOnly: boolean;
        requiresServerRestart: boolean;
      }>(
        `/api/admin/code/file?path=${encodeURIComponent(relPath)}`,
        { method: 'GET' },
        activeUser.id
      );
      setActiveFilePath(res.path);
      setEditorContent(res.content);
      setSavedContent(res.content);
      setActiveFileReadOnly(res.readOnly);
      setActiveFileNeedsRestart(res.requiresServerRestart);
      setEditSummary('');
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to open file.',
      });
    } finally {
      setEditorLoading(false);
    }
  };

  const toggleContextPath = (relPath: string) => {
    setSelectedContextPaths((prev) => {
      if (prev.includes(relPath)) return prev.filter((p) => p !== relPath);
      if (prev.length >= 6) {
        setBanner({ type: 'info', message: 'Attach up to 6 context files per AI upgrade request.' });
        return prev;
      }
      return [...prev, relPath];
    });
  };

  const handleSaveManualEdit = async () => {
    if (!activeFilePath || activeFileReadOnly || editorSaving) return;
    setEditorSaving(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        snapshotId: string;
        requiresServerRestart: boolean;
      }>(
        '/api/admin/code/file',
        {
          method: 'PUT',
          body: JSON.stringify({
            path: activeFilePath,
            content: editorContent,
            summary: editSummary.trim() || `Direct edit: ${activeFilePath}`,
          }),
        },
        activeUser.id
      );
      setSavedContent(editorContent);
      setEditSummary('');
      setBanner({
        type: 'success',
        message: `Saved ${activeFilePath} (backup ${res.snapshotId}).${
          res.requiresServerRestart
            ? ' Restart the server to load backend changes.'
            : ' Refresh the page to view UI changes.'
        }`,
      });
      await loadHistory();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save file.',
      });
    } finally {
      setEditorSaving(false);
    }
  };

  const handleGeneratePlan = async (overridePrompt?: string) => {
    const command = (overridePrompt ?? prompt).trim();
    if (!command || planLoading) return;
    if (overridePrompt) setPrompt(overridePrompt);
    setPlanLoading(true);
    setBanner(null);
    setPlan(null);
    try {
      const res = await apiRequest<AiCodePlanResponse>(
        '/api/admin/code/ai-plan',
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: command,
            selectedPaths: selectedContextPaths,
          }),
        },
        activeUser.id
      );
      setPlan(res);
      const initialChecks: Record<string, boolean> = {};
      for (const e of res.edits) {
        initialChecks[e.path] = true;
      }
      setCheckedEditPaths(initialChecks);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'AI Code Studio failed to generate a plan.',
      });
    } finally {
      setPlanLoading(false);
    }
  };

  const handleApplySelected = async () => {
    if (!plan || applying) return;
    const chosen = plan.edits.filter((e) => checkedEditPaths[e.path]);
    if (chosen.length === 0) {
      setBanner({ type: 'info', message: 'Select at least one proposed file edit to apply.' });
      return;
    }
    setApplying(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        snapshotId: string;
        appliedPaths: string[];
        requiresServerRestart: boolean;
      }>(
        '/api/admin/code/apply',
        {
          method: 'POST',
          body: JSON.stringify({
            summary: plan.summary.slice(0, 140),
            edits: chosen.map((e) => ({ path: e.path, newContent: e.newContent })),
          }),
        },
        activeUser.id
      );
      setBanner({
        type: 'success',
        message: `Applied ${res.appliedPaths.length} file edit(s) with backup ${res.snapshotId}.${
          res.requiresServerRestart
            ? ' Restart the server to activate backend updates.'
            : ' Refresh the app to see frontend changes.'
        }`,
      });
      setPlan(null);
      await loadHistory();
      if (activeFilePath && res.appliedPaths.includes(activeFilePath)) {
        await openFileInEditor(activeFilePath);
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to apply selected edits.',
      });
    } finally {
      setApplying(false);
    }
  };

  const handleRollback = async (snapshotId: string) => {
    setRollingBackId(snapshotId);
    setBanner(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        restoredPaths: string[];
        requiresServerRestart: boolean;
      }>(
        '/api/admin/code/rollback',
        {
          method: 'POST',
          body: JSON.stringify({ snapshotId }),
        },
        activeUser.id
      );
      setConfirmRollbackId(null);
      setBanner({
        type: 'success',
        message: `Rolled back ${res.restoredPaths.length} file(s) from ${snapshotId}.${
          res.requiresServerRestart ? ' Restart the server to reload backend code.' : ''
        }`,
      });
      if (activeFilePath && res.restoredPaths.includes(activeFilePath)) {
        await openFileInEditor(activeFilePath);
      }
      await loadHistory();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Rollback failed.',
      });
    } finally {
      setRollingBackId(null);
    }
  };

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return files.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return f.path.toLowerCase().includes(q);
    });
  }, [files, fileFilter, categoryFilter]);

  const hasUnsavedChanges = activeFilePath !== '' && editorContent !== savedContent;
  const selectedEditCount = plan ? plan.edits.filter((e) => checkedEditPaths[e.path]).length : 0;

  return (
    <div className="space-y-4">
      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-start gap-2.5 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : banner.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-relaxed">{banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* File Explorer */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 flex flex-col max-h-[700px]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-blue-700" />
              Project Source Files
            </h3>
            <button
              type="button"
              onClick={() => void loadFiles()}
              disabled={filesLoading}
              className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer disabled:opacity-50"
              title="Refresh file list"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${filesLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
              placeholder="Search src/, server/, api/..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter files by category"
            className="mb-2.5 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700"
          >
            <option value="all">All Allowed Directories ({files.length})</option>
            <option value="frontend">Frontend Components (src/)</option>
            <option value="shared">Shared Rules & Helpers (src/shared/)</option>
            <option value="backend">Node Server Modules (server/)</option>
            <option value="hostinger-php">Hostinger PHP API Bridge</option>
            <option value="database">MySQL Schema (database/)</option>
            <option value="config">Config (index.html, package.json)</option>
          </select>

          <p className="text-[11px] text-slate-500 mb-2">
            Check files to attach to your AI command ({selectedContextPaths.length}/6), or click a
            filename to edit directly. Protected files (.env, data, secrets) are blocked.
          </p>

          <div className="flex-1 overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100">
            {filesLoading ? (
              <div className="p-4 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading source tree...
              </div>
            ) : filteredFiles.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No matching files found.</div>
            ) : (
              filteredFiles.map((f) => {
                const isSelectedForAi = selectedContextPaths.includes(f.path);
                const isOpen = activeFilePath === f.path;
                return (
                  <div
                    key={f.path}
                    className={`flex items-start gap-2 px-2.5 py-2 text-xs hover:bg-slate-50 ${
                      isOpen ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelectedForAi}
                      onChange={() => toggleContextPath(f.path)}
                      aria-label={`Attach ${f.path} to AI context`}
                      className="mt-0.5 rounded border-slate-300 text-blue-700 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => void openFileInEditor(f.path)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="font-mono text-[11px] text-slate-900 truncate">
                        {f.path}
                      </div>
                      <div className="text-[10px] text-slate-500 flex items-center gap-2">
                        <span>{formatBytes(f.sizeBytes)}</span>
                        <span>{f.category}</span>
                        {f.readOnly && <span className="text-amber-700 font-semibold">Read-only</span>}
                      </div>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Main Workspace */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 flex flex-col min-h-[600px]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setStudioTab('planner')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer inline-flex items-center gap-1.5 ${
                  studioTab === 'planner'
                    ? 'bg-white text-blue-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> AI Upgrade Planner
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('editor')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer inline-flex items-center gap-1.5 ${
                  studioTab === 'editor'
                    ? 'bg-white text-blue-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" /> Direct Editor
                {hasUnsavedChanges && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudioTab('history');
                  void loadHistory();
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer inline-flex items-center gap-1.5 ${
                  studioTab === 'history'
                    ? 'bg-white text-blue-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History className="w-3.5 h-3.5" /> Backups ({snapshots.length})
              </button>
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              Super Admin only · Auto-backup before every write
            </span>
          </div>

          {studioTab === 'planner' && (
            <div className="space-y-4 flex-1">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Describe the feature update, refactor, bugfix, or upgrade roadmap you want
                </label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  placeholder="Example: Add a CSV export button for overdue invoices in billing, or review our branch isolation rules and propose the next 3 upgrades..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />

                {selectedContextPaths.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500 font-medium">Attached context:</span>
                    {selectedContextPaths.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => toggleContextPath(p)}
                        className="px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded font-mono hover:bg-blue-100 cursor-pointer"
                      >
                        {p} ×
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_COMMANDS.slice(0, 2).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleGeneratePlan(q)}
                        disabled={planLoading}
                        className="text-[11px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                      >
                        {q.length > 48 ? `${q.slice(0, 48)}…` : q}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGeneratePlan()}
                    disabled={planLoading || !prompt.trim()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {planLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating Diff Plan...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" /> Generate AI Plan & Diff
                      </>
                    )}
                  </button>
                </div>
              </div>

              {!plan && !planLoading && (
                <div className="border border-dashed border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700">Quick Upgrade Commands</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {QUICK_COMMANDS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleGeneratePlan(q)}
                        className="text-left p-3 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg hover:border-blue-300 hover:bg-blue-50/30 cursor-pointer transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {plan && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-blue-700" />
                        AI Plan ({plan.intent.replace('_', ' ')})
                      </span>
                      {plan.requiresServerRestart && (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                          Backend edit — restart server after apply
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {plan.summary}
                    </p>
                    {plan.notes.length > 0 && (
                      <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1">
                        {plan.notes.map((n, idx) => (
                          <li key={idx}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {plan.edits.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-slate-900">
                          Proposed Code Changes ({selectedEditCount}/{plan.edits.length} selected)
                        </h4>
                        <button
                          type="button"
                          onClick={() => void handleApplySelected()}
                          disabled={applying || selectedEditCount === 0}
                          className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          {applying ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Applying...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Apply Selected Changes
                            </>
                          )}
                        </button>
                      </div>

                      {plan.edits.map((edit) => {
                        const checked = Boolean(checkedEditPaths[edit.path]);
                        return (
                          <div
                            key={edit.path}
                            className="border border-slate-200 rounded-xl overflow-hidden"
                          >
                            <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-900 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setCheckedEditPaths((prev) => ({
                                      ...prev,
                                      [edit.path]: e.target.checked,
                                    }))
                                  }
                                  className="rounded border-slate-300 text-emerald-700"
                                />
                                {edit.path}
                              </label>
                              <div className="flex items-center gap-2 text-[11px] font-mono">
                                <span className="text-emerald-700 font-semibold">
                                  +{edit.additions}
                                </span>
                                <span className="text-rose-700 font-semibold">
                                  -{edit.deletions}
                                </span>
                              </div>
                            </div>
                            <div className="px-3.5 py-2 bg-white text-xs text-slate-600 border-b border-slate-100">
                              {edit.reason}
                              {edit.warning && (
                                <span className="ml-2 text-amber-700 font-medium">
                                  ({edit.warning})
                                </span>
                              )}
                            </div>
                            <div className="overflow-x-auto bg-slate-950 text-[11px] font-mono leading-5 max-h-[260px] overflow-y-auto">
                              {edit.diff.map((line, i) => (
                                <div
                                  key={i}
                                  className={`px-3 whitespace-pre flex gap-3 ${
                                    line.type === 'add'
                                      ? 'bg-emerald-950/70 text-emerald-200'
                                      : line.type === 'remove'
                                        ? 'bg-rose-950/70 text-rose-200'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  <span className="select-none w-8 text-right opacity-50 shrink-0">
                                    {line.lineNumberOld ?? ''}
                                  </span>
                                  <span className="select-none w-8 text-right opacity-50 shrink-0">
                                    {line.lineNumberNew ?? ''}
                                  </span>
                                  <span className="select-none w-3 shrink-0">
                                    {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                                  </span>
                                  <span>{line.text}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {plan.skippedEdits.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                      <div className="font-semibold">Skipped proposed edits (could not apply safely):</div>
                      {plan.skippedEdits.map((s, idx) => (
                        <div key={idx} className="font-mono text-[11px]">
                          {s.path}: {s.reason}
                        </div>
                      ))}
                    </div>
                  )}

                  {plan.roadmap.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-900">
                        Recommended Future Upgrade Roadmap
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {plan.roadmap.map((item, idx) => (
                          <div
                            key={idx}
                            className="border border-slate-200 rounded-lg p-3 bg-white space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900">
                                {item.title}
                              </span>
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                  item.priority === 'high'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : item.priority === 'medium'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {item.priority}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 leading-relaxed">
                              {item.impact}
                            </p>
                            {item.targetFiles.length > 0 && (
                              <div className="text-[10px] font-mono text-slate-500 pt-0.5">
                                {item.targetFiles.join(', ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {studioTab === 'editor' && (
            <div className="flex-1 flex flex-col space-y-3">
              {!activeFilePath ? (
                <div className="flex-1 border border-dashed border-slate-200 rounded-xl flex items-center justify-center p-8 text-xs text-slate-500">
                  Select a file from the Project Source Files explorer to inspect or edit it directly.
                </div>
              ) : editorLoading ? (
                <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading {activeFilePath}...
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                        {activeFilePath}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {activeFileReadOnly
                          ? 'Read-only file (inspect only)'
                          : activeFileNeedsRestart
                            ? 'Backend file — restart server after saving'
                            : hasUnsavedChanges
                              ? 'Unsaved edits ready'
                              : 'Matches disk'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!activeFileReadOnly && (
                        <button
                          type="button"
                          onClick={() => void handleSaveManualEdit()}
                          disabled={editorSaving || !hasUnsavedChanges}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          {editorSaving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          Save With Backup
                        </button>
                      )}
                    </div>
                  </div>

                  {!activeFileReadOnly && (
                    <input
                      type="text"
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      placeholder="Optional change note for snapshot history (e.g. Updated branch footer copy)"
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}

                  <textarea
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    readOnly={activeFileReadOnly}
                    spellCheck={false}
                    className="flex-1 min-h-[420px] w-full p-3.5 font-mono text-[12px] leading-5 bg-slate-950 text-slate-100 rounded-xl border border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </>
              )}
            </div>
          )}

          {studioTab === 'history' && (
            <div className="flex-1 space-y-3 overflow-y-auto max-h-[560px]">
              {historyLoading ? (
                <div className="p-6 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading backup snapshots...
                </div>
              ) : snapshots.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-xl p-6 text-xs text-slate-500 text-center">
                  No code backups yet. Every AI apply or manual save automatically creates a
                  rollback snapshot here.
                </div>
              ) : (
                snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-slate-900">{snap.summary}</div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(snap.createdAt).toLocaleString()} · {snap.actorName} ·{' '}
                          {snap.source === 'ai_apply' ? 'AI Upgrade' : 'Manual Edit'}
                        </div>
                      </div>
                      {confirmRollbackId === snap.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleRollback(snap.id)}
                            disabled={rollingBackId === snap.id}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 rounded hover:bg-rose-800 cursor-pointer disabled:opacity-50"
                          >
                            {rollingBackId === snap.id ? 'Restoring...' : 'Confirm Rollback'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRollbackId(null)}
                            className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRollbackId(snap.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Rollback
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-600 flex flex-wrap gap-1.5">
                      {snap.files.map((f) => (
                        <span
                          key={f.path}
                          className="px-1.5 py-0.5 bg-white border border-slate-200 rounded"
                        >
                          {f.path}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
