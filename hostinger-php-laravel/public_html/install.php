<?php
/**
 * NexGen ISP Platform — Hostinger Shared Hosting PHP 8.1+ Install Wizard
 * Upload to public_html/install.php. Locks itself with storage/install.lock when complete.
 * Delete this file after installation finishes.
 */
declare(strict_types=1);
session_start();

$rootDir = __DIR__;
$storageDir = $rootDir . '/storage';
$lockFile = $storageDir . '/install.lock';
$configFile = $rootDir . '/config.php';
$schemaFile = $rootDir . '/database/schema.sql';

if (!isset($_SESSION['install_csrf'])) {
    $_SESSION['install_csrf'] = bin2hex(random_bytes(32));
}
$csrf = $_SESSION['install_csrf'];

function h(string $v): string {
    return htmlspecialchars($v, ENT_QUOTES, 'UTF-8');
}

function runChecks(string $rootDir, string $storageDir, string $schemaFile): array {
    $checks = [];
    $checks[] = [
        'label' => 'PHP Version (>= 8.1)',
        'ok' => version_compare(PHP_VERSION, '8.1.0', '>='),
        'required' => true,
        'detail' => 'Running PHP ' . PHP_VERSION,
    ];
    foreach (['pdo', 'pdo_mysql', 'json', 'mbstring', 'openssl', 'curl'] as $ext) {
        $checks[] = [
            'label' => 'PHP Extension: ' . $ext,
            'ok' => extension_loaded($ext),
            'required' => $ext !== 'curl',
            'detail' => extension_loaded($ext) ? 'Loaded' : 'Enable in Hostinger hPanel -> PHP Configuration',
        ];
    }
    $checks[] = [
        'label' => 'Writable Root Directory (for config.php)',
        'ok' => is_writable($rootDir),
        'required' => true,
        'detail' => is_writable($rootDir) ? 'Writable' : 'Set chmod 755 on public_html/',
    ];
    if (!is_dir($storageDir)) {
        @mkdir($storageDir, 0755, true);
    }
    $checks[] = [
        'label' => 'Writable storage/ Directory (for install.lock)',
        'ok' => is_dir($storageDir) && is_writable($storageDir),
        'required' => true,
        'detail' => is_writable($storageDir) ? 'Writable' : 'Create storage/ with chmod 755',
    ];
    $checks[] = [
        'label' => 'MySQL Schema File (database/schema.sql)',
        'ok' => is_file($schemaFile),
        'required' => true,
        'detail' => is_file($schemaFile) ? 'Found (' . number_format((int) filesize($schemaFile)) . ' bytes)' : 'Upload database/schema.sql',
    ];
    return $checks;
}

if (is_file($lockFile)) {
    http_response_code(403);
    ?>
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Installer Locked — NexGen ISP</title>
      <style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;max-width:480px;padding:32px;text-align:center}.btn{display:inline-block;margin-top:16px;padding:10px 18px;background:#0f172a;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px}</style>
    </head>
    <body>
      <div class="card">
        <h2>Installation Already Completed</h2>
        <p style="color:#475569;font-size:14px">This installer is locked by <code>storage/install.lock</code> to protect your database and Super Admin account. Delete <code>install.php</code> from Hostinger File Manager for extra security.</p>
        <a class="btn" href="/">Open Website</a>
      </div>
    </body>
    </html>
    <?php
    exit;
}

$checks = runChecks($rootDir, $storageDir, $schemaFile);
$allRequiredOk = true;
foreach ($checks as $c) {
    if ($c['required'] && !$c['ok']) $allRequiredOk = false;
}

