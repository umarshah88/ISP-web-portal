import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  applySnippetEdit,
  computeLineDiff,
  doesPathRequireServerRestart,
  isEditableCodePath,
  type AiCodePlanResponse,
  type CodeUpgradeRoadmapItem,
} from '../src/shared/codeManager.ts';
import { appendAudit, readDb, writeDb } from './db.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const BACKUP_ROOT = path.resolve(WORKSPACE_ROOT, 'data', 'code-backups');
const MAX_EDITABLE_BYTES = 350_000;
const MAX_CONTEXT_FILES = 6;
const MAX_CONTEXT_CHARS_PER_FILE = 28_000;
const MAX_APPLY_FILES = 12;

export interface RepoFileEntry {
  path: string;
  sizeBytes: number;
  readOnly: boolean;
  category: 'frontend' | 'shared' | 'backend' | 'hostinger-php' | 'database' | 'config';
}

export interface CodeSnapshotMeta {
  id: string;
  createdAt: string;
  actorName: string;
  summary: string;
  source: 'ai_apply' | 'manual_edit' | 'rollback';
  files: Array<{ path: string; existedBefore: boolean; backupKey: string }>;
}

function classifyCategory(relPath: string): RepoFileEntry['category'] {
  if (relPath.startsWith('src/shared/')) return 'shared';
  if (relPath.startsWith('src/')) return 'frontend';
  if (relPath.startsWith('server/')) return 'backend';
  if (relPath.startsWith('hostinger-php-laravel/public_html/api/')) return 'hostinger-php';
  if (relPath.startsWith('hostinger-php-laravel/database/')) return 'database';
  return 'config';
}

/**
 * Resolves a validated relative path strictly inside WORKSPACE_ROOT and rejects symlinks escaping root.
 */
function resolveSafeFile(
  rawPath: string,
  requireWritable: boolean
): { ok: true; fullPath: string; normalized: string; readOnly: boolean } | { ok: false; error: string } {
  const check = isEditableCodePath(rawPath);
  if (!check.allowed || !check.normalized) {
    return { ok: false, error: check.reason || 'Path is not allowed.' };
  }
  if (requireWritable && check.readOnly) {
    return { ok: false, error: `File "${check.normalized}" is read-only from the portal.` };
  }
  const fullPath = path.resolve(WORKSPACE_ROOT, check.normalized);
  if (!fullPath.startsWith(WORKSPACE_ROOT + path.sep)) {
    return { ok: false, error: 'Path escapes application directory.' };
  }
  try {
    if (fs.existsSync(fullPath)) {
      const real = fs.realpathSync(fullPath);
      const realRoot = fs.realpathSync(WORKSPACE_ROOT);
      if (!real.startsWith(realRoot + path.sep)) {
        return { ok: false, error: 'Symlink escapes application directory.' };
      }
    } else {
      const parentDir = path.dirname(fullPath);
      if (fs.existsSync(parentDir)) {
        const realParent = fs.realpathSync(parentDir);
        const realRoot = fs.realpathSync(WORKSPACE_ROOT);
        if (!realParent.startsWith(realRoot + path.sep)) {
          return { ok: false, error: 'Parent directory symlink escapes application directory.' };
        }
      }
    }
  } catch {
    return { ok: false, error: 'Unable to verify file path.' };
  }
  return { ok: true, fullPath, normalized: check.normalized, readOnly: check.readOnly };
}

