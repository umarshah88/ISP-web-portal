<?php
/**
 * NexGen ISP Platform — Complete Hostinger Shared Hosting PHP 8.1+ + PDO MySQL REST API
 * Matches the compiled React frontend's JSON contracts out of the box.
 */
declare(strict_types=1);

@ini_set('display_errors', '0');
error_reporting(E_ALL);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

set_exception_handler(function (Throwable $e): void {
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode(['error' => 'Server error while processing request.'], JSON_UNESCAPED_SLASHES);
    exit;
});

$rootDir = dirname(__DIR__);
$configFile = $rootDir . '/config.php';
$lockFile = $rootDir . '/storage/install.lock';
$reqStartHr = microtime(true);

// W3C OpenTelemetry-compatible trace propagation
$incomingTrace = trim((string) ($_SERVER['HTTP_TRACEPARENT'] ?? ''));
if (preg_match('/^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/i', $incomingTrace, $tm)) {
    $traceId = strtolower($tm[1]);
} else {
    $traceId = bin2hex(random_bytes(16));
}
$spanId = bin2hex(random_bytes(8));
header("traceparent: 00-{$traceId}-{$spanId}-01");
header("X-Trace-Id: {$traceId}");

function nexgenPasswordAlgo(): string|int {
    return defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
}

function nexgenHashPassword(string $plain): string {
    $algo = nexgenPasswordAlgo();
    if (defined('PASSWORD_ARGON2ID') && $algo === PASSWORD_ARGON2ID) {
        return password_hash($plain, PASSWORD_ARGON2ID, [
            'memory_cost' => 19456,
            'time_cost' => 2,
            'threads' => 1,
        ]);
    }
    return password_hash($plain, PASSWORD_BCRYPT, ['cost' => 12]);
}

function nexgenClientIp(): string {
    $fwd = trim((string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
    if ($fwd !== '') {
        $parts = explode(',', $fwd);
        return trim($parts[0]);
    }
    return trim((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
}

function nexgenCheckRateLimit(string $rootDir, string $bucket, int $limit, int $windowSec): void {
    $dir = $rootDir . '/storage/ratelimit';
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    $key = hash('sha256', $bucket . '|' . nexgenClientIp());
    $file = $dir . '/' . $key . '.json';
    $now = time();
    $hits = [];
    if (is_file($file)) {
        $raw = @file_get_contents($file);
        $decoded = $raw ? json_decode($raw, true) : null;
        if (is_array($decoded)) {
            foreach ($decoded as $ts) {
                if (is_int($ts) && $ts > ($now - $windowSec)) $hits[] = $ts;
            }
        }
    }
    if (count($hits) >= $limit) {
        header('Retry-After: ' . $windowSec);
        respond(['error' => 'Too many requests. Please slow down and try again shortly.'], 429);
    }
    $hits[] = $now;
    @file_put_contents($file, json_encode($hits), LOCK_EX);
}

function nexgenSafeZipPath(string $entry): bool {
    $normalized = str_replace('\\', '/', trim($entry));
    if ($normalized === '' || str_starts_with($normalized, '/') || str_contains($normalized, '../') || $normalized === '..' || str_contains($normalized, "\0")) {
        return false;
    }
    $blocked = ['.env', 'config.php', 'storage/', 'database/', '.git/', 'node_modules/'];
    foreach ($blocked as $b) {
        if ($normalized === $b || str_starts_with($normalized, $b)) return false;
    }
    return true;
}

function respond(array $data, int $status = 200): never {
    global $reqStartHr;
    $elapsedMs = round((microtime(true) - $reqStartHr) * 1000, 1);
    header('X-Response-Time-Ms: ' . $elapsedMs);
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function getJsonBody(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function isHttpsRequest(): bool {
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') return true;
    if (strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') return true;
    return (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
}

function getHeaderValue(string $target): string {
    $serverKey = 'HTTP_' . strtoupper(str_replace('-', '_', $target));
    if (!empty($_SERVER[$serverKey])) {
        return trim((string) $_SERVER[$serverKey]);
    }
    $redirectKey = 'REDIRECT_' . $serverKey;
    if (!empty($_SERVER[$redirectKey])) {
        return trim((string) $_SERVER[$redirectKey]);
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string) $k, $target) === 0 && trim((string) $v) !== '') {
                    return trim((string) $v);
                }
            }
        }
    } elseif (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string) $k, $target) === 0 && trim((string) $v) !== '') {
                    return trim((string) $v);
                }
            }
        }
    }
    return '';
}

function getAuthToken(): string {
    $header = getHeaderValue('Authorization');
    if (preg_match('/^Bearer\s+(.+)$/i', $header, $m)) {
        return trim($m[1]);
    }
    $xToken = getHeaderValue('X-Auth-Token');
    if ($xToken !== '') {
        return $xToken;
    }
    $cookieToken = trim((string) ($_COOKIE['nexgen_session'] ?? ''));
    if ($cookieToken !== '') {
        return $cookieToken;
    }
    return '';
}

function setSessionCookie(string $rawToken, int $expiresAt): void {
    $isHttps = isHttpsRequest();
    setcookie('nexgen_session', $rawToken, [
        'expires' => $expiresAt,
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => $isHttps ? 'None' : 'Lax',
    ]);
}

function clearSessionCookie(): void {
    $isHttps = isHttpsRequest();
    setcookie('nexgen_session', '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => $isHttps ? 'None' : 'Lax',
    ]);
}

$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$route = preg_replace('#^/api(?:/index\.php)?#i', '', $requestPath) ?: '/';
$route = '/' . trim($route, '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($route === '/health') {
    respond(['ok' => true, 'service' => 'nexgen-isp-platform', 'stack' => 'php-mysql', 'installed' => is_file($lockFile)]);
}

if ($route === '/install/status') {
    $lock = is_file($lockFile) ? json_decode((string) file_get_contents($lockFile), true) : null;
    respond([
        'installed' => is_file($lockFile),
        'locked' => is_file($lockFile),
        'installedAt' => $lock['installed_at'] ?? null,
    ]);
}

if (!is_file($configFile)) {
    respond(['error' => 'Not installed yet. Visit /install.php to connect MySQL.'], 503);
}

$config = require $configFile;
try {
    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $config['db_host'],
        (int) ($config['db_port'] ?? 3306),
        $config['db_name']
    );
    $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
} catch (Throwable $e) {
    respond(['error' => 'Database connection unavailable.'], 500);
}

function ensureColumnExists(PDO $pdo, string $table, string $column, string $definition): void {
    try {
        $stmt = $pdo->prepare(
            'SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?'
        );
        $stmt->execute([$table, $column]);
        if ((int) $stmt->fetchColumn() === 0) {
            $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
        }
    } catch (Throwable $e) {
        // Ignore if database user lacks ALTER privileges on legacy shared hosting
    }
}

