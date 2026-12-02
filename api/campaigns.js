const { requireUser, requireAdmin } = require("./_lib/firebase-admin");
const VERSION = process.env.META_API_VERSION || "v26.0";

function fail(message, status = 400) { const e = new Error(message); e.status = status; throw e; }
function clean(value, max) { return String(value || "").trim().slice(0, max); }
function validUrl(value) {
  try { const u = new URL(value); return u.protocol === "https:" && !!u.hostname; } catch { return false; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const { decoded } = await requireUser(req);
    requireAdmin(decoded);
    const token = process.env.META_ACCESS_TOKEN;
    const accountId = process.env.META_AD_ACCOUNT_ID;
    if (!token || !accountId) fail("إعدادات Meta غير مكتملة في Vercel.", 503);
    const account = accountId.startsWith("act_") ? accountId : "act_" + accountId;
    const base = "https://graph.facebook.com/" + VERSION + "/";
    async function graph(path, values) {
      const body = new URLSearchParams({ ...values, access_token: token });
      const response = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
      const data = await response.json();
      if (!response.ok || data.error) {
        const e = new Error(data.error?.error_user_msg || data.error?.message || "Meta API request failed");
        e.metaCode = data.error?.code; throw e;
      }
      return data;
    }

    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed" }); }
    const input = req.body || {};
    const name = clean(input.name, 100);
    const pageId = clean(input.pageId, 40);
    const website = clean(input.website, 2000);
    const imageUrl = clean(input.imageUrl, 2000);
    const text = clean(input.text, 2000);
    const headline = clean(input.headline, 100);
    const description = clean(input.description, 200);
    const dailyBudget = Number(input.dailyBudget);
    const country = clean(input.country, 2).toUpperCase();
    const ageMin = Number(input.ageMin || 18);
    const ageMax = Number(input.ageMax || 65);
    const cta = ["LEARN_MORE", "SHOP_NOW", "SIGN_UP", "CONTACT_US", "GET_OFFER"].includes(input.cta) ? input.cta : "LEARN_MORE";

    if (!name || !pageId || !website || !imageUrl || !text || !headline) fail("أكمل اسم الحملة والصفحة والرابط والصورة والنص والعنوان.");
    if (!validUrl(website) || !validUrl(imageUrl)) fail("يجب أن يكون رابط الموقع والصورة صالحين ويبدآن بـ HTTPS.");
    if (!/^\\d{5,30}$/.test(pageId)) fail("أدخل رقم Facebook Page ID صحيحاً.");
    if (!Number.isFinite(dailyBudget) || dailyBudget < 50 || dailyBudget > 1000000) fail("الميزانية اليومية يجب أن تكون بين 50 و1,000,000 جنيه مصري.");
    if (!/^[A-Z]{2}$/.test(country)) fail("أدخل رمز الدولة من حرفين مثل EG.");
    if (!Number.isInteger(ageMin) || !Number.isInteger(ageMax) || ageMin < 18 || ageMax > 65 || ageMin > ageMax) fail("تحقق من نطاق العمر (18 إلى 65).");

    const campaign = await graph(account + "/campaigns", {
      name, objective: "OUTCOME_TRAFFIC", status: "PAUSED",
      special_ad_categories: "[]", is_adset_budget_sharing_enabled: "false"
    });
    const adset = await graph(account + "/adsets", {
      name: name + " - Ad Set",
      campaign_id: campaign.id,
      daily_budget: String(Math.round(dailyBudget * 100)),
      billing_event: "IMPRESSIONS",
      optimization_goal: "LINK_CLICKS",
      destination_type: "WEBSITE",
      targeting: JSON.stringify({ geo_locations: { countries: [country] }, age_min: ageMin, age_max: ageMax }),
      status: "PAUSED"
    });
    const creative = await graph(account + "/adcreatives", {
      name: name + " - Creative",
      object_story_spec: JSON.stringify({
        page_id: pageId,
        link_data: {
          link: website, image_url: imageUrl, message: text,
          name: headline, description,
          call_to_action: { type: cta, value: { link: website } }
        }
      })
    });
    const ad = await graph(account + "/ads", {
      name: name + " - Ad",
      adset_id: adset.id,
      creative: JSON.stringify({ creative_id: creative.id }),
      status: "PAUSED"
    });
    return res.status(201).json({
      success: true, status: "PAUSED",
      message: "تم إنشاء الحملة والإعلان بحالة متوقفة. لن يبدأ الإنفاق حتى تفعّلها يدوياً من Meta Ads Manager.",
      ids: { campaign: campaign.id, adset: adset.id, creative: creative.id, ad: ad.id }
    });
  } catch (error) {
    const code = error.metaCode;
    const message = code === 190 ? "رمز الوصول غير صالح أو منتهي." :
      code === 200 || code === 10 ? "التوكن لا يملك ads_management أو لا يملك صلاحية على الحساب أو الصفحة." :
      error.message || "تعذر إنشاء الحملة.";
    return res.status(error.status || 502).json({ error: message, metaCode: code || null });
  }
};