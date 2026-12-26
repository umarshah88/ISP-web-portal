# NexGen ISP Platform (`nexgentele.com`) — Hostinger Shared Hosting Complete Package

This ZIP package is ready to extract **directly inside `public_html/`** on Hostinger Shared Hosting (PHP 8.1+ + MySQL / MariaDB). No Node.js, SSH, or Composer required!

---

## Quick 3-Step Launch on `nexgentele.com`

1. **Create a MySQL Database in Hostinger hPanel**:
   - Open **Databases → MySQL Databases**.
   - Create a database name, username, and strong password. Keep Host as `localhost` and Port as `3306`.

2. **Upload & Extract via Hostinger File Manager (or FTP)**:
   - Upload `nexgentele-hostinger-php-mysql-complete.zip` into `public_html/`.
   - Right-click and choose **Extract** directly inside `public_html/` (so `index.php`, `install.php`, `.htaccess`, `api/`, `database/`, `storage/`, and `assets/` sit directly inside `public_html/`).
   - Ensure `public_html/storage/` is writable (`chmod 755`).

3. **Open `https://nexgentele.com` in Your Browser**:
   - `index.php` **automatically redirects straight to `/install.php`** before installation.
   - Step 1 checks PHP 8.1+, PDO MySQL, JSON, mbstring, OpenSSL, cURL, and folder write permissions.
   - Step 2 connects your MySQL database and imports **both** `database/schema.sql` and `database/seed.sql` (branches, packages, coverage areas, and Website CMS) using a quote-aware SQL parser.
   - Step 3 creates your Central HQ Super Admin email and password (bcrypt hashed).
   - Step 4 saves `config.php` and creates `storage/install.lock`.
   - From that point on, `https://nexgentele.com` loads the full website, Customer Portal, and Super Admin Console.
   - **Security:** Delete `public_html/install.php` after setup completes.

---

## What Is Included in This ZIP

| Path | Purpose |
| --- | --- |
| `index.php` | Auto-starts `/install.php` until locked; serves `index.html` after install |
| `.htaccess` | Apache/LiteSpeed rules routing `/api/*` to PHP & SPA routes to `index.php` |
| `install.php` | Self-contained 4-step PHP 8.1+ Setup Wizard |
| `api/index.php` | PDO MySQL REST API matching the React frontend JSON contracts |
| `database/schema.sql` | Complete MySQL 8 / MariaDB relational schema (20 tables) |
| `database/seed.sql` | Non-secret export of your current branches, packages, coverage & CMS |
| `ads.txt` | Google AdSense publisher verification (`pub-4669817102911822`) |
| `index.html`, `assets/`, `brand/` | Complete compiled React SPA & branding assets |
| `laravel/` | Laravel 11/12 Blueprint migration & `routes/api.php` |
| `source/` | Full React / TypeScript / Node source code (excluding `.env`, `data/`, `node_modules/`) |

---

## Optional: Google Sign-In on `nexgentele.com`
1. Add `nexgentele.com` under **Firebase Console → Authentication → Settings → Authorized domains**.
2. Paste your Firebase Web API key during Step 4 of `install.php` (or into `config.php` under `'firebase_web_api_key'`).

## Security Notes
- `config.php`, `storage/`, and `database/` are blocked from public HTTP access via `.htaccess`.
- No passwords, API keys, or session secrets are bundled in `seed.sql` or `source/`.
- Keep HTTPS (Free SSL) enabled in Hostinger hPanel.
