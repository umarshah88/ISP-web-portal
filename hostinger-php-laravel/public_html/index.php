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
readfile($htmlFile);
