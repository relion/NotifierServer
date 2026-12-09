# Notifier

Modern Node.js HTTPS + WebSocket Secure server based on your legacy `app.js` protocol.

## Features

- HTTPS server with Express
- WebSocket Secure (`ws`) attached to the HTTPS server
- Health endpoint: `GET /health` -> `{ ok: true, service: "Notifier" }`
- Email endpoint: `POST /notify` -> emails `title`, `url`, `description` to a fixed address via SMTP (independent of the WebSocket protocol)
- Protocol compatibility with modernized internals (`Map`, `crypto.randomUUID`, native date)
- Safe JSON parsing and non-throwing message handling
- Ping/pong heartbeat and robust socket cleanup

## Install

```bash
npm install
```

## Environment

Create `.env` from `.env.example`:

```env
PORT=5010

# Linux production (Let's Encrypt)
SSL_CERT_PATH=/etc/letsencrypt/live/faithbit.live/fullchain.pem
SSL_KEY_PATH=/etc/letsencrypt/live/faithbit.live/privkey.pem

# Windows dev (same style as old app.js)
# SSL_CERT_PATH=./ssl-pems/cert.pem
# SSL_KEY_PATH=./ssl-pems/privkey.pem
```

Behavior:
- On Windows, if `SSL_CERT_PATH` / `SSL_KEY_PATH` are not set, defaults are `./ssl-pems/cert.pem` and `./ssl-pems/privkey.pem`.
- On Linux, defaults stay on Let's Encrypt paths.

## Email notify endpoint

`POST /notify` accepts a JSON payload and emails it to the address in `to` over SMTP. This is completely separate from the WebSocket tracer/tracee protocol.

Request (full):

```json
{
  "secret": "my-secret",
  "to": "someone@gmail.com",
  "cc": "other@gmail.com",
  "title": "Wikipedia",
  "url": "https://wikipedia.org/...",
  "description": "מאמר מעניין",
  "audience": "אריה"
}
```

Minimal request:

```json
{
  "secret": "my-secret",
  "to": "someone@gmail.com",
  "url": "https://wikipedia.org/..."
}
```

Required fields: `to`, `url`.

Optional fields:
- `cc` — single email address to CC on the message. Omit it or send an empty string to send with no CC.
- `title` — included in the email subject and body when provided.
- `description` — included in the email body when provided.
- `audience` — optional label (e.g. a person’s name). When set, the subject is `Notifier - {audience} - {title}`; otherwise `Notifier - {title}`.

Responses:
- `200 { "ok": true }` on success
- `400` when `to` or `url` is missing/empty
- `401` when `NOTIFY_SECRET` is set and `secret` does not match
- `500` when email is not configured or sending fails

The `secret` field is optional: it is only enforced when `NOTIFY_SECRET` is set in `.env`.

Required env vars: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (see `.env.example`).

### Gmail App Password setup

1. Enable 2-Step Verification on your Google account.
2. Go to [Google App Passwords](https://myaccount.google.com/apppasswords).
3. Create an app password (e.g. name it `Notifier`).
4. Copy the 16-character password (no spaces) into `.env` as `SMTP_PASS`.
5. Set `SMTP_USER` and `SMTP_FROM` to your Gmail address.

Gmail `.env` example:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=you@gmail.com
SMTP_PASS=abcdefghijklmnop
SMTP_FROM=Notifier <you@gmail.com>
```

Use the app password without spaces in `SMTP_PASS`.

Example:

```bash
curl -k -X POST https://faithbit.live:8084/notify \
  -H "Content-Type: application/json" \
  -d '{"secret":"my-secret","to":"someone@gmail.com","url":"https://wikipedia.org"}'
```

## Logging

JSON lines under `logs/` (Jerusalem date in the filename). The directory is gitignored.

| File | Contents |
|------|----------|
| `events-YYYY-MM-DD.log` | Server start, SSL/config errors, `POST /notify` outcomes |
| `ws-YYYY-MM-DD.log` | WebSocket connect/close/messages, login, forwards, protocol errors |

`pm2 logs` stays relatively quiet: startup and errors only. Optional WS lines on stdout:

```env
VERBOSE_WS_CONSOLE=true
```

## Run

Development (watch mode):

```bash
npm run dev
```

Production:

```bash
npm start
```

## VPS deployment

Repository: [github.com/relion/NotifierServer](https://github.com/relion/NotifierServer)

On the server the app already lives at `~/apps/Notifier` (git clone). After you push to GitHub, deploy with:

```bash
cd ~/apps/Notifier
git pull
npm ci
pm2 restart Notifier
pm2 logs Notifier
```

## PM2

```bash
pm2 start src/server.js --name Notifier --time
```

If you need to pass env file manually:

```bash
pm2 start src/server.js --name Notifier --time --update-env
```
