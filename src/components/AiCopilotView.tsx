import React, { useMemo, useState } from 'react';
import { Bot, CheckCircle2, Code2, Copy, Send, ShieldCheck, Wrench } from 'lucide-react';
import { apiRequest } from '../api/client';
import { getCopilotRoleTier, getCopilotScopeLabel } from '../shared/aiScope';
import type { Branch, User } from '../shared/types';
import { AiCodeStudioPanel } from './AiCodeStudioPanel';

interface CopilotMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  actions?: Array<{ tool: string; summary: string; mutatedDb: boolean }>;
  error?: boolean;
}

const PROMPTS_BY_TIER = {
  hq: [
    'Summarize branch revenue, overdue invoices, and net profit across all branches.',
    'Create a new True 150 Mbps Business Fiber package at PKR 16,500.',
    'Generate 2026-12 monthly invoices for all active regional branches.',
    'List pending NCR connection requests across all branches.',
  ],
  branch: [
    'Summarize my branch customers, revenue, overdue invoices, and open complaints.',
    'List pending NCR connection requests submitted to my branch.',
    'Create a new branch-only 50 Mbps package at PKR 5,500.',
    'Show my branch services summary and suggest an updated description.',
  ],
  staff: [
    'Show open complaints and pending NCR requests in my branch.',
    'List active fiber projects and open sales leads for my branch.',
    'List internet packages available to offer customers in my branch.',
    'Check stock items currently in my branch inventory.',
  ],
  none: [],
};

export const AiCopilotView: React.FC<{
  activeUser: User;
  branches?: Branch[];
  onRefresh: () => Promise<void>;
}> = ({ activeUser, branches = [], onRefresh }) => {
  const tier = getCopilotRoleTier(activeUser.role);
  const activeBranchName = useMemo(() => {
    if (!activeUser.branchId) return null;
    return branches.find((b) => b.id === activeUser.branchId)?.name ?? `Branch #${activeUser.branchId}`;
  }, [activeUser.branchId, branches]);
  const scopeLabel = getCopilotScopeLabel(activeUser.role, activeBranchName);
  const suggestedPrompts = PROMPTS_BY_TIER[tier] ?? [];

  const welcomeText =
    tier === 'hq'
      ? `Ready to oversee all NexGen Telecom branches for ${activeUser.name}. You have HQ-wide visibility over financials, packages, services, branches, invoices, and RADIUS status.`
      : tier === 'branch'
        ? `Ready to assist with ${activeBranchName || 'your branch'} only (${activeUser.name}). Access is strictly isolated to your branch's customers, NCR requests, packages, services, and invoices.`
        : `Ready to assist ${activeUser.name} with read-only operational updates for ${activeBranchName || 'your assigned branch'} (complaints, NCR requests, leads, packages, inventory, and projects). Financial figures and account changes are restricted.`;

  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      id: 1,
      role: 'assistant',
      text: welcomeText,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [mode, setMode] = useState<'operations' | 'code_studio'>('operations');
  const isSuperAdmin = activeUser.role === 'super-admin';

  const sendPrompt = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: CopilotMessage = {
      id: Date.now(),
      role: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiRequest<{
        reply: string;
        actions: Array<{ tool: string; summary: string; mutatedDb: boolean }>;
      }>(
        '/api/ai/manage',
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: trimmed,
            history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          }),
        },
        activeUser.id
      );

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text: res.reply,
          actions: res.actions,
        },
      ]);

      if (res.actions.some((a) => a.mutatedDb)) {
        await onRefresh();
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach AI Copilot.',
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-4">
      {isSuperAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-2 inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('operations')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
              mode === 'operations'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Bot className="w-3.5 h-3.5" /> Operations Copilot
          </button>
          <button
            type="button"
            onClick={() => setMode('code_studio')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
              mode === 'code_studio'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" /> Code Studio & AI Upgrades
          </button>
        </div>
      )}

      {isSuperAdmin && mode === 'code_studio' ? (
        <AiCodeStudioPanel activeUser={activeUser} onRefresh={onRefresh} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Bot className="w-4 h-4 text-blue-700" />
            {tier === 'hq'
              ? 'HQ AI Operations Copilot'
              : tier === 'branch'
                ? 'Branch AI Copilot'
                : 'Staff Operational Copilot'}
          </h2>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-md border bg-slate-50 border-slate-200 text-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{scopeLabel}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {tier === 'hq'
              ? 'Connected server-side across all branches with full operational and financial visibility.'
              : tier === 'branch'
                ? 'Strictly isolated to your assigned branch. Global HQ records and other branches cannot be viewed or modified here.'
                : 'Strictly scoped to read-only field and support records for your assigned branch. Billing and administrative edits are excluded.'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-500">Suggested Prompts</h3>
          {suggestedPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendPrompt(prompt)}
              disabled={loading}
              className="w-full text-left p-3 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex flex-col min-h-[540px]">
        <div className="flex-1 space-y-4 overflow-y-auto max-h-[520px] pr-1">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl p-4 text-sm ${
                m.role === 'user'
                  ? 'ml-auto max-w-[82%] bg-blue-700 text-white'
                  : m.error
                    ? 'bg-red-50 border border-red-200 text-red-800'
                    : 'bg-slate-50 border border-slate-200 text-slate-900'
              }`}
            >
              {m.actions && m.actions.length > 0 && (
                <div className="mb-3 pb-2.5 border-b border-slate-200 space-y-1">
                  {m.actions.map((act, idx) => (
                    <div
                      key={`${act.tool}-${idx}`}
                      className="text-xs text-emerald-800 flex items-center gap-1.5 font-medium"
                    >
                      {act.mutatedDb ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{act.summary}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="whitespace-pre-wrap leading-relaxed font-sans">{m.text}</div>

              {m.role === 'assistant' && !m.error && (
                <div className="mt-2 pt-2 border-t border-slate-200/70 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleCopy(m.id, m.text)}
                    className="text-[11px] text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedId === m.id ? 'Copied' : 'Copy Response'}
                  </button>
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
              Checking records within your portal scope...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="mt-4 pt-4 border-t border-slate-200 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              tier === 'staff'
                ? 'Ask about complaints, NCR requests, leads, or packages...'
                : tier === 'branch'
                  ? 'Ask about your branch operations, packages, or invoices...'
                  : 'Command an operation across NexGen HQ & branches...'
            }
            className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" /> Send
          </button>
        </form>
      </div>
    </div>
      )}
    </div>
  );
};
