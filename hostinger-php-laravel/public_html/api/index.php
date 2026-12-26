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

function respond(array $data, int $status = 200): never {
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
    setcookie('nexgen_session', $rawToken, [
        'expires' => $expiresAt,
        'path' => '/',
        'secure' => isHttpsRequest(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function clearSessionCookie(): void {
    setcookie('nexgen_session', '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => isHttpsRequest(),
        'httponly' => true,
        'samesite' => 'Lax',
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
    return [
        'id' => (int) $r['id'],
        'name' => $r['name'],
        'code' => $r['code'],
        'prefix' => $r['prefix'],
        'city' => $r['city'],
        'address' => $r['address'],
        'phone' => $r['phone'],
        'email' => $r['email'],
        'smtp' => json_decode((string) ($r['smtp_json'] ?? '{}'), true) ?: ['host' => '', 'port' => 587, 'username' => '', 'encryption' => 'tls', 'fromName' => $r['name'], 'fromAddress' => $r['email'], 'configured' => false],
        'whatsapp' => json_decode((string) ($r['whatsapp_json'] ?? '{}'), true) ?: ['phoneNumberId' => '', 'displayPhone' => $r['phone'], 'wabaId' => '', 'coexistenceEnabled' => false, 'connected' => false],
        'paymentGateway' => json_decode((string) ($r['payment_gateway_json'] ?? '{}'), true) ?: ['jazzcashMerchantId' => '', 'jazzcashEnabled' => false, 'easypaisaStoreId' => '', 'easypaisaEnabled' => false, 'bankName' => '', 'bankAccountTitle' => '', 'bankIban' => '', 'bankApiEnabled' => false],
        'socialLinks' => json_decode((string) ($r['social_links_json'] ?? '{}'), true) ?: new stdClass(),
        'allowedModules' => $mods,
        'servicesSummary' => (string) ($r['services_summary'] ?? ''),
        'invoiceNotes' => (string) ($r['invoice_notes'] ?? ''),
        'bankAccountsText' => (string) ($r['bank_accounts_text'] ?? ''),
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
    $branches = array_map('sanitizePublicBranchPhp', array_map('mapBranch', $pdo->query('SELECT * FROM branches WHERE is_active = 1 ORDER BY id ASC')->fetchAll()));
    $packages = array_map('mapPackage', $pdo->query('SELECT * FROM packages WHERE is_active = 1 ORDER BY category ASC, speed_mbps ASC')->fetchAll());
    $coverage = array_map('mapCoverage', $pdo->query('SELECT * FROM coverage_areas ORDER BY city ASC, area_name ASC')->fetchAll());
    $cmsRow = $pdo->query('SELECT cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
    $siteCms = $cmsRow ? json_decode((string) $cmsRow['cms_json'], true) : null;
    $admin = $pdo->query("SELECT email, password_hash FROM users WHERE role = 'super-admin' ORDER BY id ASC LIMIT 1")->fetch();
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
        $params[] = password_hash($pw, PASSWORD_BCRYPT);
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
    $hash = password_hash($adminPass, PASSWORD_BCRYPT);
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
    $packages = array_map('mapPackage', $pdo->query('SELECT * FROM packages ORDER BY category ASC, speed_mbps ASC')->fetchAll());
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
if ($route === '/cms' && $method === 'PUT') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $body = getJsonBody();
    $cms = $body['siteCms'] ?? $body;
    $version = trim((string) ($cms['meta']['version'] ?? '1.0.0'));
    $note = trim((string) ($body['releaseNote'] ?? 'Updated website content'));
    $json = json_encode($cms, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $pdo->prepare(
        'INSERT INTO site_cms (id, version, cms_json, updated_by) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), cms_json = VALUES(cms_json), updated_by = VALUES(updated_by)'
    )->execute([$version, $json, $actor['name']]);
    $pdo->prepare(
        'INSERT INTO cms_revisions (version, release_note, module_count, author_name, author_role, snapshot_json) VALUES (?, ?, ?, ?, ?, ?)'
    )->execute([$version, $note, count($cms['customModules'] ?? []), $actor['name'], $actor['role'], $json]);
    auditLog($pdo, null, $actor['name'], $actor['role'], 'UPDATE_CMS', 'site_cms', '1', $note);
    respond(['siteCms' => $cms]);
}

if ($route === '/cms/revisions' && $method === 'GET') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $rows = $pdo->query('SELECT id, version, release_note AS releaseNote, module_count AS moduleCount, author_name AS authorName, author_role AS authorRole, created_at AS createdAt FROM cms_revisions ORDER BY id DESC LIMIT 40')->fetchAll();
    respond(['revisions' => $rows]);
}

if (preg_match('#^/cms/revisions/(\d+)/restore$#', $route, $m) && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $stmt = $pdo->prepare('SELECT * FROM cms_revisions WHERE id = ? LIMIT 1');
    $stmt->execute([(int) $m[1]]);
    $rev = $stmt->fetch();
    if (!$rev) respond(['error' => 'Revision not found.'], 404);
    $pdo->prepare('INSERT INTO site_cms (id, version, cms_json, updated_by) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version), cms_json = VALUES(cms_json), updated_by = VALUES(updated_by)')
        ->execute([$rev['version'], $rev['snapshot_json'], $actor['name']]);
    respond(['siteCms' => json_decode((string) $rev['snapshot_json'], true)]);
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
    $hash = password_hash($pass, PASSWORD_BCRYPT);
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
        $fields[] = 'password_hash = ?'; $params[] = password_hash((string) $b['password'], PASSWORD_BCRYPT);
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
    $pdo->prepare('UPDATE users SET password_hash = ?, password_configured = 1 WHERE id = ?')->execute([password_hash($pw, PASSWORD_BCRYPT), $uid]);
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
    $pdo->prepare(
        'INSERT INTO branches (name, code, prefix, city, address, phone, email, smtp_json, whatsapp_json, payment_gateway_json, social_links_json, allowed_modules_json, services_summary, invoice_notes, bank_accounts_text, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    )->execute([$name, $code, $prefix, $city, $address, $phone, $email, $smtp, $wa, $pg, '{}', $mods, $services, $notes, $bankText]);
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
    foreach (['smtp' => 'smtp_json', 'whatsapp' => 'whatsapp_json', 'paymentGateway' => 'payment_gateway_json', 'socialLinks' => 'social_links_json'] as $jsonKey => $col) {
        if (isset($b[$jsonKey]) && is_array($b[$jsonKey])) {
            $incoming = $b[$jsonKey];
            if ($jsonKey === 'whatsapp') {
                unset($incoming['pairingToken'], $incoming['bridgeUrl'], $incoming['bridgeApiKeyPreview'], $incoming['bridgeConfigured']);
            }
            $existing = json_decode((string) ($row[$col] ?? '{}'), true);
            $merged = array_merge(is_array($existing) ? $existing : [], $incoming);
            $fields[] = "`{$col}` = ?";
            $params[] = json_encode($merged);
        }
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
    $hash = password_hash($password, PASSWORD_BCRYPT);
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
    $hash = password_hash($portalPass, PASSWORD_BCRYPT);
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

respond(['error' => 'Endpoint not yet mapped in PHP API bridge.', 'route' => $route], 404);
