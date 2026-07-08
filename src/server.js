require("dotenv").config();

const fs = require("fs");
const http = require("http");
const https = require("https");
const express = require("express");
const { randomUUID } = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");
const notifyRouter = require("./routes/notify");

const SERVICE_NAME = "Notifier";
const PORT = Number(process.env.PORT || 5010);
const SSL_CERT_PATH = process.env.SSL_CERT_PATH;
const SSL_KEY_PATH = process.env.SSL_KEY_PATH;

// On Windows (local debug) skip SSL and run plain HTTP so certs are not required.
const IS_WINDOWS_DEBUG = process.platform === "win32";

const HEARTBEAT_INTERVAL_MS = 30000;
const EMPTY_ACTIVITY_TIME = "0001-01-01T00:00:00";

const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(notifyRouter);
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: SERVICE_NAME });
});

function nowIso() {
  return new Date().toISOString();
}

function logInfo(message, payload) {
  if (payload !== undefined) {
    console.log(`[${nowIso()}] ${message}`, payload);
    return;
  }
  console.log(`[${nowIso()}] ${message}`);
}

function logError(message, payload) {
  if (payload !== undefined) {
    console.error(`[${nowIso()}] ${message}`, payload);
    return;
  }
  console.error(`[${nowIso()}] ${message}`);
}

function getRemoteIp(remoteAddress) {
  const match = /\b\d{1,3}(?:\.\d{1,3}){3}\b/.exec(remoteAddress || "");
  return match ? match[0] : "127.0.0.1";
}

function sendJson(ws, payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  ws.send(JSON.stringify(payload));
  return true;
}

function sendError(ws, code, message, details) {
  const payload = { op: "error", code, message };
  if (details !== undefined) {
    payload.details = details;
  }
  sendJson(ws, payload);
}

let server;
if (IS_WINDOWS_DEBUG) {
  logInfo("Windows detected: skipping SSL and starting plain HTTP server (debug).");
  server = http.createServer(app);
} else {
  if (!SSL_CERT_PATH || !SSL_KEY_PATH) {
    logError("Missing SSL env vars. Set SSL_CERT_PATH and SSL_KEY_PATH in .env.");
    process.exit(1);
  }

  let credentials;
  try {
    credentials = {
      key: fs.readFileSync(SSL_KEY_PATH, "utf8"),
      cert: fs.readFileSync(SSL_CERT_PATH, "utf8"),
    };
  } catch (error) {
    logError("Failed to load SSL certificates. Check .env paths.", {
      certPath: SSL_CERT_PATH,
      keyPath: SSL_KEY_PATH,
      error: error.message,
    });
    process.exit(1);
  }

  server = https.createServer(credentials, app);
}

const wss = new WebSocketServer({ server });

const loginByClientId = new Map();
const wsByLogin = new Map();
const tracerByTraceeLogin = new Map();
const lastInfoMessageByTracerLogin = new Map();

function cleanupSocket(ws, closeReason) {
  if (!ws || ws._notifierCleaned) {
    return;
  }
  ws._notifierCleaned = true;

  const login = loginByClientId.get(ws.clientId);
  if (!login) {
    return;
  }

  const tracerLogin = tracerByTraceeLogin.get(login);
  if (tracerLogin) {
    const tracerWs = wsByLogin.get(tracerLogin);
    sendJson(tracerWs, { op: "tracee_disconnected", tracee_login: login });
  }

  if (wsByLogin.get(login) === ws) {
    wsByLogin.delete(login);
  }
  tracerByTraceeLogin.delete(login);
  loginByClientId.delete(ws.clientId);

  logInfo(`WSS connection closed for login "${login}" (${closeReason})`);
}