$error = '';
$success = false;
$form = [
    'db_host' => 'localhost',
    'db_port' => '3306',
    'db_name' => '',
    'db_user' => '',
    'db_pass' => '',
    'admin_name' => 'Central HQ Super Admin',
    'admin_email' => '',
    'firebase_web_api_key' => '',
    'adsense_client_id' => 'ca-pub-4669817102911822',
];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($csrf, (string) ($_POST['csrf'] ?? ''))) {
        $error = 'Security token mismatch. Please reload and try again.';
    } elseif (!$allRequiredOk) {
        $error = 'Fix all required server/permission checks before installing.';
    } else {
        foreach (array_keys($form) as $k) {
            $form[$k] = trim((string) ($_POST[$k] ?? ''));
        }
        $adminPass = (string) ($_POST['admin_password'] ?? '');
        $dbPort = (int) ($form['db_port'] ?: 3306);

        if ($form['db_host'] === '' || $form['db_name'] === '' || $form['db_user'] === '') {
            $error = 'MySQL Host, Database Name, and Username are required.';
        } elseif (!filter_var($form['admin_email'], FILTER_VALIDATE_EMAIL)) {
            $error = 'Please enter a valid Super Admin email address.';
        } elseif (strlen($adminPass) < 8) {
            $error = 'Super Admin password must be at least 8 characters.';
        } else {
            try {
                $dsn = sprintf(
                    'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
                    $form['db_host'],
                    $dbPort,
                    $form['db_name']
                );
                $pdo = new PDO($dsn, $form['db_user'], $form['db_pass'], [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]);

                // Import schema.sql safely
                $sql = (string) file_get_contents($schemaFile);
                $statements = array_filter(array_map('trim', explode(';', $sql)));
                foreach ($statements as $stmt) {
                    if ($stmt === '' || str_starts_with($stmt, '--')) continue;
                    $pdo->exec($stmt);
                }

                // Import optional seed.sql if uploaded alongside install.php
                $seedFile = $rootDir . '/database/seed.sql';
                if (is_file($seedFile)) {
                    $seedSql = (string) file_get_contents($seedFile);
                    foreach (array_filter(array_map('trim', explode(';', $seedSql))) as $stmt) {
                        if ($stmt === '' || str_starts_with($stmt, '--')) continue;
                        $pdo->exec($stmt);
                    }
                }

                // Ensure at least one HQ branch exists for defaults
                $branchCount = (int) $pdo->query('SELECT COUNT(*) FROM branches')->fetchColumn();
                if ($branchCount === 0) {
                    $pdo->prepare(
                        'INSERT INTO branches (name, code, prefix, city, address, phone, email, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
                    )->execute([
                        'Central Head Office',
                        'MAIN',
                        'NGT',
                        'Head Office',
                        'Update branch address in Admin Console',
                        '',
                        $form['admin_email'],
                    ]);
                }

                // Create or update Super Admin account
                $hash = password_hash($adminPass, PASSWORD_BCRYPT);
                $existing = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
                $existing->execute([strtolower($form['admin_email'])]);
                $existingId = $existing->fetchColumn();
                if ($existingId) {
                    $pdo->prepare(
                        "UPDATE users SET name = ?, role = 'super-admin', branch_id = NULL, password_hash = ?, password_configured = 1, is_active = 1, approval_status = 'approved' WHERE id = ?"
                    )->execute([$form['admin_name'], $hash, $existingId]);
                } else {
                    $pdo->prepare(
                        "INSERT INTO users (branch_id, role, name, email, phone, password_hash, password_configured, is_active, approval_status) VALUES (NULL, 'super-admin', ?, ?, '', ?, 1, 1, 'approved')"
                    )->execute([$form['admin_name'], strtolower($form['admin_email']), $hash]);
                }

                // Write config.php with var_export (no raw interpolation)
                $configData = [
                    'db_host' => $form['db_host'],
                    'db_port' => $dbPort,
                    'db_name' => $form['db_name'],
                    'db_user' => $form['db_user'],
                    'db_pass' => $form['db_pass'],
                    'firebase_web_api_key' => $form['firebase_web_api_key'],
                    'adsense_client_id' => $form['adsense_client_id'] ?: 'ca-pub-4669817102911822',
                    'installed_at' => gmdate('c'),
                ];
                $configPhp = "<?php\nreturn " . var_export($configData, true) . ";\n";
                if (file_put_contents($configFile, $configPhp, LOCK_EX) === false) {
                    throw new RuntimeException('Failed to write config.php. Check folder permissions.');
                }
                @chmod($configFile, 0640);

                // Write lockfile
                file_put_contents(
                    $lockFile,
                    json_encode([
                        'installed' => true,
                        'installed_at' => gmdate('c'),
                        'super_admin_email' => strtolower($form['admin_email']),
                    ], JSON_PRETTY_PRINT),
                    LOCK_EX
                );
                $success = true;
            } catch (Throwable $e) {
                $error = 'Installation failed: ' . $e->getMessage();
            }
        }
    }
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>NexGen ISP Platform — Hostinger PHP/MySQL Installer</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;margin:0;padding:32px 16px}
    .wrap{max-width:760px;margin:0 auto}
    .hero{background:#020617;color:#fff;padding:24px 28px;border-radius:16px;margin-bottom:20px}
    .hero small{color:#fbbf24;font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:11px}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:24px;margin-bottom:18px}
    h1{margin:6px 0;font-size:22px} h2{margin:0 0 12px;font-size:16px}
    .chk{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px}
    .chk:last-child{border-bottom:0}
    .ok{color:#059669;font-weight:700} .bad{color:#dc2626;font-weight:700} .warn{color:#d97706;font-weight:700}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    @media(max-width:600px){.grid{grid-template-columns:1fr}}
    label{display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:4px}
    input{width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px}
    .btn{background:#0f172a;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block}
    .err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:12px 14px;border-radius:10px;font-size:13px;margin-bottom:16px}
    .done{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:20px;border-radius:12px}
  </style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <small>Hostinger Shared Hosting Installer · PHP + MySQL</small>
    <h1>NexGen ISP Platform Setup Wizard</h1>
    <p style="margin:0;color:#cbd5e1;font-size:13px">Checks PHP extensions &amp; permissions, connects your MySQL database, imports schema, and creates your Super Admin account.</p>
  </div>

  <?php if ($success): ?>
    <div class="done">
      <h2 style="margin-top:0">Installation Complete &amp; Locked</h2>
      <p style="font-size:14px">Your MySQL database schema is imported, <code>config.php</code> has been saved, and <code>storage/install.lock</code> prevents re-running this wizard.</p>
      <p style="font-size:13px"><strong>Important:</strong> Delete <code>public_html/install.php</code> from Hostinger File Manager now.</p>
      <a class="btn" href="/">Open Website</a>
      <a class="btn" style="background:#d97706;margin-left:8px" href="/admin">Open Super Admin</a>
    </div>
  <?php else: ?>
    <?php if ($error !== ''): ?><div class="err"><?= h($error) ?></div><?php endif; ?>

    <div class="card">
      <h2>1. Server, Extension &amp; Permission Checks</h2>
      <?php foreach ($checks as $c): ?>
        <div class="chk">
          <div><strong><?= h($c['label']) ?></strong><div style="color:#64748b;font-size:12px"><?= h($c['detail']) ?></div></div>
          <span class="<?= $c['ok'] ? 'ok' : ($c['required'] ? 'bad' : 'warn') ?>">
            <?= $c['ok'] ? 'PASS' : ($c['required'] ? 'REQUIRED' : 'OPTIONAL') ?>
          </span>
        </div>
      <?php endforeach; ?>
    </div>

    <form method="post" class="card">
      <input type="hidden" name="csrf" value="<?= h($csrf) ?>">
      <h2>2. MySQL Database Connection</h2>
      <div class="grid" style="margin-bottom:14px">
        <div><label>Database Host</label><input name="db_host" required value="<?= h($form['db_host']) ?>"></div>
        <div><label>Port</label><input name="db_port" required value="<?= h($form['db_port']) ?>"></div>
        <div><label>Database Name (e.g. u123456_nexgen)</label><input name="db_name" required value="<?= h($form['db_name']) ?>"></div>
        <div><label>Database Username</label><input name="db_user" required value="<?= h($form['db_user']) ?>"></div>
        <div style="grid-column:1/-1"><label>Database Password</label><input type="password" name="db_pass" value=""></div>
      </div>

      <h2>3. Central HQ Super Admin Account</h2>
      <div class="grid" style="margin-bottom:14px">
        <div><label>Admin Name</label><input name="admin_name" required value="<?= h($form['admin_name']) ?>"></div>
        <div><label>Admin Email</label><input type="email" name="admin_email" required value="<?= h($form['admin_email']) ?>"></div>
        <div style="grid-column:1/-1"><label>Admin Password (min 8 chars)</label><input type="password" name="admin_password" minlength="8" required></div>
      </div>

      <h2>4. Optional Integrations</h2>
      <div class="grid" style="margin-bottom:18px">
        <div><label>Firebase Web API Key (for Google Sign-In)</label><input name="firebase_web_api_key" value="<?= h($form['firebase_web_api_key']) ?>"></div>
        <div><label>Google AdSense Client ID</label><input name="adsense_client_id" value="<?= h($form['adsense_client_id']) ?>"></div>
      </div>

      <button class="btn" type="submit" <?= $allRequiredOk ? '' : 'disabled' ?>>Install Database &amp; Lock Wizard</button>
    </form>
  <?php endif; ?>
</div>
</body>
</html>
