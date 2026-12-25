# NexGen ISP Platform — Hostinger Shared Hosting (PHP + MySQL / Laravel)

This folder contains the **real PHP 8.1+ & MySQL** deployment package for **Hostinger Shared Hosting** where Node.js is not available.

> **Why is this separate from AI Studio?**
> AI Studio's live preview server runs Node.js + Express (`server.ts`). Your **React frontend** (`dist/`) is 100% static HTML/CSS/JS and runs directly on Hostinger `public_html/`. The files here replace `server.ts` with PHP + MySQL.

---

## Option A — Direct Upload (No Composer / No SSH Required, Recommended for Shared Hosting)

1. **Build the React frontend** on your computer (once):
   ```bash
   npm install
   npm run build
   ```
   This creates the `dist/` folder.

2. **Create a MySQL Database in Hostinger hPanel**:
   - Open **Databases → MySQL Databases**.
   - Create a database, username, and strong password. Note the Host (`localhost` on Hostinger).

3. **Upload via Hostinger File Manager or FTP into `public_html/`**:
   - Upload everything **inside** `dist/` into `public_html/`.
   - Upload `public_html/.htaccess` into `public_html/.htaccess`.
   - Upload `public_html/ads.txt` into `public_html/ads.txt`.
   - Upload `public_html/install.php` into `public_html/install.php`.
   - Upload `public_html/api/index.php` into `public_html/api/index.php`.
   - Upload `database/schema.sql` into `public_html/database/schema.sql` (or import it via phpMyAdmin).
   - Create an empty writable folder `public_html/storage/` (`chmod 755`).

4. **Run the PHP Install Wizard**:
   - Visit `https://yourdomain.com/install.php` in your browser.
   - Step 1 checks PHP 8.1+, PDO MySQL, cURL, OpenSSL, mbstring, GD, JSON, and folder permissions.
   - Step 2 tests your Hostinger MySQL credentials and imports `schema.sql` (+ optional `seed.sql` exported from your Super Admin **Setup & Diagnostics** tab).
   - Step 3 creates your Central HQ Super Admin email & password (bcrypt hashed via `password_hash`).
   - Step 4 writes `config.php` and locks itself with `storage/install.lock`.
   - **Recommended:** Delete `public_html/install.php` after setup completes.

---

## Option B — Full Laravel 11 / 12 Project

If you prefer maintaining the backend in full **Laravel**:

1. Create a Laravel 11/12 project (`composer create-project laravel/laravel nexgen`).
2. Copy `laravel/database/migrations/2026_01_01_000000_create_nexgen_tables.php` into your Laravel `database/migrations/` folder.
3. Copy `laravel/routes/api.php` into `routes/api.php` and implement the controllers using Eloquent models for the tables created by the migration.
4. Set your Hostinger MySQL credentials in Laravel's `.env` and run `php artisan migrate --force`.
5. Copy the built React `dist/` files into Laravel's `public/` directory, and add a catch-all web route returning `public_path('index.html')`.

---

## Security Checklist
- Always enable **HTTPS (SSL)** in Hostinger hPanel.
- Keep `config.php` and `storage/` blocked via `.htaccess` (already included).
- Never commit MySQL passwords or Firebase keys into public repositories.
- To enable **Google Sign-In** on your custom domain, add your domain under **Firebase Console → Authentication → Settings → Authorized domains** and paste your Firebase Web API key into `config.php` (`firebase_web_api_key`).