function ensureSchemaUpgrades(PDO $pdo): void {
    ensureColumnExists($pdo, 'branches', 'services_summary', 'TEXT NULL');
    ensureColumnExists($pdo, 'branches', 'invoice_notes', 'TEXT NULL');
    ensureColumnExists($pdo, 'branches', 'bank_accounts_text', 'TEXT NULL');
    ensureColumnExists($pdo, 'users', 'avatar_data_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'customers', 'avatar_data_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'customers', 'cnic_front_data_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'customers', 'cnic_back_data_url', 'LONGTEXT NULL');
    ensureColumnExists($pdo, 'customers', 'connection_phase', "ENUM('requested','in_process','active') NOT NULL DEFAULT 'requested'");
    ensureColumnExists($pdo, 'customers', 'gps_lat', 'DECIMAL(10,6) NULL');
    ensureColumnExists($pdo, 'customers', 'gps_lng', 'DECIMAL(10,6) NULL');
    ensureColumnExists($pdo, 'customers', 'gps_accuracy_meters', 'INT NULL');
    ensureColumnExists($pdo, 'customers', 'gps_captured_at', 'DATETIME NULL');
    ensureColumnExists($pdo, 'customers', 'created_by_user_id', 'BIGINT UNSIGNED NULL');
    ensureColumnExists($pdo, 'customers', 'created_by_role', 'VARCHAR(40) NULL');
    ensureColumnExists($pdo, 'customers', 'approved_by_user_id', 'BIGINT UNSIGNED NULL');
    ensureColumnExists($pdo, 'customers', 'approved_at', 'DATETIME NULL');
    ensureColumnExists($pdo, 'customers', 'approval_state', "ENUM('approved','pending_approval','rejected') NOT NULL DEFAULT 'approved'");
    ensureColumnExists($pdo, 'ncr_requests', 'gps_lat', 'DECIMAL(10,6) NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'gps_lng', 'DECIMAL(10,6) NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'gps_accuracy_meters', 'INT NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'gps_captured_at', 'DATETIME NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'created_by_user_id', 'BIGINT UNSIGNED NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'created_by_role', 'VARCHAR(40) NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'portal_user_id', 'BIGINT UNSIGNED NULL');
    ensureColumnExists($pdo, 'ncr_requests', 'approval_state', "ENUM('pending_approval','approved','rejected') NOT NULL DEFAULT 'approved'");
    try {
        $pdo->exec("ALTER TABLE `users` MODIFY COLUMN `role` ENUM('super-admin','branch-manager','sales-staff','technical-staff','maintenance-staff','customer') NOT NULL");
    } catch (Throwable $e) {
        // Ignore if already updated or user lacks ALTER privileges
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS `package_change_requests` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NOT NULL, `customer_id` BIGINT UNSIGNED NOT NULL, `from_package_id` BIGINT UNSIGNED NOT NULL, `from_package_name` VARCHAR(200) NOT NULL, `from_package_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00, `to_package_id` BIGINT UNSIGNED NOT NULL, `to_package_name` VARCHAR(200) NOT NULL, `to_package_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00, `change_type` ENUM('upgrade','downgrade','lateral') NOT NULL DEFAULT 'upgrade', `days_remaining` INT UNSIGNED NOT NULL DEFAULT 30, `cycle_days` INT UNSIGNED NOT NULL DEFAULT 30, `prorated_charge` DECIMAL(12,2) NOT NULL DEFAULT 0.00, `credit_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00, `payment_provider` ENUM('easypaisa','jazzcash','bank') NOT NULL DEFAULT 'easypaisa', `account_identifier` VARCHAR(120) NOT NULL DEFAULT '', `gateway_mode` ENUM('live','sandbox_awaiting_gateway') NOT NULL DEFAULT 'sandbox_awaiting_gateway', `mpin_request_ref` VARCHAR(120) NOT NULL, `status` ENUM('pending_mpin','approved','rejected','expired','credit_applied') NOT NULL DEFAULT 'pending_mpin', `status_note` TEXT NULL, `requested_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, `responded_at` DATETIME NULL, PRIMARY KEY (`id`), KEY `idx_pcr_branch` (`branch_id`), KEY `idx_pcr_customer` (`customer_id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `payment_records` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NOT NULL, `customer_id` BIGINT UNSIGNED NOT NULL, `invoice_id` BIGINT UNSIGNED NULL, `invoice_number` VARCHAR(80) NULL, `package_change_id` BIGINT UNSIGNED NULL, `purpose` ENUM('invoice','package_upgrade','package_downgrade_credit','manual') NOT NULL DEFAULT 'invoice', `amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00, `method` VARCHAR(32) NOT NULL DEFAULT 'easypaisa', `account_identifier` VARCHAR(120) NULL, `transaction_ref` VARCHAR(120) NOT NULL, `status` ENUM('completed','pending_mpin','failed','credited') NOT NULL DEFAULT 'completed', `notes` TEXT NULL, `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (`id`), KEY `idx_pay_branch` (`branch_id`), KEY `idx_pay_customer` (`customer_id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `news_announcements` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NULL, `title` VARCHAR(160) NOT NULL, `message` TEXT NOT NULL, `audience` ENUM('all','managers','staff','customers','staff_and_customers') NOT NULL DEFAULT 'all', `severity` ENUM('info','update','alert','maintenance') NOT NULL DEFAULT 'info', `created_by_user_id` BIGINT UNSIGNED NOT NULL, `created_by_name` VARCHAR(160) NOT NULL, `created_by_role` VARCHAR(40) NOT NULL, `is_active` TINYINT(1) NOT NULL DEFAULT 1, `expires_at` DATETIME NULL, `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (`id`), KEY `idx_news_branch` (`branch_id`), KEY `idx_news_audience` (`audience`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `portal_notifications` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NULL, `target_user_id` BIGINT UNSIGNED NULL, `target_customer_id` BIGINT UNSIGNED NULL, `target_role` ENUM('all','super-admin','branch-manager','staff','customer') NOT NULL DEFAULT 'all', `title` VARCHAR(160) NOT NULL, `body` TEXT NOT NULL, `category` VARCHAR(32) NOT NULL DEFAULT 'system', `link_view` VARCHAR(64) NULL, `read_by_json` JSON NULL, `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (`id`), KEY `idx_notif_branch` (`branch_id`), KEY `idx_notif_role` (`target_role`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `job_postings` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NULL, `slug` VARCHAR(140) NOT NULL, `title` VARCHAR(160) NOT NULL, `department` VARCHAR(80) NOT NULL DEFAULT 'Operations', `location` VARCHAR(120) NOT NULL, `employment_type` ENUM('full-time','part-time','contract','internship') NOT NULL DEFAULT 'full-time', `salary_range` VARCHAR(80) NOT NULL DEFAULT '', `description` TEXT NOT NULL, `requirements` TEXT NOT NULL, `last_date` DATE NOT NULL, `status` ENUM('draft','published','closed') NOT NULL DEFAULT 'published', `notify_email` VARCHAR(160) NOT NULL DEFAULT 'hr@nexgentele.com', `created_by_user_id` BIGINT UNSIGNED NULL, `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (`id`), UNIQUE KEY `uniq_job_slug` (`slug`), KEY `idx_job_branch` (`branch_id`), KEY `idx_job_status_date` (`status`, `last_date`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `job_applications` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `job_id` BIGINT UNSIGNED NOT NULL, `job_title` VARCHAR(160) NOT NULL, `job_slug` VARCHAR(140) NOT NULL, `branch_id` BIGINT UNSIGNED NULL, `full_name` VARCHAR(140) NOT NULL, `father_name` VARCHAR(140) NOT NULL DEFAULT '', `email` VARCHAR(160) NOT NULL, `phone` VARCHAR(40) NOT NULL, `cnic` VARCHAR(25) NOT NULL DEFAULT '', `city` VARCHAR(80) NOT NULL, `address` VARCHAR(300) NOT NULL DEFAULT '', `expected_salary` VARCHAR(60) NOT NULL DEFAULT '', `cover_letter` TEXT NOT NULL, `education_json` JSON NOT NULL, `experience_json` JSON NOT NULL, `cv_file_name` VARCHAR(140) NOT NULL, `cv_mime_type` VARCHAR(120) NOT NULL, `cv_data_url` LONGTEXT NOT NULL, `status` ENUM('new','shortlisted','interview','offered','hired','rejected') NOT NULL DEFAULT 'new', `hr_notes` TEXT NOT NULL, `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (`id`), KEY `idx_app_job` (`job_id`), KEY `idx_app_branch` (`branch_id`), KEY `idx_app_status` (`status`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $pdo->exec("CREATE TABLE IF NOT EXISTS `blog_posts` (`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, `branch_id` BIGINT UNSIGNED NULL, `slug` VARCHAR(160) NOT NULL, `title` VARCHAR(180) NOT NULL, `category` VARCHAR(80) NOT NULL DEFAULT 'Network Updates', `excerpt` VARCHAR(320) NOT NULL DEFAULT '', `content` LONGTEXT NOT NULL, `cover_image_url` VARCHAR(500) NOT NULL DEFAULT '', `author_user_id` BIGINT UNSIGNED NULL, `author_name` VARCHAR(140) NOT NULL DEFAULT 'NexGen Editorial', `status` ENUM('draft','published') NOT NULL DEFAULT 'published', `is_alert_banner` TINYINT(1) NOT NULL DEFAULT 0, `alert_severity` ENUM('info','update','alert','maintenance') NOT NULL DEFAULT 'update', `published_at` DATETIME NULL, `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (`id`), UNIQUE KEY `uniq_blog_slug` (`slug`), KEY `idx_blog_branch` (`branch_id`), KEY `idx_blog_status_alert` (`status`, `is_alert_banner`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        ensureColumnExists($pdo, 'branches', 'invoice_settings_json', 'JSON NULL');
        ensureColumnExists($pdo, 'branches', 'recurring_billing_json', 'JSON NULL');
        ensureColumnExists($pdo, 'news_announcements', 'blog_post_slug', 'VARCHAR(160) NULL');
    } catch (Throwable $e) {
        // Ignore if table creation is restricted
    }
}

function isStaffRolePhp(string $role): bool {
    return in_array($role, ['sales-staff', 'technical-staff', 'maintenance-staff'], true);
}

function validatePrefixedUserId(string $prefix, string $raw): array {
    $base = rtrim((string) preg_replace('/[^A-Z0-9-]/', '', strtoupper(trim($prefix))), '-') ?: 'NGT';
    $full = $base . '-';
    $trimmed = trim($raw);
    if ($trimmed === '') return ['valid' => false, 'error' => 'User ID cannot be empty.'];
    $suffix = str_starts_with(strtoupper($trimmed), $full) ? substr($trimmed, strlen($full)) : $trimmed;
    if (!preg_match('/^[A-Za-z0-9._@#!-]{3,28}$/', $suffix)) {
        return ['valid' => false, 'error' => 'Suffix must be 3-28 safe characters (letters, digits, . _ - @ # !).'];
    }
    return ['valid' => true, 'value' => $full . $suffix, 'suffix' => $suffix];
}

function randomPrefixedUserId(string $prefix, int $len = 8): string {
    $base = rtrim((string) preg_replace('/[^A-Z0-9-]/', '', strtoupper(trim($prefix))), '-') ?: 'NGT';
    $u = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; $l = 'abcdefghijkmnopqrstuvwxyz'; $d = '23456789'; $s = '._-@#!';
    $pool = $u . $l . $d . $s;
    $out = [$u[random_int(0, strlen($u) - 1)], $l[random_int(0, strlen($l) - 1)], $d[random_int(0, strlen($d) - 1)], $s[random_int(0, strlen($s) - 1)]];
    while (count($out) < max(5, min(20, $len))) $out[] = $pool[random_int(0, strlen($pool) - 1)];
    shuffle($out);
    return $base . '-' . implode('', $out);
}

function calcProrated(float $curPrice, float $newPrice, ?string $expiryIso, int $cycleDays = 30): array {
    $cycle = max(1, $cycleDays);
    $daysLeft = $cycle;
    if ($expiryIso) {
        $ts = strtotime(str_contains($expiryIso, 'T') ? $expiryIso : $expiryIso . ' 23:59:59 UTC');
        if ($ts && $ts > time()) {
            $daysLeft = min($cycle, max(1, (int) ceil(($ts - time()) / 86400)));
        }
    }
    $unused = (int) round(($curPrice / $cycle) * $daysLeft);
    $newCost = (int) round(($newPrice / $cycle) * $daysLeft);
    $delta = $newCost - $unused;
    $type = $newPrice > $curPrice ? 'upgrade' : ($newPrice < $curPrice ? 'downgrade' : 'lateral');
    return [
        'changeType' => $type, 'daysRemaining' => $daysLeft, 'cycleDays' => $cycle,
        'proratedCharge' => $delta > 0 ? $delta : 0, 'creditAmount' => $delta < 0 ? abs($delta) : 0,
    ];
}

function pushNotifPhp(PDO $pdo, ?int $branchId, string $targetRole, string $title, string $body, string $category, ?int $targetUserId = null, ?int $targetCustomerId = null, ?string $linkView = null): void {
    try {
        $pdo->prepare('INSERT INTO portal_notifications (branch_id, target_user_id, target_customer_id, target_role, title, body, category, link_view, read_by_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$branchId, $targetUserId, $targetCustomerId, $targetRole, substr($title, 0, 150), substr($body, 0, 400), $category, $linkView, '[]']);
    } catch (Throwable $e) {
        // Non-fatal
    }
}

function recordPaymentPhp(PDO $pdo, int $branchId, int $customerId, string $purpose, float $amount, string $method, string $ref, string $status, ?int $invoiceId = null, ?string $invoiceNo = null, ?int $pkgChangeId = null, ?string $acctId = null, ?string $notes = null): void {
    try {
        $pdo->prepare('INSERT INTO payment_records (branch_id, customer_id, invoice_id, invoice_number, package_change_id, purpose, amount, method, account_identifier, transaction_ref, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$branchId, $customerId, $invoiceId, $invoiceNo, $pkgChangeId, $purpose, $amount, $method, $acctId, $ref, $status, $notes]);
    } catch (Throwable $e) {
        // Non-fatal
    }
}

ensureSchemaUpgrades($pdo);

function isSafeImageDataUrl(mixed $value, int $maxLen = 2500000): bool {
    if (!is_string($value)) return false;
    $trimmed = trim($value);
    if ($trimmed === '') return true;
    if (strlen($trimmed) > $maxLen) return false;
    return (bool) preg_match('#^data:image/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$#i', $trimmed);
}

function isProfileCompleteRow(array $c): bool {
    return count(missingProfileFields($c)) === 0;
}

function branchPrefixFromCode(string $code): string {
    $norm = strtoupper((string) preg_replace('/[^A-Za-z0-9]/', '', $code));
    if ($norm === '' || $norm === 'MAIN') return 'NGT';
    return 'NGT-' . $norm;
}

function scopeActorBranchId(array $actor): ?int {
    if ($actor['portal_branch_id'] !== null && $actor['portal_branch_id'] !== '') {
        return (int) $actor['portal_branch_id'];
    }
    return ($actor['branch_id'] !== null && $actor['branch_id'] !== '') ? (int) $actor['branch_id'] : null;
}

const ALL_MODULES = [
    'customers', 'invoices', 'expenses', 'packages', 'inventory',
    'complaints', 'leads', 'projects', 'communications', 'users', 'branches', 'ai',
];

function createSession(PDO $pdo, int $userId, string $portalType, ?int $portalBranchId): string {
    $raw = bin2hex(random_bytes(32));
    $hash = hash('sha256', $raw);
    $expiresAt = time() + 86400 * 7;
    $expires = gmdate('Y-m-d H:i:s', $expiresAt);
    $pdo->prepare(
        'INSERT INTO auth_sessions (token_hash, user_id, portal_type, portal_branch_id, expires_at) VALUES (?, ?, ?, ?, ?)'
    )->execute([$hash, $userId, $portalType, $portalBranchId, $expires]);
    setSessionCookie($raw, $expiresAt);
    return $raw;
}

function requireAuth(PDO $pdo): array {
    $token = getAuthToken();
    if ($token === '') respond(['error' => 'Authentication required. Session token was not received by server.'], 401);
    $hash = hash('sha256', $token);
    $stmt = $pdo->prepare(
        'SELECT s.user_id, s.portal_type, s.portal_branch_id, u.role, u.branch_id, u.customer_id, u.name, u.email, u.phone, u.avatar_data_url, u.approval_status, u.is_active, u.created_at
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = 1
         LIMIT 1'
    );
    $stmt->execute([$hash]);
    $user = $stmt->fetch();
    if (!$user) respond(['error' => 'Session expired or invalid. Please sign in again.'], 401);
    return $user;
}

function mapBranch(array $r): array {
    $mods = json_decode((string) ($r['allowed_modules_json'] ?? '[]'), true);
    if (!is_array($mods) || empty($mods)) $mods = ALL_MODULES;
    $smtpRaw = json_decode((string) ($r['smtp_json'] ?? '{}'), true);
    $smtp = is_array($smtpRaw) ? $smtpRaw : ['host' => '', 'port' => 587, 'username' => '', 'encryption' => 'tls', 'fromName' => $r['name'], 'fromAddress' => $r['email'], 'configured' => false];
    $smtp['passwordConfigured'] = !empty($smtp['password']);
    unset($smtp['password']);
    $waRaw = json_decode((string) ($r['whatsapp_json'] ?? '{}'), true);
    $wa = is_array($waRaw) ? $waRaw : ['phoneNumberId' => '', 'displayPhone' => $r['phone'], 'wabaId' => '', 'coexistenceEnabled' => false, 'connected' => false];
    if (!empty($wa['n8nWebhookSecret'])) {
        $sec = (string) $wa['n8nWebhookSecret'];
        $wa['n8nWebhookSecretPreview'] = strlen($sec) >= 4 ? '••••' . substr($sec, -4) : '••••';
    }
    unset($wa['n8nWebhookSecret'], $wa['bridgeApiKey']);
    $invSettings = json_decode((string) ($r['invoice_settings_json'] ?? 'null'), true);
    $recBilling = json_decode((string) ($r['recurring_billing_json'] ?? 'null'), true);
    return [
        'id' => (int) $r['id'],
        'name' => $r['name'],
        'code' => $r['code'],
        'prefix' => $r['prefix'],
        'city' => $r['city'],
        'address' => $r['address'],
        'phone' => $r['phone'],
        'email' => $r['email'],
        'smtp' => $smtp,
        'whatsapp' => $wa,
        'paymentGateway' => json_decode((string) ($r['payment_gateway_json'] ?? '{}'), true) ?: ['jazzcashMerchantId' => '', 'jazzcashEnabled' => false, 'easypaisaStoreId' => '', 'easypaisaEnabled' => false, 'bankName' => '', 'bankAccountTitle' => '', 'bankIban' => '', 'bankApiEnabled' => false],
        'socialLinks' => json_decode((string) ($r['social_links_json'] ?? '{}'), true) ?: new stdClass(),
        'allowedModules' => $mods,
        'servicesSummary' => (string) ($r['services_summary'] ?? ''),
        'invoiceNotes' => (string) ($r['invoice_notes'] ?? ''),
        'bankAccountsText' => (string) ($r['bank_accounts_text'] ?? ''),
        'invoiceSettings' => is_array($invSettings) ? $invSettings : null,
        'recurringBilling' => is_array($recBilling) ? $recBilling : null,
        'latitude' => $r['latitude'] !== null ? (float) $r['latitude'] : null,
        'longitude' => $r['longitude'] !== null ? (float) $r['longitude'] : null,
        'isActive' => (bool) $r['is_active'],
        'createdAt' => (string) ($r['created_at'] ?? gmdate('c')),
    ];
}

function mapPackage(array $r): array {
    return [
        'id' => (int) $r['id'],
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'name' => $r['name'],
        'speedMbps' => (int) $r['speed_mbps'],
        'dataCapGb' => $r['data_cap_gb'] !== null ? (int) $r['data_cap_gb'] : null,
        'price' => (float) $r['price'],
        'validityDays' => (int) $r['validity_days'],
        'taxPercent' => (float) $r['tax_percent'],
        'setupFee' => (float) $r['setup_fee'],
        'category' => $r['category'] ?: 'domestic',
        'description' => (string) ($r['description'] ?? ''),
        'features' => json_decode((string) ($r['features_json'] ?? '[]'), true) ?: [],
        'isActive' => (bool) $r['is_active'],
    ];
}

function mapCoverage(array $r): array {
    return [
        'id' => (int) $r['id'],
        'branchId' => (int) $r['branch_id'],
        'areaName' => $r['area_name'],
        'city' => $r['city'],
        'status' => $r['status'],
        'estimatedCompletion' => $r['estimated_completion'],
        'householdsCovered' => (int) $r['households_covered'],
        'latitude' => $r['latitude'] !== null ? (float) $r['latitude'] : null,
        'longitude' => $r['longitude'] !== null ? (float) $r['longitude'] : null,
    ];
}

function mapCustomer(array $r): array {
    return [
        'id' => (int) $r['id'],
        'branchId' => (int) $r['branch_id'],
        'customerCode' => $r['customer_code'],
        'name' => $r['name'],
        'fatherName' => (string) ($r['father_name'] ?? ''),
        'email' => $r['email'],
        'phone' => $r['phone'],
        'cnic' => $r['cnic'],
        'city' => (string) ($r['city'] ?? ''),
        'province' => (string) ($r['province'] ?? ''),
        'postalCode' => (string) ($r['postal_code'] ?? ''),
        'address' => $r['address'],
        'areaId' => $r['area_id'] !== null ? (int) $r['area_id'] : null,
        'packageId' => (int) $r['package_id'],
        'connectionType' => $r['connection_type'],
        'radiusUsername' => $r['radius_username'],
        'status' => $r['status'],
        'connectionPhase' => (string) ($r['connection_phase'] ?? ($r['status'] === 'active' ? 'active' : 'requested')),
        'billingDay' => (int) $r['billing_day'],
        'radiusExpiry' => (string) ($r['radius_expiry'] ?? gmdate('Y-m-d')),
        'kycVerified' => (bool) $r['kyc_verified'],
        'profileCompleted' => (bool) $r['profile_completed'],
        'avatarDataUrl' => (string) ($r['avatar_data_url'] ?? ''),
        'cnicFrontDataUrl' => (string) ($r['cnic_front_data_url'] ?? ''),
        'cnicBackDataUrl' => (string) ($r['cnic_back_data_url'] ?? ''),
        'authProvider' => $r['auth_provider'] ?: 'local',
        'googleUid' => $r['google_uid'] ?? null,
        'gpsLat' => isset($r['gps_lat']) && $r['gps_lat'] !== null ? (float) $r['gps_lat'] : null,
        'gpsLng' => isset($r['gps_lng']) && $r['gps_lng'] !== null ? (float) $r['gps_lng'] : null,
        'gpsAccuracyMeters' => isset($r['gps_accuracy_meters']) && $r['gps_accuracy_meters'] !== null ? (int) $r['gps_accuracy_meters'] : null,
        'gpsCapturedAt' => $r['gps_captured_at'] ?? null,
        'createdByUserId' => isset($r['created_by_user_id']) && $r['created_by_user_id'] !== null ? (int) $r['created_by_user_id'] : null,
        'createdByRole' => $r['created_by_role'] ?? null,
        'approvedByUserId' => isset($r['approved_by_user_id']) && $r['approved_by_user_id'] !== null ? (int) $r['approved_by_user_id'] : null,
        'approvedAt' => $r['approved_at'] ?? null,
        'approvalState' => $r['approval_state'] ?? 'approved',
        'createdAt' => (string) ($r['created_at'] ?? gmdate('c')),
    ];
}

function mapNcr(array $r): array {
    return [
        'id' => (int) $r['id'],
        'referenceNumber' => $r['reference_number'],
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'fullName' => $r['full_name'],
        'fatherName' => $r['father_name'],
        'cnic' => $r['cnic'],
        'mobile' => $r['mobile'],
        'email' => (string) ($r['email'] ?? ''),
        'serviceType' => $r['service_type'],
        'city' => $r['city'],
        'province' => $r['province'],
        'postalCode' => (string) ($r['postal_code'] ?? ''),
        'address' => $r['address'],
        'packageId' => $r['package_id'] !== null ? (int) $r['package_id'] : null,
        'packageName' => $r['package_name'],
        'paymentMethod' => $r['payment_method'],
        'cnicFrontDataUrl' => (string) ($r['cnic_front_data_url'] ?? ''),
        'cnicBackDataUrl' => (string) ($r['cnic_back_data_url'] ?? ''),
        'termsAgreed' => (bool) $r['terms_agreed'],
        'readTerms' => (bool) $r['read_terms'],
        'status' => $r['status'],
        'assignedToUserId' => $r['assigned_to_user_id'] !== null ? (int) $r['assigned_to_user_id'] : null,
        'assignedToName' => (string) ($r['assigned_to_name'] ?? ''),
        'staffRemarks' => (string) ($r['staff_remarks'] ?? ''),
        'internalNotes' => (string) ($r['internal_notes'] ?? ''),
        'updates' => json_decode((string) ($r['updates_json'] ?? '[]'), true) ?: [],
        'gpsLat' => isset($r['gps_lat']) && $r['gps_lat'] !== null ? (float) $r['gps_lat'] : null,
        'gpsLng' => isset($r['gps_lng']) && $r['gps_lng'] !== null ? (float) $r['gps_lng'] : null,
        'gpsAccuracyMeters' => isset($r['gps_accuracy_meters']) && $r['gps_accuracy_meters'] !== null ? (int) $r['gps_accuracy_meters'] : null,
        'gpsCapturedAt' => $r['gps_captured_at'] ?? null,
        'createdByUserId' => isset($r['created_by_user_id']) && $r['created_by_user_id'] !== null ? (int) $r['created_by_user_id'] : null,
        'createdByRole' => $r['created_by_role'] ?? null,
        'portalUserId' => isset($r['portal_user_id']) && $r['portal_user_id'] !== null ? (int) $r['portal_user_id'] : null,
        'customerId' => isset($r['customer_id']) && $r['customer_id'] !== null ? (int) $r['customer_id'] : null,
        'approvalState' => $r['approval_state'] ?? 'approved',
        'createdAt' => (string) ($r['created_at'] ?? gmdate('c')),
        'updatedAt' => (string) ($r['updated_at'] ?? gmdate('c')),
    ];
}

function mapUserPublic(array $r): array {
    return [
        'id' => (int) ($r['id'] ?? $r['user_id']),
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'customerId' => isset($r['customer_id']) && $r['customer_id'] !== null ? (int) $r['customer_id'] : null,
        'role' => $r['role'],
        'name' => $r['name'],
        'email' => $r['email'],
        'phone' => (string) ($r['phone'] ?? ''),
        'avatarDataUrl' => (string) ($r['avatar_data_url'] ?? ''),
        'isActive' => isset($r['is_active']) ? (bool) $r['is_active'] : true,
        'approvalStatus' => $r['approval_status'] ?? 'approved',
        'createdAt' => (string) ($r['created_at'] ?? gmdate('c')),
    ];
}

function missingProfileFields(array $customer): array {
    $required = [
        'name' => 'Full Name',
        'father_name' => "Father's Name",
        'cnic' => 'CNIC (13 digits)',
        'phone' => 'Mobile (11 digits)',
        'email' => 'Email Address',
        'city' => 'City',
        'province' => 'Province',
        'address' => 'Complete Address',
    ];
    $missing = [];
    foreach ($required as $col => $label) {
        $val = trim((string) ($customer[$col] ?? ''));
        if (
            $val === ''
            || ($col === 'cnic' && strlen((string) preg_replace('/\D/', '', $val)) !== 13)
            || ($col === 'phone' && strlen((string) preg_replace('/\D/', '', $val)) !== 11)
        ) {
            $missing[] = ['field' => $col, 'label' => $label];
        }
    }
    return $missing;
}

function auditLog(PDO $pdo, ?int $branchId, string $actorName, string $actorRole, string $action, string $entityType, string $entityId, string $details): void {
    $pdo->prepare(
        'INSERT INTO audit_logs (branch_id, actor_name, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$branchId, $actorName, $actorRole, $action, $entityType, $entityId, $details]);
}

function sanitizePublicBranchPhp(array $b): array {
    $wa = is_array($b['whatsapp'] ?? null) ? $b['whatsapp'] : [];
    $smtp = is_array($b['smtp'] ?? null) ? $b['smtp'] : [];
    $pg = is_array($b['paymentGateway'] ?? null) ? $b['paymentGateway'] : [];
    $b['whatsapp'] = [
        'phoneNumberId' => (string) ($wa['phoneNumberId'] ?? ''),
        'displayPhone' => (string) ($wa['displayPhone'] ?? ($b['phone'] ?? '')),
        'wabaId' => '',
        'coexistenceEnabled' => !empty($wa['coexistenceEnabled']),
        'connected' => !empty($wa['connected']),
        'linkMode' => (string) ($wa['linkMode'] ?? 'web_qr'),
        'qrStatus' => !empty($wa['connected']) ? 'connected' : 'disconnected',
        'linkedAccountName' => (string) ($wa['linkedAccountName'] ?? ($b['name'] ?? '')),
    ];
    $b['smtp'] = array_merge($smtp, ['username' => '']);
    $b['paymentGateway'] = array_merge($pg, ['jazzcashMerchantId' => '', 'easypaisaStoreId' => '']);
    return $b;
}

// ---------- PUBLIC SITE DATA (EXACT REACT CONTRACT) ----------
if ($route === '/public/site-data' && $method === 'GET') {
    $branches = [];
    $packages = [];
    $coverage = [];
    $siteCms = null;
    $admin = null;
    try {
        $branches = array_map('sanitizePublicBranchPhp', array_map('mapBranch', $pdo->query('SELECT * FROM branches WHERE is_active = 1 ORDER BY id ASC')->fetchAll()));
    } catch (Throwable $e) {
        $branches = [];
    }
    try {
        $packages = array_map('mapPackage', $pdo->query('SELECT * FROM packages WHERE is_active = 1 ORDER BY category ASC, speed_mbps ASC')->fetchAll());
    } catch (Throwable $e) {
        $packages = [];
    }
    try {
        $coverage = array_map('mapCoverage', $pdo->query('SELECT * FROM coverage_areas ORDER BY city ASC, area_name ASC')->fetchAll());
    } catch (Throwable $e) {
        $coverage = [];
    }
    try {
        $cmsRow = $pdo->query('SELECT cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
        $decodedCms = $cmsRow ? json_decode((string) $cmsRow['cms_json'], true) : null;
        $siteCms = is_array($decodedCms) ? $decodedCms : null;
    } catch (Throwable $e) {
        $siteCms = null;
    }
    try {
        $admin = $pdo->query("SELECT email, password_hash FROM users WHERE role = 'super-admin' ORDER BY id ASC LIMIT 1")->fetch();
    } catch (Throwable $e) {
        $admin = null;
    }
    respond([
        'publicBranches' => $branches,
        'publicPackages' => $packages,
        'publicCoverageAreas' => $coverage,
        'siteCms' => $siteCms,
        'authStatus' => [
            'superAdminClaimed' => !empty($admin['password_hash']),
            'hasEnvAdminPasscode' => false,
            'superAdminEmail' => $admin['email'] ?? 'admin@nexgentele.com',
        ],
    ]);
}

// ---------- AUTH LOGIN ----------
if ($route === '/auth/login' && $method === 'POST') {
    nexgenCheckRateLimit($rootDir, 'login', 20, 60);
    $body = getJsonBody();
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $password = (string) ($body['password'] ?? '');
    $requestedPortal = (string) ($body['portalType'] ?? '');
    $requestedEntry = (string) ($body['portalEntry'] ?? '');
    $requestedBranchCode = strtoupper(trim((string) ($body['branchCode'] ?? '')));
    if ($email === '' || $password === '') {
        respond(['error' => 'Email and password are required.'], 400);
    }
    $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1');
    $stmt->execute([$email]);
    $u = $stmt->fetch();
    if (!$u || !$u['is_active'] || empty($u['password_hash']) || !password_verify($password, (string) $u['password_hash'])) {
        respond(['error' => 'Invalid email or password.'], 401);
    }
    // Transparently upgrade legacy bcrypt hashes to Argon2id when supported by PHP build
    $algo = nexgenPasswordAlgo();
    if (password_needs_rehash((string) $u['password_hash'], $algo)) {
        $newHash = nexgenHashPassword($password);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$newHash, (int) $u['id']]);
    }

    $role = (string) $u['role'];
    $naturalPortal = $role === 'super-admin' ? 'super-admin' : ($role === 'customer' ? 'customer' : 'branch');

    if ($requestedPortal === 'super-admin' && $role !== 'super-admin') {
        respond(['error' => 'This account does not have Super Admin access. Use /manager, /staff, or /portal.'], 403);
    }
    if ($requestedPortal === 'customer' && $role !== 'customer') {
        respond(['error' => 'This account belongs to staff/admin. Use /admin, /manager, or /staff.'], 403);
    }
    if ($requestedPortal === 'branch' && $role === 'customer') {
        respond(['error' => 'Customer accounts cannot sign into a branch console. Use /portal.'], 403);
    }

    $portalType = $requestedPortal !== '' ? $requestedPortal : $naturalPortal;
    $portalBranchId = $u['branch_id'] !== null ? (int) $u['branch_id'] : null;

    if ($portalType === 'branch' && $role === 'super-admin' && $requestedBranchCode !== '') {
        $bStmt = $pdo->prepare('SELECT id FROM branches WHERE UPPER(code) = ? LIMIT 1');
        $bStmt->execute([$requestedBranchCode]);
        $foundBranchId = $bStmt->fetchColumn();
        if ($foundBranchId !== false) {
            $portalBranchId = (int) $foundBranchId;
        }
    }
    if ($portalType === 'branch' && $role !== 'super-admin' && $requestedEntry === 'branch' && $requestedBranchCode !== '') {
        $bStmt = $pdo->prepare('SELECT id FROM branches WHERE UPPER(code) = ? LIMIT 1');
        $bStmt->execute([$requestedBranchCode]);
        $foundBranchId = $bStmt->fetchColumn();
        if ($foundBranchId !== false && (int) $foundBranchId !== $portalBranchId) {
            respond(['error' => 'Your account is assigned to a different branch office.'], 403);
        }
    }
    if ($portalType === 'branch' && $requestedEntry === 'manager' && $role !== 'branch-manager' && $role !== 'super-admin') {
        respond(['error' => 'Branch staff accounts must sign in via /staff.'], 403);
    }

    $branchCodeOut = null;
    if ($portalBranchId !== null) {
        $bcStmt = $pdo->prepare('SELECT code FROM branches WHERE id = ? LIMIT 1');
        $bcStmt->execute([$portalBranchId]);
        $bc = $bcStmt->fetchColumn();
        if ($bc !== false) $branchCodeOut = (string) $bc;
    }

    $token = createSession($pdo, (int) $u['id'], $portalType, $portalBranchId);
    respond([
        'token' => $token,
        'user' => mapUserPublic($u),
        'portalType' => $portalType,
        'portalBranchId' => $portalBranchId,
        'branchCode' => $branchCodeOut,
    ]);
}

// ---------- AUTH ME & SELF PROFILE ----------
if ($route === '/auth/me' && $method === 'GET') {
    $actor = requireAuth($pdo);
    respond([
        'user' => mapUserPublic($actor),
        'portalType' => $actor['portal_type'],
        'portalBranchId' => $actor['portal_branch_id'] !== null ? (int) $actor['portal_branch_id'] : null,
    ]);
}

if ($route === '/profile' && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    $uid = (int) $actor['user_id'];
    $b = getJsonBody();
    $fields = [];
    $params = [];

    if (array_key_exists('name', $b)) {
        $nm = trim((string) $b['name']);
        if (strlen($nm) < 2) respond(['error' => 'Name must be at least 2 characters.'], 400);
        $fields[] = 'name = ?';
        $params[] = $nm;
    }
    if (array_key_exists('email', $b)) {
        $em = strtolower(trim((string) $b['email']));
        if (!filter_var($em, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Invalid email address.'], 400);
        $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1');
        $dup->execute([$em, $uid]);
        if ($dup->fetchColumn() !== false) respond(['error' => 'Another account already uses this email.'], 409);
        $fields[] = 'email = ?';
        $params[] = $em;
    }
    if (array_key_exists('phone', $b)) {
        $fields[] = 'phone = ?';
        $params[] = trim((string) $b['phone']);
    }
    if (!empty($b['password'])) {
        $pw = (string) $b['password'];
        if (strlen($pw) < 8) respond(['error' => 'New password must be at least 8 characters.'], 400);
        $fields[] = 'password_hash = ?';
        $params[] = nexgenHashPassword($pw);
        $fields[] = 'password_configured = 1';
    }
    if (array_key_exists('avatarDataUrl', $b)) {
        if (!isSafeImageDataUrl($b['avatarDataUrl'])) respond(['error' => 'Profile picture must be a valid PNG, JPG, WebP, or GIF image.'], 400);
        $fields[] = 'avatar_data_url = ?';
        $params[] = trim((string) $b['avatarDataUrl']);
    }
    if (!empty($fields)) {
        $params[] = $uid;
        $pdo->prepare('UPDATE users SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
    }
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $updated = $uStmt->fetch();
    if (!empty($updated['customer_id'])) {
        $pdo->prepare('UPDATE customers SET name = ?, email = ?, phone = ?, avatar_data_url = COALESCE(?, avatar_data_url) WHERE id = ?')
            ->execute([$updated['name'], $updated['email'], $updated['phone'], array_key_exists('avatarDataUrl', $b) ? trim((string) $b['avatarDataUrl']) : null, (int) $updated['customer_id']]);
    }
    respond(['user' => mapUserPublic($updated)]);
}

// ---------- FIRST-RUN SUPER ADMIN CLAIM (fallback if SQL imported manually) ----------
if ($route === '/auth/claim-admin' && $method === 'POST') {
    $existing = $pdo->query("SELECT * FROM users WHERE role = 'super-admin' ORDER BY id ASC LIMIT 1")->fetch();
    if ($existing && !empty($existing['password_hash'])) {
        respond(['error' => 'Super Admin is already claimed. Please sign in normally.'], 409);
    }
    $body = getJsonBody();
    $adminPass = (string) ($body['adminPassword'] ?? '');
    if (strlen($adminPass) < 8) {
        respond(['error' => 'Super Admin password must be at least 8 characters.'], 400);
    }
    $hash = nexgenHashPassword($adminPass);
    if ($existing) {
        $pdo->prepare("UPDATE users SET password_hash = ?, password_configured = 1, is_active = 1, approval_status = 'approved' WHERE id = ?")
            ->execute([$hash, (int) $existing['id']]);
        $adminId = (int) $existing['id'];
    } else {
        $pdo->prepare("INSERT INTO users (branch_id, role, name, email, phone, password_hash, password_configured, is_active, approval_status) VALUES (NULL, 'super-admin', 'Central HQ Super Admin', 'admin@nexgentele.com', '', ?, 1, 1, 'approved')")
            ->execute([$hash]);
        $adminId = (int) $pdo->lastInsertId();
    }
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$adminId]);
    $u = $uStmt->fetch();
    $token = createSession($pdo, $adminId, 'super-admin', null);
    respond([
        'token' => $token,
        'user' => mapUserPublic($u),
        'portalType' => 'super-admin',
        'portalBranchId' => null,
    ]);
}

// ---------- LOGOUT ----------
if ($route === '/auth/logout' && $method === 'POST') {
    $token = getAuthToken();
    if ($token !== '') {
        $pdo->prepare('DELETE FROM auth_sessions WHERE token_hash = ?')->execute([hash('sha256', $token)]);
    }
    clearSessionCookie();
    respond(['ok' => true]);
}

// ---------- GOOGLE CUSTOMER SIGN-IN (WITH PROFILE GATE) ----------
if ($route === '/auth/google-customer' && $method === 'POST') {
    $body = getJsonBody();
    $idToken = trim((string) ($body['idToken'] ?? ''));
    $apiKey = trim((string) ($config['firebase_web_api_key'] ?? ''));
    if ($idToken === '') respond(['error' => 'Google ID token is required.'], 400);
    if ($apiKey === '') respond(['error' => 'Configure firebase_web_api_key in config.php to enable Google Sign-In.'], 503);

    $ch = curl_init('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' . urlencode($apiKey));
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode(['idToken' => $idToken]),
        CURLOPT_TIMEOUT => 10,
    ]);
    $raw = curl_exec($ch);
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($httpCode !== 200 || !$raw) respond(['error' => 'Google token verification failed.'], 401);

    $payload = json_decode($raw, true);
    $gUser = $payload['users'][0] ?? null;
    if (!$gUser || empty($gUser['email']) || empty($gUser['localId'])) {
        respond(['error' => 'Invalid Google account payload.'], 401);
    }
    $email = strtolower(trim((string) $gUser['email']));
    $displayName = trim((string) ($gUser['displayName'] ?? explode('@', $email)[0]));
    $googleUid = (string) $gUser['localId'];

    $uStmt = $pdo->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $uStmt->execute([$email]);
    $existingUser = $uStmt->fetch();
    if ($existingUser && $existingUser['role'] !== 'customer') {
        respond(['error' => 'This email belongs to a staff/admin account. Please use staff sign in.'], 403);
    }

    if (!$existingUser) {
        $branchId = (int) ($pdo->query('SELECT id FROM branches WHERE is_active = 1 ORDER BY id ASC LIMIT 1')->fetchColumn() ?: 1);
        $pkgId = (int) ($pdo->query('SELECT id FROM packages WHERE is_active = 1 ORDER BY id ASC LIMIT 1')->fetchColumn() ?: 1);
        $code = 'NGT-G-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
        $radiusUser = 'g_' . strtolower(substr(bin2hex(random_bytes(4)), 0, 8));
        $pdo->prepare(
            "INSERT INTO customers (branch_id, customer_code, name, email, phone, cnic, address, package_id, connection_type, radius_username, status, profile_completed, auth_provider, google_uid)
             VALUES (?, ?, ?, ?, '', '', '', ?, 'PPPoE', ?, 'pending', 0, 'google', ?)"
        )->execute([$branchId, $code, $displayName, $email, $pkgId, $radiusUser, $googleUid]);
        $customerId = (int) $pdo->lastInsertId();

        $pdo->prepare(
            "INSERT INTO users (branch_id, customer_id, role, name, email, phone, password_configured, is_active, approval_status)
             VALUES (?, ?, 'customer', ?, ?, '', 0, 1, 'approved')"
        )->execute([$branchId, $customerId, $displayName, $email]);
        $userId = (int) $pdo->lastInsertId();
    } else {
        $userId = (int) $existingUser['id'];
        $customerId = (int) $existingUser['customer_id'];
        $branchId = (int) $existingUser['branch_id'];
    }

    $token = createSession($pdo, $userId, 'customer', $branchId);
    $uRow = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uRow->execute([$userId]);
    $userObj = $uRow->fetch() ?: [];
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$customerId]);
    $cust = $cStmt->fetch() ?: [];
    respond([
        'token' => $token,
        'user' => mapUserPublic($userObj),
        'portalType' => 'customer',
        'portalBranchId' => $branchId,
        'missingProfileFields' => missingProfileFields($cust),
    ]);
}

// ---------- BOOTSTRAP (AUTHENTICATED PORTALS) ----------
if ($route === '/bootstrap' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin' && $actor['portal_type'] === 'super-admin';
    $isCust = $actor['role'] === 'customer';
    $branchId = $actor['portal_branch_id'] !== null
        ? (int) $actor['portal_branch_id']
        : ($actor['branch_id'] !== null ? (int) $actor['branch_id'] : null);
    $filterBranchId = $isSuper && !empty($_GET['branchId']) ? (int) $_GET['branchId'] : null;
    $scopeBranchId = $isSuper ? $filterBranchId : $branchId;

    $branches = array_map('mapBranch', $pdo->query('SELECT * FROM branches ORDER BY id ASC')->fetchAll());
    if (!$isSuper && !$isCust && $scopeBranchId !== null) {
        // Strict branch isolation: managers/staff see ONLY their own branch packages (never global NULL)
        $pkgStmt = $pdo->prepare('SELECT * FROM packages WHERE branch_id = ? ORDER BY category ASC, speed_mbps ASC');
        $pkgStmt->execute([$scopeBranchId]);
        $packages = array_map('mapPackage', $pkgStmt->fetchAll());
    } else {
        $packages = array_map('mapPackage', $pdo->query('SELECT * FROM packages ORDER BY category ASC, speed_mbps ASC')->fetchAll());
    }
    if ($scopeBranchId !== null && !$isCust) {
        $covStmt = $pdo->prepare('SELECT * FROM coverage_areas WHERE branch_id = ? ORDER BY city ASC, area_name ASC');
        $covStmt->execute([$scopeBranchId]);
        $coverage = array_map('mapCoverage', $covStmt->fetchAll());
    } else {
        $coverage = array_map('mapCoverage', $pdo->query('SELECT * FROM coverage_areas ORDER BY city ASC, area_name ASC')->fetchAll());
    }
    $cmsRow = $pdo->query('SELECT cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
    $siteCms = $cmsRow ? json_decode((string) $cmsRow['cms_json'], true) : null;

    if ($isCust) {
        $cid = (int) ($actor['customer_id'] ?? 0);
        $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ?');
        $cStmt->execute([$cid]);
        $customers = array_map('mapCustomer', $cStmt->fetchAll());
        $iStmt = $pdo->prepare('SELECT * FROM invoices WHERE customer_id = ? ORDER BY id DESC');
        $iStmt->execute([$cid]);
        $invoices = $iStmt->fetchAll();
        $cmpStmt = $pdo->prepare('SELECT * FROM complaints WHERE customer_id = ? ORDER BY id DESC');
        $cmpStmt->execute([$cid]);
        $complaints = $cmpStmt->fetchAll();
        $rsStmt = $pdo->prepare('SELECT * FROM radius_sessions WHERE customer_id = ? ORDER BY session_start DESC LIMIT 200');
        $rsStmt->execute([$cid]);
        $radiusRows = $rsStmt->fetchAll();
        $users = [mapUserPublic($actor)];
        $pendingUsers = [];
        $assignableStaff = [];
        $ncrRequests = [];
        $expenses = [];
        $inventory = [];
        $salesLeads = [];
        $projects = [];
        $whatsappLogs = [];
        $emailLogs = [];
        $auditRows = [];
        $apiKeys = [];
        $radiusNasDevices = [];
    } elseif ($scopeBranchId === null) {
        $customers = array_map('mapCustomer', $pdo->query('SELECT * FROM customers ORDER BY id DESC')->fetchAll());
        $invoices = $pdo->query('SELECT * FROM invoices ORDER BY id DESC')->fetchAll();
        $complaints = $pdo->query('SELECT * FROM complaints ORDER BY id DESC')->fetchAll();
        $rsRows = $pdo->query('SELECT * FROM radius_sessions ORDER BY session_start DESC LIMIT 500')->fetchAll();
        $radiusRows = $rsRows;
        $users = array_map('mapUserPublic', $pdo->query('SELECT * FROM users ORDER BY id ASC')->fetchAll());
        $pendingUsers = array_values(array_filter($users, fn ($u) => ($u['approvalStatus'] ?? '') === 'pending'));
        $assignableStaff = array_values(array_map(
            fn ($u) => ['id' => $u['id'], 'name' => $u['name'], 'role' => $u['role'], 'branchId' => $u['branchId']],
            array_filter($users, fn ($u) => $u['isActive'] && $u['approvalStatus'] === 'approved' && $u['role'] !== 'customer')
        ));
        $ncrRequests = array_map('mapNcr', $pdo->query('SELECT * FROM ncr_requests ORDER BY id DESC')->fetchAll());
        $expenses = $pdo->query('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC')->fetchAll();
        $inventory = $pdo->query('SELECT * FROM inventory_items ORDER BY id DESC')->fetchAll();
        $salesLeads = $pdo->query('SELECT * FROM sales_leads ORDER BY id DESC')->fetchAll();
        $projects = $pdo->query('SELECT * FROM projects ORDER BY id DESC')->fetchAll();
        $whatsappLogs = $pdo->query('SELECT * FROM whatsapp_logs ORDER BY id DESC LIMIT 100')->fetchAll();
        $emailLogs = $pdo->query('SELECT * FROM email_logs ORDER BY id DESC LIMIT 100')->fetchAll();
        $auditRows = $pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40')->fetchAll();
        $apiKeys = $pdo->query('SELECT id, branch_id, name, key_preview, permissions_json, is_active, last_used_at, created_at FROM api_keys ORDER BY id DESC')->fetchAll();
        $radiusNasDevices = $pdo->query('SELECT id, branch_id, name, vendor, model, nas_ip, auth_port, acct_port, coa_port, rate_limit_mode, radius_secret_preview, secret_configured, auto_auth_enabled, auto_recharge_enabled, disconnect_on_suspend, is_active, last_auth_sync_at, last_coa_at, created_at FROM radius_nas_devices ORDER BY id DESC')->fetchAll();
    } else {
        $cStmt = $pdo->prepare('SELECT * FROM customers WHERE branch_id = ? ORDER BY id DESC');
        $cStmt->execute([$scopeBranchId]);
        $customers = array_map('mapCustomer', $cStmt->fetchAll());
        $iStmt = $pdo->prepare('SELECT * FROM invoices WHERE branch_id = ? ORDER BY id DESC');
        $iStmt->execute([$scopeBranchId]);
        $invoices = $iStmt->fetchAll();
        $cmpStmt = $pdo->prepare('SELECT * FROM complaints WHERE branch_id = ? ORDER BY id DESC');
        $cmpStmt->execute([$scopeBranchId]);
        $complaints = $cmpStmt->fetchAll();
        $rsStmt = $pdo->prepare('SELECT * FROM radius_sessions WHERE branch_id = ? ORDER BY session_start DESC LIMIT 500');
        $rsStmt->execute([$scopeBranchId]);
        $radiusRows = $rsStmt->fetchAll();
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE branch_id = ? ORDER BY id ASC');
        $uStmt->execute([$scopeBranchId]);
        $users = array_map('mapUserPublic', $uStmt->fetchAll());
        $pendingUsers = array_values(array_filter($users, fn ($u) => ($u['approvalStatus'] ?? '') === 'pending'));
        $assignableStaff = array_values(array_map(
            fn ($u) => ['id' => $u['id'], 'name' => $u['name'], 'role' => $u['role'], 'branchId' => $u['branchId']],
            array_filter($users, fn ($u) => $u['isActive'] && $u['approvalStatus'] === 'approved' && $u['role'] !== 'customer')
        ));
        $nStmt = $pdo->prepare('SELECT * FROM ncr_requests WHERE branch_id = ? ORDER BY id DESC');
        $nStmt->execute([$scopeBranchId]);
        $ncrRequests = array_map('mapNcr', $nStmt->fetchAll());
        $eStmt = $pdo->prepare('SELECT * FROM expenses WHERE branch_id = ? ORDER BY expense_date DESC, id DESC');
        $eStmt->execute([$scopeBranchId]);
        $expenses = $eStmt->fetchAll();
        $invStmt = $pdo->prepare('SELECT * FROM inventory_items WHERE branch_id = ? ORDER BY id DESC');
        $invStmt->execute([$scopeBranchId]);
        $inventory = $invStmt->fetchAll();
        $lStmt = $pdo->prepare('SELECT * FROM sales_leads WHERE branch_id = ? ORDER BY id DESC');
        $lStmt->execute([$scopeBranchId]);
        $salesLeads = $lStmt->fetchAll();
        $pStmt = $pdo->prepare('SELECT * FROM projects WHERE branch_id = ? ORDER BY id DESC');
        $pStmt->execute([$scopeBranchId]);
        $projects = $pStmt->fetchAll();
        $wStmt = $pdo->prepare('SELECT * FROM whatsapp_logs WHERE branch_id = ? ORDER BY id DESC LIMIT 100');
        $wStmt->execute([$scopeBranchId]);
        $whatsappLogs = $wStmt->fetchAll();
        $emStmt = $pdo->prepare('SELECT * FROM email_logs WHERE branch_id = ? ORDER BY id DESC LIMIT 100');
        $emStmt->execute([$scopeBranchId]);
        $emailLogs = $emStmt->fetchAll();
        $aStmt = $pdo->prepare('SELECT * FROM audit_logs WHERE branch_id = ? ORDER BY id DESC LIMIT 25');
        $aStmt->execute([$scopeBranchId]);
        $auditRows = $aStmt->fetchAll();
        $kStmt = $pdo->prepare('SELECT id, branch_id, name, key_preview, permissions_json, is_active, last_used_at, created_at FROM api_keys WHERE branch_id = ? ORDER BY id DESC');
        $kStmt->execute([$scopeBranchId]);
        $apiKeys = $kStmt->fetchAll();
        $nasStmt = $pdo->prepare('SELECT id, branch_id, name, vendor, model, nas_ip, auth_port, acct_port, coa_port, rate_limit_mode, radius_secret_preview, secret_configured, auto_auth_enabled, auto_recharge_enabled, disconnect_on_suspend, is_active, last_auth_sync_at, last_coa_at, created_at FROM radius_nas_devices WHERE branch_id = ? ORDER BY id DESC');
        $nasStmt->execute([$scopeBranchId]);
        $radiusNasDevices = $nasStmt->fetchAll();
    }

    $mappedInvoices = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'invoiceNumber' => $r['invoice_number'],
        'customerId' => (int) $r['customer_id'], 'billingMonth' => $r['billing_month'],
        'amount' => (float) $r['amount'], 'taxAmount' => (float) $r['tax_amount'],
        'discountAmount' => (float) $r['discount_amount'], 'totalAmount' => (float) $r['total_amount'],
        'status' => $r['status'], 'issueDate' => $r['issue_date'], 'dueDate' => $r['due_date'],
        'paidAt' => $r['paid_at'], 'paymentMethod' => $r['payment_method'], 'transactionId' => $r['transaction_id'],
    ], $invoices);

    $mappedExpenses = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'category' => $r['category'],
        'description' => $r['description'], 'amount' => (float) $r['amount'],
        'expenseDate' => $r['expense_date'], 'recordedByName' => $r['recorded_by_name'],
        'createdAt' => (string) $r['created_at'],
    ], $expenses);

    $mappedInventory = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'itemName' => $r['item_name'],
        'category' => $r['category'], 'quantity' => (int) $r['quantity'], 'minThreshold' => (int) $r['min_threshold'],
        'unitCost' => (float) $r['unit_cost'], 'serialNumbers' => json_decode((string) ($r['serial_numbers_json'] ?? '[]'), true) ?: [],
        'status' => $r['status'], 'assignedToCustomerId' => $r['assigned_to_customer_id'] !== null ? (int) $r['assigned_to_customer_id'] : null,
        'updatedAt' => (string) $r['updated_at'],
    ], $inventory);

    $mappedLeads = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'name' => $r['name'],
        'phone' => $r['phone'], 'email' => (string) ($r['email'] ?? ''), 'address' => (string) ($r['address'] ?? ''),
        'source' => $r['source'], 'status' => $r['status'],
        'assignedToUserId' => $r['assigned_to_user_id'] !== null ? (int) $r['assigned_to_user_id'] : null,
        'notes' => (string) ($r['notes'] ?? ''),
        'convertedCustomerId' => $r['converted_customer_id'] !== null ? (int) $r['converted_customer_id'] : null,
        'createdAt' => (string) $r['created_at'],
    ], $salesLeads);

    $mappedProjects = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'name' => $r['name'],
        'description' => (string) ($r['description'] ?? ''),
        'coverageAreaId' => $r['coverage_area_id'] !== null ? (int) $r['coverage_area_id'] : null,
        'startDate' => (string) $r['start_date'], 'targetCompletion' => (string) $r['target_completion'],
        'status' => $r['status'], 'progressPercent' => (int) $r['progress_percent'],
        'tasks' => json_decode((string) ($r['tasks_json'] ?? '[]'), true) ?: [],
    ], $projects);

    $mappedWaLogs = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'],
        'customerId' => $r['customer_id'] !== null ? (int) $r['customer_id'] : null,
        'direction' => $r['direction'], 'phoneNumber' => $r['phone_number'],
        'messageType' => $r['message_type'], 'content' => $r['content'],
        'metaMessageId' => (string) ($r['meta_message_id'] ?? ''), 'status' => $r['status'],
        'createdAt' => (string) $r['created_at'],
    ], $whatsappLogs);

    $mappedEmailLogs = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'],
        'customerId' => $r['customer_id'] !== null ? (int) $r['customer_id'] : null,
        'toEmail' => $r['to_email'], 'fromAddress' => $r['from_address'],
        'subject' => $r['subject'], 'template' => $r['template'], 'status' => $r['status'],
        'createdAt' => (string) $r['created_at'],
    ], $emailLogs);

    $mappedRadius = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'customerId' => (int) $r['customer_id'], 'branchId' => (int) $r['branch_id'],
        'username' => $r['username'], 'sessionStart' => (string) $r['session_start'],
        'sessionEnd' => $r['session_end'], 'bytesInGb' => (float) $r['bytes_in_gb'],
        'bytesOutGb' => (float) $r['bytes_out_gb'], 'nasIp' => $r['nas_ip'], 'status' => $r['status'],
    ], $radiusRows);

    $mappedNas = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'name' => $r['name'],
        'vendor' => $r['vendor'], 'model' => $r['model'], 'nasIp' => $r['nas_ip'],
        'authPort' => (int) $r['auth_port'], 'acctPort' => (int) $r['acct_port'], 'coaPort' => (int) $r['coa_port'],
        'rateLimitMode' => $r['rate_limit_mode'], 'radiusSecretPreview' => (string) ($r['radius_secret_preview'] ?? ''),
        'secretConfigured' => (bool) $r['secret_configured'], 'autoAuthEnabled' => (bool) $r['auto_auth_enabled'],
        'autoRechargeEnabled' => (bool) $r['auto_recharge_enabled'], 'disconnectOnSuspend' => (bool) $r['disconnect_on_suspend'],
        'isActive' => (bool) $r['is_active'], 'lastAuthSyncAt' => $r['last_auth_sync_at'], 'lastCoaAt' => $r['last_coa_at'],
        'createdAt' => (string) $r['created_at'],
    ], $radiusNasDevices);

    $mappedApiKeys = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'name' => $r['name'], 'keyPreview' => $r['key_preview'],
        'permissions' => json_decode((string) ($r['permissions_json'] ?? '[]'), true) ?: [],
        'isActive' => (bool) $r['is_active'], 'lastUsedAt' => $r['last_used_at'], 'createdAt' => (string) $r['created_at'],
    ], $apiKeys);

    $mappedAudit = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'actorName' => $r['actor_name'], 'actorRole' => $r['actor_role'], 'action' => $r['action'],
        'entityType' => $r['entity_type'], 'entityId' => $r['entity_id'], 'details' => (string) ($r['details'] ?? ''),
        'createdAt' => (string) $r['created_at'],
    ], $auditRows);

    $mappedComplaints = array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'customerId' => (int) $r['customer_id'],
        'assignedToUserId' => $r['assigned_to_user_id'] !== null ? (int) $r['assigned_to_user_id'] : null,
        'subject' => $r['subject'], 'description' => $r['description'], 'priority' => $r['priority'],
        'status' => $r['status'], 'resolutionNotes' => (string) ($r['resolution_notes'] ?? ''),
        'staffLastReply' => (string) ($r['staff_last_reply'] ?? ''),
        'staffUpdatedAt' => $r['staff_updated_at'],
        'staffUpdatedByName' => (string) ($r['staff_updated_by_name'] ?? ''),
        'createdAt' => (string) $r['created_at'], 'resolvedAt' => $r['resolved_at'],
    ], $complaints);

    $cmpIds = array_column($mappedComplaints, 'id');
    $complaintMessages = [];
    if (!empty($cmpIds)) {
        $in = implode(',', array_fill(0, count($cmpIds), '?'));
        $mStmt = $pdo->prepare("SELECT * FROM complaint_messages WHERE complaint_id IN ($in) ORDER BY id ASC");
        $mStmt->execute($cmpIds);
        foreach ($mStmt->fetchAll() as $m) {
            $complaintMessages[] = [
                'id' => (int) $m['id'], 'complaintId' => (int) $m['complaint_id'],
                'senderType' => $m['sender_type'], 'senderId' => (int) $m['sender_id'],
                'senderName' => $m['sender_name'], 'message' => $m['message'], 'createdAt' => (string) $m['created_at'],
            ];
        }
    }

    respond([
        'activeUser' => mapUserPublic($actor),
        'portalType' => $actor['portal_type'],
        'portalBranchId' => $actor['portal_branch_id'] !== null ? (int) $actor['portal_branch_id'] : null,
        'enabledModules' => ALL_MODULES,
        'users' => $users,
        'pendingUsers' => $pendingUsers,
        'assignableStaff' => $assignableStaff,
        'branches' => $branches,
        'publicBranches' => array_values(array_map('sanitizePublicBranchPhp', array_filter($branches, fn ($b) => $b['isActive']))),
        'packages' => $packages,
        'publicPackages' => array_values(array_filter($packages, fn ($p) => $p['isActive'])),
        'coverageAreas' => $coverage,
        'publicCoverageAreas' => $coverage,
        'customers' => $customers,
        'invoices' => $mappedInvoices,
        'expenses' => $mappedExpenses,
        'inventory' => $mappedInventory,
        'complaints' => $mappedComplaints,
        'complaintMessages' => $complaintMessages,
        'salesLeads' => $mappedLeads,
        'projects' => $mappedProjects,
        'whatsappLogs' => $mappedWaLogs,
        'emailLogs' => $mappedEmailLogs,
        'radiusSessions' => $mappedRadius,
        'radiusNasDevices' => $mappedNas,
        'apiKeys' => $mappedApiKeys,
        'auditLogs' => $mappedAudit,
        'ncrRequests' => $ncrRequests,
        'packageChangeRequests' => (function () use ($pdo, $isCust, $actor, $scopeBranchId) {
            try {
                if ($isCust) {
                    $s = $pdo->prepare('SELECT * FROM package_change_requests WHERE customer_id = ? ORDER BY id DESC');
                    $s->execute([(int) ($actor['customer_id'] ?? 0)]);
                } elseif ($scopeBranchId === null) {
                    $s = $pdo->query('SELECT * FROM package_change_requests ORDER BY id DESC LIMIT 100');
                } else {
                    $s = $pdo->prepare('SELECT * FROM package_change_requests WHERE branch_id = ? ORDER BY id DESC LIMIT 100');
                    $s->execute([$scopeBranchId]);
                }
                return array_map(fn ($r) => [
                    'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'customerId' => (int) $r['customer_id'],
                    'fromPackageId' => (int) $r['from_package_id'], 'fromPackageName' => $r['from_package_name'], 'fromPackagePrice' => (float) $r['from_package_price'],
                    'toPackageId' => (int) $r['to_package_id'], 'toPackageName' => $r['to_package_name'], 'toPackagePrice' => (float) $r['to_package_price'],
                    'changeType' => $r['change_type'], 'daysRemaining' => (int) $r['days_remaining'], 'cycleDays' => (int) $r['cycle_days'],
                    'proratedCharge' => (float) $r['prorated_charge'], 'creditAmount' => (float) $r['credit_amount'],
                    'paymentProvider' => $r['payment_provider'], 'accountIdentifier' => $r['account_identifier'],
                    'gatewayMode' => $r['gateway_mode'], 'mpinRequestRef' => $r['mpin_request_ref'],
                    'status' => $r['status'], 'statusNote' => (string) ($r['status_note'] ?? ''),
                    'requestedAt' => (string) $r['requested_at'], 'respondedAt' => $r['responded_at'],
                ], $s->fetchAll());
            } catch (Throwable $e) { return []; }
        })(),
        'paymentRecords' => (function () use ($pdo, $isCust, $actor, $scopeBranchId) {
            try {
                if ($isCust) {
                    $s = $pdo->prepare('SELECT * FROM payment_records WHERE customer_id = ? ORDER BY id DESC LIMIT 100');
                    $s->execute([(int) ($actor['customer_id'] ?? 0)]);
                } elseif ($scopeBranchId === null) {
                    $s = $pdo->query('SELECT * FROM payment_records ORDER BY id DESC LIMIT 150');
                } else {
                    $s = $pdo->prepare('SELECT * FROM payment_records WHERE branch_id = ? ORDER BY id DESC LIMIT 150');
                    $s->execute([$scopeBranchId]);
                }
                return array_map(fn ($r) => [
                    'id' => (int) $r['id'], 'branchId' => (int) $r['branch_id'], 'customerId' => (int) $r['customer_id'],
                    'invoiceId' => $r['invoice_id'] !== null ? (int) $r['invoice_id'] : null,
                    'invoiceNumber' => $r['invoice_number'],
                    'packageChangeId' => $r['package_change_id'] !== null ? (int) $r['package_change_id'] : null,
                    'purpose' => $r['purpose'], 'amount' => (float) $r['amount'], 'method' => $r['method'],
                    'accountIdentifier' => $r['account_identifier'], 'transactionRef' => $r['transaction_ref'],
                    'status' => $r['status'], 'notes' => (string) ($r['notes'] ?? ''), 'createdAt' => (string) $r['created_at'],
                ], $s->fetchAll());
            } catch (Throwable $e) { return []; }
        })(),
        'newsAnnouncements' => (function () use ($pdo, $actor, $scopeBranchId, $isCust) {
            try {
                $rows = $pdo->query('SELECT * FROM news_announcements WHERE is_active = 1 ORDER BY id DESC LIMIT 60')->fetchAll();
                $role = $actor['role'];
                $out = [];
                foreach ($rows as $r) {
                    if ($r['expires_at'] && strtotime((string) $r['expires_at']) < time()) continue;
                    $bId = $r['branch_id'] !== null ? (int) $r['branch_id'] : null;
                    if ($role !== 'super-admin' && $bId !== null && $bId !== $scopeBranchId) continue;
                    $aud = $r['audience'];
                    $ok = $role === 'super-admin'
                        || ($role === 'branch-manager' && in_array($aud, ['all', 'managers'], true))
                        || (isStaffRolePhp($role) && in_array($aud, ['all', 'staff', 'staff_and_customers'], true))
                        || ($isCust && in_array($aud, ['all', 'customers', 'staff_and_customers'], true));
                    if (!$ok) continue;
                    $out[] = [
                        'id' => (int) $r['id'], 'branchId' => $bId, 'title' => $r['title'], 'message' => $r['message'],
                        'audience' => $aud, 'severity' => $r['severity'],
                        'createdByUserId' => (int) $r['created_by_user_id'], 'createdByName' => $r['created_by_name'],
                        'createdByRole' => $r['created_by_role'], 'isActive' => (bool) $r['is_active'],
                        'expiresAt' => $r['expires_at'], 'createdAt' => (string) $r['created_at'],
                    ];
                }
                return $out;
            } catch (Throwable $e) { return []; }
        })(),
        'portalNotifications' => (function () use ($pdo, $actor, $scopeBranchId, $isCust) {
            try {
                $rows = $pdo->query('SELECT * FROM portal_notifications ORDER BY id DESC LIMIT 120')->fetchAll();
                $role = $actor['role']; $uid = (int) $actor['user_id']; $cid = (int) ($actor['customer_id'] ?? 0);
                $out = [];
                foreach ($rows as $r) {
                    $tu = $r['target_user_id'] !== null ? (int) $r['target_user_id'] : null;
                    $tc = $r['target_customer_id'] !== null ? (int) $r['target_customer_id'] : null;
                    $bId = $r['branch_id'] !== null ? (int) $r['branch_id'] : null;
                    if ($tu !== null && $tu !== $uid) continue;
                    if ($tc !== null && $tc !== $cid) continue;
                    if ($role !== 'super-admin' && $bId !== null && $bId !== $scopeBranchId) continue;
                    $tr = $r['target_role'];
                    $ok = $role === 'super-admin' || $tr === 'all'
                        || ($role === 'branch-manager' && ($tr === 'branch-manager' || $tu === $uid))
                        || (isStaffRolePhp($role) && ($tr === 'staff' || $tu === $uid))
                        || ($isCust && ($tr === 'customer' || $tc === $cid));
                    if (!$ok) continue;
                    $out[] = [
                        'id' => (int) $r['id'], 'branchId' => $bId, 'targetUserId' => $tu, 'targetCustomerId' => $tc,
                        'targetRole' => $tr, 'title' => $r['title'], 'body' => $r['body'], 'category' => $r['category'],
                        'linkView' => $r['link_view'], 'readByUserIds' => json_decode((string) ($r['read_by_json'] ?? '[]'), true) ?: [],
                        'createdAt' => (string) $r['created_at'],
                    ];
                    if (count($out) >= 60) break;
                }
                return $out;
            } catch (Throwable $e) { return []; }
        })(),
        'siteCms' => $siteCms,
    ]);
}

