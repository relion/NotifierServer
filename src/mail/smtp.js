const nodemailer = require("nodemailer");

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = process.env.SMTP_SECURE === "true";
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const SMTP_FROM = process.env.SMTP_FROM || "Notifier <no-reply@faithbit.live>";

let transporter;

function getMissingSmtpEnvVars() {
  const missing = [];
  if (!SMTP_HOST) missing.push("SMTP_HOST");
  if (!SMTP_USER) missing.push("SMTP_USER");
  if (!SMTP_PASS) missing.push("SMTP_PASS");
  return missing;
}

function getTransporter() {
  const missing = getMissingSmtpEnvVars();
  if (missing.length > 0) {
    throw new Error(`Missing SMTP env vars: ${missing.join(", ")}`);
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
  }

  return transporter;
}

function buildEmailBody({ title, url, description }) {
  return [
    "New share notification",
    "",
    `Title: ${title}`,
    `URL: ${url}`,
    `Description: ${description}`,
    "",
    `Received at: ${new Date().toISOString()}`,
  ].join("\n");
}

function buildSubject({ audience, title }) {
  const name =
    typeof audience === "string" && audience.trim().length > 0
      ? audience.trim()
      : "";
  if (name) {
    return `Notifier - ${name} - ${title}`;
  }
  return `Notifier - ${title}`;
}

async function sendNotifyEmail({ to, cc, title, url, description, audience }) {
  const mailer = getTransporter();

  const message = {
    from: SMTP_FROM,
    to,
    subject: buildSubject({ audience, title }),
    text: buildEmailBody({ title, url, description }),
  };

  if (typeof cc === "string" && cc.trim().length > 0) {
    message.cc = cc.trim();
  }

  await mailer.sendMail(message);
}

module.exports = {
  getMissingSmtpEnvVars,
  sendNotifyEmail,
};
