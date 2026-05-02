# Notifier

Modern Node.js HTTPS + WebSocket Secure server based on your legacy `app.js` protocol.

## Features

- HTTPS server with Express
- WebSocket Secure (`ws`) attached to the HTTPS server
- Health endpoint: `GET /health` -> `{ ok: true, service: "Notifier" }`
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

## Run

Development (watch mode):

```bash
npm run dev
```

Production:

```bash
npm start
```

## PM2

```bash
pm2 start src/server.js --name notifier --time
```

If you need to pass env file manually:

```bash
pm2 start src/server.js --name notifier --time --update-env
```