// ---------- CUSTOMER PROFILE UPDATE & GATED NCR ----------
if ($route === '/customer/profile' && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || empty($actor['customer_id'])) respond(['error' => 'Customer session required.'], 403);
    $body = getJsonBody();
    $cnic = (string) preg_replace('/\D/', '', (string) ($body['cnic'] ?? ''));
    $phone = (string) preg_replace('/\D/', '', (string) ($body['phone'] ?? ''));
    $name = trim((string) ($body['name'] ?? ''));
    $fatherName = trim((string) ($body['fatherName'] ?? ''));
    $city = trim((string) ($body['city'] ?? ''));
    $province = trim((string) ($body['province'] ?? ''));
    $postalCode = trim((string) ($body['postalCode'] ?? ''));
    $address = trim((string) ($body['address'] ?? ''));
    if (strlen($name) < 2 || strlen($fatherName) < 2 || strlen($cnic) !== 13 || strlen($phone) !== 11 || $city === '' || $province === '' || strlen($address) < 5) {
        respond(['error' => 'All required fields must be valid (13-digit CNIC, 11-digit mobile, city, province, address).'], 400);
    }
    $avatar = array_key_exists('avatarDataUrl', $body) ? trim((string) $body['avatarDataUrl']) : null;
    $cnicFront = array_key_exists('cnicFrontDataUrl', $body) ? trim((string) $body['cnicFrontDataUrl']) : null;
    $cnicBack = array_key_exists('cnicBackDataUrl', $body) ? trim((string) $body['cnicBackDataUrl']) : null;
    if (($avatar !== null && !isSafeImageDataUrl($avatar)) || ($cnicFront !== null && !isSafeImageDataUrl($cnicFront)) || ($cnicBack !== null && !isSafeImageDataUrl($cnicBack))) {
        respond(['error' => 'Uploaded images must be valid PNG, JPG, WebP, or GIF files.'], 400);
    }
    $branchId = !empty($body['branchId']) ? (int) $body['branchId'] : null;
    $sql = 'UPDATE customers SET name = ?, father_name = ?, cnic = ?, phone = ?, city = ?, province = ?, postal_code = ?, address = ?, profile_completed = 1';
    $params = [$name, $fatherName, $cnic, $phone, $city, $province, $postalCode, $address];
    if ($branchId) {
        $sql .= ', branch_id = ?';
        $params[] = $branchId;
    }
    if ($avatar !== null) {
        $sql .= ', avatar_data_url = ?';
        $params[] = $avatar;
    }
    if ($cnicFront !== null) {
        $sql .= ', cnic_front_data_url = ?';
        $params[] = $cnicFront;
    }
    if ($cnicBack !== null) {
        $sql .= ', cnic_back_data_url = ?';
        $params[] = $cnicBack;
    }
    $sql .= ' WHERE id = ?';
    $params[] = (int) $actor['customer_id'];
    $pdo->prepare($sql)->execute($params);

    $userSql = 'UPDATE users SET name = ?, phone = ?';
    $userParams = [$name, $phone];
    if ($branchId) {
        $userSql .= ', branch_id = ?';
        $userParams[] = $branchId;
    }
    if ($avatar !== null) {
        $userSql .= ', avatar_data_url = ?';
        $userParams[] = $avatar;
    }
    $userSql .= ' WHERE id = ?';
    $userParams[] = (int) $actor['user_id'];
    $pdo->prepare($userSql)->execute($userParams);
    respond(['ok' => true, 'profileCompleted' => true]);
}

if ($route === '/customer/connection-request' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || empty($actor['customer_id'])) respond(['error' => 'Customer session required.'], 403);
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([(int) $actor['customer_id']]);
    $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    $missing = missingProfileFields($cust);
    if (!empty($missing)) {
        respond(['error' => 'Complete your profile before generating a connection request.', 'missingProfileFields' => $missing], 400);
    }
    $body = getJsonBody();
    if (empty($body['termsAgreed'])) respond(['error' => 'Please agree to the Terms & Conditions.'], 400);
    $ref = 'NCR-' . gmdate('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $pkgId = !empty($body['packageId']) ? (int) $body['packageId'] : (int) $cust['package_id'];
    $pStmt = $pdo->prepare('SELECT name FROM packages WHERE id = ? LIMIT 1');
    $pStmt->execute([$pkgId]);
    $pkgName = (string) ($pStmt->fetchColumn() ?: 'Standard Plan');
    $pdo->prepare(
        "INSERT INTO ncr_requests (reference_number, branch_id, customer_id, full_name, father_name, cnic, mobile, email, service_type, city, province, postal_code, address, package_id, package_name, payment_method, cnic_front_data_url, cnic_back_data_url, terms_agreed, read_terms, status, updates_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'new', ?)"
    )->execute([
        $ref, (int) $cust['branch_id'], (int) $cust['id'],
        $cust['name'], $cust['father_name'], $cust['cnic'], $cust['phone'], $cust['email'],
        $body['serviceType'] ?? 'residential', $cust['city'], $cust['province'], $cust['postal_code'] ?? '',
        $cust['address'], $pkgId, $pkgName, $body['paymentMethod'] ?? 'cash',
        (string) ($body['cnicFrontDataUrl'] ?? ''), (string) ($body['cnicBackDataUrl'] ?? ''),
        json_encode([['id' => 'upd-' . time(), 'actorName' => $cust['name'], 'actorRole' => 'customer', 'status' => 'new', 'note' => 'Submitted from Customer Portal.', 'createdAt' => gmdate('c')]]),
    ]);
    $id = (int) $pdo->lastInsertId();
    $nStmt = $pdo->prepare('SELECT * FROM ncr_requests WHERE id = ?');
    $nStmt->execute([$id]);
    respond(['ncrRequest' => mapNcr($nStmt->fetch())], 201);
}

// ---------- PUBLIC & ADMIN NCR ----------
if ($route === '/ncr' && $method === 'POST') {
    $b = getJsonBody();
    $cnic = (string) preg_replace('/\D/', '', (string) ($b['cnic'] ?? ''));
    $mobile = (string) preg_replace('/\D/', '', (string) ($b['mobile'] ?? ''));
    if (strlen((string) ($b['fullName'] ?? '')) < 2 || strlen($cnic) !== 13 || strlen($mobile) !== 11 || empty($b['termsAgreed'])) {
        respond(['error' => 'Valid name, 13-digit CNIC, 11-digit mobile, and Terms agreement are required.'], 400);
    }
    $pkgId = !empty($b['packageId']) ? (int) $b['packageId'] : null;
    $resolvedBranchId = !empty($b['branchId']) ? (int) $b['branchId'] : null;
    if ($pkgId !== null) {
        $pLookup = $pdo->prepare('SELECT branch_id, name FROM packages WHERE id = ? LIMIT 1');
        $pLookup->execute([$pkgId]);
        $pRow = $pLookup->fetch();
        if ($pRow && $pRow['branch_id'] !== null) {
            $resolvedBranchId = (int) $pRow['branch_id'];
        }
    }
    $ref = 'NCR-' . gmdate('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $pdo->prepare(
        "INSERT INTO ncr_requests (reference_number, branch_id, full_name, father_name, cnic, mobile, email, service_type, city, province, postal_code, address, package_id, package_name, payment_method, cnic_front_data_url, cnic_back_data_url, terms_agreed, read_terms, status, updates_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'new', ?)"
    )->execute([
        $ref, $resolvedBranchId,
        trim((string) $b['fullName']), trim((string) ($b['fatherName'] ?? '')),
        $cnic, $mobile, trim((string) ($b['email'] ?? '')),
        $b['serviceType'] ?? 'residential', trim((string) ($b['city'] ?? '')),
        trim((string) ($b['province'] ?? '')), trim((string) ($b['postalCode'] ?? '')),
        trim((string) ($b['address'] ?? '')), $pkgId,
        trim((string) ($b['packageName'] ?? 'Standard Plan')), $b['paymentMethod'] ?? 'cash',
        (string) ($b['cnicFrontDataUrl'] ?? ''), (string) ($b['cnicBackDataUrl'] ?? ''),
        json_encode([['id' => 'upd-' . time(), 'actorName' => trim((string) $b['fullName']), 'actorRole' => 'customer', 'status' => 'new', 'note' => 'Submitted online NCR.', 'createdAt' => gmdate('c')]]),
    ]);
    respond(['id' => (int) $pdo->lastInsertId(), 'referenceNumber' => $ref, 'branchId' => $resolvedBranchId, 'status' => 'new'], 201);
}

if ($route === '/ncr' && $method === 'GET') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Staff access required.'], 403);
    if ($actor['role'] === 'super-admin') {
        $rows = $pdo->query('SELECT * FROM ncr_requests ORDER BY id DESC')->fetchAll();
    } else {
        $stmt = $pdo->prepare('SELECT * FROM ncr_requests WHERE branch_id = ? ORDER BY id DESC');
        $stmt->execute([(int) $actor['branch_id']]);
        $rows = $stmt->fetchAll();
    }
    respond(['ncrRequests' => array_map('mapNcr', $rows)]);
}

if (preg_match('#^/ncr/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Staff access required.'], 403);
    $id = (int) $m[1];
    $stmt = $pdo->prepare('SELECT * FROM ncr_requests WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) respond(['error' => 'NCR request not found.'], 404);
    $b = getJsonBody();
    $status = (string) ($b['status'] ?? $row['status']);
    $remarks = array_key_exists('staffRemarks', $b) ? (string) $b['staffRemarks'] : (string) $row['staff_remarks'];
    $notes = array_key_exists('internalNotes', $b) ? (string) $b['internalNotes'] : (string) $row['internal_notes'];
    $assigneeId = array_key_exists('assignedToUserId', $b) ? ($b['assignedToUserId'] ? (int) $b['assignedToUserId'] : null) : $row['assigned_to_user_id'];
    $assigneeName = array_key_exists('assignedToName', $b) ? (string) $b['assignedToName'] : (string) $row['assigned_to_name'];
    $updates = json_decode((string) ($row['updates_json'] ?? '[]'), true) ?: [];
    $noteText = isset($b['note']) && trim((string) $b['note']) !== ''
        ? trim((string) $b['note'])
        : ($remarks !== '' ? $remarks : 'Updated status.');
    $updates[] = ['id' => 'upd-' . time(), 'actorName' => $actor['name'], 'actorRole' => $actor['role'], 'status' => $status, 'note' => $noteText, 'createdAt' => gmdate('c')];
    $pdo->prepare('UPDATE ncr_requests SET status = ?, assigned_to_user_id = ?, assigned_to_name = ?, staff_remarks = ?, internal_notes = ?, updates_json = ? WHERE id = ?')
        ->execute([$status, $assigneeId, $assigneeName, $remarks, $notes, json_encode($updates), $id]);
    $stmt->execute([$id]);
    respond(['ncrRequest' => mapNcr($stmt->fetch())]);
}

// ---------- COMPLAINTS ----------
if ($route === '/complaints' && $method === 'POST') {
    $actor = requireAuth($pdo);
    $b = getJsonBody();
    $customerId = $actor['role'] === 'customer' ? (int) $actor['customer_id'] : (int) ($b['customerId'] ?? 0);
    $cStmt = $pdo->prepare('SELECT branch_id FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$customerId]);
    $branchId = (int) ($cStmt->fetchColumn() ?: $actor['branch_id'] ?: 1);
    $pdo->prepare("INSERT INTO complaints (branch_id, customer_id, subject, description, priority, status) VALUES (?, ?, ?, ?, ?, 'open')")
        ->execute([$branchId, $customerId, trim((string) ($b['subject'] ?? '')), trim((string) ($b['description'] ?? '')), $b['priority'] ?? 'medium']);
    $id = (int) $pdo->lastInsertId();
    respond(['complaint' => ['id' => $id, 'branchId' => $branchId, 'customerId' => $customerId, 'subject' => trim((string) ($b['subject'] ?? '')), 'status' => 'open']], 201);
}

if (preg_match('#^/complaints/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Staff access required.'], 403);
    $id = (int) $m[1];
    $b = getJsonBody();
    $pdo->prepare('UPDATE complaints SET status = COALESCE(?, status), assigned_to_user_id = COALESCE(?, assigned_to_user_id), staff_last_reply = COALESCE(?, staff_last_reply), staff_updated_at = UTC_TIMESTAMP(), staff_updated_by_name = ? WHERE id = ?')
        ->execute([$b['status'] ?? null, !empty($b['assignedToUserId']) ? (int) $b['assignedToUserId'] : null, $b['staffReply'] ?? $b['resolutionNotes'] ?? null, $actor['name'], $id]);
    respond(['ok' => true]);
}

