const FETCH_TIMEOUT_MS = 5000;
const MAX_HTML_BYTES = 256 * 1024;
const USER_AGENT =
  "Mozilla/5.0 (compatible; NotifierBot/1.0; +https://faithbit.live)";

const HTML_ENTITY_MAP = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeHtmlEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (entity.startsWith("#")) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return HTML_ENTITY_MAP[entity.toLowerCase()] ?? match;
  });
}

function isPrivateOrReservedIpv4(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) {
    return false;
  }

  const octets = match.slice(1).map((part) => Number(part));
  if (octets.some((part) => part > 255)) {
    return true;
  }

  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");
  if (!normalized) return true;
  if (normalized === "localhost") return true;
  if (normalized.endsWith(".local")) return true;
  if (normalized.endsWith(".localhost")) return true;
  if (normalized.endsWith(".internal")) return true;
  return isPrivateOrReservedIpv4(normalized);
}

function assertSafeFetchUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("invalid_url");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("unsupported_protocol");
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new Error("blocked_host");
  }

  return parsed.toString();
}

function extractMetaContent(html, key, attribute) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `<meta[^>]+${attribute}\\s*=\\s*(["'])${escapedKey}\\1[^>]*content\\s*=\\s*(["'])([\\s\\S]*?)\\2|` +
      `<meta[^>]+content\\s*=\\s*(["'])([\\s\\S]*?)\\4[^>]*${attribute}\\s*=\\s*(["'])${escapedKey}\\5`,
    "i"
  );
  const match = pattern.exec(html);
  if (!match) {
    return "";
  }

  const rawValue = match[3] ?? match[6] ?? "";
  return decodeHtmlEntities(rawValue.trim());
}

function parseOgMeta(html) {
  const titleFromProperty = extractMetaContent(html, "og:title", "property");
  const titleFromName = extractMetaContent(html, "og:title", "name");
  const descriptionFromProperty = extractMetaContent(
    html,
    "og:description",
    "property"
  );
  const descriptionFromName = extractMetaContent(
    html,
    "og:description",
    "name"
  );

  return {
    title: titleFromProperty || titleFromName,
    description: descriptionFromProperty || descriptionFromName,
  };
}

async function readLimitedText(response, maxBytes) {
  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  while (totalBytes < maxBytes) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    const chunk = value.slice(0, maxBytes - totalBytes);
    chunks.push(chunk);
    totalBytes += chunk.length;
  }

  await reader.cancel();
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchOgMeta(rawUrl) {
  try {
    const safeUrl = assertSafeFetchUrl(rawUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(safeUrl, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": USER_AGENT,
        },
      });

      if (!response.ok) {
        console.warn(`[${new Date().toISOString()}] OG fetch failed`, {
          url: safeUrl,
          status: response.status,
        });
        return { title: "", description: "" };
      }

      const html = await readLimitedText(response, MAX_HTML_BYTES);
      return parseOgMeta(html);
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.warn(`[${new Date().toISOString()}] OG fetch failed`, {
      url: rawUrl,
      error: error.message,
    });
    return { title: "", description: "" };
  }
}

module.exports = {
  fetchOgMeta,
};
