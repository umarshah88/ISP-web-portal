<?php
/**
 * NexGen ISP Platform — Hostinger Shared Hosting PHP 8.1+ + PDO MySQL REST API
 * Upload to public_html/api/index.php alongside config.php (created by install.php).
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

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

function getBearerToken(): string {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/^Bearer\s+(.+)$/i', trim($header), $m)) {
        return trim($m[1]);
    }
    return '';
}

$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$route = preg_replace('#^/api#', '', $requestPath) ?: '/';
$route = '/' . trim($route, '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($route === '/health') {
    respond(['status' => 'ok', 'stack' => 'php-mysql', 'installed' => is_file($lockFile)]);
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

function createSession(PDO $pdo, int $userId, string $portalType, ?int $portalBranchId): string {
    $raw = bin2hex(random_bytes(32));
    $hash = hash('sha256', $raw);
    $expires = gmdate('Y-m-d H:i:s', time() + 86400 * 7);
    $pdo->prepare(
        'INSERT INTO auth_sessions (token_hash, user_id, portal_type, portal_branch_id, expires_at) VALUES (?, ?, ?, ?, ?)'
    )->execute([$hash, $userId, $portalType, $portalBranchId, $expires]);
    return $raw;
}

function requireAuth(PDO $pdo): array {
    $token = getBearerToken();
    if ($token === '') respond(['error' => 'Authentication required.'], 401);
    $hash = hash('sha256', $token);
    $stmt = $pdo->prepare(
        'SELECT s.user_id, s.portal_type, s.portal_branch_id, u.role, u.branch_id, u.customer_id, u.name, u.email
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = 1
         LIMIT 1'
    );
    $stmt->execute([$hash]);
    $user = $stmt->fetch();
    if (!$user) respond(['error' => 'Session expired or invalid.'], 401);
    return $user;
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
        if ($val === '' || ($col === 'cnic' && strlen(preg_replace('/\D/', '', $val)) !== 13)
            || ($col === 'phone' && strlen(preg_replace('/\D/', '', $val)) !== 11)) {
            $missing[] = ['field' => $col, 'label' => $label];
        }
    }
    return $missing;
}

// ---------- PUBLIC SITE DATA ----------
if ($route === '/public/site-data' && $method === 'GET') {
    $branches = $pdo->query('SELECT id, name, code, prefix, city, address, phone, email, latitude, longitude, is_active, social_links_json FROM branches WHERE is_active = 1 ORDER BY id ASC')->fetchAll();
    foreach ($branches as &$b) {
        $b['isActive'] = (bool) $b['is_active'];
        $b['socialLinks'] = json_decode((string) ($b['social_links_json'] ?? '{}'), true) ?: new stdClass();
        unset($b['is_active'], $b['social_links_json']);
    }
    $packages = $pdo->query('SELECT id, branch_id AS branchId, name, speed_mbps AS speedMbps, data_cap_gb AS dataCapGb, price, validity_days AS validityDays, tax_percent AS taxPercent, setup_fee AS setupFee, category, description, features_json, is_active FROM packages WHERE is_active = 1 ORDER BY category ASC, speed_mbps ASC')->fetchAll();
    foreach ($packages as &$p) {
        $p['price'] = (float) $p['price'];
        $p['setupFee'] = (float) $p['setupFee'];
        $p['taxPercent'] = (float) $p['taxPercent'];
        $p['features'] = json_decode((string) ($p['features_json'] ?? '[]'), true) ?: [];
        $p['isActive'] = (bool) $p['is_active'];
        unset($p['features_json'], $p['is_active']);
    }
    $coverage = $pdo->query('SELECT id, branch_id AS branchId, area_name AS areaName, city, status, estimated_completion AS estimatedCompletion, households_covered AS householdsCovered, latitude, longitude FROM coverage_areas ORDER BY city ASC, area_name ASC')->fetchAll();
    $cmsRow = $pdo->query('SELECT cms_json FROM site_cms WHERE id = 1 LIMIT 1')->fetch();
    $siteCms = $cmsRow ? json_decode((string) $cmsRow['cms_json'], true) : null;
    respond([
        'publicBranches' => $branches,
        'packages' => $packages,
        'coverageAreas' => $coverage,
        'siteCms' => $siteCms,
    ]);
}

// ---------- AUTH LOGIN ----------
if ($route === '/auth/login' && $method === 'POST') {
    $body = getJsonBody();
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $password = (string) ($body['password'] ?? '');
    if ($email === '' || $password === '') {
        respond(['error' => 'Email and password are required.'], 400);
    }
    $stmt = $pdo->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $u = $stmt->fetch();
    if (!$u || !$u['is_active'] || !$u['password_hash'] || !password_verify($password, $u['password_hash'])) {
        respond(['error' => 'Invalid email or password.'], 401);
    }
    $portalType = $u['role'] === 'super-admin' ? 'super-admin' : ($u['role'] === 'customer' ? 'customer' : 'branch');
    $token = createSession($pdo, (int) $u['id'], $portalType, $u['branch_id'] ? (int) $u['branch_id'] : null);
    respond([
        'token' => $token,
        'user' => [
            'id' => (int) $u['id'],
            'branchId' => $u['branch_id'] ? (int) $u['branch_id'] : null,
            'customerId' => $u['customer_id'] ? (int) $u['customer_id'] : null,
            'role' => $u['role'],
            'name' => $u['name'],
            'email' => $u['email'],
            'portalType' => $portalType,
        ],
    ]);
}

// ---------- GOOGLE CUSTOMER SIGN-IN (WITH MANDATORY PROFILE GATE) ----------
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
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([$customerId]);
    $cust = $cStmt->fetch() ?: [];
    respond([
        'token' => $token,
        'user' => ['id' => $userId, 'branchId' => $branchId, 'customerId' => $customerId, 'role' => 'customer', 'name' => $displayName, 'email' => $email],
        'missingProfileFields' => missingProfileFields($cust),
    ]);
}

// ---------- CUSTOMER PROFILE UPDATE ----------
if ($route === '/customer/profile' && $method === 'PATCH') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || empty($actor['customer_id'])) {
        respond(['error' => 'Customer session required.'], 403);
    }
    $body = getJsonBody();
    $cnic = preg_replace('/\D/', '', (string) ($body['cnic'] ?? ''));
    $phone = preg_replace('/\D/', '', (string) ($body['phone'] ?? ''));
    $name = trim((string) ($body['name'] ?? ''));
    $fatherName = trim((string) ($body['fatherName'] ?? ''));
    $city = trim((string) ($body['city'] ?? ''));
    $province = trim((string) ($body['province'] ?? ''));
    $postalCode = trim((string) ($body['postalCode'] ?? ''));
    $address = trim((string) ($body['address'] ?? ''));
    if (strlen($name) < 2 || strlen($fatherName) < 2 || strlen($cnic) !== 13 || strlen($phone) !== 11 || $city === '' || $province === '' || strlen($address) < 5) {
        respond(['error' => 'All required fields must be valid (13-digit CNIC, 11-digit mobile, city, province, address).'], 400);
    }
    $pdo->prepare(
        'UPDATE customers SET name = ?, father_name = ?, cnic = ?, phone = ?, city = ?, province = ?, postal_code = ?, address = ?, profile_completed = 1 WHERE id = ?'
    )->execute([$name, $fatherName, $cnic, $phone, $city, $province, $postalCode, $address, (int) $actor['customer_id']]);
    $pdo->prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?')->execute([$name, $phone, (int) $actor['user_id']]);
    respond(['ok' => true, 'profileCompleted' => true]);
}

// ---------- CUSTOMER PORTAL NCR (STRICTLY GATED ON COMPLETE PROFILE) ----------
if ($route === '/customer/connection-request' && $method === 'POST') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'customer' || empty($actor['customer_id'])) {
        respond(['error' => 'Customer session required.'], 403);
    }
    $cStmt = $pdo->prepare('SELECT * FROM customers WHERE id = ? LIMIT 1');
    $cStmt->execute([(int) $actor['customer_id']]);
    $cust = $cStmt->fetch();
    if (!$cust) respond(['error' => 'Customer not found.'], 404);
    $missing = missingProfileFields($cust);
    if (!empty($missing)) {
        respond(['error' => 'Complete your profile before generating a connection request.', 'missingProfileFields' => $missing], 400);
    }
    $body = getJsonBody();
    if (empty($body['termsAgreed'])) {
        respond(['error' => 'Please agree to the Terms & Conditions.'], 400);
    }
    $ref = 'NCR-' . gmdate('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $pkgId = !empty($body['packageId']) ? (int) $body['packageId'] : (int) $cust['package_id'];
    $pkgName = (string) ($pdo->query('SELECT name FROM packages WHERE id = ' . $pkgId)->fetchColumn() ?: 'Standard Plan');
    $pdo->prepare(
        "INSERT INTO ncr_requests (reference_number, branch_id, customer_id, full_name, father_name, cnic, mobile, email, service_type, city, province, postal_code, address, package_id, package_name, payment_method, cnic_front_data_url, cnic_back_data_url, terms_agreed, read_terms, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'new')"
    )->execute([
        $ref, (int) $cust['branch_id'], (int) $cust['id'],
        $cust['name'], $cust['father_name'], $cust['cnic'], $cust['phone'], $cust['email'],
        $body['serviceType'] ?? 'residential', $cust['city'], $cust['province'], $cust['postal_code'] ?? '',
        $cust['address'], $pkgId, $pkgName, $body['paymentMethod'] ?? 'cash',
        $body['cnicFrontDataUrl'] ?? '', $body['cnicBackDataUrl'] ?? '',
    ]);
    respond(['ncrRequest' => ['id' => (int) $pdo->lastInsertId(), 'referenceNumber' => $ref, 'status' => 'new']], 201);
}

// ---------- PUBLIC NCR SUBMISSION ----------
if ($route === '/ncr' && $method === 'POST') {
    $b = getJsonBody();
    $cnic = preg_replace('/\D/', '', (string) ($b['cnic'] ?? ''));
    $mobile = preg_replace('/\D/', '', (string) ($b['mobile'] ?? ''));
    if (strlen((string) ($b['fullName'] ?? '')) < 2 || strlen($cnic) !== 13 || strlen($mobile) !== 11 || empty($b['termsAgreed'])) {
        respond(['error' => 'Valid name, 13-digit CNIC, 11-digit mobile, and Terms agreement are required.'], 400);
    }
    $ref = 'NCR-' . gmdate('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $pdo->prepare(
        "INSERT INTO ncr_requests (reference_number, branch_id, full_name, father_name, cnic, mobile, email, service_type, city, province, postal_code, address, package_id, package_name, payment_method, cnic_front_data_url, cnic_back_data_url, terms_agreed, read_terms, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'new')"
    )->execute([
        $ref,
        !empty($b['branchId']) ? (int) $b['branchId'] : null,
        trim((string) $b['fullName']),
        trim((string) ($b['fatherName'] ?? '')),
        $cnic,
        $mobile,
        trim((string) ($b['email'] ?? '')),
        $b['serviceType'] ?? 'residential',
        trim((string) ($b['city'] ?? '')),
        trim((string) ($b['province'] ?? '')),
        trim((string) ($b['postalCode'] ?? '')),
        trim((string) ($b['address'] ?? '')),
        !empty($b['packageId']) ? (int) $b['packageId'] : null,
        trim((string) ($b['packageName'] ?? 'Standard Plan')),
        $b['paymentMethod'] ?? 'cash',
        (string) ($b['cnicFrontDataUrl'] ?? ''),
        (string) ($b['cnicBackDataUrl'] ?? ''),
    ]);
    respond(['id' => (int) $pdo->lastInsertId(), 'referenceNumber' => $ref, 'status' => 'new'], 201);
}

// ---------- ADMIN CMS SAVE + VERSION REVISIONS ----------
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
    respond(['siteCms' => $cms]);
}

if ($route === '/cms/revisions' && $method === 'GET') {
    $actor = requireAuth($pdo);
    if ($actor['role'] !== 'super-admin') respond(['error' => 'Super Admin access required.'], 403);
    $rows = $pdo->query('SELECT id, version, release_note AS releaseNote, module_count AS moduleCount, author_name AS authorName, author_role AS authorRole, created_at AS createdAt FROM cms_revisions ORDER BY id DESC LIMIT 40')->fetchAll();
    respond(['revisions' => $rows]);
}

respond(['error' => 'Endpoint not found in PHP API bridge.', 'route' => $route], 404);