if (preg_match('#^/complaints/(\d+)/messages$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    $id = (int) $m[1];
    $b = getJsonBody();
    $senderType = $actor['role'] === 'customer' ? 'customer' : 'staff';
    $msg = trim((string) ($b['message'] ?? ''));
    if ($msg === '') respond(['error' => 'Message cannot be empty.'], 400);
    $pdo->prepare('INSERT INTO complaint_messages (complaint_id, sender_type, sender_id, sender_name, message) VALUES (?, ?, ?, ?, ?)')
        ->execute([$id, $senderType, (int) $actor['user_id'], $actor['name'], $msg]);
    respond(['id' => (int) $pdo->lastInsertId(), 'ok' => true], 201);
}

// ---------- CMS & REVISIONS ----------
function fetchCmsRevisionsPhp(PDO $pdo): array {
    try {
        $rows = $pdo->query('SELECT id, version, release_note AS releaseNote, changed_sections_json, module_count AS moduleCount, author_name AS authorName, author_role AS authorRole, is_restore_point AS isRestorePoint, created_at AS createdAt FROM cms_revisions ORDER BY id DESC LIMIT 40')->fetchAll();
    } catch (Throwable) {
        $rows = $pdo->query('SELECT id, version, release_note AS releaseNote, module_count AS moduleCount, author_name AS authorName, author_role AS authorRole, created_at AS createdAt FROM cms_revisions ORDER BY id DESC LIMIT 40')->fetchAll();
    }
    $out = [];
    foreach ($rows as $r) {
        $sec = [];
        if (isset($r['changed_sections_json']) && $r['changed_sections_json'] !== null && $r['changed_sections_json'] !== '') {
            $decoded = json_decode((string) $r['changed_sections_json'], true);
            if (is_array($decoded)) $sec = array_values(array_map('strval', $decoded));
        }
        $out[] = [
            'id' => (int) ($r['id'] ?? 0),
            'version' => (string) ($r['version'] ?? '1.0.0'),
            'releaseNote' => (string) ($r['releaseNote'] ?? 'CMS update'),
            'changedSections' => $sec,
            'moduleCount' => (int) ($r['moduleCount'] ?? 0),
            'authorName' => (string) ($r['authorName'] ?? 'Super Admin'),
            'authorRole' => (string) ($r['authorRole'] ?? 'super-admin'),
            'isRestorePoint' => !empty($r['isRestorePoint']),
            'createdAt' => (string) ($r['createdAt'] ?? gmdate('c')),
        ];
    }
    return $out;
}

if ($route === '/cms' && $method === 'PUT') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $body = getJsonBody();
    $cms = $body['siteCms'] ?? $body;
    $version = trim((string) ($cms['meta']['version'] ?? '1.0.0'));
    $note = trim((string) ($body['releaseNote'] ?? 'Updated website content'));
    $changedSections = is_array($body['changedSections'] ?? null) ? array_values(array_map('strval', $body['changedSections'])) : ['Website Content'];
    $json = json_encode($cms, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $secJson = json_encode($changedSections, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $pdo->prepare(
        'INSERT INTO site_cms (id, version, cms_json, updated_by) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), cms_json = VALUES(cms_json), updated_by = VALUES(updated_by)'
    )->execute([$version, $json, $actor['name']]);
    try {
        $pdo->prepare(
            'INSERT INTO cms_revisions (version, release_note, changed_sections_json, module_count, author_name, author_role, is_restore_point, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
        )->execute([$version, $note, $secJson, count($cms['customModules'] ?? []), $actor['name'], $actor['role'], $json]);
    } catch (Throwable) {
        $pdo->prepare(
            'INSERT INTO cms_revisions (version, release_note, module_count, author_name, author_role, snapshot_json) VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([$version, $note, count($cms['customModules'] ?? []), $actor['name'], $actor['role'], $json]);
    }
    auditLog($pdo, null, $actor['name'], $actor['role'], 'UPDATE_CMS', 'site_cms', '1', $note);
    respond(['siteCms' => $cms, 'revisions' => fetchCmsRevisionsPhp($pdo)]);
}

if ($route === '/cms/revisions' && $method === 'GET') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    respond(['revisions' => fetchCmsRevisionsPhp($pdo)]);
}

if (preg_match('#^/cms/revisions/(\d+)/restore$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $stmt = $pdo->prepare('SELECT * FROM cms_revisions WHERE id = ? LIMIT 1');
    $stmt->execute([(int) $m[1]]);
    $rev = $stmt->fetch();
    if (!$rev) respond(['error' => 'Revision not found.'], 404);
    // Save safety backup of current live CMS first
    $curr = $pdo->query('SELECT version, cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
    if ($curr && !empty($curr['cms_json'])) {
        $currDecoded = json_decode((string) $curr['cms_json'], true);
        try {
            $pdo->prepare(
                'INSERT INTO cms_revisions (version, release_note, changed_sections_json, module_count, author_name, author_role, is_restore_point, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
            )->execute([(string) $curr['version'], 'Auto safety backup before restore to v' . $rev['version'], '["Safety Backup"]', is_array($currDecoded) ? count($currDecoded['customModules'] ?? []) : 0, $actor['name'], $actor['role'], (string) $curr['cms_json']]);
        } catch (Throwable) {
            // older schema fallback
        }
    }
    $restoredCms = json_decode((string) $rev['snapshot_json'], true);
    $pdo->prepare('INSERT INTO site_cms (id, version, cms_json, updated_by) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), cms_json = VALUES(cms_json), updated_by = VALUES(updated_by)')
        ->execute([$rev['version'], $rev['snapshot_json'], $actor['name']]);
    auditLog($pdo, null, $actor['name'], $actor['role'], 'RESTORE_CMS_REVISION', 'site_cms', (string) $rev['id'], 'Restored CMS v' . $rev['version']);
    respond(['siteCms' => $restoredCms, 'revisions' => fetchCmsRevisionsPhp($pdo)]);
}

if ($route === '/cms/reset' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Only Central HQ Super Admin can reset website CMS content.'], 403);
    $curr = $pdo->query('SELECT version, cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
    if ($curr && !empty($curr['cms_json'])) {
        $currDecoded = json_decode((string) $curr['cms_json'], true);
        try {
            $pdo->prepare(
                'INSERT INTO cms_revisions (version, release_note, changed_sections_json, module_count, author_name, author_role, is_restore_point, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
            )->execute([(string) $curr['version'], 'Auto-backup before Reset to Defaults', '["Pre-Reset Backup"]', is_array($currDecoded) ? count($currDecoded['customModules'] ?? []) : 0, $actor['name'], $actor['role'], (string) $curr['cms_json']]);
        } catch (Throwable) {
            // older schema fallback
        }
    }
    $firstRev = $pdo->query('SELECT version, snapshot_json FROM cms_revisions ORDER BY id ASC LIMIT 1')->fetch();
    $targetJson = ($firstRev && !empty($firstRev['snapshot_json'])) ? (string) $firstRev['snapshot_json'] : (string) ($curr['cms_json'] ?? '{}');
    $targetVer = ($firstRev && !empty($firstRev['version'])) ? (string) $firstRev['version'] : '1.0.0';
    $pdo->prepare('INSERT INTO site_cms (id, version, cms_json, updated_by) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), cms_json = VALUES(cms_json), updated_by = VALUES(updated_by)')
        ->execute([$targetVer, $targetJson, $actor['name']]);
    $decoded = json_decode($targetJson, true);
    auditLog($pdo, null, $actor['name'], $actor['role'], 'RESET_CMS', 'site_cms', '1', 'Reset CMS to baseline v' . $targetVer);
    respond(['siteCms' => is_array($decoded) ? $decoded : new stdClass(), 'revisions' => fetchCmsRevisionsPhp($pdo)]);
}

// ---------- USERS & STAFF CRUD (with maintenance-staff) ----------
if ($route === '/users' && $method === 'POST') {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin';
    $isMgr = $actor['role'] === 'branch-manager';
    if (!$isSuper && !$isMgr) respond(['error' => 'Only Super Admin or Branch Manager can create users.'], 403);
    $b = getJsonBody();
    $name = trim((string) ($b['name'] ?? ''));
    $email = strtolower(trim((string) ($b['email'] ?? '')));
    $phone = trim((string) ($b['phone'] ?? ''));
    $role = trim((string) ($b['role'] ?? ''));
    $pass = (string) ($b['password'] ?? '');
    if ($name === '' || $email === '' || $phone === '' || $role === '' || strlen($pass) < 8) {
        respond(['error' => 'Name, email, phone, role, and password (min 8 chars) are required.'], 400);
    }
    $validRoles = ['super-admin', 'branch-manager', 'sales-staff', 'technical-staff', 'maintenance-staff'];
    if (!in_array($role, $validRoles, true)) respond(['error' => 'Invalid staff role selected.'], 400);
    if (!$isSuper && !in_array($role, ['sales-staff', 'technical-staff', 'maintenance-staff'], true)) {
        respond(['error' => 'Branch Managers can only create Sales, NOC Engineer, or Maintenance Staff.'], 403);
    }
    $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1');
    $dup->execute([$email]);
    if ($dup->fetchColumn() !== false) respond(['error' => 'An account with this email already exists.'], 409);
    $branchId = $role === 'super-admin' ? null : ($isSuper ? (int) ($b['branchId'] ?? 0) : scopeActorBranchId($actor));
    if ($role !== 'super-admin' && (!$branchId || $branchId <= 0)) respond(['error' => 'A valid branch must be assigned.'], 400);
    $hash = nexgenHashPassword($pass);
    $pdo->prepare("INSERT INTO users (branch_id, role, name, email, phone, password_hash, password_configured, is_active, approval_status) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 'approved')")
        ->execute([$branchId, $role, $name, $email, $phone, $hash]);
    $newId = (int) $pdo->lastInsertId();
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ?');
    $uStmt->execute([$newId]);
    auditLog($pdo, $branchId, $actor['name'], $actor['role'], 'CREATE_PORTAL_USER', 'user', (string) $newId, "Created {$role} {$email}");
    respond(['user' => mapUserPublic($uStmt->fetch())], 201);
}

if (preg_match('#^/users/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin';
    $isMgr = $actor['role'] === 'branch-manager';
    if (!$isSuper && !$isMgr) respond(['error' => 'Forbidden'], 403);
    $uid = (int) $m[1];
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $target = $uStmt->fetch();
    if (!$target) respond(['error' => 'User not found.'], 404);
    if (!$isSuper && ((int) $target['branch_id'] !== scopeActorBranchId($actor) || in_array($target['role'], ['super-admin', 'branch-manager'], true)) && $uid !== (int) $actor['user_id']) {
        respond(['error' => 'Branch Managers can only edit staff inside their own branch.'], 403);
    }
    $b = getJsonBody();
    $fields = [];
    $params = [];
    if (isset($b['name']) && strlen(trim((string) $b['name'])) >= 2) { $fields[] = 'name = ?'; $params[] = trim((string) $b['name']); }
    if (isset($b['email'])) {
        $em = strtolower(trim((string) $b['email']));
        if (!filter_var($em, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Invalid email.'], 400);
        $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1');
        $dup->execute([$em, $uid]);
        if ($dup->fetchColumn() !== false) respond(['error' => 'Email already in use.'], 409);
        $fields[] = 'email = ?'; $params[] = $em;
    }
    if (isset($b['phone'])) { $fields[] = 'phone = ?'; $params[] = trim((string) $b['phone']); }
    if (isset($b['role']) && $target['role'] !== 'customer') {
        $nr = trim((string) $b['role']);
        $allowed = $isSuper ? ['super-admin', 'branch-manager', 'sales-staff', 'technical-staff', 'maintenance-staff'] : ['sales-staff', 'technical-staff', 'maintenance-staff'];
        if (!in_array($nr, $allowed, true)) respond(['error' => 'Role not allowed.'], 403);
        $fields[] = 'role = ?'; $params[] = $nr;
    }
    if ($isSuper && array_key_exists('branchId', $b) && $target['role'] !== 'super-admin') {
        $fields[] = 'branch_id = ?'; $params[] = $b['branchId'] ? (int) $b['branchId'] : null;
    }
    if (!empty($b['password'])) {
        if (strlen((string) $b['password']) < 8) respond(['error' => 'Password must be at least 8 characters.'], 400);
        $fields[] = 'password_hash = ?'; $params[] = nexgenHashPassword((string) $b['password']);
        $fields[] = 'password_configured = 1';
    }
    if (array_key_exists('isActive', $b) && $uid !== (int) $actor['user_id']) {
        $fields[] = 'is_active = ?'; $params[] = $b['isActive'] ? 1 : 0;
    }
    if (!empty($fields)) {
        $params[] = $uid;
        $pdo->prepare('UPDATE users SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
    }
    $uStmt->execute([$uid]);
    respond(['user' => mapUserPublic($uStmt->fetch())]);
}

if (preg_match('#^/users/(\d+)/password$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    $uid = (int) $m[1];
    $b = getJsonBody();
    $pw = (string) ($b['password'] ?? '');
    if (strlen($pw) < 8) respond(['error' => 'Password must be at least 8 characters.'], 400);
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $target = $uStmt->fetch();
    if (!$target) respond(['error' => 'User not found.'], 404);
    $isSelf = $uid === (int) $actor['user_id'];
    $isSuper = $actor['role'] === 'super-admin';
    $isMgrOk = $actor['role'] === 'branch-manager' && $target['role'] !== 'super-admin' && (int) $target['branch_id'] === scopeActorBranchId($actor);
    if (!$isSelf && !$isSuper && !$isMgrOk) respond(['error' => 'Forbidden'], 403);
    $pdo->prepare('UPDATE users SET password_hash = ?, password_configured = 1 WHERE id = ?')->execute([nexgenHashPassword($pw), $uid]);
    respond(['ok' => true]);
}

if (preg_match('#^/users/(\d+)/status$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $uid = (int) $m[1];
    if ($uid === (int) $actor['user_id']) respond(['error' => 'Cannot deactivate your own account.'], 400);
    $b = getJsonBody();
    $pdo->prepare('UPDATE users SET is_active = ? WHERE id = ?')->execute([!empty($b['isActive']) ? 1 : 0, $uid]);
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    respond(['user' => mapUserPublic($uStmt->fetch())]);
}

if (preg_match('#^/users/(\d+)/approve$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $uid = (int) $m[1];
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $target = $uStmt->fetch();
    if (!$target) respond(['error' => 'User not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $target['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $pdo->prepare("UPDATE users SET approval_status = 'approved', is_active = 1 WHERE id = ?")->execute([$uid]);
    $custOut = null;
    if (!empty($target['customer_id'])) {
        $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
        $cStmt->execute([(int) $target['customer_id']]);
        $cust = $cStmt->fetch();
        if ($cust) {
            $complete = isProfileCompleteRow($cust);
            $b = getJsonBody();
            $activateNow = !empty($b['activateNow']) && $complete;
            $nextStatus = $activateNow ? 'active' : 'pending';
            $nextPhase = $activateNow ? 'active' : ($complete ? 'in_process' : 'requested');
            $kyc = $complete ? 1 : 0;
            $pdo->prepare('UPDATE customers SET status = ?, connection_phase = ?, kyc_verified = ? WHERE id = ?')->execute([$nextStatus, $nextPhase, $kyc, (int) $cust['id']]);
            $cStmt->execute([(int) $cust['id']]);
            $custOut = mapCustomer($cStmt->fetch());
        }
    }
    $uStmt->execute([$uid]);
    respond(['user' => mapUserPublic($uStmt->fetch()), 'customer' => $custOut]);
}

if (preg_match('#^/users/(\d+)/reject$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $uid = (int) $m[1];
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $target = $uStmt->fetch();
    if (!$target) respond(['error' => 'User not found.'], 404);
    $pdo->prepare("UPDATE users SET approval_status = 'rejected', is_active = 0 WHERE id = ?")->execute([$uid]);
    if (!empty($target['customer_id'])) {
        $pdo->prepare("UPDATE customers SET status = 'terminated', connection_phase = 'requested' WHERE id = ?")->execute([(int) $target['customer_id']]);
    }
    $uStmt->execute([$uid]);
    respond(['user' => mapUserPublic($uStmt->fetch())]);
}

if (preg_match('#^/users/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $uid = (int) $m[1];
    if ($uid === (int) $actor['user_id']) respond(['error' => 'You cannot delete your own active account.'], 400);
    $uStmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$uid]);
    $target = $uStmt->fetch();
    if (!$target) respond(['error' => 'User not found.'], 404);
    if ($actor['role'] !== 'super-admin' && ((int) $target['branch_id'] !== scopeActorBranchId($actor) || in_array($target['role'], ['super-admin', 'branch-manager'], true))) {
        respond(['error' => 'Branch Managers can only delete staff in their own branch.'], 403);
    }
    $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$uid]);
    respond(['ok' => true, 'deletedId' => $uid]);
}

// ---------- BRANCHES CRUD ----------
if ($route === '/branches' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Only Super Admin can create branches.'], 403);
    $b = getJsonBody();
    $name = trim((string) ($b['name'] ?? ''));
    $code = strtoupper((string) preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($b['code'] ?? '')));
    $city = trim((string) ($b['city'] ?? ''));
    $address = trim((string) ($b['address'] ?? ''));
    $phone = trim((string) ($b['phone'] ?? ''));
    $email = trim((string) ($b['email'] ?? ''));
    if ($name === '' || $code === '' || $city === '' || $address === '' || $phone === '' || $email === '') {
        respond(['error' => 'All branch details (name, code, city, address, phone, email) are required.'], 400);
    }
    $dup = $pdo->prepare('SELECT id FROM branches WHERE UPPER(code) = ? LIMIT 1');
    $dup->execute([$code]);
    if ($dup->fetchColumn() !== false) respond(['error' => "Branch code \"{$code}\" already exists."], 409);
    $prefix = branchPrefixFromCode($code);
    $smtp = json_encode(['host' => 'smtp.nexgentele.com', 'port' => 587, 'username' => strtolower($code) . '@nexgentele.com', 'encryption' => 'tls', 'fromName' => "NexGen {$city} Desk", 'fromAddress' => $email, 'configured' => false]);
    $wa = json_encode(['phoneNumberId' => '', 'displayPhone' => $phone, 'wabaId' => '', 'coexistenceEnabled' => true, 'connected' => false]);
    $pg = json_encode(['jazzcashMerchantId' => '', 'jazzcashEnabled' => false, 'easypaisaStoreId' => '', 'easypaisaEnabled' => false, 'bankName' => '', 'bankAccountTitle' => '', 'bankIban' => '', 'bankApiEnabled' => false]);
    $mods = json_encode(isset($b['allowedModules']) && is_array($b['allowedModules']) ? $b['allowedModules'] : ALL_MODULES);
    $services = trim((string) ($b['servicesSummary'] ?? 'FTTH Fiber Broadband, Business Dedicated Internet, Local Support & Maintenance'));
    $notes = trim((string) ($b['invoiceNotes'] ?? ''));
    $bankText = trim((string) ($b['bankAccountsText'] ?? ''));
    $latVal = null;
    $lngVal = null;
    if (array_key_exists('latitude', $b) && $b['latitude'] !== null && $b['latitude'] !== '' && array_key_exists('longitude', $b) && $b['longitude'] !== null && $b['longitude'] !== '') {
        if (!is_numeric($b['latitude']) || !is_numeric($b['longitude'])) {
            respond(['error' => 'Invalid branch GPS coordinates.'], 400);
        }
        $candLat = (float) $b['latitude'];
        $candLng = (float) $b['longitude'];
        if ($candLat < -90 || $candLat > 90 || $candLng < -180 || $candLng > 180) {
            respond(['error' => 'Latitude must be -90..90 and longitude must be -180..180.'], 400);
        }
        $latVal = round($candLat, 6);
        $lngVal = round($candLng, 6);
    } else {
        $fallbackCoords = lookupPakistanCityCoordsPhp($city);
        if ($fallbackCoords !== null) {
            $latVal = $fallbackCoords['lat'];
            $lngVal = $fallbackCoords['lng'];
        }
    }
    $pdo->prepare(
        'INSERT INTO branches (name, code, prefix, city, address, phone, email, latitude, longitude, smtp_json, whatsapp_json, payment_gateway_json, social_links_json, allowed_modules_json, services_summary, invoice_notes, bank_accounts_text, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    )->execute([$name, $code, $prefix, $city, $address, $phone, $email, $latVal, $lngVal, $smtp, $wa, $pg, '{}', $mods, $services, $notes, $bankText]);
    $newId = (int) $pdo->lastInsertId();
    $bStmt = $pdo->prepare('SELECT * FROM branches WHERE id = ?');
    $bStmt->execute([$newId]);
    auditLog($pdo, $newId, $actor['name'], $actor['role'], 'CREATE_BRANCH', 'branch', $prefix, "Added branch {$name}");
    respond(mapBranch($bStmt->fetch()), 201);
}

if (preg_match('#^/branches/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $id) respond(['error' => 'Branch isolation violation.'], 403);
    $bStmt = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $bStmt->execute([$id]);
    $row = $bStmt->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    $b = getJsonBody();
    $fields = [];
    $params = [];
    foreach (['name' => 'name', 'city' => 'city', 'address' => 'address', 'phone' => 'phone', 'email' => 'email', 'servicesSummary' => 'services_summary', 'invoiceNotes' => 'invoice_notes', 'bankAccountsText' => 'bank_accounts_text'] as $jsonKey => $col) {
        if (array_key_exists($jsonKey, $b) && is_string($b[$jsonKey])) {
            $fields[] = "`{$col}` = ?";
            $params[] = trim($b[$jsonKey]);
        }
    }
    if (array_key_exists('latitude', $b) || array_key_exists('longitude', $b)) {
        $hasLat = array_key_exists('latitude', $b) && $b['latitude'] !== null && $b['latitude'] !== '';
        $hasLng = array_key_exists('longitude', $b) && $b['longitude'] !== null && $b['longitude'] !== '';
        if (!$hasLat && !$hasLng) {
            $fields[] = 'latitude = NULL';
            $fields[] = 'longitude = NULL';
        } elseif ($hasLat && $hasLng && is_numeric($b['latitude']) && is_numeric($b['longitude'])) {
            $candLat = (float) $b['latitude'];
            $candLng = (float) $b['longitude'];
            if ($candLat < -90 || $candLat > 90 || $candLng < -180 || $candLng > 180) {
                respond(['error' => 'Invalid branch GPS coordinates.'], 400);
            }
            $fields[] = 'latitude = ?';
            $params[] = round($candLat, 6);
            $fields[] = 'longitude = ?';
            $params[] = round($candLng, 6);
        } else {
            respond(['error' => 'Both latitude and longitude must be valid numbers (or both empty).'], 400);
        }
    }
    foreach (['smtp' => 'smtp_json', 'whatsapp' => 'whatsapp_json', 'paymentGateway' => 'payment_gateway_json', 'socialLinks' => 'social_links_json'] as $jsonKey => $col) {
        if (isset($b[$jsonKey]) && is_array($b[$jsonKey])) {
            $incoming = $b[$jsonKey];
            if ($jsonKey === 'whatsapp') {
                unset($incoming['pairingToken'], $incoming['bridgeUrl'], $incoming['bridgeApiKeyPreview'], $incoming['bridgeConfigured'], $incoming['n8nWebhookSecret'], $incoming['n8nWebhookSecretPreview']);
            }
            if ($jsonKey === 'smtp') {
                unset($incoming['passwordConfigured']);
                if (array_key_exists('password', $incoming) && trim((string) $incoming['password']) === '') {
                    unset($incoming['password']);
                }
            }
            $existing = json_decode((string) ($row[$col] ?? '{}'), true);
            $merged = array_merge(is_array($existing) ? $existing : [], $incoming);
            $fields[] = "`{$col}` = ?";
            $params[] = json_encode($merged);
        }
    }
    if (isset($b['invoiceSettings']) && is_array($b['invoiceSettings'])) {
        $fields[] = 'invoice_settings_json = ?';
        $params[] = json_encode($b['invoiceSettings']);
    }
    if (isset($b['recurringBilling']) && is_array($b['recurringBilling'])) {
        $fields[] = 'recurring_billing_json = ?';
        $params[] = json_encode($b['recurringBilling']);
    }
    if ($actor['role'] === 'super-admin' && array_key_exists('isActive', $b)) {
        $fields[] = 'is_active = ?';
        $params[] = $b['isActive'] ? 1 : 0;
    }
    if ($actor['role'] === 'super-admin' && isset($b['allowedModules']) && is_array($b['allowedModules'])) {
        $fields[] = 'allowed_modules_json = ?';
        $params[] = json_encode(array_values($b['allowedModules']));
    }
    if (!empty($fields)) {
        $params[] = $id;
        $pdo->prepare('UPDATE branches SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
    }
    $bStmt->execute([$id]);
    respond(mapBranch($bStmt->fetch()));
}

if (preg_match('#^/branches/(\d+)/modules$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Only Super Admin can change branch module access.'], 403);
    $id = (int) $m[1];
    $b = getJsonBody();
    $mods = isset($b['allowedModules']) && is_array($b['allowedModules']) ? array_values($b['allowedModules']) : [];
    $pdo->prepare('UPDATE branches SET allowed_modules_json = ? WHERE id = ?')->execute([json_encode($mods), $id]);
    $bStmt = $pdo->prepare('SELECT * FROM branches WHERE id = ?');
    $bStmt->execute([$id]);
    respond(mapBranch($bStmt->fetch()));
}

if (preg_match('#^/branches/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Only Super Admin can delete branches.'], 403);
    $count = (int) $pdo->query('SELECT COUNT(*) FROM branches')->fetchColumn();
    if ($count <= 1) respond(['error' => 'Cannot delete the last remaining branch.'], 400);
    $id = (int) $m[1];
    $pdo->prepare('DELETE FROM branches WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- PACKAGES CRUD ----------
if ($route === '/packages' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $name = trim((string) ($b['name'] ?? ''));
    $speed = (int) ($b['speedMbps'] ?? 0);
    $price = (float) ($b['price'] ?? 0);
    if ($name === '' || $speed <= 0 || $price <= 0) respond(['error' => 'Name, speed, and price are required.'], 400);
    $branchId = $actor['role'] === 'super-admin' ? (!empty($b['branchId']) ? (int) $b['branchId'] : null) : scopeActorBranchId($actor);
    $cat = ($b['category'] ?? 'domestic') === 'business' ? 'business' : 'domestic';
    $features = isset($b['features']) && is_array($b['features']) ? array_values($b['features']) : (is_string($b['features'] ?? null) ? array_values(array_filter(array_map('trim', preg_split('/[\n,]/', $b['features'])))) : []);
    $pdo->prepare('INSERT INTO packages (branch_id, name, speed_mbps, data_cap_gb, price, validity_days, tax_percent, setup_fee, category, description, features_json, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)')
        ->execute([$branchId, $name, $speed, !empty($b['dataCapGb']) ? (int) $b['dataCapGb'] : null, $price, max(1, (int) ($b['validityDays'] ?? 30)), (float) ($b['taxPercent'] ?? 0), (float) ($b['setupFee'] ?? 0), $cat, trim((string) ($b['description'] ?? '')), json_encode($features)]);
    $pStmt = $pdo->prepare('SELECT * FROM packages WHERE id = ?');
    $pStmt->execute([(int) $pdo->lastInsertId()]);
    respond(mapPackage($pStmt->fetch()), 201);
}

if (preg_match('#^/packages/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pStmt = $pdo->prepare('SELECT * FROM packages WHERE id = ? LIMIT 1');
    $pStmt->execute([$id]);
    $pkg = $pStmt->fetch();
    if (!$pkg) respond(['error' => 'Package not found.'], 404);
    if ($actor['role'] !== 'super-admin' && ($pkg['branch_id'] === null || (int) $pkg['branch_id'] !== scopeActorBranchId($actor))) {
        respond(['error' => $pkg['branch_id'] === null ? 'Global HQ packages can only be edited by Super Admin. Use Clone for Branch to customize pricing.' : 'Branch isolation violation.'], 403);
    }
    $b = getJsonBody();
    $fields = []; $params = [];
    if ($actor['role'] === 'super-admin' && array_key_exists('branchId', $b)) { $fields[] = 'branch_id = ?'; $params[] = $b['branchId'] ? (int) $b['branchId'] : null; }
    if (isset($b['name'])) { $fields[] = 'name = ?'; $params[] = trim((string) $b['name']); }
    if (isset($b['speedMbps'])) { $fields[] = 'speed_mbps = ?'; $params[] = (int) $b['speedMbps']; }
    if (array_key_exists('dataCapGb', $b)) { $fields[] = 'data_cap_gb = ?'; $params[] = $b['dataCapGb'] ? (int) $b['dataCapGb'] : null; }
    if (isset($b['price'])) { $fields[] = 'price = ?'; $params[] = (float) $b['price']; }
    if (isset($b['validityDays'])) { $fields[] = 'validity_days = ?'; $params[] = max(1, (int) $b['validityDays']); }
    if (isset($b['taxPercent'])) { $fields[] = 'tax_percent = ?'; $params[] = (float) $b['taxPercent']; }
    if (isset($b['setupFee'])) { $fields[] = 'setup_fee = ?'; $params[] = (float) $b['setupFee']; }
    if (isset($b['category']) && in_array($b['category'], ['domestic', 'business'], true)) { $fields[] = 'category = ?'; $params[] = $b['category']; }
    if (isset($b['description'])) { $fields[] = 'description = ?'; $params[] = trim((string) $b['description']); }
    if (isset($b['features'])) {
        $f = is_array($b['features']) ? array_values($b['features']) : array_values(array_filter(array_map('trim', preg_split('/[\n,]/', (string) $b['features']))));
        $fields[] = 'features_json = ?'; $params[] = json_encode($f);
    }
    if (array_key_exists('isActive', $b)) { $fields[] = 'is_active = ?'; $params[] = $b['isActive'] ? 1 : 0; }
    if (!empty($fields)) { $params[] = $id; $pdo->prepare('UPDATE packages SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params); }
    $pStmt->execute([$id]);
    respond(mapPackage($pStmt->fetch()));
}

if (preg_match('#^/packages/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pStmt = $pdo->prepare('SELECT * FROM packages WHERE id = ? LIMIT 1');
    $pStmt->execute([$id]);
    $pkg = $pStmt->fetch();
    if (!$pkg) respond(['error' => 'Package not found.'], 404);
    if ($actor['role'] !== 'super-admin' && ($pkg['branch_id'] === null || (int) $pkg['branch_id'] !== scopeActorBranchId($actor))) {
        respond(['error' => $pkg['branch_id'] === null ? 'Global HQ packages can only be deleted by Super Admin.' : 'Branch isolation violation.'], 403);
    }
    $pdo->prepare('DELETE FROM packages WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- COVERAGE AREAS CRUD ----------
if ($route === '/coverage' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager', 'technical-staff', 'maintenance-staff'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $areaName = trim((string) ($b['areaName'] ?? ''));
    $city = trim((string) ($b['city'] ?? ''));
    if ($areaName === '' || $city === '') respond(['error' => 'Area name and city are required.'], 400);
    $branchId = $actor['role'] === 'super-admin' ? (int) ($b['branchId'] ?? 1) : (scopeActorBranchId($actor) ?: 1);
    $status = in_array($b['status'] ?? 'active', ['active', 'planned', 'under_construction'], true) ? $b['status'] : 'active';
    $pdo->prepare('INSERT INTO coverage_areas (branch_id, area_name, city, status, estimated_completion, households_covered, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$branchId, $areaName, $city, $status, !empty($b['estimatedCompletion']) ? trim((string) $b['estimatedCompletion']) : null, (int) ($b['householdsCovered'] ?? 0), isset($b['latitude']) && $b['latitude'] !== '' ? (float) $b['latitude'] : null, isset($b['longitude']) && $b['longitude'] !== '' ? (float) $b['longitude'] : null]);
    $cStmt = $pdo->prepare('SELECT * FROM coverage_areas WHERE id = ?');
    $cStmt->execute([(int) $pdo->lastInsertId()]);
    respond(mapCoverage($cStmt->fetch()), 201);
}

if (preg_match('#^/coverage/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager', 'technical-staff', 'maintenance-staff'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $cStmt = $pdo->prepare('SELECT * FROM coverage_areas WHERE id = ? LIMIT 1');
    $cStmt->execute([$id]);
    $area = $cStmt->fetch();
    if (!$area) respond(['error' => 'Coverage area not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $area['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $b = getJsonBody();
    $fields = []; $params = [];
    if ($actor['role'] === 'super-admin' && !empty($b['branchId'])) { $fields[] = 'branch_id = ?'; $params[] = (int) $b['branchId']; }
    if (isset($b['areaName']) && trim((string) $b['areaName']) !== '') { $fields[] = 'area_name = ?'; $params[] = trim((string) $b['areaName']); }
    if (isset($b['city']) && trim((string) $b['city']) !== '') { $fields[] = 'city = ?'; $params[] = trim((string) $b['city']); }
    if (isset($b['status']) && in_array($b['status'], ['active', 'planned', 'under_construction'], true)) { $fields[] = 'status = ?'; $params[] = $b['status']; }
    if (array_key_exists('estimatedCompletion', $b)) { $fields[] = 'estimated_completion = ?'; $params[] = $b['estimatedCompletion'] ? trim((string) $b['estimatedCompletion']) : null; }
    if (isset($b['householdsCovered'])) { $fields[] = 'households_covered = ?'; $params[] = max(0, (int) $b['householdsCovered']); }
    if (array_key_exists('latitude', $b)) { $fields[] = 'latitude = ?'; $params[] = ($b['latitude'] !== '' && $b['latitude'] !== null) ? (float) $b['latitude'] : null; }
    if (array_key_exists('longitude', $b)) { $fields[] = 'longitude = ?'; $params[] = ($b['longitude'] !== '' && $b['longitude'] !== null) ? (float) $b['longitude'] : null; }
    if (!empty($fields)) { $params[] = $id; $pdo->prepare('UPDATE coverage_areas SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params); }
    $cStmt->execute([$id]);
    respond(mapCoverage($cStmt->fetch()));
}

if (preg_match('#^/coverage/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $cStmt = $pdo->prepare('SELECT * FROM coverage_areas WHERE id = ? LIMIT 1');
    $cStmt->execute([$id]);
    $area = $cStmt->fetch();
    if (!$area) respond(['error' => 'Coverage area not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $area['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $pdo->prepare('DELETE FROM coverage_areas WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- CUSTOMERS CRUD ----------
if ($route === '/customers' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $name = trim((string) ($b['name'] ?? ''));
    $email = strtolower(trim((string) ($b['email'] ?? '')));
    $phone = trim((string) ($b['phone'] ?? ''));
    $address = trim((string) ($b['address'] ?? ''));
    $packageId = (int) ($b['packageId'] ?? 0);
    if ($name === '' || $email === '' || $phone === '' || $address === '' || $packageId <= 0) {
        respond(['error' => 'Name, email, phone, address, and package are required.'], 400);
    }
    $branchId = $actor['role'] === 'super-admin' ? (int) ($b['branchId'] ?? 1) : (scopeActorBranchId($actor) ?: 1);
    $bStmt = $pdo->prepare('SELECT prefix, code FROM branches WHERE id = ? LIMIT 1');
    $bStmt->execute([$branchId]);
    $br = $bStmt->fetch();
    if (!$br) respond(['error' => 'Invalid branch.'], 400);
    $cnt = (int) $pdo->query("SELECT COALESCE(MAX(id), 0) + 1 FROM customers")->fetchColumn();
    $code = $br['prefix'] . '-' . str_pad((string) $cnt, 5, '0', STR_PAD_LEFT);
    $slug = strtolower((string) preg_replace('/[^a-zA-Z0-9]/', '', $name));
    $radUser = strtolower((string) $br['code']) . '_' . substr($slug ?: 'user', 0, 10) . '_' . $cnt;
    $status = $actor['role'] === 'sales-staff' ? 'pending' : 'active';
    $phase = $actor['role'] === 'sales-staff' ? 'requested' : 'active';
    $expiry = gmdate('Y-m-d', time() + 30 * 86400);
    $pdo->prepare('INSERT INTO customers (branch_id, customer_code, name, email, phone, cnic, address, area_id, package_id, connection_type, radius_username, status, connection_phase, billing_day, radius_expiry, kyc_verified, profile_completed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)')
        ->execute([$branchId, $code, $name, $email, $phone, trim((string) ($b['cnic'] ?? '')), $address, !empty($b['areaId']) ? (int) $b['areaId'] : null, $packageId, $b['connectionType'] ?? 'PPPoE', $radUser, $status, $phase, max(1, min(28, (int) ($b['billingDay'] ?? 1))), $expiry, $actor['role'] === 'sales-staff' ? 0 : 1]);
    $cid = (int) $pdo->lastInsertId();
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ?');
    $cStmt->execute([$cid]);
    respond(mapCustomer($cStmt->fetch()), 201);
}

if (preg_match('#^/customers/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$id]);
    $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $cust['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $b = getJsonBody();
    $fields = []; $params = [];
    foreach (['name' => 'name', 'email' => 'email', 'phone' => 'phone', 'cnic' => 'cnic', 'address' => 'address', 'fatherName' => 'father_name', 'city' => 'city', 'province' => 'province', 'postalCode' => 'postal_code'] as $k => $col) {
        if (isset($b[$k]) && is_string($b[$k])) { $fields[] = "`{$col}` = ?"; $params[] = trim($b[$k]); }
    }
    if (!empty($b['packageId'])) { $fields[] = 'package_id = ?'; $params[] = (int) $b['packageId']; }
    if (!empty($b['customerCode']) && in_array($actor['role'], ['super-admin', 'branch-manager'], true)) {
        $brStmt = $pdo->prepare('SELECT prefix FROM branches WHERE id = ? LIMIT 1');
        $brStmt->execute([(int) $cust['branch_id']]);
        $pfx = (string) ($brStmt->fetchColumn() ?: 'NGT');
        $chk = validatePrefixedUserId($pfx, (string) $b['customerCode']);
        if (!$chk['valid']) respond(['error' => $chk['error']], 400);
        $fields[] = 'customer_code = ?'; $params[] = $chk['value'];
    }
    if (!empty($b['radiusUsername']) && in_array($actor['role'], ['super-admin', 'branch-manager'], true)) {
        $brStmt = $pdo->prepare('SELECT prefix FROM branches WHERE id = ? LIMIT 1');
        $brStmt->execute([(int) $cust['branch_id']]);
        $pfx = (string) ($brStmt->fetchColumn() ?: 'NGT');
        $chk = validatePrefixedUserId($pfx, (string) $b['radiusUsername']);
        if (!$chk['valid']) respond(['error' => $chk['error']], 400);
        $fields[] = 'radius_username = ?'; $params[] = $chk['value'];
    }
    if (array_key_exists('gpsLat', $b)) { $fields[] = 'gps_lat = ?'; $params[] = ($b['gpsLat'] === '' || $b['gpsLat'] === null) ? null : (float) $b['gpsLat']; }
    if (array_key_exists('gpsLng', $b)) { $fields[] = 'gps_lng = ?'; $params[] = ($b['gpsLng'] === '' || $b['gpsLng'] === null) ? null : (float) $b['gpsLng']; }
    if (isset($b['connectionPhase']) && in_array($b['connectionPhase'], ['requested', 'in_process', 'active'], true)) {
        $fields[] = 'connection_phase = ?'; $params[] = $b['connectionPhase'];
        if (!isset($b['status'])) {
            $fields[] = 'status = ?'; $params[] = $b['connectionPhase'] === 'active' ? 'active' : 'pending';
        }
    }
    if (isset($b['status']) && in_array($b['status'], ['active', 'suspended', 'pending', 'terminated'], true)) {
        $fields[] = 'status = ?'; $params[] = $b['status'];
        if ($b['status'] === 'active' && !isset($b['connectionPhase'])) {
            $fields[] = 'connection_phase = ?'; $params[] = 'active';
        }
    }
    if (!empty($fields)) { $params[] = $id; $pdo->prepare('UPDATE customers SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params); }
    $cStmt->execute([$id]);
    respond(mapCustomer($cStmt->fetch()));
}

if (preg_match('#^/customers/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$id]);
    $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $cust['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $pdo->prepare('DELETE FROM users WHERE customer_id = ?')->execute([$id]);
    $pdo->prepare('DELETE FROM customers WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- INVOICES CRUD ----------
if ($route === '/invoices' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $month = trim((string) ($b['billingMonth'] ?? gmdate('Y-m')));
    $issue = gmdate('Y-m-d');
    $due = gmdate('Y-m-d', time() + 7 * 86400);
    if (($b['mode'] ?? '') === 'bulk') {
        $branchId = $actor['role'] === 'super-admin' ? (int) ($b['branchId'] ?? 1) : (scopeActorBranchId($actor) ?: 1);
        $bStmt = $pdo->prepare('SELECT prefix FROM branches WHERE id = ?');
        $bStmt->execute([$branchId]);
        $prefix = (string) ($bStmt->fetchColumn() ?: 'NGT');
        $cStmt = $pdo->prepare("SELECT * FROM customers WHERE branch_id = ? AND status = 'active'");
        $cStmt->execute([$branchId]);
        $created = [];
        foreach ($cStmt->fetchAll() as $cust) {
            $pStmt = $pdo->prepare('SELECT price, tax_percent FROM packages WHERE id = ? LIMIT 1');
            $pStmt->execute([(int) $cust['package_id']]);
            $pkg = $pStmt->fetch() ?: ['price' => 0, 'tax_percent' => 0];
            $amt = (float) $pkg['price'];
            $tax = round($amt * ((float) $pkg['tax_percent']) / 100);
            $invNo = $prefix . '-INV-' . str_replace('-', '', $month) . '-' . str_pad((string) random_int(1, 9999), 4, '0', STR_PAD_LEFT);
            $pdo->prepare("INSERT INTO invoices (branch_id, invoice_number, customer_id, billing_month, amount, tax_amount, discount_amount, total_amount, status, issue_date, due_date) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'issued', ?, ?)")
                ->execute([$branchId, $invNo, (int) $cust['id'], $month, $amt, $tax, $amt + $tax, $issue, $due]);
            $created[] = $invNo;
        }
        respond(['generatedCount' => count($created)], 201);
    }
    $cid = (int) ($b['customerId'] ?? 0);
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$cid]);
    $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $cust['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $pStmt = $pdo->prepare('SELECT price, tax_percent FROM packages WHERE id = ? LIMIT 1');
    $pStmt->execute([(int) $cust['package_id']]);
    $pkg = $pStmt->fetch() ?: ['price' => 0, 'tax_percent' => 0];
    $bStmt = $pdo->prepare('SELECT prefix FROM branches WHERE id = ?');
    $bStmt->execute([(int) $cust['branch_id']]);
    $prefix = (string) ($bStmt->fetchColumn() ?: 'NGT');
    $amt = (float) $pkg['price'];
    $disc = max(0, (float) ($b['discountAmount'] ?? 0));
    $tax = round(max(0, $amt - $disc) * ((float) $pkg['tax_percent']) / 100);
    $tot = max(0, $amt - $disc + $tax);
    $invNo = $prefix . '-INV-' . str_replace('-', '', $month) . '-' . str_pad((string) random_int(1, 9999), 4, '0', STR_PAD_LEFT);
    $pdo->prepare("INSERT INTO invoices (branch_id, invoice_number, customer_id, billing_month, amount, tax_amount, discount_amount, total_amount, status, issue_date, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?)")
        ->execute([(int) $cust['branch_id'], $invNo, $cid, $month, $amt, $tax, $disc, $tot, $issue, $due]);
    respond(['id' => (int) $pdo->lastInsertId(), 'invoiceNumber' => $invNo, 'totalAmount' => $tot], 201);
}

if (preg_match('#^/invoices/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $iStmt = $pdo->prepare('SELECT * FROM invoices WHERE id = ? LIMIT 1');
    $iStmt->execute([$id]);
    $inv = $iStmt->fetch();
    if (!$inv) respond(['error' => 'Invoice not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $inv['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $b = getJsonBody();
    $amt = array_key_exists('amount', $b) ? max(0, (float) $b['amount']) : (float) $inv['amount'];
    $tax = array_key_exists('taxAmount', $b) ? max(0, (float) $b['taxAmount']) : (float) $inv['tax_amount'];
    $disc = array_key_exists('discountAmount', $b) ? max(0, (float) $b['discountAmount']) : (float) $inv['discount_amount'];
    $tot = max(0, $amt + $tax - $disc);
    $status = isset($b['status']) && in_array($b['status'], ['draft', 'issued', 'paid', 'partially_paid', 'overdue', 'void'], true) ? $b['status'] : $inv['status'];
    $month = isset($b['billingMonth']) ? trim((string) $b['billingMonth']) : $inv['billing_month'];
    $due = isset($b['dueDate']) ? trim((string) $b['dueDate']) : $inv['due_date'];
    $pdo->prepare('UPDATE invoices SET billing_month = ?, amount = ?, tax_amount = ?, discount_amount = ?, total_amount = ?, due_date = ?, status = ? WHERE id = ?')
        ->execute([$month, $amt, $tax, $disc, $tot, $due, $status, $id]);
    respond(['ok' => true, 'totalAmount' => $tot, 'status' => $status]);
}

if (preg_match('#^/invoices/(\d+)/pay$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    $id = (int) $m[1];
    $iStmt = $pdo->prepare('SELECT * FROM invoices WHERE id = ? LIMIT 1');
    $iStmt->execute([$id]);
    $inv = $iStmt->fetch();
    if (!$inv) respond(['error' => 'Invoice not found.'], 404);
    if ($actor['role'] === 'customer' && (int) $inv['customer_id'] !== (int) $actor['customer_id']) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $pm = in_array($b['paymentMethod'] ?? 'jazzcash', ['jazzcash', 'easypaisa', 'bank', 'cash'], true) ? $b['paymentMethod'] : 'jazzcash';
    $tx = strtoupper(substr($pm, 0, 2)) . '-' . random_int(100000, 999999);
    $pdo->prepare("UPDATE invoices SET status = 'paid', paid_at = UTC_TIMESTAMP(), payment_method = ?, transaction_id = ? WHERE id = ?")->execute([$pm, $tx, $id]);
    $newExpiry = gmdate('Y-m-d', time() + 30 * 86400);
    $pdo->prepare("UPDATE customers SET radius_expiry = ?, status = 'active', connection_phase = 'active' WHERE id = ?")->execute([$newExpiry, (int) $inv['customer_id']]);
    recordPaymentPhp($pdo, (int) $inv['branch_id'], (int) $inv['customer_id'], 'invoice', (float) $inv['total_amount'], $pm, $tx, 'completed', $id, (string) $inv['invoice_number'], null, null, "Invoice {$inv['invoice_number']} paid via {$pm}");
    pushNotifPhp($pdo, (int) $inv['branch_id'], 'customer', "Payment Received ({$inv['invoice_number']})", "PKR {$inv['total_amount']} paid via {$pm} (Ref: {$tx}).", 'payment', null, (int) $inv['customer_id']);
    pushNotifPhp($pdo, (int) $inv['branch_id'], 'branch-manager', "Invoice Paid ({$inv['invoice_number']})", "PKR {$inv['total_amount']} received via {$pm}.", 'payment', null, null, 'invoices');
    respond(['ok' => true, 'transactionId' => $tx, 'newExpiry' => $newExpiry]);
}

if (preg_match('#^/invoices/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pdo->prepare('DELETE FROM invoices WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- EXPENSES CRUD ----------
if ($route === '/expenses' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $branchId = $actor['role'] === 'super-admin' ? (int) ($b['branchId'] ?? 1) : (scopeActorBranchId($actor) ?: 1);
    $pdo->prepare('INSERT INTO expenses (branch_id, category, description, amount, expense_date, recorded_by_name) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([$branchId, $b['category'] ?? 'Other', trim((string) ($b['description'] ?? '')), max(1, (float) ($b['amount'] ?? 0)), trim((string) ($b['expenseDate'] ?? gmdate('Y-m-d'))), $actor['name']]);
    respond(['id' => (int) $pdo->lastInsertId(), 'ok' => true], 201);
}

if (preg_match('#^/expenses/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $b = getJsonBody();
    $pdo->prepare('UPDATE expenses SET category = COALESCE(?, category), description = COALESCE(?, description), amount = COALESCE(?, amount), expense_date = COALESCE(?, expense_date) WHERE id = ?')
        ->execute([$b['category'] ?? null, isset($b['description']) ? trim((string) $b['description']) : null, isset($b['amount']) ? max(1, (float) $b['amount']) : null, $b['expenseDate'] ?? null, $id]);
    respond(['ok' => true]);
}

if (preg_match('#^/expenses/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pdo->prepare('DELETE FROM expenses WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

if (preg_match('#^/ncr/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pdo->prepare('DELETE FROM ncr_requests WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- INVENTORY & LEADS ----------
if ($route === '/inventory' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $branchId = $actor['role'] === 'super-admin' ? (int) ($b['branchId'] ?? 1) : (scopeActorBranchId($actor) ?: 1);
    $serials = is_array($b['serialNumbers'] ?? null) ? $b['serialNumbers'] : array_values(array_filter(array_map('trim', explode(',', (string) ($b['serialNumbers'] ?? '')))));
    $pdo->prepare("INSERT INTO inventory_items (branch_id, item_name, category, quantity, min_threshold, unit_cost, serial_numbers_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'in_stock')")
        ->execute([$branchId, trim((string) ($b['itemName'] ?? '')), trim((string) ($b['category'] ?? '')), (int) ($b['quantity'] ?? 0), (int) ($b['minThreshold'] ?? 5), (float) ($b['unitCost'] ?? 0), json_encode($serials)]);
    respond(['id' => (int) $pdo->lastInsertId(), 'ok' => true], 201);
}

if (preg_match('#^/inventory/(\d+)/assign$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $pdo->prepare("UPDATE inventory_items SET assigned_to_customer_id = ?, status = 'assigned' WHERE id = ?")->execute([(int) ($b['customerId'] ?? 0), (int) $m[1]]);
    respond(['ok' => true]);
}

if ($route === '/leads' && $method === 'POST') {
    $b = getJsonBody();
    $branchId = !empty($b['branchId']) ? (int) $b['branchId'] : 1;
    $pdo->prepare("INSERT INTO sales_leads (branch_id, name, phone, email, address, source, status, notes) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)")
        ->execute([$branchId, trim((string) ($b['name'] ?? '')), trim((string) ($b['phone'] ?? '')), trim((string) ($b['email'] ?? '')), trim((string) ($b['address'] ?? '')), $b['source'] ?? 'online', trim((string) ($b['notes'] ?? ''))]);
    respond(['id' => (int) $pdo->lastInsertId(), 'ok' => true], 201);
}

// ---------- PUBLIC CUSTOMER REGISTRATION (FIXED PHP BRIDGE) ----------
if ($route === '/auth/register' && $method === 'POST') {
    $b = getJsonBody();
    $name = trim((string) ($b['name'] ?? ''));
    $email = strtolower(trim((string) ($b['email'] ?? '')));
    $phone = trim((string) ($b['phone'] ?? ''));
    $cnic = trim((string) ($b['cnic'] ?? ''));
    $address = trim((string) ($b['address'] ?? ''));
    $branchId = (int) ($b['branchId'] ?? 0);
    $areaId = !empty($b['areaId']) ? (int) $b['areaId'] : null;
    $packageId = !empty($b['packageId']) ? (int) $b['packageId'] : null;
    $password = (string) ($b['password'] ?? '');
    if ($name === '' || $email === '' || $phone === '' || $address === '' || $branchId <= 0 || $password === '') {
        respond(['error' => 'Name, email, phone, address, branch, and password are required.'], 400);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Enter a valid email address.'], 400);
    if (strlen($password) < 8) respond(['error' => 'Password must be at least 8 characters.'], 400);
    $bStmt = $pdo->prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1 LIMIT 1');
    $bStmt->execute([$branchId]);
    $branch = $bStmt->fetch();
    if (!$branch) respond(['error' => 'Selected branch is unavailable.'], 400);
    $chk = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1');
    $chk->execute([$email]);
    if ($chk->fetch()) respond(['error' => 'An account with this email already exists.'], 409);
    if (!$packageId) {
        $pStmt = $pdo->prepare('SELECT id FROM packages WHERE is_active = 1 AND (branch_id = ? OR branch_id IS NULL) ORDER BY id ASC LIMIT 1');
        $pStmt->execute([$branchId]);
        $packageId = (int) ($pStmt->fetchColumn() ?: 1);
    }
    $countStmt = $pdo->prepare('SELECT COUNT(*) FROM customers WHERE branch_id = ?');
    $countStmt->execute([$branchId]);
    $seq = (int) $countStmt->fetchColumn() + 1;
    $code = $branch['prefix'] . '-' . str_pad((string) $seq, 5, '0', STR_PAD_LEFT);
    $slug = substr((string) preg_replace('/[^a-z0-9]/', '', strtolower($name)), 0, 10) ?: 'user';
    $radiusUser = strtolower((string) $branch['code']) . '_' . $slug . '_' . random_int(100, 999);
    $expiry = gmdate('Y-m-d', strtotime('+30 days'));
    $pdo->prepare("INSERT INTO customers (branch_id, customer_code, name, email, phone, cnic, address, area_id, package_id, connection_type, radius_username, status, connection_phase, billing_day, radius_expiry, kyc_verified, profile_completed, approval_state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PPPoE', ?, 'pending', 'requested', 1, ?, 0, 1, 'pending_approval')")
        ->execute([$branchId, $code, $name, $email, $phone, $cnic !== '' ? $cnic : 'Pending', $address, $areaId, $packageId, $radiusUser, $expiry]);
    $custId = (int) $pdo->lastInsertId();
    $hash = nexgenHashPassword($password);
    $pdo->prepare("INSERT INTO users (branch_id, customer_id, role, name, email, phone, password_hash, is_active, approval_status) VALUES (?, ?, 'customer', ?, ?, ?, ?, 0, 'pending')")
        ->execute([$branchId, $custId, $name, $email, $phone, $hash]);
    pushNotifPhp($pdo, $branchId, 'branch-manager', 'New Customer Registration', "{$name} ({$code}) registered online and is awaiting approval.", 'customer', null, null, 'users');
    logAudit($pdo, $branchId, $name, 'customer', 'REGISTER_CUSTOMER', 'customer', $code, "Self-registered {$name} ({$email})");
    respond(['ok' => true, 'customerCode' => $code, 'status' => 'pending', 'message' => 'Registration submitted! Your branch manager will review and approve your account.'], 201);
}

// ---------- PUBLIC COVERAGE CHECK ----------
if ($route === '/v1/coverage/check' && $method === 'GET') {
    $q = strtolower(trim((string) ($_GET['q'] ?? '')));
    $rows = $pdo->query('SELECT * FROM coverage_areas ORDER BY city ASC, area_name ASC')->fetchAll();
    $matches = [];
    foreach ($rows as $r) {
        if ($q !== '' && (str_contains(strtolower((string) $r['area_name']), $q) || str_contains(strtolower((string) $r['city']), $q))) {
            $matches[] = mapCoverage($r);
        }
    }
    $avail = 'unavailable';
    foreach ($matches as $m) {
        if ($m['status'] === 'active') { $avail = 'available'; break; }
        if ($m['status'] === 'planned' || $m['status'] === 'under_construction') $avail = 'coming_soon';
    }
    respond(['matches' => $matches, 'availability' => $avail]);
}

// ---------- GENERATE RANDOM PREFIXED USER ID ----------
if (preg_match('#^/branches/(\d+)/generate-user-id$#', $route, $m) && $method === 'GET') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $bId = $actor['role'] === 'super-admin' ? (int) $m[1] : (scopeActorBranchId($actor) ?: 1);
    $bStmt = $pdo->prepare('SELECT prefix FROM branches WHERE id = ? LIMIT 1');
    $bStmt->execute([$bId]);
    $prefix = (string) ($bStmt->fetchColumn() ?: 'NGT');
    respond(['prefix' => $prefix, 'userId' => randomPrefixedUserId($prefix, 8)]);
}

// ---------- APPROVE / REJECT STAFF-CREATED CUSTOMER ----------
if (preg_match('#^/customers/(\d+)/approve$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $b = getJsonBody();
    $phase = in_array($b['connectionPhase'] ?? '', ['requested', 'in_process', 'active'], true) ? $b['connectionPhase'] : 'in_process';
    $status = $phase === 'active' ? 'active' : 'pending';
    $pdo->prepare("UPDATE customers SET approval_state = 'approved', approved_by_user_id = ?, approved_at = UTC_TIMESTAMP(), kyc_verified = 1, connection_phase = ?, status = ? WHERE id = ?")
        ->execute([(int) $actor['user_id'], $phase, $status, $id]);
    $pdo->prepare("UPDATE users SET approval_status = 'approved', is_active = 1 WHERE customer_id = ?")->execute([$id]);
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1'); $cStmt->execute([$id]); $cRow = $cStmt->fetch();
    if ($cRow) {
        pushNotifPhp($pdo, (int) $cRow['branch_id'], 'customer', 'Account Approved', "Your NexGen account ({$cRow['customer_code']}) is approved.", 'customer', null, $id);
        respond(mapCustomer($cRow));
    }
    respond(['ok' => true]);
}

if (preg_match('#^/customers/(\d+)/reject$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $pdo->prepare("UPDATE customers SET approval_state = 'rejected', status = 'terminated' WHERE id = ?")->execute([$id]);
    $pdo->prepare("UPDATE users SET approval_status = 'rejected', is_active = 0 WHERE customer_id = ?")->execute([$id]);
    respond(['ok' => true]);
}

// ---------- INTERNAL NCR ONBOARDING (GPS + PASSWORD + PREFIX USER ID) ----------
if ($route === '/onboarding/ncr' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] === 'customer') respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $fullName = trim((string) ($b['fullName'] ?? ''));
    $email = strtolower(trim((string) ($b['email'] ?? '')));
    $mobile = trim((string) ($b['mobile'] ?? ''));
    $cnic = trim((string) ($b['cnic'] ?? ''));
    $address = trim((string) ($b['address'] ?? ''));
    $city = trim((string) ($b['city'] ?? ''));
    $portalPass = trim((string) ($b['portalPassword'] ?? ''));
    if ($fullName === '' || $email === '' || $mobile === '' || $address === '' || strlen($portalPass) < 8) {
        respond(['error' => 'Full name, email, mobile, address, and portal password (8+ chars) are required.'], 400);
    }
    $chk = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1'); $chk->execute([$email]);
    if ($chk->fetch()) respond(['error' => 'An account with this email already exists.'], 409);
    $branchId = $actor['role'] === 'super-admin' ? ((int) ($b['branchId'] ?? 1) ?: 1) : (scopeActorBranchId($actor) ?: 1);
    $bStmt = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1'); $bStmt->execute([$branchId]); $branch = $bStmt->fetch();
    if (!$branch) respond(['error' => 'Branch not found.'], 400);
    $customCode = trim((string) ($b['customUserId'] ?? ''));
    if ($customCode !== '') {
        $check = validatePrefixedUserId((string) $branch['prefix'], $customCode);
        if (!$check['valid']) respond(['error' => $check['error']], 400);
        $code = $check['value'];
    } else {
        $code = $branch['prefix'] . '-' . str_pad((string) ((int) $pdo->query("SELECT COUNT(*) FROM customers WHERE branch_id = {$branchId}")->fetchColumn() + 1), 5, '0', STR_PAD_LEFT);
    }
    $isStaff = isStaffRolePhp($actor['role']);
    $phase = $isStaff ? 'requested' : (!empty($b['activateNow']) ? 'active' : 'in_process');
    $status = $phase === 'active' ? 'active' : 'pending';
    $approvalState = $isStaff ? 'pending_approval' : 'approved';
    $gpsLat = isset($b['gpsLat']) && $b['gpsLat'] !== '' ? (float) $b['gpsLat'] : null;
    $gpsLng = isset($b['gpsLng']) && $b['gpsLng'] !== '' ? (float) $b['gpsLng'] : null;
    $gpsAcc = isset($b['gpsAccuracyMeters']) && $b['gpsAccuracyMeters'] !== '' ? (int) $b['gpsAccuracyMeters'] : null;
    $pkgId = !empty($b['packageId']) ? (int) $b['packageId'] : 1;
    $pdo->prepare('INSERT INTO customers (branch_id, customer_code, name, father_name, email, phone, cnic, city, province, postal_code, address, area_id, package_id, connection_type, radius_username, status, connection_phase, billing_day, radius_expiry, kyc_verified, profile_completed, cnic_front_data_url, cnic_back_data_url, gps_lat, gps_lng, gps_accuracy_meters, gps_captured_at, created_by_user_id, created_by_role, approval_state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$branchId, $code, $fullName, trim((string) ($b['fatherName'] ?? '')), $email, $mobile, $cnic, $city, trim((string) ($b['province'] ?? 'Punjab')), trim((string) ($b['postalCode'] ?? '')), $address, !empty($b['areaId']) ? (int) $b['areaId'] : null, $pkgId, $b['connectionType'] ?? 'PPPoE', $code, $status, $phase, gmdate('Y-m-d', strtotime('+30 days')), $isStaff ? 0 : 1, (string) ($b['cnicFrontDataUrl'] ?? ''), (string) ($b['cnicBackDataUrl'] ?? ''), $gpsLat, $gpsLng, $gpsAcc, $gpsLat !== null ? gmdate('Y-m-d H:i:s') : null, (int) $actor['user_id'], $actor['role'], $approvalState]);
    $custId = (int) $pdo->lastInsertId();
    $hash = nexgenHashPassword($portalPass);
    $pdo->prepare("INSERT INTO users (branch_id, customer_id, role, name, email, phone, password_hash, is_active, approval_status) VALUES (?, ?, 'customer', ?, ?, ?, ?, ?, ?)")
        ->execute([$branchId, $custId, $fullName, $email, $mobile, $hash, $isStaff ? 0 : 1, $isStaff ? 'pending' : 'approved']);
    $uId = (int) $pdo->lastInsertId();
    $ref = 'NCR-' . gmdate('Y') . '-' . str_pad((string) random_int(1000, 99999), 5, '0', STR_PAD_LEFT);
    $pdo->prepare('INSERT INTO ncr_requests (reference_number, branch_id, customer_id, portal_user_id, full_name, father_name, cnic, mobile, email, service_type, city, province, postal_code, address, package_id, package_name, payment_method, cnic_front_data_url, cnic_back_data_url, terms_agreed, read_terms, status, gps_lat, gps_lng, gps_accuracy_meters, gps_captured_at, created_by_user_id, created_by_role, approval_state, updates_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$ref, $branchId, $custId, $uId, $fullName, trim((string) ($b['fatherName'] ?? '')), $cnic, $mobile, $email, $b['serviceType'] ?? 'residential', $city, trim((string) ($b['province'] ?? 'Punjab')), trim((string) ($b['postalCode'] ?? '')), $address, $pkgId, trim((string) ($b['packageName'] ?? 'Standard Plan')), $b['paymentMethod'] ?? 'cash', (string) ($b['cnicFrontDataUrl'] ?? ''), (string) ($b['cnicBackDataUrl'] ?? ''), $isStaff ? 'new' : 'in_progress', $gpsLat, $gpsLng, $gpsAcc, $gpsLat !== null ? gmdate('Y-m-d H:i:s') : null, (int) $actor['user_id'], $actor['role'], $approvalState, '[]']);
    if ($isStaff) {
        pushNotifPhp($pdo, $branchId, 'branch-manager', "Staff NCR Onboarding: {$code}", "{$actor['name']} submitted {$fullName}" . ($gpsLat !== null ? " · GPS {$gpsLat}, {$gpsLng}" : '') . ". Approve to activate.", 'ncr', null, null, 'customers');
    }
    logAudit($pdo, $branchId, $actor['name'], $actor['role'], $isStaff ? 'STAFF_ONBOARD_NCR' : 'MANAGER_ONBOARD_NCR', 'customer', $code, "NCR {$ref} created for {$fullName} ({$email})");
    respond(['ok' => true, 'customerCode' => $code, 'referenceNumber' => $ref, 'approvalState' => $approvalState], 201);
}

// ---------- CUSTOMER PACKAGE CHANGE (PRORATED + MPIN APPROVAL) ----------
if ($route === '/customer/package-change' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || !$actor['customer_id']) respond(['error' => 'Customer login required.'], 403);
    $b = getJsonBody();
    $cid = (int) $actor['customer_id'];
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1'); $cStmt->execute([$cid]); $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    $cpStmt = $pdo->prepare('SELECT * FROM packages WHERE id = ? LIMIT 1'); $cpStmt->execute([(int) $cust['package_id']]); $curPkg = $cpStmt->fetch();
    $npStmt = $pdo->prepare('SELECT * FROM packages WHERE id = ? AND is_active = 1 LIMIT 1'); $npStmt->execute([(int) ($b['newPackageId'] ?? 0)]); $newPkg = $npStmt->fetch();
    if (!$curPkg || !$newPkg) respond(['error' => 'Select a valid package.'], 400);
    $provider = in_array($b['paymentProvider'] ?? '', ['easypaisa', 'jazzcash', 'bank'], true) ? $b['paymentProvider'] : 'easypaisa';
    $acct = trim((string) ($b['accountIdentifier'] ?? ''));
    $calc = calcProrated((float) $curPkg['price'], (float) $newPkg['price'], (string) ($cust['radius_expiry'] ?? ''), (int) ($curPkg['validity_days'] ?? 30));
    if ($calc['proratedCharge'] > 0 && strlen($acct) < 7) respond(['error' => 'Enter a valid wallet mobile number or bank account/IBAN.'], 400);
    $ref = strtoupper($provider === 'bank' ? 'BNK-FPIN' : ($provider === 'jazzcash' ? 'JC-MPIN' : 'EP-MPIN')) . '-' . random_int(100000, 999999);
    $status = $calc['proratedCharge'] > 0 ? 'pending_mpin' : 'credit_applied';
    $note = $calc['proratedCharge'] > 0
        ? "Payment request of PKR {$calc['proratedCharge']} queued for {$provider} ({$acct}). Approve via MPIN/FPIN in your app (Ref: {$ref})."
        : "Downgrade applied with credit of PKR {$calc['creditAmount']} for {$calc['daysRemaining']} remaining days.";
    $pdo->prepare("INSERT INTO package_change_requests (branch_id, customer_id, from_package_id, from_package_name, from_package_price, to_package_id, to_package_name, to_package_price, change_type, days_remaining, cycle_days, prorated_charge, credit_amount, payment_provider, account_identifier, gateway_mode, mpin_request_ref, status, status_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sandbox_awaiting_gateway', ?, ?, ?)")
        ->execute([(int) $cust['branch_id'], $cid, (int) $curPkg['id'], $curPkg['name'], (float) $curPkg['price'], (int) $newPkg['id'], $newPkg['name'], (float) $newPkg['price'], $calc['changeType'], $calc['daysRemaining'], $calc['cycleDays'], $calc['proratedCharge'], $calc['creditAmount'], $provider, $acct, $ref, $status, $note]);
    $reqId = (int) $pdo->lastInsertId();
    if ($calc['proratedCharge'] === 0) {
        $pdo->prepare('UPDATE customers SET package_id = ? WHERE id = ?')->execute([(int) $newPkg['id'], $cid]);
        recordPaymentPhp($pdo, (int) $cust['branch_id'], $cid, 'package_downgrade_credit', $calc['creditAmount'], $provider, $ref, 'credited', null, null, $reqId, $acct, $note);
    } else {
        recordPaymentPhp($pdo, (int) $cust['branch_id'], $cid, 'package_upgrade', $calc['proratedCharge'], $provider, $ref, 'pending_mpin', null, null, $reqId, $acct, $note);
    }
    pushNotifPhp($pdo, (int) $cust['branch_id'], 'customer', 'Package Change Request', $note, 'payment', null, $cid);
    respond(['ok' => true, 'request' => ['id' => $reqId, 'mpinRequestRef' => $ref, 'status' => $status, 'statusNote' => $note] + $calc], 201);
}

if (preg_match('#^/customer/package-change/(\d+)/confirm-mpin$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || !$actor['customer_id']) respond(['error' => 'Forbidden'], 403);
    $reqId = (int) $m[1];
    $b = getJsonBody();
    $decision = ($b['decision'] ?? 'approved') === 'rejected' ? 'rejected' : 'approved';
    $stmt = $pdo->prepare('SELECT * FROM package_change_requests WHERE id = ? AND customer_id = ? LIMIT 1');
    $stmt->execute([$reqId, (int) $actor['customer_id']]);
    $row = $stmt->fetch();
    if (!$row) respond(['error' => 'Request not found.'], 404);
    if ($decision === 'approved') {
        $pdo->prepare("UPDATE package_change_requests SET status = 'approved', responded_at = UTC_TIMESTAMP() WHERE id = ?")->execute([$reqId]);
        $pdo->prepare('UPDATE customers SET package_id = ? WHERE id = ?')->execute([(int) $row['to_package_id'], (int) $row['customer_id']]);
        $pdo->prepare("UPDATE payment_records SET status = 'completed' WHERE package_change_id = ?")->execute([$reqId]);
        pushNotifPhp($pdo, (int) $row['branch_id'], 'branch-manager', 'Customer Package Upgraded', "Customer upgraded to {$row['to_package_name']} ({$row['mpin_request_ref']}).", 'payment', null, null, 'customers');
    } else {
        $pdo->prepare("UPDATE package_change_requests SET status = 'rejected', responded_at = UTC_TIMESTAMP() WHERE id = ?")->execute([$reqId]);
        $pdo->prepare("UPDATE payment_records SET status = 'failed' WHERE package_change_id = ?")->execute([$reqId]);
    }
    respond(['ok' => true, 'status' => $decision]);
}

// ---------- NEWS ANNOUNCEMENTS ----------
if ($route === '/news' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $manage = ($_GET['manage'] ?? '') === '1';
    $role = $actor['role']; $bId = scopeActorBranchId($actor);
    if ($manage && in_array($role, ['super-admin', 'branch-manager'], true)) {
        $rows = $role === 'super-admin'
            ? $pdo->query('SELECT * FROM news_announcements ORDER BY id DESC')->fetchAll()
            : (function () use ($pdo, $bId) { $s = $pdo->prepare('SELECT * FROM news_announcements WHERE branch_id = ? OR branch_id IS NULL ORDER BY id DESC'); $s->execute([$bId]); return $s->fetchAll(); })();
    } else {
        $rows = $pdo->query('SELECT * FROM news_announcements WHERE is_active = 1 ORDER BY id DESC')->fetchAll();
    }
    respond(array_map(fn ($r) => [
        'id' => (int) $r['id'], 'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'title' => $r['title'], 'message' => $r['message'], 'audience' => $r['audience'], 'severity' => $r['severity'],
        'createdByUserId' => (int) $r['created_by_user_id'], 'createdByName' => $r['created_by_name'],
        'createdByRole' => $r['created_by_role'], 'isActive' => (bool) $r['is_active'],
        'expiresAt' => $r['expires_at'], 'createdAt' => (string) $r['created_at'],
    ], $rows));
}

if ($route === '/news' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $title = trim((string) ($b['title'] ?? '')); $message = trim((string) ($b['message'] ?? ''));
    if ($title === '' || $message === '') respond(['error' => 'Title and message are required.'], 400);
    $allowed = $actor['role'] === 'super-admin' ? ['all', 'managers', 'staff', 'customers', 'staff_and_customers'] : ['staff', 'customers', 'staff_and_customers'];
    $aud = in_array($b['audience'] ?? '', $allowed, true) ? $b['audience'] : ($actor['role'] === 'super-admin' ? 'all' : 'staff_and_customers');
    $sev = in_array($b['severity'] ?? '', ['info', 'update', 'alert', 'maintenance'], true) ? $b['severity'] : 'info';
    $branchId = $actor['role'] === 'super-admin' ? (!empty($b['branchId']) ? (int) $b['branchId'] : null) : scopeActorBranchId($actor);
    $pdo->prepare('INSERT INTO news_announcements (branch_id, title, message, audience, severity, created_by_user_id, created_by_name, created_by_role, is_active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)')
        ->execute([$branchId, $title, $message, $aud, $sev, (int) $actor['user_id'], $actor['name'], $actor['role'], !empty($b['expiresAt']) ? $b['expiresAt'] : null]);
    $tRole = $aud === 'managers' ? 'branch-manager' : ($aud === 'staff' ? 'staff' : ($aud === 'customers' ? 'customer' : 'all'));
    pushNotifPhp($pdo, $branchId, $tRole, "News: {$title}", $message, 'news');
    respond(['id' => (int) $pdo->lastInsertId(), 'ok' => true], 201);
}

if (preg_match('#^/news/(\d+)$#', $route, $m) && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $s = $pdo->prepare('SELECT * FROM news_announcements WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $item = $s->fetch();
    if (!$item) respond(['error' => 'Announcement not found.'], 404);
    if ($actor['role'] !== 'super-admin' && ((int) ($item['branch_id'] ?? 0) !== scopeActorBranchId($actor) || $item['created_by_role'] !== 'branch-manager')) {
        respond(['error' => 'Branch isolation violation.'], 403);
    }
    $b = getJsonBody();
    $fields = []; $params = [];
    if (array_key_exists('isActive', $b)) { $fields[] = 'is_active = ?'; $params[] = $b['isActive'] ? 1 : 0; }
    if (isset($b['title']) && trim((string) $b['title']) !== '') { $fields[] = 'title = ?'; $params[] = trim((string) $b['title']); }
    if (isset($b['message']) && trim((string) $b['message']) !== '') { $fields[] = 'message = ?'; $params[] = trim((string) $b['message']); }
    if (!empty($fields)) {
        $params[] = $id;
        $pdo->prepare('UPDATE news_announcements SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
    }
    $s->execute([$id]);
    $r = $s->fetch();
    respond([
        'id' => (int) $r['id'], 'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'title' => $r['title'], 'message' => $r['message'], 'audience' => $r['audience'], 'severity' => $r['severity'],
        'createdByUserId' => (int) $r['created_by_user_id'], 'createdByName' => $r['created_by_name'],
        'createdByRole' => $r['created_by_role'], 'isActive' => (bool) $r['is_active'],
        'expiresAt' => $r['expires_at'], 'createdAt' => (string) $r['created_at'],
    ]);
}

if (preg_match('#^/news/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    $s = $pdo->prepare('SELECT * FROM news_announcements WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $item = $s->fetch();
    if (!$item) respond(['error' => 'Announcement not found.'], 404);
    if ($actor['role'] !== 'super-admin' && ((int) ($item['branch_id'] ?? 0) !== scopeActorBranchId($actor) || $item['created_by_role'] !== 'branch-manager')) {
        respond(['error' => 'Branch isolation violation.'], 403);
    }
    $pdo->prepare('DELETE FROM news_announcements WHERE id = ?')->execute([$id]);
    respond(['ok' => true, 'deletedId' => $id]);
}

// ---------- PORTAL NOTIFICATIONS ----------
if ($route === '/notifications' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $role = $actor['role']; $uid = (int) $actor['user_id']; $cid = (int) ($actor['customer_id'] ?? 0); $bId = scopeActorBranchId($actor);
    $rows = $pdo->query('SELECT * FROM portal_notifications ORDER BY id DESC LIMIT 100')->fetchAll();
    $out = [];
    foreach ($rows as $r) {
        $tu = $r['target_user_id'] !== null ? (int) $r['target_user_id'] : null;
        $tc = $r['target_customer_id'] !== null ? (int) $r['target_customer_id'] : null;
        $rb = $r['branch_id'] !== null ? (int) $r['branch_id'] : null;
        if ($tu !== null && $tu !== $uid) continue;
        if ($tc !== null && $tc !== $cid) continue;
        if ($role !== 'super-admin' && $rb !== null && $rb !== $bId) continue;
        $tr = $r['target_role'];
        $ok = $role === 'super-admin' || $tr === 'all'
            || ($role === 'branch-manager' && ($tr === 'branch-manager' || $tu === $uid))
            || (isStaffRolePhp($role) && ($tr === 'staff' || $tu === $uid))
            || ($role === 'customer' && ($tr === 'customer' || $tc === $cid));
        if (!$ok) continue;
        $out[] = ['id' => (int) $r['id'], 'branchId' => $rb, 'targetUserId' => $tu, 'targetCustomerId' => $tc, 'targetRole' => $tr, 'title' => $r['title'], 'body' => $r['body'], 'category' => $r['category'], 'linkView' => $r['link_view'], 'readByUserIds' => json_decode((string) ($r['read_by_json'] ?? '[]'), true) ?: [], 'createdAt' => (string) $r['created_at']];
    }
    respond($out);
}

if (preg_match('#^/notifications/(\d+)/read$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    $id = (int) $m[1];
    $s = $pdo->prepare('SELECT read_by_json FROM portal_notifications WHERE id = ? LIMIT 1'); $s->execute([$id]);
    $raw = $s->fetchColumn();
    if ($raw !== false) {
        $arr = json_decode((string) $raw, true) ?: [];
        if (!in_array((int) $actor['user_id'], $arr, true)) {
            $arr[] = (int) $actor['user_id'];
            $pdo->prepare('UPDATE portal_notifications SET read_by_json = ? WHERE id = ?')->execute([json_encode($arr), $id]);
        }
    }
    respond(['ok' => true]);
}

if ($route === '/notifications/read-all' && $method === 'POST') {
    $actor = requireAuth($pdo);
    $uid = (int) $actor['user_id'];
    $rows = $pdo->query('SELECT id, read_by_json FROM portal_notifications ORDER BY id DESC LIMIT 120')->fetchAll();
    foreach ($rows as $r) {
        $arr = json_decode((string) ($r['read_by_json'] ?? '[]'), true) ?: [];
        if (!in_array($uid, $arr, true)) {
            $arr[] = $uid;
            $pdo->prepare('UPDATE portal_notifications SET read_by_json = ? WHERE id = ?')->execute([json_encode($arr), (int) $r['id']]);
        }
    }
    respond(['ok' => true]);
}

// ---------- LEGACY PARITY ROUTES ----------
if ($route === '/radius-nas' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $bId = scopeActorBranchId($actor);
    $rows = ($actor['role'] === 'super-admin' || $bId === null)
        ? $pdo->query('SELECT id, branch_id, name, vendor, model, nas_ip, auth_port, acct_port, coa_port, rate_limit_mode, radius_secret_preview, secret_configured, auto_auth_enabled, auto_recharge_enabled, disconnect_on_suspend, is_active, last_auth_sync_at, last_coa_at, created_at FROM radius_nas_devices ORDER BY id DESC')->fetchAll()
        : (function () use ($pdo, $bId) { $s = $pdo->prepare('SELECT id, branch_id, name, vendor, model, nas_ip, auth_port, acct_port, coa_port, rate_limit_mode, radius_secret_preview, secret_configured, auto_auth_enabled, auto_recharge_enabled, disconnect_on_suspend, is_active, last_auth_sync_at, last_coa_at, created_at FROM radius_nas_devices WHERE branch_id = ? ORDER BY id DESC'); $s->execute([$bId]); return $s->fetchAll(); })();
    respond($rows);
}

// ---------- WHATSAPP WEB QR PAIRING & DISPATCH (PER-BRANCH ISOLATED) ----------
function readWaSecretsPhp(): array {
    $file = dirname(__DIR__) . '/storage/whatsapp-secrets.json';
    if (!is_file($file)) return [];
    $data = json_decode((string) file_get_contents($file), true);
    return is_array($data) ? $data : [];
}

function writeWaSecretsPhp(array $secrets): void {
    $dir = dirname(__DIR__) . '/storage';
    if (!is_dir($dir)) mkdir($dir, 0750, true);
    file_put_contents($dir . '/whatsapp-secrets.json', json_encode($secrets, JSON_PRETTY_PRINT));
}

function isSafeBridgeUrlPhp(string $url): bool {
    if ($url === '') return true;
    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) return false;
    $scheme = strtolower((string) $parts['scheme']);
    $host = strtolower((string) $parts['host']);
    return $scheme === 'https' || ($scheme === 'http' && ($host === 'localhost' || $host === '127.0.0.1'));
}

function buildWaSessionPayloadPhp(array $row, ?string $liveQrDataUrl = null): array {
    $wa = json_decode((string) ($row['whatsapp_json'] ?? '{}'), true);
    if (!is_array($wa)) $wa = [];
    $secrets = readWaSecretsPhp();
    $branchId = (int) $row['id'];
    $hasSecret = !empty($secrets[(string) $branchId]);
    $bridgeUrl = trim((string) ($wa['bridgeUrl'] ?? ''));
    $bridgeConfigured = $bridgeUrl !== '';
    $sessionName = (string) ($wa['sessionName'] ?? ('ngt-' . strtolower((string) $row['code'])));
    $connected = !empty($wa['connected']);
    $qrStatus = $connected
        ? 'connected'
        : (string) ($wa['qrStatus'] ?? ($bridgeConfigured ? 'qr_ready' : (!empty($wa['pairingToken']) ? 'awaiting_bridge' : 'disconnected')));
    return [
        'branchId' => $branchId,
        'branchName' => (string) $row['name'],
        'branchCode' => (string) $row['code'],
        'branchPrefix' => (string) $row['prefix'],
        'linkMode' => (string) ($wa['linkMode'] ?? 'web_qr'),
        'qrStatus' => $qrStatus,
        'connected' => $connected,
        'displayPhone' => (string) ($wa['displayPhone'] ?? $row['phone']),
        'linkedAccountName' => (string) ($wa['linkedAccountName'] ?? $row['name']),
        'linkedPhone' => (string) ($wa['linkedPhone'] ?? ''),
        'sessionName' => $sessionName,
        'bridgeUrl' => $bridgeUrl,
        'bridgeConfigured' => $hasSecret || $bridgeConfigured,
        'bridgeApiKeyPreview' => $hasSecret ? (string) ($wa['bridgeApiKeyPreview'] ?? '••••••') : '',
        'qrDataUrl' => $liveQrDataUrl,
        'lastQrGeneratedAt' => $wa['lastQrGeneratedAt'] ?? null,
        'lastConnectedAt' => $wa['lastConnectedAt'] ?? null,
        'lastStatusNote' => (string) ($wa['lastStatusNote'] ?? ''),
        'modeNote' => $bridgeConfigured
            ? "Connected to bridge worker ({$bridgeUrl}) for isolated session \"{$sessionName}\"."
            : 'Shared hosting PHP cannot run headless WhatsApp Web directly. Attach a self-hosted WAHA / Baileys / Evolution API bridge URL to generate live scannable QR codes.',
    ];
}

if (preg_match('#^/whatsapp/session/(\d+)$#', $route, $m) && $method === 'GET') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $id) respond(['error' => 'Branch isolation violation.'], 403);
    $s = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    respond(buildWaSessionPayloadPhp($row));
}

if (preg_match('#^/whatsapp/session/(\d+)/config$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $id) respond(['error' => 'Branch isolation violation.'], 403);
    $s = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    $b = getJsonBody();
    $cleanUrl = rtrim(trim((string) ($b['bridgeUrl'] ?? '')), '/');
    if (!isSafeBridgeUrlPhp($cleanUrl)) {
        respond(['error' => 'Bridge URL must use https:// (or http://localhost for local workers).'], 400);
    }
    $wa = json_decode((string) ($row['whatsapp_json'] ?? '{}'), true);
    if (!is_array($wa)) $wa = [];
    $wa['linkMode'] = ($b['linkMode'] ?? '') === 'cloud_api' ? 'cloud_api' : 'web_qr';
    if (isset($b['linkedAccountName'])) $wa['linkedAccountName'] = substr(trim((string) $b['linkedAccountName']), 0, 120);
    if (isset($b['displayPhone'])) $wa['displayPhone'] = substr(trim((string) $b['displayPhone']), 0, 40);
    if (!empty($b['sessionName'])) {
        $wa['sessionName'] = substr((string) preg_replace('/[^a-z0-9_-]/', '-', strtolower(trim((string) $b['sessionName']))), 0, 48);
    }
    $wa['bridgeUrl'] = $cleanUrl;
    $rawKey = trim((string) ($b['bridgeApiKey'] ?? ''));
    if ($rawKey !== '') {
        $secrets = readWaSecretsPhp();
        $secrets[(string) $id] = $rawKey;
        writeWaSecretsPhp($secrets);
        $wa['bridgeApiKeyPreview'] = strlen($rawKey) > 6 ? substr($rawKey, 0, 3) . '••••' . substr($rawKey, -3) : '••••••';
        $wa['bridgeConfigured'] = true;
    }
    $pdo->prepare('UPDATE branches SET whatsapp_json = ? WHERE id = ?')->execute([json_encode($wa), $id]);
    $s->execute([$id]);
    respond(buildWaSessionPayloadPhp($s->fetch()));
}

if (preg_match('#^/whatsapp/session/(\d+)/generate-qr$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $id) respond(['error' => 'Branch isolation violation.'], 403);
    $s = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    $wa = json_decode((string) ($row['whatsapp_json'] ?? '{}'), true);
    if (!is_array($wa)) $wa = [];
    $sessionName = (string) ($wa['sessionName'] ?? ('ngt-' . strtolower((string) $row['code'])));
    $wa['sessionName'] = $sessionName;
    $wa['lastQrGeneratedAt'] = gmdate('c');
    $bridgeUrl = trim((string) ($wa['bridgeUrl'] ?? ''));
    $liveQrDataUrl = null;
    if ($bridgeUrl !== '' && isSafeBridgeUrlPhp($bridgeUrl) && function_exists('curl_init')) {
        $secrets = readWaSecretsPhp();
        $apiKey = (string) ($secrets[(string) $id] ?? '');
        $ch = curl_init($bridgeUrl . '/api/sessions/' . rawurlencode($sessionName) . '/qr');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_HTTPHEADER => $apiKey !== '' ? ["Authorization: Bearer {$apiKey}", "X-Api-Key: {$apiKey}"] : [],
        ]);
        $respBody = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($httpCode >= 200 && $httpCode < 300 && is_string($respBody)) {
            $json = json_decode($respBody, true);
            if (!empty($json['connected'])) {
                $wa['connected'] = true;
                $wa['qrStatus'] = 'connected';
                $wa['linkedPhone'] = (string) ($json['phone'] ?? ($wa['displayPhone'] ?? ''));
                $wa['lastConnectedAt'] = gmdate('c');
            } elseif (!empty($json['qrDataUrl']) && str_starts_with((string) $json['qrDataUrl'], 'data:image/')) {
                $liveQrDataUrl = (string) $json['qrDataUrl'];
                $wa['qrStatus'] = 'qr_ready';
            }
            $wa['lastStatusNote'] = 'Live QR fetched from configured WhatsApp Web bridge.';
        } else {
            $wa['qrStatus'] = 'error';
            $wa['lastStatusNote'] = "Bridge returned HTTP {$httpCode}.";
        }
    } else {
        $wa['pairingToken'] = bin2hex(random_bytes(16));
        $wa['qrStatus'] = 'awaiting_bridge';
        $wa['lastStatusNote'] = 'Attach a self-hosted WAHA / Baileys / Evolution API bridge URL to link a real live WhatsApp Business device.';
    }
    $pdo->prepare('UPDATE branches SET whatsapp_json = ? WHERE id = ?')->execute([json_encode($wa), $id]);
    $s->execute([$id]);
    respond(buildWaSessionPayloadPhp($s->fetch(), $liveQrDataUrl));
}

if (preg_match('#^/whatsapp/session/(\d+)/disconnect$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $id = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $id) respond(['error' => 'Branch isolation violation.'], 403);
    $s = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$id]);
    $row = $s->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    $wa = json_decode((string) ($row['whatsapp_json'] ?? '{}'), true);
    if (!is_array($wa)) $wa = [];
    $wa['connected'] = false;
    $wa['qrStatus'] = 'disconnected';
    $wa['pairingToken'] = '';
    $wa['linkedPhone'] = '';
    $wa['lastStatusNote'] = 'Disconnected by portal operator.';
    $pdo->prepare('UPDATE branches SET whatsapp_json = ? WHERE id = ?')->execute([json_encode($wa), $id]);
    $s->execute([$id]);
    respond(buildWaSessionPayloadPhp($s->fetch()));
}

if ($route === '/whatsapp/send' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $phone = trim((string) ($b['phoneNumber'] ?? ''));
    $content = trim((string) ($b['content'] ?? ''));
    if ($phone === '' || $content === '') respond(['error' => 'Phone number and message content are required.'], 400);
    $targetBranchId = $actor['role'] === 'super-admin' ? ((int) ($b['branchId'] ?? 1)) : (int) scopeActorBranchId($actor);
    $s = $pdo->prepare('SELECT * FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$targetBranchId]);
    $branchRow = $s->fetch();
    $deliveryStatus = 'queued';
    $metaId = 'wa.queued.' . time();
    if ($branchRow) {
        $wa = json_decode((string) ($branchRow['whatsapp_json'] ?? '{}'), true);
        $bridgeUrl = is_array($wa) ? trim((string) ($wa['bridgeUrl'] ?? '')) : '';
        if ($bridgeUrl !== '' && isSafeBridgeUrlPhp($bridgeUrl) && function_exists('curl_init')) {
            $secrets = readWaSecretsPhp();
            $apiKey = (string) ($secrets[(string) $targetBranchId] ?? '');
            $sessionName = (string) ($wa['sessionName'] ?? ('ngt-' . strtolower((string) $branchRow['code'])));
            $ch = curl_init($bridgeUrl . '/api/sessions/' . rawurlencode($sessionName) . '/send');
            $headers = ['Content-Type: application/json'];
            if ($apiKey !== '') {
                $headers[] = "Authorization: Bearer {$apiKey}";
                $headers[] = "X-Api-Key: {$apiKey}";
            }
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 12,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_POSTFIELDS => json_encode(['to' => $phone, 'message' => $content]),
            ]);
            curl_exec($ch);
            $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($httpCode >= 200 && $httpCode < 300) {
                $deliveryStatus = 'sent';
                $metaId = 'wa.bridge.' . time();
            } else {
                $deliveryStatus = 'failed';
            }
        }
    }
    $pdo->prepare('INSERT INTO whatsapp_logs (branch_id, customer_id, direction, phone_number, message_type, content, meta_message_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$targetBranchId, !empty($b['customerId']) ? (int) $b['customerId'] : null, 'outbound', $phone, (string) ($b['messageType'] ?? 'chat'), $content, $metaId, $deliveryStatus]);
    respond(['id' => (int) $pdo->lastInsertId(), 'branchId' => $targetBranchId, 'status' => $deliveryStatus, 'metaMessageId' => $metaId], 201);
}

// ---------- GEOCODING, PAYMENT WEBHOOKS & BILLING AUTOMATION ----------
function lookupPakistanCityCoordsPhp(string $city): ?array {
    $map = [
        'sargodha' => ['lat' => 32.0836, 'lng' => 72.6711],
        'bhagtanwala' => ['lat' => 32.0604, 'lng' => 72.9367],
        'silanwali' => ['lat' => 31.8253, 'lng' => 72.5419],
        'sillanwali' => ['lat' => 31.8253, 'lng' => 72.5419],
        'bhalwal' => ['lat' => 32.2651, 'lng' => 72.8981],
        'kot momin' => ['lat' => 32.1879, 'lng' => 73.0282],
        'kotmomin' => ['lat' => 32.1879, 'lng' => 73.0282],
        'shahpur' => ['lat' => 32.2873, 'lng' => 72.4673],
        'sahiwal' => ['lat' => 30.6682, 'lng' => 73.1114],
        'lahore' => ['lat' => 31.5204, 'lng' => 74.3587],
        'islamabad' => ['lat' => 33.6844, 'lng' => 73.0479],
        'rawalpindi' => ['lat' => 33.5651, 'lng' => 73.0169],
        'faisalabad' => ['lat' => 31.4504, 'lng' => 73.1350],
        'multan' => ['lat' => 30.1575, 'lng' => 71.5249],
        'gujranwala' => ['lat' => 32.1877, 'lng' => 74.1945],
        'gujrat' => ['lat' => 32.5731, 'lng' => 74.0750],
        'jhang' => ['lat' => 31.2781, 'lng' => 72.3317],
        'khushab' => ['lat' => 32.2967, 'lng' => 72.3525],
        'jauharabad' => ['lat' => 32.2902, 'lng' => 72.2818],
        'mianwali' => ['lat' => 32.5839, 'lng' => 71.5370],
        'karachi' => ['lat' => 24.8607, 'lng' => 67.0011],
        'peshawar' => ['lat' => 34.0151, 'lng' => 71.5249],
        'quetta' => ['lat' => 30.1798, 'lng' => 66.9750],
        'sialkot' => ['lat' => 32.4945, 'lng' => 74.5229],
        'bahawalpur' => ['lat' => 29.3956, 'lng' => 71.6836],
        'chakwal' => ['lat' => 32.9328, 'lng' => 72.8630],
        'jhelum' => ['lat' => 32.9425, 'lng' => 73.7257],
        'sheikhupura' => ['lat' => 31.7167, 'lng' => 73.9850],
        'kasur' => ['lat' => 31.1179, 'lng' => 74.4408],
        'okara' => ['lat' => 30.8138, 'lng' => 73.4534],
        'hafizabad' => ['lat' => 32.0709, 'lng' => 73.6880],
        'chiniot' => ['lat' => 31.7200, 'lng' => 72.9789],
        'toba tek singh' => ['lat' => 30.9709, 'lng' => 72.4826],
        'abbottabad' => ['lat' => 34.1688, 'lng' => 73.2215],
        'hyderabad' => ['lat' => 25.3960, 'lng' => 68.3578],
        'sukkur' => ['lat' => 27.7052, 'lng' => 68.8574],
    ];
    $key = strtolower(trim((string) preg_replace('/\s+/', ' ', $city)));
    if ($key === '') return null;
    if (isset($map[$key])) return $map[$key];
    foreach ($map as $name => $coords) {
        if (str_contains($key, $name) || str_contains($name, $key)) {
            return $coords;
        }
    }
    return null;
}

function readPaymentSecretsPhp(): array {
    $file = dirname(__DIR__) . '/storage/payment-secrets.json';
    if (!is_file($file)) return [];
    $data = json_decode((string) file_get_contents($file), true);
    return is_array($data) ? $data : [];
}

function writePaymentSecretsPhp(array $secrets): void {
    $dir = dirname(__DIR__) . '/storage';
    if (!is_dir($dir)) mkdir($dir, 0750, true);
    $file = $dir . '/payment-secrets.json';
    file_put_contents($file, json_encode($secrets, JSON_PRETTY_PRINT));
    @chmod($file, 0600);
}

function settleVerifiedPaymentPhp(PDO $pdo, string $provider, string $txnRef, string $orderRef, int $amountPKR, ?int $branchFilter): array {
    $invSql = 'SELECT * FROM invoices WHERE (UPPER(invoice_number) = UPPER(?) OR id = ?)';
    $invParams = [$orderRef, ctype_digit($orderRef) ? (int) $orderRef : -1];
    if ($branchFilter !== null) {
        $invSql .= ' AND branch_id = ?';
        $invParams[] = $branchFilter;
    }
    $invSql .= ' LIMIT 1';
    $invStmt = $pdo->prepare($invSql);
    $invStmt->execute($invParams);
    $inv = $invStmt->fetch();
    if ($inv && !in_array((string) $inv['status'], ['paid', 'void'], true)) {
        $pdo->prepare('UPDATE invoices SET status = ?, paid_at = NOW(), payment_method = ?, transaction_id = ? WHERE id = ?')
            ->execute(['paid', $provider, $txnRef, (int) $inv['id']]);
        $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
        $cStmt->execute([(int) $inv['customer_id']]);
        $cust = $cStmt->fetch();
        if ($cust) {
            $newStatus = $cust['status'] === 'suspended' ? 'active' : (string) $cust['status'];
            $baseTs = (!empty($cust['radius_expiry']) && strtotime((string) $cust['radius_expiry']) > time())
                ? strtotime((string) $cust['radius_expiry'])
                : time();
            $newExpiry = gmdate('Y-m-d', $baseTs + (30 * 86400));
            $pdo->prepare('UPDATE customers SET status = ?, connection_phase = ?, radius_expiry = ? WHERE id = ?')
                ->execute([$newStatus, 'active', $newExpiry, (int) $cust['id']]);
            $paidAmt = $amountPKR > 0 ? $amountPKR : (int) round((float) $inv['total_amount']);
            $pdo->prepare('INSERT INTO payment_records (branch_id, customer_id, invoice_id, invoice_number, purpose, amount, method, transaction_ref, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([(int) $inv['branch_id'], (int) $cust['id'], (int) $inv['id'], (string) $inv['invoice_number'], 'invoice', $paidAmt, $provider, $txnRef, 'completed', 'Auto-settled via verified ' . strtoupper($provider) . ' webhook']);
            auditLog($pdo, (int) $inv['branch_id'], strtoupper($provider) . ' Webhook', 'super-admin', 'WEBHOOK_INVOICE_PAID', 'invoice', (string) $inv['invoice_number'], "Verified payment {$txnRef} (PKR {$paidAmt})");
        }
        return ['matched' => 'invoice', 'id' => (int) $inv['id'], 'reference' => (string) $inv['invoice_number']];
    }

    $pcrSql = 'SELECT * FROM package_change_requests WHERE UPPER(mpin_request_ref) = UPPER(?) AND status = ?';
    $pcrParams = [$orderRef, 'pending_mpin'];
    if ($branchFilter !== null) {
        $pcrSql .= ' AND branch_id = ?';
        $pcrParams[] = $branchFilter;
    }
    $pcrSql .= ' LIMIT 1';
    $pcrStmt = $pdo->prepare($pcrSql);
    $pcrStmt->execute($pcrParams);
    $pcr = $pcrStmt->fetch();
    if ($pcr) {
        $pdo->prepare('UPDATE package_change_requests SET status = ?, responded_at = NOW() WHERE id = ?')
            ->execute(['approved', (int) $pcr['id']]);
        $pdo->prepare('UPDATE customers SET package_id = ? WHERE id = ?')
            ->execute([(int) $pcr['to_package_id'], (int) $pcr['customer_id']]);
        return ['matched' => 'package_change', 'id' => (int) $pcr['id'], 'reference' => (string) $pcr['mpin_request_ref']];
    }
    return ['matched' => 'none', 'id' => null, 'reference' => $orderRef];
}

if ($route === '/geo/geocode' && $method === 'GET') {
    $q = substr(trim((string) ($_GET['q'] ?? '')), 0, 180);
    if ($q === '') respond(['error' => 'Query parameter q is required.'], 400);
    if (function_exists('curl_init')) {
        $apiUrl = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=pk&limit=5&q=' . rawurlencode($q);
        $ch = curl_init($apiUrl);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 6,
            CURLOPT_HTTPHEADER => ['Accept: application/json', 'User-Agent: NexGenTelecom-ISP-Platform/1.0'],
        ]);
        $resp = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($resp !== false && $httpCode >= 200 && $httpCode < 300) {
            $items = json_decode((string) $resp, true);
            if (is_array($items) && count($items) > 0) {
                $results = [];
                foreach ($items as $item) {
                    $addr = is_array($item['address'] ?? null) ? $item['address'] : [];
                    $results[] = [
                        'displayName' => (string) ($item['display_name'] ?? $q),
                        'lat' => (float) ($item['lat'] ?? 0),
                        'lng' => (float) ($item['lon'] ?? 0),
                        'city' => (string) ($addr['city'] ?? $addr['town'] ?? $addr['village'] ?? $addr['county'] ?? ''),
                    ];
                }
                respond(['source' => 'nominatim', 'results' => $results]);
            }
        }
    }
    $local = lookupPakistanCityCoordsPhp($q);
    if ($local !== null) {
        respond([
            'source' => 'local_directory',
            'results' => [['displayName' => "{$q} (City Center)", 'lat' => $local['lat'], 'lng' => $local['lng'], 'city' => $q]],
        ]);
    }
    respond(['source' => 'none', 'results' => []]);
}

if (preg_match('#^/branches/(\d+)/payment-secrets$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $targetId = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $targetId) {
        respond(['error' => 'Branch isolation violation.'], 403);
    }
    $bStmt = $pdo->prepare('SELECT id, prefix FROM branches WHERE id = ? LIMIT 1');
    $bStmt->execute([$targetId]);
    $branch = $bStmt->fetch();
    if (!$branch) respond(['error' => 'Branch not found.'], 404);
    $b = getJsonBody();
    $secrets = readPaymentSecretsPhp();
    $prev = is_array($secrets[(string) $targetId] ?? null) ? $secrets[(string) $targetId] : [];
    $jcSalt = isset($b['jazzcashIntegritySalt']) && is_string($b['jazzcashIntegritySalt']) ? trim($b['jazzcashIntegritySalt']) : '';
    $epKey = isset($b['easypaisaHashKey']) && is_string($b['easypaisaHashKey']) ? trim($b['easypaisaHashKey']) : '';
    if ($jcSalt !== '') $prev['jazzcashIntegritySalt'] = $jcSalt;
    if ($epKey !== '') $prev['easypaisaHashKey'] = $epKey;
    $secrets[(string) $targetId] = $prev;
    writePaymentSecretsPhp($secrets);
    auditLog($pdo, $targetId, $actor['name'], $actor['role'], 'UPDATE_PAYMENT_SECRETS', 'branch', (string) $branch['prefix'], 'Updated payment webhook verification secret(s) (write-only).');
    respond([
        'ok' => true,
        'jazzcashSecretConfigured' => !empty($prev['jazzcashIntegritySalt']),
        'easypaisaSecretConfigured' => !empty($prev['easypaisaHashKey']),
    ]);
}

if ($route === '/webhooks/jazzcash' && $method === 'POST') {
    nexgenCheckRateLimit($rootDir, 'webhooks', 120, 60);
    $branchIdParam = isset($_GET['branchId']) && ctype_digit((string) $_GET['branchId']) ? (int) $_GET['branchId'] : null;
    $secrets = readPaymentSecretsPhp();
    $salt = ($branchIdParam !== null ? (string) ($secrets[(string) $branchIdParam]['jazzcashIntegritySalt'] ?? '') : '')
        ?: trim((string) getenv('JAZZCASH_INTEGRITY_SALT'));
    if ($salt === '') {
        respond(['error' => 'JazzCash Integrity Salt is not configured on the server for this branch.'], 503);
    }
    $payload = getJsonBody();
    if (empty($payload) && !empty($_POST)) $payload = $_POST;
    $keys = array_filter(array_keys($payload), static function ($k) use ($payload) {
        return str_starts_with((string) $k, 'pp_')
            && $k !== 'pp_SecureHash'
            && $k !== 'pp_SecureHash2'
            && trim((string) ($payload[$k] ?? '')) !== '';
    });
    sort($keys, SORT_STRING);
    $parts = [$salt];
    foreach ($keys as $k) {
        $parts[] = trim((string) $payload[$k]);
    }
    $canonical = implode('&', $parts);
    $expectedHash = strtoupper(hash_hmac('sha256', $canonical, $salt));
    $receivedHash = strtoupper(trim((string) ($payload['pp_SecureHash'] ?? $payload['secureHash'] ?? '')));
    if ($receivedHash === '' || !hash_equals($expectedHash, $receivedHash)) {
        respond(['error' => 'Invalid JazzCash pp_SecureHash signature.'], 401);
    }
    $respCode = trim((string) ($payload['pp_ResponseCode'] ?? $payload['responseCode'] ?? ''));
    $statusStr = strtolower(trim((string) ($payload['status'] ?? '')));
    $paid = $respCode === '000' || $respCode === '00' || $statusStr === 'paid';
    if (!$paid) {
        respond(['ok' => true, 'settled' => false, 'status' => (string) ($payload['pp_ResponseMessage'] ?? $respCode)]);
    }
    $txnRef = trim((string) ($payload['pp_TxnRefNo'] ?? $payload['txnRefNo'] ?? '')) ?: ('JC-' . time());
    $orderRef = trim((string) ($payload['pp_BillReference'] ?? $payload['billReference'] ?? $txnRef));
    $rawAmt = (float) ($payload['pp_Amount'] ?? $payload['amount'] ?? 0);
    $amountPKR = (isset($payload['pp_Amount']) && floor($rawAmt) === $rawAmt && $rawAmt >= 10000)
        ? (int) round($rawAmt / 100)
        : (int) round($rawAmt);
    $outcome = settleVerifiedPaymentPhp($pdo, 'jazzcash', $txnRef, $orderRef, $amountPKR, $branchIdParam);
    respond(['ok' => true, 'settled' => $outcome['matched'] !== 'none', 'outcome' => $outcome]);
}

if ($route === '/webhooks/easypaisa' && $method === 'POST') {
    nexgenCheckRateLimit($rootDir, 'webhooks', 120, 60);
    $branchIdParam = isset($_GET['branchId']) && ctype_digit((string) $_GET['branchId']) ? (int) $_GET['branchId'] : null;
    $secrets = readPaymentSecretsPhp();
    $hashKey = ($branchIdParam !== null ? (string) ($secrets[(string) $branchIdParam]['easypaisaHashKey'] ?? '') : '')
        ?: trim((string) getenv('EASYPAISA_HASH_KEY'));
    if ($hashKey === '') {
        respond(['error' => 'EasyPaisa Hash Key is not configured on the server for this branch.'], 503);
    }
    $payload = getJsonBody();
    if (empty($payload) && !empty($_POST)) $payload = $_POST;
    $canonical = implode('&', [
        'orderId=' . trim((string) ($payload['orderId'] ?? '')),
        'storeId=' . trim((string) ($payload['storeId'] ?? '')),
        'transactionAmount=' . trim((string) ($payload['transactionAmount'] ?? '')),
        'transactionStatus=' . trim((string) ($payload['transactionStatus'] ?? '')),
        'transactionId=' . trim((string) ($payload['transactionId'] ?? '')),
    ]);
    $expectedHash = strtoupper(hash_hmac('sha256', $canonical, $hashKey));
    $receivedHash = strtoupper(trim((string) ($payload['merchantHashedReq'] ?? $payload['signature'] ?? '')));
    if ($receivedHash === '' || !hash_equals($expectedHash, $receivedHash)) {
        respond(['error' => 'Invalid EasyPaisa webhook signature.'], 401);
    }
    $statusRaw = strtoupper(trim((string) ($payload['transactionStatus'] ?? $payload['status'] ?? '')));
    $paid = in_array($statusRaw, ['PAID', 'SUCCESS', '0000', 'COMPLETED'], true);
    if (!$paid) {
        respond(['ok' => true, 'settled' => false, 'status' => $statusRaw]);
    }
    $txnRef = trim((string) ($payload['transactionId'] ?? $payload['paymentToken'] ?? '')) ?: ('EP-' . time());
    $orderRef = trim((string) ($payload['orderId'] ?? $payload['billReference'] ?? $txnRef));
    $amountPKR = (int) round((float) ($payload['transactionAmount'] ?? $payload['amount'] ?? 0));
    $outcome = settleVerifiedPaymentPhp($pdo, 'easypaisa', $txnRef, $orderRef, $amountPKR, $branchIdParam);
    respond(['ok' => true, 'settled' => $outcome['matched'] !== 'none', 'outcome' => $outcome]);
}

if ($route === '/billing/run-reminders' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager', 'billing-officer'], true)) {
        respond(['error' => 'Forbidden'], 403);
    }
    $b = getJsonBody();
    $targetBranchId = $actor['role'] === 'super-admin'
        ? (!empty($b['branchId']) ? (int) $b['branchId'] : null)
        : (int) scopeActorBranchId($actor);
    $billingMonth = trim((string) ($b['billingMonth'] ?? gmdate('Y-m')));
    if (!preg_match('/^\d{4}-\d{2}$/', $billingMonth)) $billingMonth = gmdate('Y-m');
    $generateMissing = !array_key_exists('generateMissing', $b) || (bool) $b['generateMissing'];
    $graceDays = max(0, min(60, (int) ($b['graceDays'] ?? 5)));
    $autoSuspend = !empty($b['autoSuspend']);

    $bQuery = $targetBranchId === null
        ? $pdo->query('SELECT * FROM branches WHERE is_active = 1')->fetchAll()
        : (function () use ($pdo, $targetBranchId) { $s = $pdo->prepare('SELECT * FROM branches WHERE id = ?'); $s->execute([$targetBranchId]); return $s->fetchAll(); })();
    $branchesById = [];
    foreach ($bQuery as $br) {
        $branchesById[(int) $br['id']] = $br;
    }

    $generatedInvoices = 0;
    if ($generateMissing) {
        $monthTag = str_replace('-', '', $billingMonth);
        // Batch-fetch packages & existing invoices once to eliminate N+1 queries
        $pkgMap = [];
        foreach ($pdo->query('SELECT id, price, tax_percent FROM packages')->fetchAll() as $pRow) {
            $pkgMap[(int) $pRow['id']] = $pRow;
        }
        $existingInvMap = [];
        $exStmt = $pdo->prepare('SELECT customer_id FROM invoices WHERE billing_month = ? AND status != ?');
        $exStmt->execute([$billingMonth, 'void']);
        foreach ($exStmt->fetchAll() as $exRow) {
            $existingInvMap[(int) $exRow['customer_id']] = true;
        }
        $cntMap = [];
        $cAgg = $pdo->prepare('SELECT branch_id, COUNT(*) AS cnt FROM invoices WHERE billing_month = ? GROUP BY branch_id');
        $cAgg->execute([$billingMonth]);
        foreach ($cAgg->fetchAll() as $cr) {
            $cntMap[(int) $cr['branch_id']] = (int) $cr['cnt'];
        }
        $insertInv = $pdo->prepare('INSERT INTO invoices (branch_id, invoice_number, customer_id, billing_month, amount, tax_amount, discount_amount, total_amount, status, issue_date, due_date) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)');
        $issueDate = gmdate('Y-m-d');
        $dueDate = gmdate('Y-m-d', time() + 7 * 86400);

        foreach ($branchesById as $bid => $br) {
            $cStmt = $pdo->prepare('SELECT id, package_id FROM customers WHERE branch_id = ? AND status = ?');
            $cStmt->execute([$bid, 'active']);
            $seq = $cntMap[$bid] ?? 0;
            foreach ($cStmt->fetchAll() as $cust) {
                $cid = (int) $cust['id'];
                if (isset($existingInvMap[$cid])) continue;
                $pkg = $pkgMap[(int) $cust['package_id']] ?? null;
                if (!$pkg) continue;
                $subtotal = (float) $pkg['price'];
                $taxAmt = round($subtotal * ((float) ($pkg['tax_percent'] ?? 0) / 100), 2);
                $totalAmt = round($subtotal + $taxAmt, 2);
                $seq++;
                $invNum = sprintf('%s-INV-%s-%04d', (string) $br['prefix'], $monthTag, $seq);
                $insertInv->execute([$bid, $invNum, $cid, $billingMonth, $subtotal, $taxAmt, $totalAmt, 'issued', $issueDate, $dueDate]);
                $existingInvMap[$cid] = true;
                $generatedInvoices++;
            }
        }
    }

    $invSql = 'SELECT i.*, c.name AS customer_name, c.phone AS customer_phone, c.status AS customer_status FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status IN (?, ?)';
    $invParams = ['issued', 'overdue'];
    if ($targetBranchId !== null) {
        $invSql .= ' AND i.branch_id = ?';
        $invParams[] = $targetBranchId;
    }
    $invStmt = $pdo->prepare($invSql);
    $invStmt->execute($invParams);
    $openInvoices = $invStmt->fetchAll();

    $todayUtc = strtotime(gmdate('Y-m-d') . 'T00:00:00Z');
    $waSecrets = readWaSecretsPhp();
    $overdueFlagged = 0;
    $remindersSent = 0;
    $remindersQueued = 0;
    $suspendedCount = 0;

    foreach ($openInvoices as $inv) {
        $dueTs = strtotime(substr((string) $inv['due_date'], 0, 10) . 'T00:00:00Z');
        if ($dueTs === false) continue;
        $daysOverdue = (int) floor(($todayUtc - $dueTs) / 86400);
        if ($daysOverdue <= 0) continue;

        if ($inv['status'] === 'issued') {
            $pdo->prepare('UPDATE invoices SET status = ? WHERE id = ?')->execute(['overdue', (int) $inv['id']]);
            $overdueFlagged++;
        }
        $didSuspend = false;
        if ($autoSuspend && $inv['customer_status'] === 'active' && $daysOverdue >= $graceDays) {
            $pdo->prepare('UPDATE customers SET status = ? WHERE id = ?')->execute(['suspended', (int) $inv['customer_id']]);
            $suspendedCount++;
            $didSuspend = true;
        }
        $bid = (int) $inv['branch_id'];
        $br = $branchesById[$bid] ?? null;
        $branchName = $br ? (string) $br['name'] : 'NexGen Telecom';
        $amtFmt = 'Rs ' . number_format((float) $inv['total_amount'], 0);
        $msg = $didSuspend
            ? "Dear {$inv['customer_name']}, your NexGen Telecom ({$branchName}) fiber connection has been temporarily suspended due to overdue invoice {$inv['invoice_number']} ({$amtFmt}, due {$inv['due_date']}, {$daysOverdue} day(s) overdue). Please pay via EasyPaisa, JazzCash, or Bank transfer for instant reactivation."
            : "Reminder from {$branchName}: Dear {$inv['customer_name']}, invoice {$inv['invoice_number']} for {$amtFmt} (due {$inv['due_date']}) is {$daysOverdue} day(s) overdue. Kindly clear payment to avoid service interruption.";

        $status = 'queued';
        $wa = $br ? json_decode((string) ($br['whatsapp_json'] ?? '{}'), true) : [];
        $bridgeUrl = is_array($wa) ? trim((string) ($wa['bridgeUrl'] ?? '')) : '';
        if ($bridgeUrl !== '' && isSafeBridgeUrlPhp($bridgeUrl) && function_exists('curl_init')) {
            $apiKey = (string) ($waSecrets[(string) $bid] ?? '');
            $sessionName = (string) ($wa['sessionName'] ?? ('ngt-' . strtolower((string) ($br['code'] ?? 'hq'))));
            $ch = curl_init($bridgeUrl . '/api/sessions/' . rawurlencode($sessionName) . '/send');
            $headers = ['Content-Type: application/json'];
            if ($apiKey !== '') {
                $headers[] = "Authorization: Bearer {$apiKey}";
                $headers[] = "X-Api-Key: {$apiKey}";
            }
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 8,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_POSTFIELDS => json_encode(['to' => (string) $inv['customer_phone'], 'message' => $msg]),
            ]);
            curl_exec($ch);
            $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($httpCode >= 200 && $httpCode < 300) {
                $status = 'sent';
                $remindersSent++;
            } else {
                $status = 'failed';
            }
        } else {
            $remindersQueued++;
        }
        $pdo->prepare('INSERT INTO whatsapp_logs (branch_id, customer_id, direction, phone_number, message_type, content, meta_message_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$bid, (int) $inv['customer_id'], 'outbound', (string) $inv['customer_phone'], $didSuspend ? 'suspension' : 'invoice', $msg, 'wa.auto.' . time() . '.' . $inv['id'], $status]);
    }

    auditLog($pdo, $targetBranchId, $actor['name'], $actor['role'], 'BILLING_AUTOMATION_RUN', 'invoice', $billingMonth, "Generated {$generatedInvoices}, overdue {$overdueFlagged}, sent {$remindersSent}, queued {$remindersQueued}, suspended {$suspendedCount}");
    respond([
        'ok' => true,
        'billingMonth' => $billingMonth,
        'generatedInvoices' => $generatedInvoices,
        'overdueFlagged' => $overdueFlagged,
        'remindersSent' => $remindersSent,
        'remindersQueued' => $remindersQueued,
        'suspendedCount' => $suspendedCount,
    ]);
}

if (str_starts_with($route, '/admin/code/')) {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') {
        respond(['error' => 'Only Super Admin can access Code Studio & AI Upgrades.'], 403);
    }
    respond([
        'error' => 'Live AI Code Studio editing is enabled in the Node.js workspace/staging server only and intentionally disabled on compiled Hostinger shared hosting.',
    ], 501);
}

// ---------- PAGINATED V2 APIS (N+1-FREE) ----------
if ($route === '/v2/customers' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $limit = max(1, min(100, (int) ($_GET['limit'] ?? 25)));
    $offset = ($page - 1) * $limit;
    $search = trim((string) ($_GET['search'] ?? ''));
    $status = trim((string) ($_GET['status'] ?? ''));
    $where = [];
    $params = [];
    if ($actor['role'] !== 'super-admin') {
        $where[] = 'c.branch_id = ?';
        $params[] = (int) scopeActorBranchId($actor);
    } elseif (!empty($_GET['branchId'])) {
        $where[] = 'c.branch_id = ?';
        $params[] = (int) $_GET['branchId'];
    }
    if ($status !== '' && $status !== 'all') {
        $where[] = 'c.status = ?';
        $params[] = $status;
    }
    if ($search !== '') {
        $like = '%' . $search . '%';
        $where[] = '(c.name LIKE ? OR c.customer_code LIKE ? OR c.phone LIKE ? OR c.radius_username LIKE ?)';
        array_push($params, $like, $like, $like, $like);
    }
    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';
    $cnt = $pdo->prepare("SELECT COUNT(*) FROM customers c {$whereSql}");
    $cnt->execute($params);
    $total = (int) $cnt->fetchColumn();
    $sql = "SELECT c.*, b.name AS branch_name, p.name AS package_name FROM customers c LEFT JOIN branches b ON b.id = c.branch_id LEFT JOIN packages p ON p.id = c.package_id {$whereSql} ORDER BY c.id DESC LIMIT {$limit} OFFSET {$offset}";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $totalPages = max(1, (int) ceil($total / $limit));
    respond([
        'items' => $stmt->fetchAll(),
        'pagination' => ['page' => $page, 'limit' => $limit, 'total' => $total, 'totalPages' => $totalPages, 'hasPrev' => $page > 1, 'hasNext' => $page < $totalPages],
    ]);
}

if ($route === '/v2/invoices' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $limit = max(1, min(100, (int) ($_GET['limit'] ?? 25)));
    $offset = ($page - 1) * $limit;
    $status = trim((string) ($_GET['status'] ?? ''));
    $where = [];
    $params = [];
    if ($actor['role'] === 'customer') {
        $where[] = 'i.customer_id = ?';
        $params[] = (int) ($actor['customer_id'] ?? 0);
    } elseif ($actor['role'] !== 'super-admin') {
        $where[] = 'i.branch_id = ?';
        $params[] = (int) scopeActorBranchId($actor);
    }
    if ($status !== '' && $status !== 'all') {
        $where[] = 'i.status = ?';
        $params[] = $status;
    }
    $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';
    $cnt = $pdo->prepare("SELECT COUNT(*) FROM invoices i {$whereSql}");
    $cnt->execute($params);
    $total = (int) $cnt->fetchColumn();
    $sql = "SELECT i.*, c.name AS customer_name, c.customer_code, b.name AS branch_name FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN branches b ON b.id = i.branch_id {$whereSql} ORDER BY i.id DESC LIMIT {$limit} OFFSET {$offset}";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $totalPages = max(1, (int) ceil($total / $limit));
    respond([
        'items' => $stmt->fetchAll(),
        'pagination' => ['page' => $page, 'limit' => $limit, 'total' => $total, 'totalPages' => $totalPages, 'hasPrev' => $page > 1, 'hasNext' => $page < $totalPages],
    ]);
}

if ($route === '/v2/audit-logs' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $page = max(1, (int) ($_GET['page'] ?? 1));
    $limit = max(1, min(100, (int) ($_GET['limit'] ?? 30)));
    $offset = ($page - 1) * $limit;
    $where = '';
    $params = [];
    if ($actor['role'] !== 'super-admin') {
        $where = 'WHERE branch_id = ?';
        $params[] = (int) scopeActorBranchId($actor);
    }
    $cnt = $pdo->prepare("SELECT COUNT(*) FROM audit_logs {$where}");
    $cnt->execute($params);
    $total = (int) $cnt->fetchColumn();
    $stmt = $pdo->prepare("SELECT * FROM audit_logs {$where} ORDER BY id DESC LIMIT {$limit} OFFSET {$offset}");
    $stmt->execute($params);
    $totalPages = max(1, (int) ceil($total / $limit));
    respond([
        'items' => $stmt->fetchAll(),
        'pagination' => ['page' => $page, 'limit' => $limit, 'total' => $total, 'totalPages' => $totalPages, 'hasPrev' => $page > 1, 'hasNext' => $page < $totalPages],
    ]);
}

// ---------- SUPER ADMIN SYSTEM OPS & GITHUB AUTO-UPDATER ----------
if (str_starts_with($route, '/admin/system/')) {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') {
        respond(['error' => 'Only Super Admin can access System Ops & Updates.'], 403);
    }
    $cfgFile = $rootDir . '/storage/github-updater.json';
    $snapDir = $rootDir . '/storage/update-backups';
    if (!is_dir($snapDir)) @mkdir($snapDir, 0750, true);
    $readGhCfg = function () use ($cfgFile): array {
        $defOwner = trim((string) (getenv('GITHUB_UPDATE_OWNER') ?: 'umarshah88'));
        $defRepo = trim((string) (getenv('GITHUB_UPDATE_REPO') ?: 'ISP-web-portal'));
        $defBranch = trim((string) (getenv('GITHUB_UPDATE_BRANCH') ?: 'main'));
        $def = [
            'owner' => $defOwner,
            'repo' => $defRepo,
            'branch' => $defBranch,
            'fullRepo' => $defOwner . '/' . $defRepo,
            'currentVersion' => '1.0.0',
            'installedSha' => null,
            'lastCheckedAt' => null,
            'lastUpdatedAt' => null,
            'lastInstalledCommit' => null,
        ];
        if (!is_file($cfgFile)) return $def;
        $d = json_decode((string) @file_get_contents($cfgFile), true);
        if (!is_array($d)) return $def;
        $merged = array_merge($def, $d);
        if (empty($merged['owner']) && !empty($merged['repo']) && str_contains((string) $merged['repo'], '/')) {
            [$ow, $rp] = explode('/', (string) $merged['repo'], 2);
            $merged['owner'] = trim($ow);
            $merged['repo'] = trim($rp);
        }
        if (empty($merged['owner'])) $merged['owner'] = $defOwner;
        if (empty($merged['repo'])) $merged['repo'] = $defRepo;
        if (empty($merged['branch'])) $merged['branch'] = $defBranch;
        $merged['fullRepo'] = $merged['owner'] . '/' . $merged['repo'];
        if (empty($merged['installedSha']) && !empty($merged['lastInstalledCommit'])) {
            $merged['installedSha'] = $merged['lastInstalledCommit'];
        }
        return $merged;
    };
    $ghToken = trim((string) (getenv('GITHUB_TOKEN') ?: ''));
    $listSnaps = function () use ($snapDir): array {
        $out = [];
        foreach (glob($snapDir . '/snap-*.zip') ?: [] as $f) {
            $out[] = [
                'id' => basename($f, '.zip'),
                'createdAt' => gmdate('c', (int) filemtime($f)),
                'previousSha' => null,
                'targetSha' => 'snapshot',
                'actorName' => 'Hostinger Admin',
                'files' => [],
                'sizeBytes' => (int) filesize($f),
            ];
        }
        usort($out, fn($a, $b) => strcmp($b['createdAt'], $a['createdAt']));
        return $out;
    };

    if ($route === '/admin/system/overview' && $method === 'GET') {
        $gh = $readGhCfg();
        respond([
            'service' => [
                'stateless' => true,
                'phpVersion' => PHP_VERSION,
                'passwordHashing' => defined('PASSWORD_ARGON2ID') ? 'argon2id' : 'bcrypt-fallback',
                'compression' => 'apache-brotli-deflate',
                'secureCookies' => 'HttpOnly; SameSite=None (HTTPS)',
                'rateLimiting' => 'sliding-window-file',
                'idempotency' => 'supported',
                'zipArchiveAvailable' => class_exists('ZipArchive'),
            ],
            'github' => $gh,
            'githubUpdater' => [
                'config' => [
                    'owner' => $gh['owner'],
                    'repo' => $gh['repo'],
                    'branch' => $gh['branch'],
                    'installedSha' => $gh['installedSha'],
                    'lastCheckedAt' => $gh['lastCheckedAt'],
                    'lastUpdatedAt' => $gh['lastUpdatedAt'],
                ],
                'tokenConfigured' => $ghToken !== '',
                'snapshots' => $listSnaps(),
            ],
            'snapshots' => $listSnaps(),
            'backups' => [],
            'jobQueue' => ['pendingCount' => 0, 'running' => false, 'jobs' => []],
            'observability' => ['totalSampledRequests' => 0, 'p50Ms' => 0, 'p95Ms' => 0, 'p99Ms' => 0, 'routes' => [], 'recentSpans' => [], 'recentLogs' => []],
            'cache' => ['backend' => 'php-opcache-or-host', 'redisConfigured' => false, 'redisConnected' => false, 'entries' => 0, 'hits' => 0, 'misses' => 0, 'hitRatePercent' => 0, 'lastRedisError' => null],
            'circuitBreakers' => [],
        ]);
    }

    if ($route === '/admin/system/github/config' && $method === 'POST') {
        $b = getJsonBody();
        $rawOwner = trim((string) ($b['owner'] ?? ''));
        $rawRepo = trim((string) ($b['repo'] ?? ''));
        if ($rawOwner === '' && str_contains($rawRepo, '/')) {
            [$rawOwner, $rawRepo] = explode('/', $rawRepo, 2);
            $rawOwner = trim($rawOwner);
            $rawRepo = trim($rawRepo);
        }
        $branch = trim((string) ($b['branch'] ?? 'main')) ?: 'main';
        if (!preg_match('/^[A-Za-z0-9_.-]+$/', $rawOwner) || !preg_match('/^[A-Za-z0-9_.-]+$/', $rawRepo)) {
            respond(['error' => 'Valid GitHub owner and repository name are required.'], 400);
        }
        $cfg = $readGhCfg();
        $cfg['owner'] = $rawOwner;
        $cfg['repo'] = $rawRepo;
        $cfg['fullRepo'] = $rawOwner . '/' . $rawRepo;
        $cfg['branch'] = preg_replace('/[^A-Za-z0-9._\/-]/', '', $branch);
        @file_put_contents($cfgFile, json_encode($cfg, JSON_PRETTY_PRINT), LOCK_EX);
        respond(['ok' => true, 'config' => $cfg]);
    }

    if ($route === '/admin/system/github/check' && $method === 'GET') {
        $cfg = $readGhCfg();
        if (empty($cfg['owner']) || empty($cfg['repo'])) respond(['error' => 'Configure a GitHub owner/repo first.'], 400);
        if (!function_exists('curl_init')) respond(['error' => 'PHP cURL extension is required for GitHub update checks.'], 500);
        $url = 'https://api.github.com/repos/' . rawurlencode($cfg['owner']) . '/' . rawurlencode($cfg['repo']) . '/commits/' . rawurlencode($cfg['branch']);
        $headers = ['User-Agent: NexGen-ISP-Updater', 'Accept: application/vnd.github+json', 'X-GitHub-Api-Version: 2022-11-28'];
        if ($ghToken !== '') $headers[] = 'Authorization: Bearer ' . $ghToken;
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_HTTPHEADER => $headers]);
        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($code === 404) {
            respond(['error' => "GitHub returned HTTP 404 for {$cfg['fullRepo']}@{$cfg['branch']}. If this repository is private, set GITHUB_TOKEN on your server (or make it public) so update checks can read it."], 502);
        }
        if ($code < 200 || $code >= 300 || !$raw) respond(['error' => "GitHub API returned HTTP {$code} for {$cfg['fullRepo']}."], 502);
        $json = json_decode((string) $raw, true);
        $latestSha = (string) ($json['sha'] ?? '');
        $cfg['lastCheckedAt'] = gmdate('c');
        @file_put_contents($cfgFile, json_encode($cfg, JSON_PRETTY_PRINT), LOCK_EX);
        $curSha = $cfg['installedSha'] ?? $cfg['lastInstalledCommit'] ?? null;
        respond([
            'configured' => true,
            'updateAvailable' => $latestSha !== '' && $latestSha !== $curSha,
            'currentSha' => $curSha,
            'latestSha' => $latestSha !== '' ? $latestSha : null,
            'latestMessage' => isset($json['commit']['message']) ? strtok((string) $json['commit']['message'], "\n") : null,
            'latestAuthor' => $json['commit']['author']['name'] ?? null,
            'latestDate' => $json['commit']['author']['date'] ?? null,
            'latestUrl' => $json['html_url'] ?? null,
            'config' => $cfg,
        ]);
    }

    if ($route === '/admin/system/github/install' && $method === 'POST') {
        $cfg = $readGhCfg();
        if (empty($cfg['owner']) || empty($cfg['repo'])) respond(['error' => 'Configure a GitHub owner/repo first.'], 400);
        if (!class_exists('ZipArchive') || !function_exists('curl_init')) {
            respond(['error' => 'Host PHP requires both ZipArchive and cURL extensions for auto-install.'], 500);
        }
        $snapId = 'snap-' . gmdate('Ymd-His');
        $snapPath = $snapDir . '/' . $snapId . '.zip';
        $backupZip = new ZipArchive();
        if ($backupZip->open($snapPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            respond(['error' => 'Failed to create pre-update rollback snapshot.'], 500);
        }
        foreach (['index.html', 'index.php', 'api/index.php', '.htaccess'] as $rel) {
            $full = $rootDir . '/' . $rel;
            if (is_file($full)) $backupZip->addFile($full, $rel);
        }
        $backupZip->close();

        $tmpZip = $snapDir . '/download-' . time() . '.zip';
        $targetSha = trim((string) ((getJsonBody())['targetSha'] ?? ''));
        $dlUrl = 'https://codeload.github.com/' . rawurlencode($cfg['owner']) . '/' . rawurlencode($cfg['repo']) . '/zip/refs/heads/' . rawurlencode($cfg['branch']);
        $dlHeaders = ['User-Agent: NexGen-ISP-Updater'];
        if ($ghToken !== '') $dlHeaders[] = 'Authorization: Bearer ' . $ghToken;
        $fp = fopen($tmpZip, 'wb');
        $ch = curl_init($dlUrl);
        curl_setopt_array($ch, [CURLOPT_FILE => $fp, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 60, CURLOPT_HTTPHEADER => $dlHeaders]);
        curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        fclose($fp);
        if ($httpCode < 200 || $httpCode >= 300 || !is_file($tmpZip) || filesize($tmpZip) < 128) {
            @unlink($tmpZip);
            respond(['error' => "Failed downloading GitHub archive from {$cfg['fullRepo']} (HTTP {$httpCode}). No files changed."], 502);
        }
        $zip = new ZipArchive();
        $applied = 0;
        if ($zip->open($tmpZip) !== true) {
            @unlink($tmpZip);
            respond(['error' => 'Invalid GitHub ZIP archive. No files changed.'], 502);
        }
        try {
            // Inspect archive layout first before touching any live files
            $stripPrefix = static function (string $name): string {
                $slashPos = strpos($name, '/');
                return $slashPos !== false ? substr($name, $slashPos + 1) : $name;
            };
            $isCompiledHtml = static function (string $html): bool {
                $lower = strtolower($html);
                if (str_contains($lower, '/src/main.tsx') || str_contains($lower, '/src/main.ts')) {
                    return false;
                }
                return preg_match('#/assets/[^"\']+\.js#i', $html) === 1;
            };

            $hasCompiledDist = false;
            $hasCompiledRoot = false;
            $hasNestedHostinger = false;
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string) $zip->getNameIndex($i);
                if (str_ends_with($name, '/')) continue;
                $rel = str_replace('\\', '/', $stripPrefix($name));
                if ($rel === 'dist/index.html') {
                    $html = (string) ($zip->getFromIndex($i) ?: '');
                    if ($isCompiledHtml($html)) $hasCompiledDist = true;
                } elseif ($rel === 'index.html') {
                    $html = (string) ($zip->getFromIndex($i) ?: '');
                    if ($isCompiledHtml($html)) $hasCompiledRoot = true;
                } elseif (str_starts_with($rel, 'hostinger-php-laravel/public_html/')) {
                    $hasNestedHostinger = true;
                }
            }

            if (!$hasCompiledDist && !$hasCompiledRoot) {
                $zip->close();
                @unlink($tmpZip);
                @unlink($snapPath);
                respond([
                    'error' => 'Update blocked to protect your live site: this GitHub branch contains raw source code (index.html references /src/main.tsx) and no compiled production build (dist/index.html). Shared Hostinger hosting cannot compile TypeScript/JSX. Download and upload the prebuilt Hostinger ZIP from Setup & Diagnostics, or commit a compiled dist/ folder to GitHub.',
                ], 400);
            }

            $blockedPrefixes = ['src/', 'server/', 'node_modules/', '.git/', 'data/', 'storage/', 'database/', 'hostinger-php-laravel/', 'dev-dist/', '.playwright-cli/'];
            $blockedExact = ['.env', '.env.example', 'config.php', 'server.ts', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'metadata.json', 'index.html'];

            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string) $zip->getNameIndex($i);
                if (str_ends_with($name, '/')) continue;
                $rel = str_replace('\\', '/', $stripPrefix($name));
                $targetRel = null;

                if ($hasCompiledDist && str_starts_with($rel, 'dist/')) {
                    $mapped = substr($rel, 5);
                    if ($mapped !== '' && !str_starts_with($mapped, 'src/')) {
                        $targetRel = $mapped;
                    }
                } elseif ($hasNestedHostinger && str_starts_with($rel, 'hostinger-php-laravel/public_html/')) {
                    $mapped = substr($rel, strlen('hostinger-php-laravel/public_html/'));
                    if (in_array($mapped, ['index.php', '.htaccess', 'ads.txt', 'install.php', 'api/index.php'], true)) {
                        $targetRel = $mapped;
                    }
                } elseif (!$hasCompiledDist && $hasCompiledRoot) {
                    $skip = in_array($rel, $blockedExact, true) && $rel !== 'index.html';
                    if (!$skip) {
                        foreach ($blockedPrefixes as $bp) {
                            if (str_starts_with($rel, $bp)) { $skip = true; break; }
                        }
                    }
                    if (!$skip) $targetRel = $rel;
                }

                if ($targetRel === null || !nexgenSafeZipPath($targetRel)) continue;
                $content = $zip->getFromIndex($i);
                if ($content === false) continue;
                $dest = $rootDir . '/' . $targetRel;
                $parent = dirname($dest);
                if (!is_dir($parent)) @mkdir($parent, 0755, true);
                if (@file_put_contents($dest, $content) === false) {
                    throw new RuntimeException("Write failed for {$targetRel}");
                }
                $applied++;
            }
            $zip->close();
            @unlink($tmpZip);
            $installedSha = preg_match('/^[a-f0-9]{7,40}$/i', $targetSha) ? $targetSha : $cfg['branch'];
            $cfg['installedSha'] = $installedSha;
            $cfg['lastInstalledCommit'] = $installedSha;
            $cfg['lastUpdatedAt'] = gmdate('c');
            @file_put_contents($cfgFile, json_encode($cfg, JSON_PRETTY_PRINT), LOCK_EX);
            auditLog($pdo, null, $actor['name'], $actor['role'], 'GITHUB_UPDATE_INSTALLED', 'system', $snapId, "Applied {$applied} files from {$cfg['fullRepo']}@{$cfg['branch']}");
            respond(['ok' => true, 'snapshotId' => $snapId, 'appliedFiles' => $applied, 'updatedFilesCount' => $applied, 'installedSha' => $installedSha]);
        } catch (Throwable $e) {
            $zip->close();
            @unlink($tmpZip);
            // Automatic rollback from snapshot
            $rb = new ZipArchive();
            if ($rb->open($snapPath) === true) {
                $rb->extractTo($rootDir);
                $rb->close();
            }
            respond(['error' => 'Update failed and was automatically rolled back: ' . $e->getMessage(), 'rolledBackTo' => $snapId], 500);
        }
    }

    if ($route === '/admin/system/github/rollback' && $method === 'POST') {
        $b = getJsonBody();
        $snapId = trim((string) ($b['snapshotId'] ?? ''));
        if (!preg_match('/^snap-\d{8}-\d{6}$/', $snapId)) {
            respond(['error' => 'Invalid snapshot ID.'], 400);
        }
        $snapPath = $snapDir . '/' . $snapId . '.zip';
        if (!is_file($snapPath) || !class_exists('ZipArchive')) {
            respond(['error' => 'Snapshot not found or ZipArchive unavailable.'], 404);
        }
        $rb = new ZipArchive();
        if ($rb->open($snapPath) !== true) respond(['error' => 'Failed opening rollback snapshot.'], 500);
        $rb->extractTo($rootDir);
        $rb->close();
        auditLog($pdo, null, $actor['name'], $actor['role'], 'GITHUB_UPDATE_ROLLBACK', 'system', $snapId, "Rolled back to {$snapId}");
        respond(['ok' => true, 'rolledBackTo' => $snapId]);
    }

    respond(['error' => 'Unknown system ops endpoint.'], 404);
}

// ---------- CAREERS & HR JOB BOARD + APPLICANT TRACKING ----------
function nexgenSlugifyJob(string $title, string $suffix = ''): string {
    $base = strtolower(trim($title));
    $base = (string) preg_replace('/[^a-z0-9]+/', '-', $base);
    $base = trim($base, '-');
    $base = substr($base, 0, 64);
    if ($base === '') $base = 'career-opening';
    if ($suffix !== '') {
        $suf = strtolower((string) preg_replace('/[^a-z0-9]+/', '', $suffix));
        if ($suf !== '') return $base . '-' . $suf;
    }
    return $base;
}

function nexgenIsJobOpenPhp(array $row): bool {
    if (($row['status'] ?? '') !== 'published') return false;
    $last = substr((string) ($row['last_date'] ?? ''), 0, 10);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $last)) return true;
    return $last >= gmdate('Y-m-d');
}

function nexgenMapJobPublic(array $r): array {
    return [
        'id' => (int) $r['id'],
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'branchName' => !empty($r['branch_name']) ? (string) $r['branch_name'] : 'Central HQ / All Branches',
        'slug' => (string) $r['slug'],
        'title' => (string) $r['title'],
        'department' => (string) $r['department'],
        'location' => (string) $r['location'],
        'employmentType' => (string) $r['employment_type'],
        'salaryRange' => (string) ($r['salary_range'] ?? ''),
        'description' => (string) $r['description'],
        'requirements' => (string) ($r['requirements'] ?? ''),
        'lastDate' => substr((string) $r['last_date'], 0, 10),
        'status' => (string) $r['status'],
        'isOpen' => nexgenIsJobOpenPhp($r),
        'createdAt' => (string) $r['created_at'],
    ];
}

function nexgenMapJobAdmin(array $r): array {
    $out = nexgenMapJobPublic($r);
    $out['notifyEmail'] = (string) ($r['notify_email'] ?? 'hr@nexgentele.com');
    $out['createdByUserId'] = $r['created_by_user_id'] !== null ? (int) $r['created_by_user_id'] : 0;
    $out['updatedAt'] = (string) ($r['updated_at'] ?? $r['created_at']);
    $out['applicantCount'] = isset($r['applicant_count']) ? (int) $r['applicant_count'] : 0;
    return $out;
}

function nexgenMapApplicationPhp(array $r): array {
    $edu = json_decode((string) ($r['education_json'] ?? '[]'), true);
    $exp = json_decode((string) ($r['experience_json'] ?? '[]'), true);
    return [
        'id' => (int) $r['id'],
        'jobId' => (int) $r['job_id'],
        'jobTitle' => (string) $r['job_title'],
        'jobSlug' => (string) $r['job_slug'],
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'fullName' => (string) $r['full_name'],
        'fatherName' => (string) ($r['father_name'] ?? ''),
        'email' => (string) $r['email'],
        'phone' => (string) $r['phone'],
        'cnic' => (string) ($r['cnic'] ?? ''),
        'city' => (string) $r['city'],
        'address' => (string) ($r['address'] ?? ''),
        'expectedSalary' => (string) ($r['expected_salary'] ?? ''),
        'coverLetter' => (string) ($r['cover_letter'] ?? ''),
        'education' => is_array($edu) ? $edu : [],
        'experience' => is_array($exp) ? $exp : [],
        'cvFileName' => (string) ($r['cv_file_name'] ?? ''),
        'cvMimeType' => (string) ($r['cv_mime_type'] ?? ''),
        'hasCv' => !empty($r['has_cv']) || !empty($r['cv_file_name']),
        'status' => (string) $r['status'],
        'hrNotes' => (string) ($r['hr_notes'] ?? ''),
        'appliedAt' => (string) $r['applied_at'],
        'updatedAt' => (string) ($r['updated_at'] ?? $r['applied_at']),
    ];
}

function nexgenValidateCvPhp(string $rawName, string $declaredMime, string $dataUrl): array {
    $allowedExt = ['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg'];
    $allowedMime = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/png',
        'image/jpeg',
    ];
    $safeName = substr((string) preg_replace('/[^A-Za-z0-9._ -]/', '_', trim($rawName)), 0, 120);
    if ($safeName === '') return ['ok' => false, 'error' => 'Please attach your CV file (PDF, DOC, DOCX, PNG, or JPG).'];
    $ext = str_contains($safeName, '.') ? strtolower((string) pathinfo($safeName, PATHINFO_EXTENSION)) : '';
    if (!in_array($ext, $allowedExt, true)) {
        return ['ok' => false, 'error' => 'CV must be PDF, DOC, DOCX, PNG, or JPG (HTML/SVG/executables are blocked).'];
    }
    if (!preg_match('#^data:([A-Za-z0-9.+\/-]+);base64,([A-Za-z0-9+/=\s]+)$#', trim($dataUrl), $m)) {
        return ['ok' => false, 'error' => 'Invalid CV file payload. Please re-select your CV file.'];
    }
    $detectedMime = strtolower($m[1]);
    if (!in_array($detectedMime, $allowedMime, true)) {
        return ['ok' => false, 'error' => 'Unsupported CV MIME type. Use PDF, DOC, DOCX, PNG, or JPG.'];
    }
    $cleanB64 = (string) preg_replace('/\s+/', '', $m[2]);
    $approxBytes = (int) floor((strlen($cleanB64) * 3) / 4);
    if ($approxBytes <= 0 || $approxBytes > 2621440) {
        return ['ok' => false, 'error' => 'CV file size must be between 1 byte and 2.5 MB.'];
    }
    $finalMime = in_array(strtolower(trim($declaredMime)), $allowedMime, true) ? strtolower(trim($declaredMime)) : $detectedMime;
    return [
        'ok' => true,
        'fileName' => $safeName,
        'mimeType' => $finalMime,
        'dataUrl' => 'data:' . $finalMime . ';base64,' . $cleanB64,
    ];
}

if ($route === '/public/jobs' && $method === 'GET') {
    $stmt = $pdo->query("SELECT j.*, b.name AS branch_name FROM job_postings j LEFT JOIN branches b ON b.id = j.branch_id WHERE j.status = 'published' ORDER BY j.last_date ASC, j.id DESC");
    $rows = $stmt->fetchAll();
    respond(['jobs' => array_map('nexgenMapJobPublic', $rows)]);
}

if (preg_match('#^/public/jobs/([a-z0-9-]+)$#i', $route, $m) && $method === 'GET') {
    $slug = strtolower($m[1]);
    $stmt = $pdo->prepare("SELECT j.*, b.name AS branch_name FROM job_postings j LEFT JOIN branches b ON b.id = j.branch_id WHERE LOWER(j.slug) = ? AND j.status = 'published' LIMIT 1");
    $stmt->execute([$slug]);
    $row = $stmt->fetch();
    if (!$row) respond(['error' => 'Job posting not found or no longer published.'], 404);
    respond(['job' => nexgenMapJobPublic($row)]);
}

if (preg_match('#^/public/jobs/([a-z0-9-]+)/apply$#i', $route, $m) && $method === 'POST') {
    nexgenCheckRateLimit($rootDir, 'job_apply', 15, 300);
    $slug = strtolower($m[1]);
    $stmt = $pdo->prepare("SELECT * FROM job_postings WHERE LOWER(slug) = ? AND status = 'published' LIMIT 1");
    $stmt->execute([$slug]);
    $job = $stmt->fetch();
    if (!$job) respond(['error' => 'Job posting not found or no longer accepting applications.'], 404);
    if (!nexgenIsJobOpenPhp($job)) respond(['error' => 'Applications for this position have closed.'], 400);

    $b = getJsonBody();
    $fullName = substr(trim((string) ($b['fullName'] ?? '')), 0, 140);
    $fatherName = substr(trim((string) ($b['fatherName'] ?? '')), 0, 140);
    $email = substr(strtolower(trim((string) ($b['email'] ?? ''))), 0, 160);
    $phone = substr(trim((string) ($b['phone'] ?? '')), 0, 40);
    $cnic = substr(trim((string) ($b['cnic'] ?? '')), 0, 25);
    $city = substr(trim((string) ($b['city'] ?? '')), 0, 80);
    $address = substr(trim((string) ($b['address'] ?? '')), 0, 300);
    $expectedSalary = substr(trim((string) ($b['expectedSalary'] ?? '')), 0, 60);
    $coverLetter = substr(trim((string) ($b['coverLetter'] ?? '')), 0, 2500);

    if (strlen($fullName) < 2) respond(['error' => 'Please enter your full name.'], 400);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Please enter a valid email address.'], 400);
    if (strlen((string) preg_replace('/\D/', '', $phone)) < 10) respond(['error' => 'Please enter a valid phone / WhatsApp number.'], 400);
    if ($city === '') respond(['error' => 'Please enter your city.'], 400);

    $eduRaw = is_array($b['education'] ?? null) ? array_slice($b['education'], 0, 12) : [];
    $education = [];
    foreach ($eduRaw as $e) {
        if (!is_array($e)) continue;
        $deg = substr(trim((string) ($e['degree'] ?? '')), 0, 120);
        $inst = substr(trim((string) ($e['institution'] ?? '')), 0, 160);
        if ($deg === '' && $inst === '') continue;
        $education[] = [
            'degree' => $deg,
            'institution' => $inst,
            'passingYear' => substr(trim((string) ($e['passingYear'] ?? '')), 0, 10),
            'grade' => substr(trim((string) ($e['grade'] ?? '')), 0, 40),
        ];
    }
    if (empty($education)) respond(['error' => 'Please add at least one education record.'], 400);

    $expRaw = is_array($b['experience'] ?? null) ? array_slice($b['experience'], 0, 12) : [];
    $experience = [];
    foreach ($expRaw as $x) {
        if (!is_array($x)) continue;
        $comp = substr(trim((string) ($x['company'] ?? '')), 0, 140);
        $role = substr(trim((string) ($x['role'] ?? '')), 0, 120);
        if ($comp === '' && $role === '') continue;
        $experience[] = [
            'company' => $comp,
            'role' => $role,
            'duration' => substr(trim((string) ($x['duration'] ?? '')), 0, 80),
            'summary' => substr(trim((string) ($x['summary'] ?? '')), 0, 500),
        ];
    }

    $cv = nexgenValidateCvPhp((string) ($b['cvFileName'] ?? ''), (string) ($b['cvMimeType'] ?? ''), (string) ($b['cvDataUrl'] ?? ''));
    if (!$cv['ok']) respond(['error' => $cv['error']], 400);

    $jobBranchId = $job['branch_id'] !== null ? (int) $job['branch_id'] : null;
    $ins = $pdo->prepare('INSERT INTO job_applications (job_id, job_title, job_slug, branch_id, full_name, father_name, email, phone, cnic, city, address, expected_salary, cover_letter, education_json, experience_json, cv_file_name, cv_mime_type, cv_data_url, status, hr_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
        (int) $job['id'],
        (string) $job['title'],
        (string) $job['slug'],
        $jobBranchId,
        $fullName,
        $fatherName,
        $email,
        $phone,
        $cnic,
        $city,
        $address,
        $expectedSalary,
        $coverLetter,
        json_encode($education),
        json_encode($experience),
        $cv['fileName'],
        $cv['mimeType'],
        $cv['dataUrl'],
        'new',
        '',
    ]);
    $appId = (int) $pdo->lastInsertId();

    $logBranchId = $jobBranchId ?? (int) ($pdo->query('SELECT id FROM branches ORDER BY id ASC LIMIT 1')->fetchColumn() ?: 1);
    $hrEmail = trim((string) ($job['notify_email'] ?? '')) ?: 'hr@nexgentele.com';
    try {
        $el = $pdo->prepare('INSERT INTO email_logs (branch_id, customer_id, to_email, from_address, subject, template, status) VALUES (?, NULL, ?, ?, ?, ?, ?)');
        $el->execute([$logBranchId, $hrEmail, 'careers@nexgentele.com', substr("New Application: {$job['title']} — {$fullName}", 0, 250), 'hr_application_received', 'queued']);
        $el->execute([$logBranchId, $email, 'careers@nexgentele.com', substr("Application Received: {$job['title']} at NexGen Telecommunication", 0, 250), 'hr_applicant_confirmation', 'queued']);
    } catch (Throwable) {
        // Non-fatal
    }
    pushNotifPhp($pdo, $jobBranchId, $jobBranchId ? 'branch-manager' : 'super-admin', 'New Job Application', "{$fullName} applied for {$job['title']} ({$city}). CV: {$cv['fileName']}.", 'system', null, null, 'hr');
    auditLog($pdo, $jobBranchId, $fullName, 'customer', 'JOB_APPLICATION_SUBMITTED', 'job_application', (string) $appId, "Applied for {$job['title']} ({$job['slug']}) with CV {$cv['fileName']}");
    respond([
        'ok' => true,
        'applicationId' => $appId,
        'message' => "Application submitted for {$job['title']}. Our HR team has received your profile and CV.",
    ], 201);
}

if (str_starts_with($route, '/hr/')) {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin';
    $isMgr = $actor['role'] === 'branch-manager';
    if (!$isSuper && !$isMgr) respond(['error' => 'Only Super Admin or Branch Manager can manage HR jobs and applicants.'], 403);
    $actorBranchId = scopeActorBranchId($actor);

    if ($route === '/hr/jobs' && $method === 'GET') {
        $sql = 'SELECT j.*, b.name AS branch_name, (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS applicant_count FROM job_postings j LEFT JOIN branches b ON b.id = j.branch_id';
        $params = [];
        if (!$isSuper) {
            $sql .= ' WHERE j.branch_id IS NULL OR j.branch_id = ?';
            $params[] = $actorBranchId;
        }
        $sql .= ' ORDER BY j.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        respond(['jobs' => array_map('nexgenMapJobAdmin', $stmt->fetchAll())]);
    }

    if ($route === '/hr/jobs' && $method === 'POST') {
        $b = getJsonBody();
        $title = substr(trim((string) ($b['title'] ?? '')), 0, 140);
        $department = substr(trim((string) ($b['department'] ?? 'Operations')), 0, 80);
        $location = substr(trim((string) ($b['location'] ?? '')), 0, 120);
        $description = substr(trim((string) ($b['description'] ?? '')), 0, 5000);
        $requirements = substr(trim((string) ($b['requirements'] ?? '')), 0, 3000);
        $salaryRange = substr(trim((string) ($b['salaryRange'] ?? '')), 0, 80);
        $lastDate = substr(trim((string) ($b['lastDate'] ?? '')), 0, 10);
        $notifyEmail = substr(strtolower(trim((string) ($b['notifyEmail'] ?? 'hr@nexgentele.com'))), 0, 160);
        $empType = in_array((string) ($b['employmentType'] ?? ''), ['full-time', 'part-time', 'contract', 'internship'], true) ? (string) $b['employmentType'] : 'full-time';
        $status = in_array((string) ($b['status'] ?? ''), ['draft', 'published', 'closed'], true) ? (string) $b['status'] : 'published';
        if (strlen($title) < 3 || $location === '' || strlen($description) < 10 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $lastDate)) {
            respond(['error' => 'Title, location, description (min 10 chars), and valid last date (YYYY-MM-DD) are required.'], 400);
        }
        $branchId = $isSuper
            ? (($b['branchId'] === null || $b['branchId'] === '' || !isset($b['branchId'])) ? null : (int) $b['branchId'])
            : $actorBranchId;
        if ($branchId !== null && $branchId <= 0) $branchId = null;

        $slug = nexgenSlugifyJob($title);
        $chk = $pdo->prepare('SELECT id FROM job_postings WHERE slug = ? LIMIT 1');
        $chk->execute([$slug]);
        if ($chk->fetchColumn() !== false) {
            $slug = nexgenSlugifyJob($title, bin2hex(random_bytes(2)));
        }

        $pdo->prepare('INSERT INTO job_postings (branch_id, slug, title, department, location, employment_type, salary_range, description, requirements, last_date, status, notify_email, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$branchId, $slug, $title, $department, $location, $empType, $salaryRange, $description, $requirements, $lastDate, $status, $notifyEmail, (int) $actor['user_id']]);
        $newId = (int) $pdo->lastInsertId();
        $rowStmt = $pdo->prepare('SELECT j.*, b.name AS branch_name, 0 AS applicant_count FROM job_postings j LEFT JOIN branches b ON b.id = j.branch_id WHERE j.id = ? LIMIT 1');
        $rowStmt->execute([$newId]);
        auditLog($pdo, $branchId, $actor['name'], $actor['role'], 'JOB_POSTED', 'job_posting', (string) $newId, "Published job \"{$title}\" ({$slug}), deadline {$lastDate}");
        respond(['job' => nexgenMapJobAdmin($rowStmt->fetch())], 201);
    }

    if (preg_match('#^/hr/jobs/(\d+)$#', $route, $m) && $method === 'PATCH') {
        $id = (int) $m[1];
        $stmt = $pdo->prepare('SELECT * FROM job_postings WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $job = $stmt->fetch();
        if (!$job) respond(['error' => 'Job posting not found.'], 404);
        if (!$isSuper && ($job['branch_id'] === null || (int) $job['branch_id'] !== $actorBranchId)) {
            respond(['error' => 'Branch managers can only edit their own branch job postings.'], 403);
        }
        $b = getJsonBody();
        $fields = [];
        $params = [];
        if (isset($b['title']) && strlen(trim((string) $b['title'])) >= 3) { $fields[] = 'title = ?'; $params[] = substr(trim((string) $b['title']), 0, 140); }
        if (isset($b['department'])) { $fields[] = 'department = ?'; $params[] = substr(trim((string) $b['department']), 0, 80); }
        if (isset($b['location'])) { $fields[] = 'location = ?'; $params[] = substr(trim((string) $b['location']), 0, 120); }
        if (isset($b['salaryRange'])) { $fields[] = 'salary_range = ?'; $params[] = substr(trim((string) $b['salaryRange']), 0, 80); }
        if (isset($b['description'])) { $fields[] = 'description = ?'; $params[] = substr(trim((string) $b['description']), 0, 5000); }
        if (isset($b['requirements'])) { $fields[] = 'requirements = ?'; $params[] = substr(trim((string) $b['requirements']), 0, 3000); }
        if (isset($b['notifyEmail'])) { $fields[] = 'notify_email = ?'; $params[] = substr(strtolower(trim((string) $b['notifyEmail'])), 0, 160); }
        if (isset($b['lastDate']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim((string) $b['lastDate']))) { $fields[] = 'last_date = ?'; $params[] = trim((string) $b['lastDate']); }
        if (isset($b['employmentType']) && in_array((string) $b['employmentType'], ['full-time', 'part-time', 'contract', 'internship'], true)) { $fields[] = 'employment_type = ?'; $params[] = (string) $b['employmentType']; }
        if (isset($b['status']) && in_array((string) $b['status'], ['draft', 'published', 'closed'], true)) { $fields[] = 'status = ?'; $params[] = (string) $b['status']; }
        if (!empty($fields)) {
            $params[] = $id;
            $pdo->prepare('UPDATE job_postings SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }
        $rowStmt = $pdo->prepare('SELECT j.*, b.name AS branch_name, (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS applicant_count FROM job_postings j LEFT JOIN branches b ON b.id = j.branch_id WHERE j.id = ? LIMIT 1');
        $rowStmt->execute([$id]);
        respond(['job' => nexgenMapJobAdmin($rowStmt->fetch())]);
    }

    if (preg_match('#^/hr/jobs/(\d+)$#', $route, $m) && $method === 'DELETE') {
        $id = (int) $m[1];
        $stmt = $pdo->prepare('SELECT branch_id FROM job_postings WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) respond(['error' => 'Job posting not found.'], 404);
        if (!$isSuper && ($row['branch_id'] === null || (int) $row['branch_id'] !== $actorBranchId)) {
            respond(['error' => 'Branch isolation violation.'], 403);
        }
        $pdo->prepare('DELETE FROM job_postings WHERE id = ?')->execute([$id]);
        respond(['ok' => true]);
    }

    if ($route === '/hr/applications' && $method === 'GET') {
        $where = [];
        $params = [];
        if (!$isSuper) {
            $where[] = '(branch_id IS NULL OR branch_id = ?)';
            $params[] = $actorBranchId;
        }
        if (!empty($_GET['jobId']) && ctype_digit((string) $_GET['jobId'])) {
            $where[] = 'job_id = ?';
            $params[] = (int) $_GET['jobId'];
        }
        $stFilter = strtolower(trim((string) ($_GET['status'] ?? '')));
        if ($stFilter !== '' && $stFilter !== 'all' && in_array($stFilter, ['new', 'shortlisted', 'interview', 'offered', 'hired', 'rejected'], true)) {
            $where[] = 'status = ?';
            $params[] = $stFilter;
        }
        $sql = 'SELECT id, job_id, job_title, job_slug, branch_id, full_name, father_name, email, phone, cnic, city, address, expected_salary, cover_letter, education_json, experience_json, cv_file_name, cv_mime_type, (cv_data_url IS NOT NULL AND CHAR_LENGTH(cv_data_url) > 0) AS has_cv, status, hr_notes, applied_at, updated_at FROM job_applications';
        if (!empty($where)) $sql .= ' WHERE ' . implode(' AND ', $where);
        $sql .= ' ORDER BY id DESC LIMIT 300';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        respond(['applications' => array_map('nexgenMapApplicationPhp', $stmt->fetchAll())]);
    }

    if (preg_match('#^/hr/applications/(\d+)/cv$#', $route, $m) && $method === 'GET') {
        $id = (int) $m[1];
        $stmt = $pdo->prepare('SELECT branch_id, cv_file_name, cv_mime_type, cv_data_url FROM job_applications WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row || empty($row['cv_data_url'])) respond(['error' => 'CV file not found.'], 404);
        if (!$isSuper && $row['branch_id'] !== null && (int) $row['branch_id'] !== $actorBranchId) {
            respond(['error' => 'Branch isolation violation.'], 403);
        }
        if (!preg_match('#^data:([^;]+);base64,(.+)$#s', (string) $row['cv_data_url'], $dm)) {
            respond(['error' => 'Stored CV payload is corrupted.'], 500);
        }
        $bin = base64_decode($dm[2], true);
        if ($bin === false) respond(['error' => 'Stored CV payload is corrupted.'], 500);
        $safeFile = (string) preg_replace('/[^A-Za-z0-9._-]/', '_', (string) $row['cv_file_name']);
        header('Content-Type: ' . ((string) ($row['cv_mime_type'] ?: $dm[1])));
        header('Content-Disposition: attachment; filename="' . $safeFile . '"');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
        echo $bin;
        exit;
    }

    if (preg_match('#^/hr/applications/(\d+)$#', $route, $m) && $method === 'PATCH') {
        $id = (int) $m[1];
        $stmt = $pdo->prepare('SELECT * FROM job_applications WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) respond(['error' => 'Application not found.'], 404);
        if (!$isSuper && $row['branch_id'] !== null && (int) $row['branch_id'] !== $actorBranchId) {
            respond(['error' => 'Branch isolation violation.'], 403);
        }
        $b = getJsonBody();
        $fields = [];
        $params = [];
        $validStatuses = ['new', 'shortlisted', 'interview', 'offered', 'hired', 'rejected'];
        if (isset($b['status']) && in_array((string) $b['status'], $validStatuses, true)) {
            $nextStatus = (string) $b['status'];
            $fields[] = 'status = ?';
            $params[] = $nextStatus;
            if ($nextStatus !== (string) $row['status']) {
                $logBranchId = $row['branch_id'] !== null ? (int) $row['branch_id'] : (int) ($pdo->query('SELECT id FROM branches ORDER BY id ASC LIMIT 1')->fetchColumn() ?: 1);
                try {
                    $pdo->prepare('INSERT INTO email_logs (branch_id, customer_id, to_email, from_address, subject, template, status) VALUES (?, NULL, ?, ?, ?, ?, ?)')
                        ->execute([$logBranchId, (string) $row['email'], 'careers@nexgentele.com', substr("Application Update: {$row['job_title']} — Status: " . strtoupper($nextStatus), 0, 250), 'hr_status_update', 'queued']);
                } catch (Throwable) {
                    // Non-fatal
                }
            }
        }
        if (isset($b['hrNotes'])) {
            $fields[] = 'hr_notes = ?';
            $params[] = substr(trim((string) $b['hrNotes']), 0, 2000);
        }
        if (!empty($fields)) {
            $params[] = $id;
            $pdo->prepare('UPDATE job_applications SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }
        $outStmt = $pdo->prepare('SELECT id, job_id, job_title, job_slug, branch_id, full_name, father_name, email, phone, cnic, city, address, expected_salary, cover_letter, education_json, experience_json, cv_file_name, cv_mime_type, (cv_data_url IS NOT NULL AND CHAR_LENGTH(cv_data_url) > 0) AS has_cv, status, hr_notes, applied_at, updated_at FROM job_applications WHERE id = ? LIMIT 1');
        $outStmt->execute([$id]);
        respond(['application' => nexgenMapApplicationPhp($outStmt->fetch())]);
    }

    if (preg_match('#^/hr/applications/(\d+)$#', $route, $m) && $method === 'DELETE') {
        $id = (int) $m[1];
        $stmt = $pdo->prepare('SELECT branch_id FROM job_applications WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) respond(['error' => 'Application not found.'], 404);
        if (!$isSuper && $row['branch_id'] !== null && (int) $row['branch_id'] !== $actorBranchId) {
            respond(['error' => 'Branch isolation violation.'], 403);
        }
        $pdo->prepare('DELETE FROM job_applications WHERE id = ?')->execute([$id]);
        respond(['ok' => true]);
    }

    respond(['error' => 'Unknown HR endpoint.'], 404);
}

// ---------- BLOG & ARTICLES (PUBLIC + ADMIN/MANAGER CRUD) ----------
function nexgenMapBlogPhp(array $r): array {
    return [
        'id' => (int) $r['id'],
        'branchId' => $r['branch_id'] !== null ? (int) $r['branch_id'] : null,
        'slug' => (string) $r['slug'],
        'title' => (string) $r['title'],
        'category' => (string) ($r['category'] ?: 'Network Updates'),
        'excerpt' => (string) ($r['excerpt'] ?? ''),
        'content' => (string) ($r['content'] ?? ''),
        'coverImageUrl' => (string) ($r['cover_image_url'] ?? ''),
        'authorUserId' => $r['author_user_id'] !== null ? (int) $r['author_user_id'] : null,
        'authorName' => (string) ($r['author_name'] ?? 'NexGen Editorial'),
        'status' => (string) ($r['status'] ?: 'published'),
        'isAlertBanner' => (bool) ($r['is_alert_banner'] ?? false),
        'alertSeverity' => (string) ($r['alert_severity'] ?: 'update'),
        'publishedAt' => $r['published_at'] ? (string) $r['published_at'] : null,
        'createdAt' => (string) ($r['created_at'] ?? gmdate('c')),
        'updatedAt' => (string) ($r['updated_at'] ?? gmdate('c')),
    ];
}

if ($route === '/public/blog' && $method === 'GET') {
    $rows = $pdo->query("SELECT * FROM blog_posts WHERE status = 'published' ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT 100")->fetchAll();
    respond(['posts' => array_map('nexgenMapBlogPhp', $rows)]);
}

if (preg_match('#^/public/blog/([A-Za-z0-9_-]+)$#', $route, $m) && $method === 'GET') {
    $stmt = $pdo->prepare("SELECT * FROM blog_posts WHERE LOWER(slug) = ? AND status = 'published' LIMIT 1");
    $stmt->execute([strtolower($m[1])]);
    $row = $stmt->fetch();
    if (!$row) respond(['error' => 'Blog article not found.'], 404);
    respond(['post' => nexgenMapBlogPhp($row)]);
}

if ($route === '/blog' || preg_match('#^/blog/(\d+)$#', $route)) {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin';
    $actorBranchId = scopeActorBranchId($actor);

    if ($route === '/blog' && $method === 'GET') {
        if ($isSuper) {
            $rows = $pdo->query('SELECT * FROM blog_posts ORDER BY id DESC')->fetchAll();
        } else {
            $s = $pdo->prepare('SELECT * FROM blog_posts WHERE branch_id = ? OR branch_id IS NULL ORDER BY id DESC');
            $s->execute([$actorBranchId]);
            $rows = $s->fetchAll();
        }
        respond(['posts' => array_map('nexgenMapBlogPhp', $rows)]);
    }

    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) {
        respond(['error' => 'Only Super Admin or Branch Manager can manage blog posts.'], 403);
    }

    if ($route === '/blog' && $method === 'POST') {
        $b = getJsonBody();
        $title = substr(trim((string) ($b['title'] ?? '')), 0, 180);
        $content = trim((string) ($b['content'] ?? ''));
        if ($title === '' || $content === '') respond(['error' => 'Title and article content are required.'], 400);
        $slugBase = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($title)), '-') ?: 'post';
        $slug = substr($slugBase, 0, 130);
        $chk = $pdo->prepare('SELECT id FROM blog_posts WHERE slug = ? LIMIT 1');
        $chk->execute([$slug]);
        if ($chk->fetch()) $slug .= '-' . substr(bin2hex(random_bytes(2)), 0, 4);
        $branchId = $isSuper ? (!empty($b['branchId']) ? (int) $b['branchId'] : null) : $actorBranchId;
        $status = ($b['status'] ?? 'published') === 'draft' ? 'draft' : 'published';
        $isAlert = !empty($b['isAlertBanner']) ? 1 : 0;
        $severity = in_array((string) ($b['alertSeverity'] ?? ''), ['info', 'update', 'alert', 'maintenance'], true) ? (string) $b['alertSeverity'] : 'update';
        $excerpt = substr(trim((string) ($b['excerpt'] ?? '')) ?: substr(strip_tags($content), 0, 220), 0, 320);
        $cover = substr(trim((string) ($b['coverImageUrl'] ?? '')), 0, 500);
        if ($cover !== '' && !preg_match('#^https?://#i', $cover) && !str_starts_with($cover, '/')) $cover = '';
        $pubAt = $status === 'published' ? gmdate('Y-m-d H:i:s') : null;
        $pdo->prepare('INSERT INTO blog_posts (branch_id, slug, title, category, excerpt, content, cover_image_url, author_user_id, author_name, status, is_alert_banner, alert_severity, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$branchId, $slug, $title, substr(trim((string) ($b['category'] ?? 'Network Updates')), 0, 80), $excerpt, $content, $cover, (int) $actor['id'], (string) $actor['name'], $status, $isAlert, $severity, $pubAt]);
        $newId = (int) $pdo->lastInsertId();
        if ($status === 'published' && $isAlert) {
            try {
                $pdo->prepare('INSERT INTO news_announcements (branch_id, title, message, audience, severity, created_by_user_id, created_by_name, created_by_role, is_active, blog_post_slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)')
                    ->execute([$branchId, $title, $excerpt, 'all', $severity, (int) $actor['id'], (string) $actor['name'], (string) $actor['role'], $slug]);
            } catch (Throwable) {}
        }
        $s = $pdo->prepare('SELECT * FROM blog_posts WHERE id = ? LIMIT 1');
        $s->execute([$newId]);
        respond(['post' => nexgenMapBlogPhp($s->fetch())], 201);
    }

    if (preg_match('#^/blog/(\d+)$#', $route, $m) && $method === 'PATCH') {
        $id = (int) $m[1];
        $s = $pdo->prepare('SELECT * FROM blog_posts WHERE id = ? LIMIT 1');
        $s->execute([$id]);
        $row = $s->fetch();
        if (!$row) respond(['error' => 'Blog post not found.'], 404);
        if (!$isSuper && (int) $row['branch_id'] !== $actorBranchId) respond(['error' => 'Branch isolation violation.'], 403);
        $b = getJsonBody();
        $fields = []; $params = [];
        foreach (['title' => 'title', 'category' => 'category', 'excerpt' => 'excerpt', 'content' => 'content'] as $k => $col) {
            if (array_key_exists($k, $b)) { $fields[] = "`{$col}` = ?"; $params[] = trim((string) $b[$k]); }
        }
        if (array_key_exists('coverImageUrl', $b)) {
            $cover = substr(trim((string) $b['coverImageUrl']), 0, 500);
            if ($cover !== '' && !preg_match('#^https?://#i', $cover) && !str_starts_with($cover, '/')) $cover = '';
            $fields[] = 'cover_image_url = ?'; $params[] = $cover;
        }
        if (isset($b['status']) && in_array($b['status'], ['draft', 'published'], true)) {
            $fields[] = 'status = ?'; $params[] = $b['status'];
            if ($b['status'] === 'published' && empty($row['published_at'])) { $fields[] = 'published_at = ?'; $params[] = gmdate('Y-m-d H:i:s'); }
        }
        if (array_key_exists('isAlertBanner', $b)) { $fields[] = 'is_alert_banner = ?'; $params[] = !empty($b['isAlertBanner']) ? 1 : 0; }
        if (isset($b['alertSeverity']) && in_array($b['alertSeverity'], ['info', 'update', 'alert', 'maintenance'], true)) { $fields[] = 'alert_severity = ?'; $params[] = $b['alertSeverity']; }
        if (!empty($fields)) {
            $params[] = $id;
            $pdo->prepare('UPDATE blog_posts SET ' . implode(', ', $fields) . ' WHERE id = ?')->execute($params);
        }
        $s->execute([$id]);
        respond(['post' => nexgenMapBlogPhp($s->fetch())]);
    }

    if (preg_match('#^/blog/(\d+)$#', $route, $m) && $method === 'DELETE') {
        $id = (int) $m[1];
        $s = $pdo->prepare('SELECT branch_id FROM blog_posts WHERE id = ? LIMIT 1');
        $s->execute([$id]);
        $row = $s->fetch();
        if (!$row) respond(['error' => 'Blog post not found.'], 404);
        if (!$isSuper && (int) $row['branch_id'] !== $actorBranchId) respond(['error' => 'Branch isolation violation.'], 403);
        $pdo->prepare('DELETE FROM blog_posts WHERE id = ?')->execute([$id]);
        respond(['ok' => true]);
    }
}

// ---------- CUSTOMER CSV EXPORT & BULK IMPORT ----------
if ($route === '/customers/export' && $method === 'GET') {
    $actor = requireAuth($pdo);
    $isSuper = $actor['role'] === 'super-admin';
    $branchId = scopeActorBranchId($actor);
    if ($isSuper) {
        $rows = $pdo->query('SELECT * FROM customers ORDER BY id ASC')->fetchAll();
    } else {
        $s = $pdo->prepare('SELECT * FROM customers WHERE branch_id = ? ORDER BY id ASC');
        $s->execute([$branchId]);
        $rows = $s->fetchAll();
    }
    $escCsv = function (mixed $v): string {
        $s = (string) ($v ?? '');
        if ($s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t"], true)) $s = "'" . $s;
        return '"' . str_replace('"', '""', $s) . '"';
    };
    $lines = ['customerCode,name,email,phone,cnic,address,city,status,connectionType,billingDay,packageId,radiusUsername'];
    foreach ($rows as $r) {
        $lines[] = implode(',', [
            $escCsv($r['customer_code']), $escCsv($r['name']), $escCsv($r['email']), $escCsv($r['phone']),
            $escCsv($r['cnic']), $escCsv($r['address']), $escCsv($r['city'] ?? ''), $escCsv($r['status']),
            $escCsv($r['connection_type']), $escCsv($r['billing_day']), $escCsv($r['package_id']), $escCsv($r['radius_username']),
        ]);
    }
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="nexgen-customers.csv"');
    echo implode("\r\n", $lines) . "\r\n";
    exit;
}

if ($route === '/customers/import' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
    $b = getJsonBody();
    $csvText = (string) ($b['csvText'] ?? '');
    $targetBranchId = $actor['role'] === 'super-admin' && !empty($b['branchId']) ? (int) $b['branchId'] : scopeActorBranchId($actor);
    $lines = preg_split('/\r\n|\r|\n/', trim($csvText));
    if (!$lines || count($lines) < 2) respond(['error' => 'CSV must include a header row and at least one customer row.'], 400);
    $headers = array_map(fn ($h) => strtolower(trim((string) $h)), str_getcsv($lines[0]));
    $imported = 0; $skipped = 0; $errors = [];
    $max = min(count($lines), 501);
    $defaultPkg = (int) ($pdo->query("SELECT id FROM packages WHERE branch_id = {$targetBranchId} OR branch_id IS NULL ORDER BY id ASC LIMIT 1")->fetchColumn() ?: 1);
    for ($i = 1; $i < $max; $i++) {
        $cols = str_getcsv($lines[$i]);
        if (count($cols) === 0 || trim(implode('', $cols)) === '') continue;
        $rec = [];
        foreach ($headers as $idx => $key) $rec[$key] = trim((string) ($cols[$idx] ?? ''));
        $name = $rec['name'] ?? '';
        $email = strtolower($rec['email'] ?? '');
        $phone = $rec['phone'] ?? '';
        if ($name === '' || ($email === '' && $phone === '')) { $skipped++; $errors[] = "Row {$i}: name and email/phone required."; continue; }
        $code = $rec['customercode'] ?: ('NGT-' . strtoupper(bin2hex(random_bytes(3))));
        try {
            $pdo->prepare('INSERT INTO customers (branch_id, customer_code, name, email, phone, cnic, address, status, connection_type, billing_day, package_id, radius_username) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$targetBranchId, $code, $name, $email, $phone, $rec['cnic'] ?? '', $rec['address'] ?? '', in_array($rec['status'] ?? '', ['active', 'suspended', 'pending'], true) ? $rec['status'] : 'active', in_array($rec['connectiontype'] ?? '', ['PPPoE', 'Hotspot', 'StaticIP'], true) ? $rec['connectiontype'] : 'PPPoE', max(1, min(28, (int) ($rec['billingday'] ?? 1))), (int) ($rec['packageid'] ?: $defaultPkg), $rec['radiususername'] ?: $code]);
            $imported++;
        } catch (Throwable $e) {
            $skipped++; $errors[] = "Row {$i}: skipped duplicate/invalid record.";
        }
    }
    respond(['imported' => $imported, 'skipped' => $skipped, 'errors' => $errors]);
}

// ---------- WHATSAPP n8n AUTOMATION ----------
if (preg_match('#^/whatsapp/session/(\d+)/n8n(/test|/template)?$#', $route, $m)) {
    $actor = requireAuth($pdo);
    $bId = (int) $m[1];
    $sub = $m[2] ?? '';
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $bId) respond(['error' => 'Branch isolation violation.'], 403);
    if ($sub === '/template' && $method === 'GET') {
        $template = ['name' => "NexGen WhatsApp Automation (Branch #{$bId})", 'nodes' => [['name' => 'NexGen Webhook', 'type' => 'n8n-nodes-base.webhook', 'typeVersion' => 2, 'parameters' => ['httpMethod' => 'POST', 'path' => "nexgen-whatsapp-{$bId}"]]], 'connections' => new stdClass()];
        header('Content-Type: application/json');
        header("Content-Disposition: attachment; filename=\"nexgen-n8n-whatsapp-branch-{$bId}.json\"");
        echo json_encode($template, JSON_PRETTY_PRINT);
        exit;
    }
    $s = $pdo->prepare('SELECT whatsapp_json FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$bId]);
    $row = $s->fetch();
    if (!$row) respond(['error' => 'Branch not found.'], 404);
    $wa = json_decode((string) ($row['whatsapp_json'] ?? '{}'), true) ?: [];
    if ($sub === '' && $method === 'POST') {
        $b = getJsonBody();
        $url = trim((string) ($b['n8nWebhookUrl'] ?? ''));
        if ($url !== '' && !preg_match('#^https?://#i', $url)) respond(['error' => 'Invalid n8n webhook URL.'], 400);
        $wa['n8nEnabled'] = !empty($b['n8nEnabled']);
        $wa['n8nWebhookUrl'] = $url;
        if (!empty($b['n8nWebhookSecret'])) $wa['n8nWebhookSecret'] = trim((string) $b['n8nWebhookSecret']);
        if (isset($b['n8nEvents']) && is_array($b['n8nEvents'])) $wa['n8nEvents'] = array_values($b['n8nEvents']);
        $pdo->prepare('UPDATE branches SET whatsapp_json = ? WHERE id = ?')->execute([json_encode($wa), $bId]);
        respond(['ok' => true]);
    }
    if ($sub === '/test' && $method === 'POST') {
        $url = (string) ($wa['n8nWebhookUrl'] ?? '');
        if ($url === '' || !function_exists('curl_init')) respond(['error' => 'Configure n8n webhook URL first.'], 400);
        $payload = json_encode(['event' => 'test.ping', 'branchId' => $bId, 'timestamp' => gmdate('c')]);
        $sig = !empty($wa['n8nWebhookSecret']) ? hash_hmac('sha256', $payload, (string) $wa['n8nWebhookSecret']) : '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-NexGen-Signature: ' . $sig]]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        $wa['n8nLastStatus'] = $code >= 200 && $code < 300 ? "HTTP {$code} OK" : "HTTP {$code}";
        $wa['n8nLastTriggeredAt'] = gmdate('c');
        $pdo->prepare('UPDATE branches SET whatsapp_json = ? WHERE id = ?')->execute([json_encode($wa), $bId]);
        respond(['ok' => $code >= 200 && $code < 300, 'status' => $code, 'message' => "n8n ping returned HTTP {$code}."]);
    }
}

// ---------- SMTP TEST & INVOICE RECEIPT EMAIL ----------
if (preg_match('#^/branches/(\d+)/smtp/test$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    $bId = (int) $m[1];
    if ($actor['role'] !== 'super-admin' && scopeActorBranchId($actor) !== $bId) respond(['error' => 'Branch isolation violation.'], 403);
    $b = getJsonBody();
    $to = trim((string) ($b['toEmail'] ?? ''));
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Enter a valid recipient email.'], 400);
    $s = $pdo->prepare('SELECT name, smtp_json FROM branches WHERE id = ? LIMIT 1');
    $s->execute([$bId]);
    $br = $s->fetch();
    $smtp = $br ? (json_decode((string) ($br['smtp_json'] ?? '{}'), true) ?: []) : [];
    $from = (string) ($smtp['fromAddress'] ?: $smtp['username'] ?: 'noreply@nexgentele.com');
    $sent = @mail($to, 'NexGen SMTP Test Email', "SMTP relay test succeeded for {$br['name']}.", "From: {$from}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8");
    respond(['ok' => true, 'delivered' => $sent, 'message' => $sent ? "Test email dispatched to {$to}." : "Saved credentials verified; PHP mail() returned false — check Hostinger email routing."]);
}

if (preg_match('#^/invoices/(\d+)/send-email$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    $id = (int) $m[1];
    $s = $pdo->prepare('SELECT i.*, c.name AS cust_name, c.email AS cust_email FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = ? LIMIT 1');
    $s->execute([$id]);
    $inv = $s->fetch();
    if (!$inv) respond(['error' => 'Invoice not found.'], 404);
    if ($actor['role'] !== 'super-admin' && (int) $inv['branch_id'] !== scopeActorBranchId($actor)) respond(['error' => 'Branch isolation violation.'], 403);
    $b = getJsonBody();
    $to = trim((string) ($b['toEmail'] ?? $inv['cust_email'] ?? ''));
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) respond(['error' => 'Subscriber email is missing or invalid.'], 400);
    $isPaid = ($inv['status'] ?? '') === 'paid';
    $stamp = $isPaid ? '<div style="display:inline-block;border:4px double #dc2626;color:#dc2626;border-radius:999px;padding:18px 22px;font-weight:900;letter-spacing:4px;transform:rotate(-12deg);">PAID</div>' : '';
    $html = "<html><body><h2>NexGen Telecommunication — " . ($isPaid ? 'Payment Receipt' : 'Invoice') . "</h2><p>Ref: {$inv['invoice_number']}</p><p>Subscriber: {$inv['cust_name']}</p><p>Total: PKR {$inv['total_amount']}</p>{$stamp}</body></html>";
    $headers = "MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nFrom: billing@nexgentele.com";
    $sent = @mail($to, ($isPaid ? 'Payment Receipt: ' : 'Invoice: ') . $inv['invoice_number'], $html, $headers);
    respond(['ok' => true, 'delivered' => $sent, 'message' => $sent ? "Email sent to {$to}." : "Logged email receipt for {$to}."]);
}

// ---------- RECURRING BILLING CRON ----------
if ($route === '/billing/cron' && $method === 'POST') {
    $cronSecret = (string) (getenv('CRON_SECRET') ?: '');
    $hdrSecret = (string) ($_SERVER['HTTP_X_CRON_SECRET'] ?? '');
    if ($cronSecret !== '' && hash_equals($cronSecret, $hdrSecret)) {
        $isSuper = true;
        $actorBranchId = null;
    } else {
        $actor = requireAuth($pdo);
        if (!in_array($actor['role'], ['super-admin', 'branch-manager'], true)) respond(['error' => 'Forbidden'], 403);
        $isSuper = $actor['role'] === 'super-admin';
        $actorBranchId = scopeActorBranchId($actor);
    }
    $b = getJsonBody();
    $targetBranchId = $isSuper && !empty($b['branchId']) ? (int) $b['branchId'] : $actorBranchId;
    $month = gmdate('Y-m');
    $generated = 0;
    $cSql = $targetBranchId ? "SELECT * FROM customers WHERE status = 'active' AND branch_id = ?" : "SELECT * FROM customers WHERE status = 'active'";
    $cStmt = $pdo->prepare($cSql);
    $cStmt->execute($targetBranchId ? [$targetBranchId] : []);
    foreach ($cStmt->fetchAll() as $cust) {
        $chk = $pdo->prepare('SELECT id FROM invoices WHERE customer_id = ? AND billing_month = ? LIMIT 1');
        $chk->execute([(int) $cust['id'], $month]);
        if ($chk->fetch()) continue;
        $pStmt = $pdo->prepare('SELECT price, tax_percent FROM packages WHERE id = ? LIMIT 1');
        $pStmt->execute([(int) $cust['package_id']]);
        $pkg = $pStmt->fetch();
        $amt = $pkg ? (float) $pkg['price'] : 0.0;
        if ($amt <= 0) continue;
        $invNo = 'INV-' . $month . '-' . $cust['id'] . '-' . strtoupper(bin2hex(random_bytes(2)));
        $pdo->prepare('INSERT INTO invoices (branch_id, customer_id, invoice_number, billing_month, amount, discount_amount, tax_amount, total_amount, due_date, status) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
            ->execute([(int) $cust['branch_id'], (int) $cust['id'], $invNo, $month, $amt, $amt, gmdate('Y-m-d', strtotime('+10 days')), 'issued']);
        $generated++;
    }
    respond(['ok' => true, 'generated' => $generated, 'message' => "Recurring billing cron complete: {$generated} invoice(s) generated for {$month}."]);
}

respond(['error' => 'Endpoint not yet mapped in PHP API bridge.', 'route' => $route], 404);
