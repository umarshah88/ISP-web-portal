export interface CodeDiffLine {
  type: 'context' | 'add' | 'remove';
  lineNumberOld: number | null;
  lineNumberNew: number | null;
  text: string;
}

export interface ProposedCodeEdit {
  path: string;
  reason: string;
  mode: 'replace_snippet' | 'full_file';
  search?: string;
  replace?: string;
  updatedContent?: string;
}

export interface CodeUpgradeRoadmapItem {
  title: string;
  priority: 'high' | 'medium' | 'low';
  impact: string;
  targetFiles: string[];
}

export interface AiCodePlanResponse {
  summary: string;
  intent: 'feature_update' | 'refactor' | 'bugfix' | 'upgrade_guidance';
  requiresServerRestart: boolean;
  edits: Array<{
    path: string;
    reason: string;
    oldContent: string;
    newContent: string;
    additions: number;
    deletions: number;
    diff: CodeDiffLine[];
    warning?: string;
  }>;
  skippedEdits: Array<{ path: string; reason: string }>;
  roadmap: CodeUpgradeRoadmapItem[];
  notes: string[];
}

const ALLOWED_ROOT_PREFIXES = [
  'src/',
  'server/',
  'hostinger-php-laravel/public_html/api/',
  'hostinger-php-laravel/database/',
];

const ALLOWED_EXACT_FILES = new Set(['index.html', 'package.json']);
const READ_ONLY_EXACT_FILES = new Set(['package.json']);

const ALLOWED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.css',
  '.html',
  '.json',
  '.php',
  '.sql',
]);

const BLOCKED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.aistudio',
  '.playwright-cli',
  'dist',
  'data',
  'storage',
  'secrets',
]);

const BLOCKED_NAME_PATTERNS = [
  /^\.env/i,
  /secret/i,
  /credential/i,
  /private/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.sqlite/i,
  /\.db$/i,
  /package-lock\.json$/i,
  /bun\.lock/i,
  /yarn\.lock$/i,
  /nexgen-db\.json$/i,
];

export function normalizeRepoRelativePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return null;
  return parts.join('/');
}

export function isEditableCodePath(rawPath: string): {
  allowed: boolean;
  readOnly: boolean;
  normalized: string | null;
  reason?: string;
} {
  const normalized = normalizeRepoRelativePath(rawPath);
  if (!normalized) {
    return { allowed: false, readOnly: true, normalized: null, reason: 'Invalid path format.' };
  }

  const segments = normalized.split('/');
  const fileName = segments[segments.length - 1];

  for (const seg of segments) {
    if (BLOCKED_SEGMENTS.has(seg.toLowerCase())) {
      return {
        allowed: false,
        readOnly: true,
        normalized,
        reason: `Directory "${seg}" is protected and cannot be accessed.`,
      };
    }
  }

  for (const pat of BLOCKED_NAME_PATTERNS) {
    if (pat.test(fileName)) {
      return {
        allowed: false,
        readOnly: true,
        normalized,
        reason: `File "${fileName}" is protected and cannot be accessed.`,
      };
    }
  }

  const dotIdx = fileName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      allowed: false,
      readOnly: true,
      normalized,
      reason: `File extension "${ext || '(none)'}" is not editable.`,
    };
  }

  if (ALLOWED_EXACT_FILES.has(normalized)) {
    return {
      allowed: true,
      readOnly: READ_ONLY_EXACT_FILES.has(normalized),
      normalized,
    };
  }

  const matchesPrefix = ALLOWED_ROOT_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  if (!matchesPrefix) {
    return {
      allowed: false,
      readOnly: true,
      normalized,
      reason: 'Path is outside the allowed application source directories.',
    };
  }

  return { allowed: true, readOnly: false, normalized };
}

export function doesPathRequireServerRestart(normalizedPath: string): boolean {
  return (
    normalizedPath.startsWith('server/') ||
    normalizedPath === 'server.ts' ||
    normalizedPath === 'package.json'
  );
}

export function applySnippetEdit(
  source: string,
  search: string,
  replace: string
): { ok: true; nextContent: string } | { ok: false; error: string } {
  if (!search) {
    return { ok: false, error: 'Search snippet cannot be empty.' };
  }
  const firstIdx = source.indexOf(search);
  if (firstIdx === -1) {
    return { ok: false, error: 'Target snippet was not found in the current file.' };
  }
  const secondIdx = source.indexOf(search, firstIdx + search.length);
  if (secondIdx !== -1) {
    return {
      ok: false,
      error: 'Target snippet matched multiple places; provide more surrounding context.',
    };
  }
  const nextContent =
    source.slice(0, firstIdx) + replace + source.slice(firstIdx + search.length);
  return { ok: true, nextContent };
}

/**
 * Computes a clean, compact line diff with 2 lines of surrounding context
 * using a bounded LCS algorithm safe for UI previewing.
 */
export function computeLineDiff(
  oldText: string,
  newText: string,
  contextLines = 2
): { lines: CodeDiffLine[]; additions: number; deletions: number } {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  if (oldText === newText) {
    return { lines: [], additions: 0, deletions: 0 };
  }

  // Fast trim common prefix and suffix to keep DP matrix tiny even on large files
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const raw: CodeDiffLine[] = [];
  let additions = 0;
  let deletions = 0;

  const ctxStart = Math.max(0, prefix - contextLines);
  for (let i = ctxStart; i < prefix; i++) {
    raw.push({ type: 'context', lineNumberOld: i + 1, lineNumberNew: i + 1, text: a[i] });
  }

  const maxMatrixCells = 400_000;
  if (midA.length * midB.length <= maxMatrixCells) {
    const m = midA.length;
    const n = midB.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        raw.push({
          type: 'context',
          lineNumberOld: prefix + i + 1,
          lineNumberNew: prefix + j + 1,
          text: midA[i],
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        raw.push({
          type: 'remove',
          lineNumberOld: prefix + i + 1,
          lineNumberNew: null,
          text: midA[i],
        });
        deletions++;
        i++;
      } else {
        raw.push({
          type: 'add',
          lineNumberOld: null,
          lineNumberNew: prefix + j + 1,
          text: midB[j],
        });
        additions++;
        j++;
      }
    }
    while (i < m) {
      raw.push({
        type: 'remove',
        lineNumberOld: prefix + i + 1,
        lineNumberNew: null,
        text: midA[i],
      });
      deletions++;
      i++;
    }
    while (j < n) {
      raw.push({
        type: 'add',
        lineNumberOld: null,
        lineNumberNew: prefix + j + 1,
        text: midB[j],
      });
      additions++;
      j++;
    }
  } else {
    for (let i = 0; i < midA.length; i++) {
      raw.push({
        type: 'remove',
        lineNumberOld: prefix + i + 1,
        lineNumberNew: null,
        text: midA[i],
      });
      deletions++;
    }
    for (let j = 0; j < midB.length; j++) {
      raw.push({
        type: 'add',
        lineNumberOld: null,
        lineNumberNew: prefix + j + 1,
        text: midB[j],
      });
      additions++;
    }
  }

  const ctxEnd = Math.min(a.length, a.length - suffix + contextLines);
  const newSuffixStart = b.length - suffix;
  for (let k = 0; k < ctxEnd - (a.length - suffix); k++) {
    raw.push({
      type: 'context',
      lineNumberOld: a.length - suffix + k + 1,
      lineNumberNew: newSuffixStart + k + 1,
      text: a[a.length - suffix + k],
    });
  }

  // Cap total lines sent back to the browser
  const capped = raw.length > 400 ? raw.slice(0, 400) : raw;
  return { lines: capped, additions, deletions };
}
