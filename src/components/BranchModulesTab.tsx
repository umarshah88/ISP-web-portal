import React, { useEffect, useState } from 'react';
import { Check, Layers, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api/client';
import { ALL_BRANCH_MODULE_KEYS, ALL_BRANCH_MODULES } from '../shared/ispRules';
import type { Branch, BranchModuleKey, User } from '../shared/types';

const CORE_BILLING_MODULES: BranchModuleKey[] = [
  'customers',
  'invoices',
  'packages',
  'complaints',
];

export const BranchModulesTab: React.FC<{
  activeUser: User;
  branches: Branch[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches, onRefresh }) => {
  const [selectedBranchId, setSelectedBranchId] = useState<number>(
    branches.find((b) => b.code !== 'MAIN')?.id ?? branches[0]?.id ?? 1
  );
  const selectedBranch =
    branches.find((b) => b.id === selectedBranchId) ?? branches[0] ?? null;

  const [draftModules, setDraftModules] = useState<BranchModuleKey[]>(
    selectedBranch?.allowedModules ?? [...ALL_BRANCH_MODULE_KEYS]
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (selectedBranch) {
      setDraftModules(
        Array.isArray(selectedBranch.allowedModules)
          ? [...selectedBranch.allowedModules]
          : [...ALL_BRANCH_MODULE_KEYS]
      );
    }
  }, [selectedBranchId, branches]);

  if (activeUser.role !== 'super-admin' || !selectedBranch) {
    return null;
  }

  const toggleModule = (key: BranchModuleKey) => {
    setNotice(null);
    setDraftModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const applyPreset = (preset: BranchModuleKey[]) => {
    setNotice(null);
    setDraftModules([...preset]);
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const updated = await apiRequest<Branch>(
        `/api/branches/${selectedBranch.id}/modules`,
        {
          method: 'PATCH',
          body: JSON.stringify({ allowedModules: draftModules }),
        },
        activeUser.id
      );
      setNotice({
        type: 'success',
        text: `Updated ${updated.name} module access (${updated.allowedModules.length} of ${ALL_BRANCH_MODULES.length} active).`,
      });
      await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: (err as Error).message || 'Failed to update branch module access.',
      });
    } finally {
      setSaving(false);
    }
  };

  const hasChanges =
    JSON.stringify([...draftModules].sort()) !==
    JSON.stringify([...(selectedBranch.allowedModules ?? ALL_BRANCH_MODULE_KEYS)].sort());

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-700" />
              Branch Module Permissions (Super Admin Command)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enable or revoke operational modules per branch office. Disabled modules are hidden in /manager and /staff portals and blocked on backend APIs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => applyPreset(ALL_BRANCH_MODULE_KEYS)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              Allow All ({ALL_BRANCH_MODULES.length})
            </button>
            <button
              type="button"
              onClick={() => applyPreset(CORE_BILLING_MODULES)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              Core Billing Only
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset(selectedBranch.allowedModules ?? ALL_BRANCH_MODULE_KEYS)
              }
              disabled={!hasChanges}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </div>
        </div>

        {/* Branch Selector Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {branches.map((branch) => {
            const count = branch.allowedModules?.length ?? ALL_BRANCH_MODULES.length;
            const isSelected = branch.id === selectedBranch.id;
            return (
              <button
                key={branch.id}
                type="button"
                onClick={() => {
                  setNotice(null);
                  setSelectedBranchId(branch.id);
                }}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/50'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900 truncate">
                    {branch.name}
                  </span>
                  <span className="font-mono text-xs text-slate-500 shrink-0">
                    {branch.prefix}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-slate-500 flex items-center justify-between">
                  <span>{branch.city}</span>
                  <span className="font-mono tabular-nums text-slate-700 font-medium">
                    {count} / {ALL_BRANCH_MODULES.length} active
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Module Checkboxes Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              Configuring: <strong className="text-slate-900">{selectedBranch.name}</strong> · Overview home is always enabled
            </span>
            <span className="font-mono tabular-nums text-slate-700">
              {draftModules.length} / {ALL_BRANCH_MODULES.length} selected
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {ALL_BRANCH_MODULES.map((mod) => {
              const enabled = draftModules.includes(mod.key);
              return (
                <label
                  key={mod.key}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    enabled
                      ? 'border-blue-300 bg-blue-50/40'
                      : 'border-slate-200 bg-slate-50/60 opacity-80 hover:opacity-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={() => toggleModule(mod.key)}
                    className="sr-only"
                  />
                  <span
                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      enabled
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    {enabled && <Check className="w-3 h-3" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">{mod.label}</div>
                    <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                      {mod.description}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
          <p className="text-xs text-slate-500">
            Changes apply immediately to active sessions on <code className="font-mono">/manager</code> and <code className="font-mono">/staff</code>.
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving Access...' : 'Save Module Access'}
          </button>
        </div>
      </div>
    </div>
  );
};
