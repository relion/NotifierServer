"use strict";

const fs = require("fs");
const path = require("path");

const projectRoot = path.join(__dirname, "..", "..");
const eventLogsDir = path.join(projectRoot, "logs");

const VERBOSE_WS_CONSOLE = process.env.VERBOSE_WS_CONSOLE === "true";

function formatJerusalemTs(date) {
  const formatted = date.toLocaleString("sv-SE", { timeZone: "Asia/Jerusalem" });
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jerusalem",
    timeZoneName: "shortOffset",
  }).formatToParts(date);
  const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+02";
  const match = tzPart.match(/GMT([+-])(\d+)/);
  const offset = match ? match[1] + match[2].padStart(2, "0") : "+02";
  return formatted + offset;
}

function jerusalemDateYmd(date = new Date()) {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
}

function eventLogPathForDate(date = new Date()) {
  return path.join(eventLogsDir, `events-${jerusalemDateYmd(date)}.log`);
}

function wsLogPathForDate(date = new Date()) {
  return path.join(eventLogsDir, `ws-${jerusalemDateYmd(date)}.log`);
}

let eventLogsDirReady = null;
function ensureEventLogsDir() {
  if (!eventLogsDirReady) {
    eventLogsDirReady = fs.promises
      .mkdir(eventLogsDir, { recursive: true })
      .then(() => undefined);
  }
  return eventLogsDirReady;
}

function appendJsonLogLine(logPath, entry) {
  void ensureEventLogsDir()
    .then(() => fs.promises.appendFile(logPath, `${JSON.stringify(entry)}\n`))
    .catch(() => undefined);
}

/** Server lifecycle, /notify, config errors (not WebSocket). */
function appendEventLog(entry) {
  appendJsonLogLine(eventLogPathForDate(), entry);
}

/** WebSocket connect, close, messages, protocol events. */
function appendWsEventLog(entry) {
  appendJsonLogLine(wsLogPathForDate(), entry);
}

function logServerEvent(type, meta, clientIp) {
  const entry = {
    ts: formatJerusalemTs(new Date()),
    ip: clientIp || "server",
    type,
    path: "/",
  };
  if (meta && typeof meta === "object") {
    entry.meta = meta;
  }
  appendEventLog(entry);
}

/**
 * @param {"connect"|"close"|"message"} kind
 */
function logWebSocketEvent(clientIp, kind, pathLabel, meta) {
  const entry = {
    ts: formatJerusalemTs(new Date()),
    ip: clientIp || "unknown",
    type: "ws_" + kind,
    path: pathLabel || "/",
    ...(meta && typeof meta === "object" ? { meta } : {}),
  };
  appendWsEventLog(entry);
}

function logWsDetail(type, meta, clientIp) {
  const entry = {
    ts: formatJerusalemTs(new Date()),
    ip: clientIp || "server",
    type,
    path: "/ws",
  };
  if (meta && typeof meta === "object") {
    entry.meta = meta;
  }
  appendWsEventLog(entry);
}

function getClientIp(req) {
  const forwardedFor = req.headers["x-forwarded-for"];
  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0] ?? "unknown";
  }
  if (typeof forwardedFor === "string") {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }
  return (
    req.socket?.remoteAddress ||
    req.connection?.remoteAddress ||
    req.ip ||
    "unknown"
  );
}

function wsConsoleLog(...args) {
  if (VERBOSE_WS_CONSOLE) {
    console.log(...args);
  }
}

module.exports = {
  logServerEvent,
  logWebSocketEvent,
  logWsDetail,
  getClientIp,
  wsConsoleLog,
};