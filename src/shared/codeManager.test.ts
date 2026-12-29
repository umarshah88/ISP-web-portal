import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySnippetEdit,
  computeLineDiff,
  doesPathRequireServerRestart,
  isEditableCodePath,
  normalizeRepoRelativePath,
} from './codeManager.ts';

test('normalizeRepoRelativePath rejects traversal, empty, and null-byte paths', () => {
  assert.equal(normalizeRepoRelativePath('src/App.tsx'), 'src/App.tsx');
  assert.equal(normalizeRepoRelativePath('/src\\components\\Button.tsx'), 'src/components/Button.tsx');
  assert.equal(normalizeRepoRelativePath('../.env'), null);
  assert.equal(normalizeRepoRelativePath('src/../../etc/passwd'), null);
  assert.equal(normalizeRepoRelativePath('src/./App.tsx'), null);
  assert.equal(normalizeRepoRelativePath('src/file\0.ts'), null);
  assert.equal(normalizeRepoRelativePath('   '), null);
});

test('isEditableCodePath allows source code and blocks secrets, data, and dependencies', () => {
  assert.deepEqual(isEditableCodePath('src/components/AiCopilotView.tsx'), {
    allowed: true,
    readOnly: false,
    normalized: 'src/components/AiCopilotView.tsx',
  });
  assert.deepEqual(isEditableCodePath('server/aiCopilot.ts'), {
    allowed: true,
    readOnly: false,
    normalized: 'server/aiCopilot.ts',
  });
  assert.deepEqual(isEditableCodePath('hostinger-php-laravel/public_html/api/index.php'), {
    allowed: true,
    readOnly: false,
    normalized: 'hostinger-php-laravel/public_html/api/index.php',
  });
  assert.deepEqual(isEditableCodePath('package.json'), {
    allowed: true,
    readOnly: true,
    normalized: 'package.json',
  });

  // Blocked sensitive / non-source paths
  for (const blocked of [
    '.env',
    '.env.production',
    'data/nexgen-db.json',
    'data/payment-secrets.json',
    'data/whatsapp-secrets.json',
    'data/code-backups/snap-1/meta.json',
    'node_modules/express/index.js',
    'src/my-secret.ts',
    'server/tls.key',
    'server/cert.pem',
    'package-lock.json',
    'server.ts',
    'random.sh',
  ]) {
    assert.equal(isEditableCodePath(blocked).allowed, false, `Expected blocked: ${blocked}`);
  }
});

test('doesPathRequireServerRestart identifies backend and config files', () => {
  assert.equal(doesPathRequireServerRestart('server/aiCopilot.ts'), true);
  assert.equal(doesPathRequireServerRestart('package.json'), true);
  assert.equal(doesPathRequireServerRestart('src/App.tsx'), false);
  assert.equal(doesPathRequireServerRestart('src/shared/geo.ts'), false);
});

test('applySnippetEdit enforces exact unique replacement', () => {
  const src = 'const a = 1;\nconst b = 2;\nconst c = 3;\n';
  const ok = applySnippetEdit(src, 'const b = 2;', 'const b = 20;');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.nextContent, 'const a = 1;\nconst b = 20;\nconst c = 3;\n');
  }

  const missing = applySnippetEdit(src, 'const z = 9;', 'const z = 0;');
  assert.equal(missing.ok, false);

  const dupSrc = 'foo\nbar\nfoo\n';
  const multi = applySnippetEdit(dupSrc, 'foo', 'baz');
  assert.equal(multi.ok, false);
});

test('computeLineDiff counts additions, deletions, and handles unchanged text', () => {
  assert.deepEqual(computeLineDiff('same\nline', 'same\nline'), {
    lines: [],
    additions: 0,
    deletions: 0,
  });

  const diff = computeLineDiff(
    'line 1\nold value\nline 3',
    'line 1\nnew value\nextra line\nline 3'
  );
  assert.equal(diff.additions, 2);
  assert.equal(diff.deletions, 1);
  assert.ok(diff.lines.some((l) => l.type === 'add' && l.text === 'new value'));
  assert.ok(diff.lines.some((l) => l.type === 'remove' && l.text === 'old value'));
});
