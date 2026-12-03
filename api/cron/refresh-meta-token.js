const { getCurrentMetaToken, getMetaTokenRecord, saveMetaTokenRecord } = require("../_lib/firebase-admin");

const DAY = 24 * 60 * 60 * 1000;
const REFRESH_BEFORE_MS = 10 * DAY;

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const expected = process.env.CRON_SECRET || "";
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!expected || supplied !== expected) return res.status(401).json({ error: "Unauthorized" });

  try {
    const appId = process.env.META_APP_ID;
    const appSecret = process.env.META_APP_SECRET;
    const currentToken = await getCurrentMetaToken();
    if (!appId || !appSecret || !currentToken) {
      return res.status(503).json({ error: "Set META_APP_ID, META_APP_SECRET and META_ACCESS_TOKEN in Vercel." });
    }

    const record = await getMetaTokenRecord();
    const now = Date.now();
    if (record?.expiresAtMs && Number(record.expiresAtMs) - now > REFRESH_BEFORE_MS) {
      return res.status(200).json({
        success: true,
        refreshed: false,
        message: "Token is valid; refresh is not due yet.",
        expiresAt: new Date(Number(record.expiresAtMs)).toISOString()
      });
    }

    const version = process.env.META_API_VERSION || "v27.0";
    const url = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
    url.searchParams.set("grant_type", "fb_exchange_token");
    url.searchParams.set("client_id", appId);
    url.searchParams.set("client_secret", appSecret);
    url.searchParams.set("set_token_expires_in_60_days", "true");
    url.searchParams.set("fb_exchange_token", currentToken);

    const response = await fetch(url, { method: "GET", headers: { "Accept": "application/json" } });
    const data = await response.json();
    if (!response.ok || data.error || !data.access_token || !Number.isFinite(Number(data.expires_in))) {
      const safeMessage = data.error?.message || "Meta did not return a refreshed access token.";
      await saveMetaTokenRecord({
        lastRefreshAttemptAtMs: now,
        lastRefreshError: String(safeMessage).slice(0, 300),
        lastRefreshSucceeded: false
      });
      return res.status(502).json({ error: "Meta token refresh failed. The current token was preserved.", metaCode: data.error?.code || null });
    }

    const expiresAtMs = now + Number(data.expires_in) * 1000;
    await saveMetaTokenRecord({
      accessToken: data.access_token,
      expiresAtMs,
      refreshedAtMs: now,
      lastRefreshAttemptAtMs: now,
      lastRefreshSucceeded: true,
      lastRefreshError: null
    });

    return res.status(200).json({
      success: true,
      refreshed: true,
      expiresAt: new Date(expiresAtMs).toISOString()
    });
  } catch (error) {
    return res.status(500).json({ error: "Token refresh job failed. Check server configuration and Firestore access." });
  }
};