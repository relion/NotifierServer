const express = require("express");
const { getMissingSmtpEnvVars, sendNotifyEmail } = require("../mail/smtp");
const eventLog = require("../log/eventLog");
const { logError } = require("../log/console");

const router = express.Router();
const NOTIFY_SECRET = process.env.NOTIFY_SECRET;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

router.post("/notify", async (req, res) => {
  const clientIp = eventLog.getClientIp(req);

  try {
    const missingSmtpVars = getMissingSmtpEnvVars();
    if (missingSmtpVars.length > 0) {
      logError("Notify email is not configured", { missing: missingSmtpVars });
      eventLog.logServerEvent(
        "notify_email_not_configured",
        { missing: missingSmtpVars },
        clientIp
      );
      return res.status(500).json({
        ok: false,
        error: "email_not_configured",
      });
    }

    const body = req.body || {};

    if (NOTIFY_SECRET && body.secret !== NOTIFY_SECRET) {
      eventLog.logServerEvent("notify_unauthorized", {}, clientIp);
      return res.status(401).json({
        ok: false,
        error: "unauthorized",
      });
    }

    const to = typeof body.to === "string" ? body.to.trim() : "";
    const cc = typeof body.cc === "string" ? body.cc.trim() : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const url = typeof body.url === "string" ? body.url.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const audience =
      typeof body.audience === "string" ? body.audience.trim() : "";

    if (!isNonEmptyString(to) || !isNonEmptyString(url)) {
      eventLog.logServerEvent("notify_invalid_request", {}, clientIp);
      return res.status(400).json({
        ok: false,
        error: "invalid_request",
        message: "to and url are required non-empty strings.",
      });
    }

    await sendNotifyEmail({ to, cc, title, url, description, audience });

    eventLog.logServerEvent(
      "notify_sent",
      {
        to,
        ...(cc ? { cc } : {}),
        ...(audience ? { audience } : {}),
        ...(title ? { title } : {}),
        url,
      },
      clientIp
    );

    return res.json({ ok: true });
  } catch (error) {
    logError("Failed to send notify email", { error: error.message });
    eventLog.logServerEvent(
      "notify_send_failed",
      { error: error.message },
      clientIp
    );
    return res.status(500).json({
      ok: false,
      error: "send_failed",
    });
  }
});

module.exports = router;