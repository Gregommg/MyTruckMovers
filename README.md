# MyTruckMovers

Request a truck, get matched with a nearby driver, track it live, and pay by M-Pesa.

```
trackmovers/
├── server/    Node.js + Express + Socket.IO + PostgreSQL (API, realtime, M-Pesa, email; serves the web app)
├── web/       Web app: home page, customer + driver apps (HTML, external style.css, app.js, icons.js, Leaflet maps)
├── mobile/    Mobile app (React Native / Expo, Android + iOS, icons from @expo/vector-icons)
├── assets/    Source logo/icon artwork (see "Logo and app icon" below)
├── Dockerfile, docker-compose.yml, Procfile   Deployment files (see "Deploying")
```

## 1. Run the server + web app

Requires Node.js 18+ and PostgreSQL 16+.

For a local database, first run `docker compose up -d db` from the project root, or configure `DATABASE_URL` to point at an existing PostgreSQL server.

```bash
cd server
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm start
```

Set `DATABASE_URL` in `server/.env` to your PostgreSQL connection string. The default connection string in `.env.example` matches the local Compose database.

At minimum, set `JWT_SECRET` and `ADMIN_KEY` in `.env` to your own random values. M-Pesa and email are optional — see below — the app runs fine without them (payments and emailed reset codes are simply disabled/logged).

Open http://localhost:4000. Register one **Customer** and one **Driver** (use two browsers or a private window).

Testing tips on a laptop (no GPS):
- Driver: choose *Online – truck is empty*, then press **Set my location on the map** and tap the map.
- Customer: tap the map to pin pickup/destination (or search a place), see the price, send the request.
- Put the driver within 10 km of the pickup to accept directly; put them farther away to test **Apply for job**.

## 2. Run the mobile app

```bash
cd mobile
npm install
# edit src/config.js  -> set SERVER_URL to http://<your-computer-LAN-IP>:4000
npx expo start
```

Scan the QR code with **Expo Go**. Phone and computer must be on the same Wi-Fi.
If Expo Go says the SDK version doesn't match: `npx expo install expo@latest && npx expo install --fix`.

Maps: Expo Go works out of the box. For a standalone Android build, add a Google Maps API key in `app.json`.

Native push notifications require a physical device and an EAS build. In `mobile/`, run `npx eas-cli@latest init` to attach an EAS project (this writes its project ID into the app config), then configure the Android FCM and iOS APNs credentials in EAS before building. Users opt in from the Home screen. `EXPO_ACCESS_TOKEN` on the server is optional and only needed when using Expo's authenticated push API.

## Screens

- **Home page** (before login): what MyTruckMovers is, how it works, Log in / Get started.
- **Home** (after login): greeting, your current request or job with the time remaining, stats, shortcuts, and **Change password**. Drivers set Offline / Empty / Dropping off soon here.
- **Request** (customer) / **Jobs** (driver): the map. Customers pin pickup and destination, see the price and a driving-time preview, then follow the truck and pay. Drivers see open requests and navigate.
- **Trips / History**: past and current requests or jobs, each with its payment status.

## Navigation map

- The route is drawn on the map with the **time remaining**, distance and arrival time, updated live as the truck moves.
- **Driver:** navigates to the pickup first, then to the destination once *Item picked up* is pressed. A banner shows the next turn and its distance, and **Open in Google Maps** hands over to full voice navigation.
- **Customer:** sees the same route from the truck to the pickup point, then to the destination, with the time remaining. Before sending a request, the map shows the trip route and estimated drive time.
- Routes come from `GET /api/route`, which uses OSRM (free, no key). The public demo server is for testing; set `ROUTING_URL` to your own OSRM server or a compatible provider for production. If routing is unreachable the apps fall back to a straight-line estimate (marked "est.").

## Notifications and installing the app

The web app is installable as a PWA. The install prompt appears in supported browsers; on iPhone/iPad, use Safari's **Share → Add to Home Screen**. The browser push permission is requested only after the user selects **Enable notifications** in the customer or driver dashboard.

