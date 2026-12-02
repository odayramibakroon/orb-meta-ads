const GRAPH_VERSION = process.env.META_API_VERSION || "v27.0";
const ALLOWED_PRESETS = new Set(["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month"]);

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = process.env.META_ACCESS_TOKEN;
  const accountId = process.env.META_AD_ACCOUNT_ID;
  if (!token || !accountId) {
    return res.status(503).json({
      configured: false,
      error: "أضف META_ACCESS_TOKEN و META_AD_ACCOUNT_ID في Environment Variables على Vercel."
    });
  }

  const requestedPreset = String(req.query.range || "last_7d");
  const datePreset = ALLOWED_PRESETS.has(requestedPreset) ? requestedPreset : "last_7d";
  const base = `https://graph.facebook.com/${GRAPH_VERSION}/`;

  async function graph(path, params = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries({ ...params, access_token: token })) {
      url.searchParams.set(key, value);
    }
    const response = await fetch(url);
    const payload = await response.json();
    if (!response.ok || payload.error) {
      const error = new Error(payload.error?.message || "Meta API request failed");
      error.metaCode = payload.error?.code;
      throw error;
    }
    return payload;
  }

  try {
    const cleanId = accountId.startsWith("act_") ? accountId : `act_${accountId}`;
    const [account, insights, campaigns] = await Promise.all([
      graph(cleanId, { fields: "id,name,account_status,currency,timezone_name" }),
      graph(`${cleanId}/insights`, {
        fields: "spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions,action_values",
        date_preset: datePreset
      }),
      graph(`${cleanId}/campaigns`, {
        fields: "id,name,status,effective_status,objective,daily_budget,lifetime_budget",
        limit: "100"
      })
    ]);

    return res.status(200).json({
      configured: true,
      range: datePreset,
      account: {
        id: account.id,
        name: account.name,
        status: account.account_status,
        currency: account.currency,
        timezone: account.timezone_name
      },
      totals: insights.data?.[0] || {},
      campaigns: campaigns.data || []
    });
  } catch (error) {
    const code = error.metaCode;
    const message = code === 190
      ? "رمز الوصول غير صالح أو منتهي. أنشئ Access Token جديدًا."
      : code === 200 || code === 10
        ? "التوكن لا يملك صلاحية ads_read أو لا يملك وصولًا إلى هذا الحساب الإعلاني."
        : "تعذر جلب البيانات من Meta. راجع إعدادات التوكن ورقم الحساب وإصدار API.";
    return res.status(502).json({ configured: true, error: message, metaCode: code || null });
  }
};
