# BSC Textiles HRMS — Production Deployment & Reverse Proxy Guide

This guide details the production deployment, NGINX reverse proxy configuration, SSL setup, and service orchestration for **empidcard.bsctextiles.in**.

---

## 1. System Requirements & Architecture

- **Operating System**: Ubuntu 22.04 LTS / 24.04 LTS or Debian 12
- **Runtime**: Node.js 20.x or 22.x LTS, npm 10+
- **Database**: MySQL 8.0+ or MariaDB 10.11+
- **Reverse Proxy**: NGINX 1.22+
- **Process Manager**: PM2

```
                       ┌────────────────────────────┐
                       │     Public Internet        │
                       └──────────────┬─────────────┘
                                      │ HTTPS (Port 443)
                                      ▼
                       ┌────────────────────────────┐
                       │       NGINX 1.24+          │
                       │  - SSL Termination         │
                       │  - HSTS & Security Headers │
                       │  - Rate Limiting Zones     │
                       │  - SSE / WebSocket Buffer  │
                       └──────────────┬─────────────┘
                                      │ Proxy (127.0.0.1:3000)
                                      ▼
                       ┌────────────────────────────┐
                       │    Next.js Standalone      │
                       │   (PM2 Process Runner)     │
                       └──────────────┬─────────────┘
                                      │ TCP (Port 3306)
                                      ▼
                       ┌────────────────────────────┐
                       │       MySQL 8.0 DB         │
                       └────────────────────────────┘
```

---

## 2. NGINX Reverse Proxy Installation & Setup

1. Copy the provided configuration file into NGINX sites:
   ```bash
   sudo cp deploy/nginx/bsc-hrms.conf /etc/nginx/sites-available/bsc-hrms.conf
   sudo ln -sf /etc/nginx/sites-available/bsc-hrms.conf /etc/nginx/sites-enabled/bsc-hrms.conf
   ```

2. Test NGINX configuration syntax:
   ```bash
   sudo nginx -t
   ```

3. Obtain Let's Encrypt SSL Certificate (if not already provisioned):
   ```bash
   sudo apt update && sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d empidcard.bsctextiles.in -d www.empidcard.bsctextiles.in
   ```

4. Reload NGINX to apply changes:
   ```bash
   sudo systemctl reload nginx
   sudo systemctl enable nginx
   ```

---

## 3. Node.js Application Build & PM2 Deployment

1. Navigate to the project directory:
   ```bash
   cd /var/www/emp_id_card
   ```

2. Pull latest code from GitHub:
   ```bash
   git pull origin main
   ```

3. Install dependencies and build standalone application:
   ```bash
   npm ci
   npm run build
   ```

4. Start or restart with PM2:
   ```bash
   pm2 start .next/standalone/server.js --name bsc-hrms --update-env
   # Or reload zero-downtime:
   pm2 reload bsc-hrms
   pm2 save
   ```

5. Verify running status:
   ```bash
   pm2 status
   pm2 logs bsc-hrms --lines 50
   ```

---

## 4. Environment Variables Checklist (.env)

Ensure the following variables are configured in `.env` inside the project root:

| Variable | Description | Example / Recommendation |
| :--- | :--- | :--- |
| `NODE_ENV` | Production mode | `production` |
| `PORT` | Local internal port | `3000` |
| `DATABASE_URL` | MySQL Connection String | `mysql://user:pass@127.0.0.1:3306/bsc_hrms` |
| `APP_SECRET` | 64-character encryption secret | Generated via `openssl rand -hex 32` |
| `SESSION_IDLE_MINUTES` | Inactivity session timeout | `30` |
| `STORAGE_ROOT` | Secure upload storage folder | `/var/www/emp_id_card/uploads` |
| `MAX_UPLOAD_MB` | Maximum allowed file upload | `25` |
| `APP_URL` | Public HTTPS domain | `https://empidcard.bsctextiles.in` |

---

## 5. Security & Verification Checklist

- [x] **SSL Handshake**: TLS 1.2 and 1.3 enforced, SSL Labs A+ rating target.
- [x] **HTTP to HTTPS**: Permanent 301 redirection active.
- [x] **Rate Limiting**: 20 req/sec on `/api/`, 6 req/min burst 10 on `/api/auth/`.
- [x] **SSE Real-time Events**: `proxy_buffering off` configured on `/api/events`.
- [x] **Internal Port Concealment**: Port 3000 bound to `127.0.0.1` and not exposed to the public internet.
- [x] **Security Headers**: HSTS, CSP, X-Frame-Options, X-Content-Type-Options active on all responses.
