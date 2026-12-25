import React, { useState } from 'react';
import { Bot, CheckCircle2, Copy, Send, Wrench } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { User } from '../shared/types';

interface CopilotMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  actions?: Array<{ tool: string; summary: string; mutatedDb: boolean }>;
  error?: boolean;
}

const SUGGESTED_PROMPTS = [
  'Summarize branch revenue, overdue invoices, and net profit across all branches.',
  'Create a new True 150 Mbps Business Fiber package at PKR 16,500.',
  'Generate 2026-12 monthly invoices for all active regional branches.',
  'Write a complete Express/Laravel JazzCash callback signature verification upgrade snippet for NexGen.',
];

export const AiCopilotView: React.FC<{
  activeUser: User;
  onRefresh: () => Promise<void>;
}> = ({ activeUser, onRefresh }) => {
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      id: 1,
      role: 'assistant',
      text: `Ready to manage NexGen Telecom operations for ${activeUser.name} (${activeUser.role}). I can inspect live branch metrics, create packages or branches, generate monthly invoices, toggle RADIUS status, or draft full code upgrades for your platform.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Bot className="w-4 h-4 text-blue-700" />
            AI Management & Upgrade Copilot
          </h2>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
            Connected server-side to live branch data and tool execution. Ask it to audit
            financials, issue branch invoices, adjust RADIUS accounts, or write code upgrades
            for future modules.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-500">Quick Operations & Upgrades</h3>
          {SUGGESTED_PROMPTS.map((prompt) => (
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
              Inspecting branch records and formulating response...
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
            placeholder="Command an operation or request a platform code upgrade..."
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
  );
};
