"use strict";

const eventLog = require("./eventLog");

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

/** Startup and rare server events: console + events log file. */
function logServerInfo(type, message, meta) {
  logInfo(message, meta);
  eventLog.logServerEvent(type, meta ? { message, ...meta } : { message });
}

function logServerError(type, message, meta) {
  logError(message, meta);
  eventLog.logServerEvent(type, meta ? { message, ...meta } : { message });
}

module.exports = {
  logInfo,
  logError,
  logServerInfo,
  logServerError,
};