<?php
/**
 * NexGen ISP Platform — Front Controller for Hostinger Shared Hosting
 * Automatically redirects to /install.php until storage/install.lock is created.
 * Once installed, serves the compiled React SPA (index.html).
 */
declare(strict_types=1);

$lockFile = __DIR__ . '/storage/install.lock';
$htmlFile = __DIR__ . '/index.html';

if (!is_file($lockFile)) {
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('Location: /install.php', true, 302);
    exit;
}

if (!is_file($htmlFile)) {
    http_response_code(500);
    echo 'Frontend bundle index.html is missing. Re-upload the built application files.';
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

$reqPath = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if (preg_match('#^/careers/([a-z0-9-]+)$#i', rtrim($reqPath, '/'), $match)) {
    $html = @file_get_contents($htmlFile);
    if ($html !== false) {
        $slug = strtolower($match[1]);
        $cfgFile = __DIR__ . '/storage/config.php';
        if (is_file($cfgFile)) {
            try {
                $cfg = require $cfgFile;
                if (is_array($cfg) && !empty($cfg['db_host']) && !empty($cfg['db_name'])) {
                    $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $cfg['db_host'], (int) ($cfg['db_port'] ?? 3306), $cfg['db_name']);
                    $pdo = new PDO($dsn, (string) ($cfg['db_user'] ?? ''), (string) ($cfg['db_pass'] ?? ''), [
                        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                        PDO::ATTR_TIMEOUT => 2,
                    ]);
                    $stmt = $pdo->prepare("SELECT title, location, department, employment_type, last_date FROM job_postings WHERE LOWER(slug) = ? AND status = 'published' LIMIT 1");
                    $stmt->execute([$slug]);
                    $job = $stmt->fetch();
                    if ($job) {
                        $esc = static fn(string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
                        $title = $esc((string) $job['title'] . ' — Careers | NexGen Telecommunication');
                        $desc = $esc(sprintf('Hiring %s (%s) in %s. Apply online before %s with your CV.', (string) $job['title'], (string) $job['department'], (string) $job['location'], (string) $job['last_date']));
                        $html = (string) preg_replace('#<title>.*?</title>#is', "<title>{$title}</title>", $html, 1);
                        $html = (string) preg_replace('#<meta\s+name="description"\s+content="[^"]*"\s*/?>#i', '<meta name="description" content="' . $desc . '" />', $html, 1);
                        $html = (string) preg_replace('#<meta\s+property="og:title"\s+content="[^"]*"\s*/?>#i', '<meta property="og:title" content="' . $title . '" />', $html, 1);
                        $html = (string) preg_replace('#<meta\s+property="og:description"\s+content="[^"]*"\s*/?>#i', '<meta property="og:description" content="' . $desc . '" />', $html, 1);
                    }
                }
            } catch (Throwable $e) {
                // Non-fatal: fall through to default SPA HTML
            }
        }
        echo $html;
        exit;
    }
}

readfile($htmlFile);
