# Hostinger PHP Mail Relay (`services/hostinger-mailer`)

Optional standalone PHP 8+ HTTPS relay for sending transactional notifications from `apps/worker` through your Hostinger Premium email account (`smtp.hostinger.com`).

## Setup on Hostinger Premium

1. **Install PHPMailer (recommended):**
   ```bash
   cd services/hostinger-mailer
   composer install --no-dev --optimize-autoloader
   ```
   > If you upload without `vendor/`, `send.php` automatically falls back to its built-in PHP 8+ authenticated SMTP socket client (supporting both port `465` SSL and port `587` STARTTLS).

2. **Configure `.env`:**
   Copy `.env.example` to `.env` inside the same folder as `send.php`:
   ```env
   MAILER_SECRET=your-long-random-secret
   SMTP_HOST=smtp.hostinger.com
   SMTP_PORT=465
   SMTP_USER=noreply@yourdomain.com
   SMTP_PASS=your-hostinger-mailbox-password
   EMAIL_FROM_NAME=Neon Coast Studio
   EMAIL_FROM_ADDRESS=noreply@yourdomain.com
   ```

3. **Protect `.env` on Apache/LiteSpeed (Hostinger):**
   Add a `.htaccess` file in the same directory so `.env` and `composer.json` are never publicly readable:
   ```apache
   <FilesMatch "^\.env|composer\.(json|lock)$">
     Require all denied
   </FilesMatch>
   ```

4. **Upload & Point `apps/worker` to the Relay:**
   Upload `send.php`, `.env`, `.htaccess`, and `vendor/` to e.g. `public_html/mailer/`.
   Then configure `apps/worker`:
   ```env
   EMAIL_TRANSPORT=hostinger_php
   HOSTINGER_MAILER_URL=https://yourdomain.com/mailer/send.php
   HOSTINGER_MAILER_SECRET=your-long-random-secret
   ```

## Request Contract

- **Method:** `POST`
- **Headers:**
  - `Content-Type: application/json`
  - `X-Mailer-Secret: <MAILER_SECRET>` (or `Authorization: Bearer <MAILER_SECRET>`, or `X-Mailer-Signature` HMAC-SHA256 hex of raw JSON body)
- **JSON Body:**
  ```json
  {
    "to": "creator@example.com",
    "subject": "Your Retro Game Clip is Ready!",
    "html": "<p>Your clip is ready.</p>",
    "text": "Your clip is ready."
  }
  ```
- **JSON Response:** `{ "success": true, "transport": "phpmailer" }` or `{ "success": false, "error": "..." }`