wss.on("connection", (ws, req) => {
  ws.clientId = randomUUID();
  ws.isAlive = true;

  const appName = req.url || "/";
  const appIp = getRemoteIp(req.socket?.remoteAddress);
  logInfo(`WSS connection from ${appIp} ${appName}`, {
    client_id: ws.clientId,
  });

  sendJson(ws, { op: "ws_connected", client_id: ws.clientId });

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (rawMessage) => {
    let json;
    try {
      json = JSON.parse(rawMessage.toString());
    } catch (error) {
      logError("Invalid JSON message received", { error: error.message });
      sendError(ws, "invalid_json", "Message must be valid JSON.");
      return;
    }

    try {
      switch (json.op) {
        case "client_login_name": {
          const clientLoginName = json.client_login_name;
          const tracerLogin = json.to_whom_to_send;

          if (!clientLoginName || !tracerLogin) {
            sendError(
              ws,
              "bad_request",
              "client_login_name and to_whom_to_send are required."
            );
            return;
          }

          const existingWs = wsByLogin.get(clientLoginName);
          if (existingWs && existingWs !== ws) {
            sendError(ws, "login_in_use", "Login already in use.");
            ws.close(4001, "Login already in use");
            return;
          }

          wsByLogin.set(clientLoginName, ws);
          loginByClientId.set(ws.clientId, clientLoginName);
          tracerByTraceeLogin.set(clientLoginName, tracerLogin);

          logInfo(`client_login_name: ${clientLoginName}`, {
            connection_id: json.connection_id,
            to_whom_to_send: tracerLogin,
          });

          const tracerWs = wsByLogin.get(tracerLogin);
          sendJson(tracerWs, {
            op: "tracee_connected",
            tracee_login: clientLoginName,
          });

          let hasConnectedTracee = false;
          for (const [traceeLogin, traceeTracerLogin] of tracerByTraceeLogin) {
            if (traceeTracerLogin !== clientLoginName) {
              continue;
            }

            const traceeWs = wsByLogin.get(traceeLogin);
            if (!traceeWs) {
              continue;
            }

            hasConnectedTracee = true;
            sendJson(ws, {
              op: "tracee_connected",
              tracee_login: traceeLogin,
            });
          }

          const lastInfoMessage = lastInfoMessageByTracerLogin.get(clientLoginName);
          if (lastInfoMessage) {
            sendJson(ws, {
              ...lastInfoMessage,
              Current_time: nowIso(),
              is_tracee_connected: hasConnectedTracee,
            });
            logInfo(`Sent last_info_message to "${clientLoginName}"`);
          }
          break;
        }

        case "client_info": {
          const traceeLogin = loginByClientId.get(ws.clientId);
          if (!traceeLogin) {
            sendError(ws, "not_logged_in", "Send client_login_name first.");
            return;
          }

          const tracerLogin = tracerByTraceeLogin.get(traceeLogin);
          const tracerWs = wsByLogin.get(tracerLogin);
          const payload = { ...json, Current_time: nowIso() };

          sendJson(tracerWs, payload);
          logInfo(`Forwarded client_info from "${traceeLogin}" to "${tracerLogin}"`);

          if (
            json.Last_keyboard_time !== EMPTY_ACTIVITY_TIME ||
            json.Last_mouse_time !== EMPTY_ACTIVITY_TIME
          ) {
            lastInfoMessageByTracerLogin.set(tracerLogin, json);
          }
          break;
        }

        case "show_custom_popup":
        case "custom_popup_response":
        case "close_custom_popup": {
          const targetLogin = json.to_whom_to_send;
          const targetWs = wsByLogin.get(targetLogin);
          sendJson(targetWs, { ...json, Current_time: nowIso() });
          logInfo(`Forwarded ${json.op} to "${targetLogin}"`);
          break;
        }

        default:
          logError("Unrecognized op received", { op: json.op });
          sendError(ws, "unknown_op", `Unrecognized op: ${json.op}`);
      }
    } catch (error) {
      logError("Message handling failed", {
        op: json?.op,
        error: error.message,
      });
      sendError(ws, "internal_error", "Failed to process message.");
    }
  });

  ws.on("close", (_code, reasonBuffer) => {
    const reason = reasonBuffer?.toString() || "socket closed";
    cleanupSocket(ws, reason);
  });

  ws.on("error", (error) => {
    logError("WebSocket client error", { error: error.message });
    cleanupSocket(ws, "socket error");
  });
});

wss.on("error", (error) => {
  logError("WebSocket server error", { error: error.message });
});

const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      logInfo("Heartbeat timeout; terminating stale socket.", {
        client_id: client.clientId,
      });
      client.terminate();
      continue;
    }
    client.isAlive = false;
    client.ping();
  }
}, HEARTBEAT_INTERVAL_MS);

wss.on("close", () => {
  clearInterval(heartbeat);
});

server.listen(PORT, () => {
  const scheme = IS_WINDOWS_DEBUG ? "HTTP" : "HTTPS";
  logInfo(`${SERVICE_NAME} ${scheme}+WS${IS_WINDOWS_DEBUG ? "" : "S"} server running on port ${PORT}`);
  if (IS_WINDOWS_DEBUG) {
    logInfo("Running in Windows debug mode without SSL.");
  } else {
    logInfo("SSL certificate files loaded", {
      cert: SSL_CERT_PATH,
      key: SSL_KEY_PATH,
    });
  }
});