export function listEditableFiles(): RepoFileEntry[] {
  const results: RepoFileEntry[] = [];
  const roots = [
    'src',
    'server',
    'hostinger-php-laravel/public_html/api',
    'hostinger-php-laravel/database',
  ];

  const walk = (absDir: string) => {
    if (!fs.existsSync(absDir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(absDir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const rel = path.relative(WORKSPACE_ROOT, abs).replace(/\\/g, '/');
        const check = isEditableCodePath(rel);
        if (!check.allowed || !check.normalized) continue;
        const stat = fs.statSync(abs);
        if (stat.size > MAX_EDITABLE_BYTES) continue;
        results.push({
          path: check.normalized,
          sizeBytes: stat.size,
          readOnly: check.readOnly,
          category: classifyCategory(check.normalized),
        });
      }
    }
  };

  for (const exact of ['index.html', 'package.json']) {
    const abs = path.resolve(WORKSPACE_ROOT, exact);
    if (fs.existsSync(abs)) {
      const check = isEditableCodePath(exact);
      if (check.allowed && check.normalized) {
        results.push({
          path: check.normalized,
          sizeBytes: fs.statSync(abs).size,
          readOnly: check.readOnly,
          category: 'config',
        });
      }
    }
  }

  for (const r of roots) {
    walk(path.resolve(WORKSPACE_ROOT, r));
  }

  return results.sort((a, b) => a.path.localeCompare(b.path));
}

export function readEditableFile(rawPath: string): {
  path: string;
  content: string;
  sizeBytes: number;
  readOnly: boolean;
  requiresServerRestart: boolean;
} {
  const safe = resolveSafeFile(rawPath, false);
  if (!safe.ok) throw new Error(safe.error);
  if (!fs.existsSync(safe.fullPath) || !fs.statSync(safe.fullPath).isFile()) {
    throw new Error(`File "${safe.normalized}" not found.`);
  }
  const stat = fs.statSync(safe.fullPath);
  if (stat.size > MAX_EDITABLE_BYTES) {
    throw new Error(`File "${safe.normalized}" exceeds the ${Math.round(MAX_EDITABLE_BYTES / 1000)}KB editor limit.`);
  }
  const content = fs.readFileSync(safe.fullPath, 'utf8');
  return {
    path: safe.normalized,
    content,
    sizeBytes: stat.size,
    readOnly: safe.readOnly,
    requiresServerRestart: doesPathRequireServerRestart(safe.normalized),
  };
}

function createSnapshot(
  actorName: string,
  summary: string,
  source: CodeSnapshotMeta['source'],
  fileEntries: Array<{ normalized: string; fullPath: string }>
): CodeSnapshotMeta {
  const id = `snap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const snapDir = path.resolve(BACKUP_ROOT, id);
  fs.mkdirSync(snapDir, { recursive: true, mode: 0o700 });

  const files: CodeSnapshotMeta['files'] = [];
  for (const entry of fileEntries) {
    const backupKey = crypto.createHash('sha256').update(entry.normalized).digest('hex').slice(0, 24) + '.bak';
    const existedBefore = fs.existsSync(entry.fullPath);
    if (existedBefore) {
      fs.copyFileSync(entry.fullPath, path.resolve(snapDir, backupKey));
    }
    files.push({ path: entry.normalized, existedBefore, backupKey });
  }

  const meta: CodeSnapshotMeta = {
    id,
    createdAt: new Date().toISOString(),
    actorName,
    summary: summary.slice(0, 240),
    source,
    files,
  };
  fs.writeFileSync(path.resolve(snapDir, 'meta.json'), JSON.stringify(meta, null, 2), { mode: 0o600 });
  return meta;
}

export function listSnapshots(): CodeSnapshotMeta[] {
  if (!fs.existsSync(BACKUP_ROOT)) return [];
  const items: CodeSnapshotMeta[] = [];
  for (const name of fs.readdirSync(BACKUP_ROOT)) {
    if (!/^snap-\d+-[a-f0-9]+$/.test(name)) continue;
    const metaPath = path.resolve(BACKUP_ROOT, name, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CodeSnapshotMeta;
      if (meta && meta.id && Array.isArray(meta.files)) {
        items.push(meta);
      }
    } catch {
      // skip corrupt snapshot metadata
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 40);
}

export function applyCodeEdits(params: {
  edits: Array<{ path: string; newContent: string }>;
  summary: string;
  actorName: string;
  source: 'ai_apply' | 'manual_edit';
}): {
  snapshotId: string;
  appliedPaths: string[];
  requiresServerRestart: boolean;
} {
  if (!Array.isArray(params.edits) || params.edits.length === 0) {
    throw new Error('No file edits provided.');
  }
  if (params.edits.length > MAX_APPLY_FILES) {
    throw new Error(`Maximum ${MAX_APPLY_FILES} files can be applied at once.`);
  }

  const validated: Array<{ normalized: string; fullPath: string; newContent: string }> = [];
  const seen = new Set<string>();
  for (const edit of params.edits) {
    const safe = resolveSafeFile(edit.path, true);
    if (!safe.ok) throw new Error(`${edit.path}: ${safe.error}`);
    if (seen.has(safe.normalized)) continue;
    seen.add(safe.normalized);
    if (typeof edit.newContent !== 'string') {
      throw new Error(`${safe.normalized}: content must be text.`);
    }
    if (Buffer.byteLength(edit.newContent, 'utf8') > MAX_EDITABLE_BYTES) {
      throw new Error(`${safe.normalized}: exceeds max editable file size.`);
    }
    validated.push({ normalized: safe.normalized, fullPath: safe.fullPath, newContent: edit.newContent });
  }

  const snapshot = createSnapshot(
    params.actorName,
    params.summary,
    params.source,
    validated.map((v) => ({ normalized: v.normalized, fullPath: v.fullPath }))
  );

  for (const v of validated) {
    fs.mkdirSync(path.dirname(v.fullPath), { recursive: true });
    fs.writeFileSync(v.fullPath, v.newContent, 'utf8');
  }

  const db = readDb();
  appendAudit(db, {
    branchId: null,
    actorName: params.actorName,
    actorRole: 'super-admin',
    action: params.source === 'ai_apply' ? 'AI_CODE_APPLY' : 'MANUAL_CODE_EDIT',
    entityType: 'branch',
    entityId: snapshot.id,
    details: `${params.summary} (${validated.map((v) => v.normalized).join(', ')})`,
  });
  writeDb(db);

  return {
    snapshotId: snapshot.id,
    appliedPaths: validated.map((v) => v.normalized),
    requiresServerRestart: validated.some((v) => doesPathRequireServerRestart(v.normalized)),
  };
}

export function rollbackSnapshot(params: {
  snapshotId: string;
  actorName: string;
}): { restoredPaths: string[]; requiresServerRestart: boolean } {
  if (!/^snap-\d+-[a-f0-9]+$/.test(params.snapshotId)) {
    throw new Error('Invalid snapshot ID.');
  }
  const snapDir = path.resolve(BACKUP_ROOT, params.snapshotId);
  if (!snapDir.startsWith(BACKUP_ROOT + path.sep) || !fs.existsSync(snapDir)) {
    throw new Error('Snapshot not found.');
  }
  const metaPath = path.resolve(snapDir, 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CodeSnapshotMeta;
  const restoredPaths: string[] = [];

  for (const f of meta.files) {
    const safe = resolveSafeFile(f.path, true);
    if (!safe.ok) continue;
    if (f.existedBefore) {
      const bakPath = path.resolve(snapDir, path.basename(f.backupKey));
      if (bakPath.startsWith(snapDir + path.sep) && fs.existsSync(bakPath)) {
        fs.mkdirSync(path.dirname(safe.fullPath), { recursive: true });
        fs.copyFileSync(bakPath, safe.fullPath);
        restoredPaths.push(safe.normalized);
      }
    } else if (fs.existsSync(safe.fullPath)) {
      fs.unlinkSync(safe.fullPath);
      restoredPaths.push(safe.normalized);
    }
  }

  const db = readDb();
  appendAudit(db, {
    branchId: null,
    actorName: params.actorName,
    actorRole: 'super-admin',
    action: 'CODE_ROLLBACK',
    entityType: 'branch',
    entityId: params.snapshotId,
    details: `Rolled back ${restoredPaths.length} file(s): ${restoredPaths.join(', ')}`,
  });
  writeDb(db);

  return {
    restoredPaths,
    requiresServerRestart: restoredPaths.some((p) => doesPathRequireServerRestart(p)),
  };
}

function selectAutoContextFiles(prompt: string, allFiles: RepoFileEntry[]): string[] {
  const lower = prompt.toLowerCase();
  const scored = allFiles
    .filter((f) => !f.readOnly && f.sizeBytes < 120_000)
    .map((f) => {
      const name = path.basename(f.path).toLowerCase();
      let score = 0;
      if (lower.includes(name) || lower.includes(f.path.toLowerCase())) score += 100;
      const words = lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
      for (const w of words) {
        if (f.path.toLowerCase().includes(w)) score += 6;
      }
      if (lower.includes('invoice') || lower.includes('receipt') || lower.includes('print')) {
        if (f.path.includes('Invoice') || f.path.includes('billing')) score += 12;
      }
      if (lower.includes('map') || lower.includes('branch') || lower.includes('gps')) {
        if (f.path.includes('BranchLocation') || f.path.includes('geo.ts') || f.path.includes('Map')) score += 12;
      }
      if (lower.includes('payment') || lower.includes('jazzcash') || lower.includes('easypaisa')) {
        if (f.path.includes('payment')) score += 12;
      }
      if (lower.includes('whatsapp') || lower.includes('reminder')) {
        if (f.path.includes('WhatsApp') || f.path.includes('billingAutomation')) score += 12;
      }
      if (lower.includes('ai') || lower.includes('copilot')) {
        if (f.path.includes('AiCopilot') || f.path.includes('aiScope')) score += 10;
      }
      if (f.path === 'src/shared/types.ts') score += 3;
      return { path: f.path, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return scored.map((s) => s.path);
}

export async function generateAiCodePlan(params: {
  prompt: string;
  selectedPaths?: string[];
  actorName: string;
}): Promise<AiCodePlanResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Check your API key in Settings > Secrets to use AI Code Studio.'
    );
  }

  const allFiles = listEditableFiles();
  const requested = Array.isArray(params.selectedPaths)
    ? params.selectedPaths.filter((p) => typeof p === 'string').slice(0, MAX_CONTEXT_FILES)
    : [];
  const contextPaths =
    requested.length > 0 ? requested : selectAutoContextFiles(params.prompt, allFiles);

  const loadedFiles = new Map<string, string>();
  const contextBlocks: string[] = [];
  for (const rawP of contextPaths) {
    try {
      const file = readEditableFile(rawP);
      loadedFiles.set(file.path, file.content);
      const snippet =
        file.content.length > MAX_CONTEXT_CHARS_PER_FILE
          ? `${file.content.slice(0, MAX_CONTEXT_CHARS_PER_FILE)}\n/* ... truncated (${file.content.length} chars total) ... */`
          : file.content;
      contextBlocks.push(`=== FILE: ${file.path} ===\n${snippet}`);
    } catch {
      // skip unreadable/disallowed files
    }
  }

  const fileInventory = allFiles
    .slice(0, 90)
    .map((f) => `${f.path}${f.readOnly ? ' (read-only)' : ''}`)
    .join('\n');

  const systemInstruction = `You are the Senior Principal Software Engineer embedded inside the NexGen Telecommunication Pvt Ltd Super Admin Code Studio.
Your job is to interpret natural-language engineering commands and produce:
1. A clear summary of the planned change or architectural answer.
2. Concrete, safe, minimal code edits using exact search/replace snippets against the provided files (OR upgrade guidance with empty edits if the user only asked for advice/roadmap).
3. A prioritized future upgrade roadmap grounded in the real project structure.

CRITICAL RULES:
- Only propose edits to writable files included in the PROVIDED FILE CONTENTS below (never invent missing file contents).
- For every edit, copy the "search" snippet EXACTLY verbatim (including indentation and newlines) from the provided file so it matches uniquely once.
- Keep edits minimal, typed with TypeScript, and aligned with Tailwind CSS and existing conventions.
- Never hardcode API keys, credentials, or shell commands.
- Never remove authentication or branch-isolation checks.
- If the request needs a file that was not attached, explain which file the Super Admin should select in the File Explorer inside "notes", and keep edits minimal/empty rather than guessing.
- Never mention or touch .env, data/, node_modules/, or secret files.`;

  const userInput = `SUPER ADMIN COMMAND:
${params.prompt}

PROJECT FILE INVENTORY:
${fileInventory}

PROVIDED FILE CONTENTS:
${contextBlocks.length > 0 ? contextBlocks.join('\n\n') : '(No specific files attached — provide architectural guidance, roadmap, and tell the operator which files to select to generate exact patches.)'}`;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: userInput,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Plain-English summary of the plan or answer.' },
          intent: {
            type: 'string',
            enum: ['feature_update', 'refactor', 'bugfix', 'upgrade_guidance'],
          },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                reason: { type: 'string' },
                search: { type: 'string', description: 'Exact verbatim snippet to replace.' },
                replace: { type: 'string', description: 'Replacement snippet.' },
              },
              required: ['path', 'reason', 'search', 'replace'],
            },
          },
          roadmap: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                impact: { type: 'string' },
                targetFiles: { type: 'array', items: { type: 'string' } },
              },
              required: ['title', 'priority', 'impact', 'targetFiles'],
            },
          },
          notes: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['summary', 'intent', 'edits', 'roadmap', 'notes'],
      },
    },
  });

  const rawJson = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(rawJson) as {
    summary?: string;
    intent?: AiCodePlanResponse['intent'];
    edits?: Array<{ path: string; reason: string; search: string; replace: string }>;
    roadmap?: CodeUpgradeRoadmapItem[];
    notes?: string[];
  };

  const validEdits: AiCodePlanResponse['edits'] = [];
  const skippedEdits: AiCodePlanResponse['skippedEdits'] = [];

  for (const proposed of parsed.edits ?? []) {
    const safe = resolveSafeFile(proposed.path, true);
    if (!safe.ok) {
      skippedEdits.push({ path: proposed.path, reason: safe.error });
      continue;
    }
    const oldContent = loadedFiles.get(safe.normalized) ?? (fs.existsSync(safe.fullPath) ? fs.readFileSync(safe.fullPath, 'utf8') : null);
    if (oldContent === null) {
      skippedEdits.push({ path: safe.normalized, reason: 'File was not found in workspace.' });
      continue;
    }
    const applied = applySnippetEdit(oldContent, proposed.search || '', proposed.replace ?? '');
    if (!applied.ok) {
      skippedEdits.push({ path: safe.normalized, reason: applied.error });
      continue;
    }
    if (applied.nextContent === oldContent) {
      skippedEdits.push({ path: safe.normalized, reason: 'Edit produced no changes.' });
      continue;
    }
    const diffResult = computeLineDiff(oldContent, applied.nextContent, 2);
    validEdits.push({
      path: safe.normalized,
      reason: proposed.reason || 'Proposed improvement',
      oldContent,
      newContent: applied.nextContent,
      additions: diffResult.additions,
      deletions: diffResult.deletions,
      diff: diffResult.lines,
      warning: doesPathRequireServerRestart(safe.normalized)
        ? 'Backend file — restart server after applying to load changes.'
        : undefined,
    });
  }

  const db = readDb();
  appendAudit(db, {
    branchId: null,
    actorName: params.actorName,
    actorRole: 'super-admin',
    action: 'AI_CODE_PLAN',
    entityType: 'branch',
    entityId: parsed.intent || 'upgrade_guidance',
    details: `AI Code plan for "${params.prompt.slice(0, 80)}" (${validEdits.length} diff(s), ${skippedEdits.length} skipped)`,
  });
  writeDb(db);

  return {
    summary: parsed.summary || 'Analysis completed.',
    intent: parsed.intent || 'upgrade_guidance',
    requiresServerRestart: validEdits.some((e) => doesPathRequireServerRestart(e.path)),
    edits: validEdits,
    skippedEdits,
    roadmap: Array.isArray(parsed.roadmap) ? parsed.roadmap.slice(0, 8) : [],
    notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, 10) : [],
  };
}
