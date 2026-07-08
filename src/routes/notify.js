const express = require("express");
const { getMissingSmtpEnvVars, sendNotifyEmail } = require("../mail/smtp");
const { fetchOgMeta } = require("../meta/og");

const router = express.Router();
const NOTIFY_SECRET = process.env.NOTIFY_SECRET;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

router.post("/notify", async (req, res) => {
  try {
    const missingSmtpVars = getMissingSmtpEnvVars();
    if (missingSmtpVars.length > 0) {
      console.error(
        `[${new Date().toISOString()}] Notify email is not configured`,
        { missing: missingSmtpVars }
      );
      return res.status(500).json({
        ok: false,
        error: "email_not_configured",
      });
    }

    const body = req.body || {};

    if (NOTIFY_SECRET && body.secret !== NOTIFY_SECRET) {
      return res.status(401).json({
        ok: false,
        error: "unauthorized",
      });
    }

    const to = typeof body.to === "string" ? body.to.trim() : "";
    const cc = typeof body.cc === "string" ? body.cc.trim() : "";
    let title = typeof body.title === "string" ? body.title.trim() : "";
    const url = typeof body.url === "string" ? body.url.trim() : "";
    let description =
      typeof body.description === "string" ? body.description.trim() : "";

    if (!isNonEmptyString(to) || !isNonEmptyString(url)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_request",
        message: "to and url are required non-empty strings.",
      });
    }

    const ogFilled = [];
    if (!isNonEmptyString(title) || !isNonEmptyString(description)) {
      const og = await fetchOgMeta(url);
      if (!isNonEmptyString(title) && og.title) {
        title = og.title;
        ogFilled.push("title");
      }
      if (!isNonEmptyString(description) && og.description) {
        description = og.description;
        ogFilled.push("description");
      }
    }

    await sendNotifyEmail({ to, cc, title, url, description });

    console.log(`[${new Date().toISOString()}] Notify email sent`, {
      to,
      ...(cc && { cc }),
      title,
      url,
      ...(ogFilled.length > 0 && { ogFilled }),
    });

    return res.json({ ok: true });
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Failed to send notify email`, {
      error: error.message,
    });
    return res.status(500).json({
      ok: false,
      error: "send_failed",
    });
  }
});

module.exports = router;