Web Push requires HTTPS and a VAPID key pair. Generate one with `npx web-push generate-vapid-keys`, then set the same `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in the server's environment. Set `VAPID_SUBJECT` to a contact URI such as `mailto:notifications@your-domain.com`. Do not rotate this pair unless users will re-enable browser notifications.

Resend sends password-reset and trip-status emails by default (`MAIL_PROVIDER=resend`). Verify the sender domain in Resend, then set `RESEND_API_KEY` and `MAIL_FROM` (for example `MyTruckMovers <notifications@your-domain.com>`). SMTP credentials are ignored unless `MAIL_PROVIDER=smtp` is explicitly selected; a missing Resend key does not silently switch to SMTP.

## Paying with M-Pesa (STK Push)

The customer taps **Pay with M-Pesa** on their active request (or a past trip), enters their phone number, and gets an STK push prompt to enter their M-Pesa PIN. Payment status (unpaid / pending / paid / failed) updates live for the customer via Socket.IO, with a manual "check now" fallback in case the callback is delayed.

1. Create an app at [developer.safaricom.co.ke](https://developer.safaricom.co.ke) and note its **Consumer Key** and **Consumer Secret**.
2. For **Lipa na M-Pesa Online (STK Push)** you also need a **Shortcode** and **Passkey** — Safaricom provides sandbox test values in your app's dashboard; for production, apply for a paybill/till and get its passkey from Safaricom.
3. Set in `server/.env` or the Render environment:
   ```
   MPESA_ENV=sandbox              # or production
   MPESA_SHORTCODE_TYPE=paybill   # or till
   MPESA_SHORTCODE=174379
   MPESA_PASSKEY=...
   MPESA_CONSUMER_KEY=...
   MPESA_CONSUMER_SECRET=...
   APP_BASE_URL=https://yourdomain.com
   # Optional: derived from APP_BASE_URL (or Render's external URL) when blank.
   MPESA_CALLBACK_URL=
   MPESA_CALLBACK_SECRET=some-long-random-string
   ```
4. The callback URL **must be a public HTTPS URL** Safaricom's servers can reach — this won't work on `localhost`. For local testing, tunnel it first (e.g. `ngrok http 4000`) and set `MPESA_CALLBACK_URL` to the tunnel URL. On Render, the callback is derived from `RENDER_EXTERNAL_URL` when `APP_BASE_URL` is blank.
5. Restart the server. The Pay button appears automatically once the M-Pesa settings are valid (the apps check `GET /api/config` → `mpesaEnabled`); leave the credentials blank to disable payment. For live payments, set both `MPESA_ENV=production` and `MPESA_STK_PUSH_URL=https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest`.

The server rejects payments for cancelled/expired trips and duplicate pending requests. Successful callbacks must match the stored checkout and merchant request IDs, expected amount, and a non-empty receipt; duplicate callbacks cannot overwrite a final payment status.

Sandbox test phone number: `254708374149` (any PIN is accepted; Safaricom's simulator confirms the payment automatically).

## Forgot / change password

- **Change password** (logged in): Home page → *Change password*. Calls `POST /api/account/change-password` with the current and new password.
- **Forgot password** (logged out): *Forgot password?* on the login screen → enter your email → a 6-digit code is emailed → enter the code and a new password. Codes expire after 15 minutes and can only be used once.
- To explicitly use SMTP instead of Resend, set `MAIL_PROVIDER=smtp` and configure in `server/.env`:
  ```
  SMTP_HOST=smtp.yourprovider.com
  SMTP_PORT=587
  SMTP_USER=...
  SMTP_PASS=...
  MAIL_FROM=MyTruckMovers <no-reply@yourdomain.com>
  ```
  Any standard SMTP provider works (Gmail with an app password, SendGrid, Mailgun, Amazon SES, etc.).
- **Without a mail provider configured in development**, the reset code is printed to the server console so you can copy it into the app manually. In production, delivery failures are logged and the API response remains generic to avoid revealing whether an email is registered.

## Logo and app icon

The supplied truck image in `assets/truck-icon.png` is used for the web and mobile app branding and UI icons. Each UI icon keeps its existing display size; the app, adaptive, favicon, and splash assets keep their platform-specific dimensions. Run `python assets/gen_logo.py` to regenerate the platform-specific image variants from that source (requires Pillow).

User-uploaded truck photos and map imagery are content, not app icons, and are not replaced.

## How it works

| Requirement | Implementation |
|---|---|
| Register/login with phone, email, name, role | `POST /api/register`, `/api/login` (JWT, bcrypt) |
| Change / forgot password | `POST /api/account/change-password`, `/api/auth/forgot-password`, `/api/auth/reset-password` (email, or console-logged in dev) |
| Driver extra info | ID (PDF), passport photo (PDF), truck registration no., front truck photo (image). Stored privately, never served publicly |
| Truck size selection | 4 types in `server/pricing.js` (pickup, small, medium, large). Drivers only see requests for their truck type |
| Price before sending | `POST /api/quote`; the server recomputes it when the request is created (base + per-km, KES) |
| Destination pin | Tap the map (or search a place on web) |
| See trucks around | `GET /api/trucks/nearby`: online trucks that are *empty* or *dropping off soon*, no personal info |
| Nearby drivers notified | Realtime push to drivers within `NEARBY_KM` (default 10 km) |
| Far drivers | See requests on the map and **apply**; no notification; the customer must accept the application and can see the applicant's live location |
| Name + phone hidden until accepted | Server only includes them after acceptance |
| Live tracking | Driver GPS to Socket.IO to the customer map, with route and ETA. Status flow: accepted, picked up, completed |
| 10-minute retry | Server checks every 15 s; after `RETRY_MINUTES` it re-broadcasts with a wider radius, up to `MAX_RETRIES`, then marks the request expired |
| Driver can't cancel | `POST /requests/:id/cancel` returns 403 for drivers; only the customer can cancel |
| Pay by M-Pesa | STK Push via `POST /requests/:id/pay`; Safaricom's webhook lands on `POST /api/payments/callback/:secret`; a fallback `POST /requests/:id/pay/check` actively queries Daraja if the webhook is delayed |

## Configuration (`server/.env`)

Core: `PORT`, `JWT_SECRET`, `ADMIN_KEY`, `APP_BASE_URL`, `NEARBY_KM`, `RETRY_MINUTES`, `MAX_RETRIES`, `REQUIRE_APPROVAL`, `ROUTING_URL`.
Storage: `DATABASE_URL`, `PGSSL`, `UPLOADS_DIR`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
M-Pesa: `MPESA_ENV`, `MPESA_SHORTCODE_TYPE`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_CALLBACK_URL`, `MPESA_CALLBACK_SECRET`.
Email: `RESEND_API_KEY`, `MAIL_FROM`; optional SMTP fallback: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`.
Web Push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Native Expo Push: optional `EXPO_ACCESS_TOKEN`; the EAS project ID is stored in the mobile app configuration.

### Admin dashboard
Open `/admin.html` on the deployed service and sign in with `ADMIN_KEY` from Render's environment settings. The dashboard covers driver review and private documents, accounts, trips and payment status, truck pricing, commission, and automatic driver-payout tracking. Commission and pricing changes apply to new requests only. Customer payments are collected by the configured provider into its merchant account; the server sends the driver share through Daraja B2C after delivery. The admin session expires after eight hours; keep `ADMIN_KEY` private.

### Automatic driver payouts
Driver payouts use Safaricom Daraja B2C. Set `MPESA_B2C_INITIATOR_NAME`, `MPESA_B2C_SECURITY_CREDENTIAL`, `MPESA_B2C_SHORTCODE`, and a random `MPESA_B2C_CALLBACK_SECRET` (at least 32 characters) in Render. The B2C product must be enabled for the Daraja app, and the sender shortcode must be funded and approved for production disbursements. These are private settings; never put the security credential or consumer secret in source control.

After both customer payment is verified (M-Pesa or PesaPal) and the driver marks the trip delivered, the server sends the snapshotted driver share to the driver's registered phone using B2C. The commission remains with the platform's collection merchant account; the B2C shortcode must separately have funds available for the transfer. Callback URLs are generated from `APP_BASE_URL` and `MPESA_B2C_CALLBACK_SECRET`. An ambiguous provider timeout is marked for reconciliation rather than retried automatically, to avoid duplicate transfers. Pre-existing trips are not auto-paid on deployment; review them in the dashboard before manually initiating any payout.

Driver truck photos and ID/passport PDFs are uploaded to Cloudinary as authenticated assets when Cloudinary credentials are configured. PDF download links are issued only through the admin-protected API and expire after one minute. Local development may use `UPLOADS_DIR` when Cloudinary is not configured; production requires Cloudinary so files survive Render redeploys.

### Approving drivers (optional)
Set `REQUIRE_APPROVAL=true`. New drivers can't go online until approved in the admin dashboard. API equivalents:

```bash
curl -H "x-admin-key: YOUR_ADMIN_KEY" http://localhost:4000/api/admin/drivers
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" http://localhost:4000/api/admin/drivers/2/approve
# view a document:
curl -H "x-admin-key: YOUR_ADMIN_KEY" http://localhost:4000/api/admin/files/<filename> -o doc.pdf
```

## Deploying

The Node.js server also serves the web app, so there is no separate frontend build. The included Compose setup runs the app and PostgreSQL as separate services. A `Dockerfile`, `docker-compose.yml`, `.dockerignore` and `Procfile` are included at the project root.

Configure `DATABASE_URL` to use persistent PostgreSQL. Cloudinary stores production driver photos and PDFs; `UPLOADS_DIR` is temporary staging for uploads. Existing SQLite data is not automatically imported.

A health check is available at `GET /api/health` for any platform that wants one.

### Docker (any host, or docker-compose)
```bash
docker compose up --build -d
```
Edit the app `environment:` block in `docker-compose.yml` first (or use `env_file: .env`). Compose starts PostgreSQL and waits for it to become healthy before starting the app. This works identically on a plain VPS with Docker installed.

### Render / Railway / Fly.io
Connect the repository and set the variables from `server/.env.example` in the platform dashboard. The root `render.yaml` lists the Render settings, including Cloudinary, M-Pesa, Resend, SMTP fallback, and push keys; values marked `sync: false` must be entered as secrets/settings in Render. Set `DATABASE_URL` to the Neon connection string and `PGSSL=true`. Render supplies `RENDER_EXTERNAL_URL`, which is used for the M-Pesa callback when `APP_BASE_URL` is blank. Enter Cloudinary credentials to persist private truck photos and driver PDFs, and enter the VAPID pair, Resend API key, and verified `MAIL_FROM` to enable those providers. `UPLOADS_DIR=/tmp/uploads` is only temporary upload staging. Expose port `4000`.

### Heroku (or any buildpack-based platform)
The included `Procfile` (`web: node server/server.js`) is enough — push the repo, set the config vars, and add Node.js as the buildpack. Configure `DATABASE_URL` for managed PostgreSQL and persistent storage for `UPLOADS_DIR`.

### A plain VPS (no Docker)
```bash
cd server && npm ci --omit=dev
# use pm2, systemd, or similar to keep it running:
npx pm2 start server.js --name mytruckmovers
```
Put Nginx or Caddy in front for HTTPS (required for GPS in the browser and for the M-Pesa callback URL).

### Before going live
- Deploy behind **HTTPS** — required for GPS in the browser/app and for the M-Pesa callback URL to be reachable.
- Use long, random `JWT_SECRET`, `ADMIN_KEY` and `MPESA_CALLBACK_SECRET` values — never reuse the placeholders in `.env.example`.
- Switch `MPESA_ENV=production` and use your live shortcode/passkey once you're ready to take real payments.
- Mobile location updates work while the app is open. Background tracking needs `expo-task-manager` and a dev build.
- Web maps use free OpenStreetMap tiles and Nominatim search; for heavy traffic use a paid provider.
# MyTruckMovers


Set-Location 'C:\Users\HP\OneDrive\Desktop\mytruckmovers'
git add <files-to-commit>
git commit -m "Describe your changes"
git push origin main