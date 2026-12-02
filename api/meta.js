const { requireUser } = require("./_lib/firebase-admin");
const GRAPH_VERSION = process.env.META_API_VERSION || "v26.0";
const ALLOWED_PRESETS = new Set(["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month"]);
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({error:"Method not allowed"}); }
  try {
    await requireUser(req);
    const token = process.env.META_ACCESS_TOKEN, accountId = process.env.META_AD_ACCOUNT_ID;
    if (!token || !accountId) return res.status(503).json({configured:false,error:"إعدادات Meta غير مكتملة في Vercel."});
    const requested = String(req.query.range || "last_7d"), preset = ALLOWED_PRESETS.has(requested) ? requested : "last_7d";
    const base = "https://graph.facebook.com/" + GRAPH_VERSION + "/";
    async function graph(path, params = {}) {
      const url = new URL(base + path);
      for (const [k,v] of Object.entries({...params,access_token:token})) url.searchParams.set(k,v);
      const r = await fetch(url), p = await r.json();
      if (!r.ok || p.error) { const e = new Error(p.error?.message || "Meta API request failed"); e.metaCode = p.error?.code; throw e; }
      return p;
    }
    const id = accountId.startsWith("act_") ? accountId : "act_" + accountId;
    const [account, insights, campaigns, adInsights] = await Promise.all([
      graph(id,{fields:"id,name,account_status,currency,timezone_name"}),
      graph(id+"/insights",{fields:"spend,impressions,reach,clicks,ctr,cpc,cpm,frequency",date_preset:preset}),
      graph(id+"/campaigns",{fields:"id,name,status,effective_status,objective",limit:"100"}),
      graph(id+"/insights",{level:"ad",fields:"ad_id,ad_name,campaign_name,adset_name,spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions,action_values,cost_per_action_type",date_preset:preset,limit:"500"})
    ]);
    const purchaseTypes = ["purchase","omni_purchase","offsite_conversion.fb_pixel_purchase","onsite_conversion.purchase"];
    const ads = (adInsights.data || []).map(row => {
      const purchase = (row.actions || []).find(x => purchaseTypes.includes(x.action_type));
      const value = (row.action_values || []).find(x => purchaseTypes.includes(x.action_type));
      const spend = Number(row.spend || 0), revenue = Number(value?.value || 0);
      return {id:row.ad_id,name:row.ad_name||"إعلان بدون اسم",campaignName:row.campaign_name||"",adsetName:row.adset_name||"",spend:row.spend||"0",impressions:row.impressions||"0",reach:row.reach||"0",clicks:row.clicks||"0",ctr:row.ctr||"0",cpc:row.cpc||"0",purchases:purchase?.value||"0",purchaseValue:value?.value||"0",roas:spend>0&&revenue>0?(revenue/spend).toFixed(2):null};
    });
    return res.status(200).json({configured:true,range:preset,account:{id:account.id,name:account.name,status:account.account_status,currency:account.currency,timezone:account.timezone_name},totals:insights.data?.[0]||{},campaigns:campaigns.data||[],ads});
  } catch(error) {
    if(error.status)return res.status(error.status).json({error:error.message});
    const code=error.metaCode, message=code===190?"رمز الوصول غير صالح أو منتهي.":code===200||code===10?"التوكن لا يملك ads_read أو لا يملك وصولاً للحساب.":"تعذر جلب البيانات من Meta. راجع إعدادات الربط.";
    return res.status(502).json({error:message,metaCode:code||null});
  }
};