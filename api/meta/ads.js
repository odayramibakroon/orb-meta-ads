const { requireUser } = require("../_lib/firebase-admin");
const ALLOWED = new Set(["today","yesterday","last_7d","last_14d","last_30d","this_month","last_month"]);
const VERSION = process.env.META_API_VERSION || "v26.0";
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).json({error:"Method not allowed"}); }
  try {
    await requireUser(req);
    const token=process.env.META_ACCESS_TOKEN, account=process.env.META_AD_ACCOUNT_ID;
    if(!token||!account) return res.status(503).json({error:"إعدادات Meta غير مكتملة في Vercel."});
    const range=ALLOWED.has(String(req.query.range||"last_7d"))?String(req.query.range||"last_7d"):"last_7d";
    const base="https://graph.facebook.com/"+VERSION+"/";
    async function graph(path,params={}) {
      const u=new URL(base+path);
      Object.entries({...params,access_token:token}).forEach(([k,v])=>u.searchParams.set(k,String(v)));
      const r=await fetch(u); const j=await r.json();
      if(!r.ok||j.error){const e=new Error(j.error?.message||"Meta API error");e.metaCode=j.error?.code;throw e;}
      return j;
    }
    const id=account.startsWith("act_")?account:"act_"+account;
    const result=await graph(id+"/ads",{fields:"id,name,status,effective_status,campaign{id,name},adset{id,name},creative{id,name},insights{spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions,action_values,purchase_roas}",date_preset:range,limit:"100"});
    const ads=(result.data||[]).map(a=>{
      const i=a.insights?.data?.[0]||{};
      const action=(items,type)=>Number((items||[]).find(x=>x.action_type===type)?.value||0);
      return {id:a.id,name:a.name,status:a.status,effectiveStatus:a.effective_status,campaign:a.campaign?.name||"",adset:a.adset?.name||"",spend:i.spend||"0",impressions:i.impressions||"0",reach:i.reach||"0",clicks:i.clicks||"0",ctr:i.ctr||"0",cpc:i.cpc||"0",cpm:i.cpm||"0",frequency:i.frequency||"0",purchases:action(i.actions,"purchase"),leads:action(i.actions,"lead"),linkClicks:action(i.actions,"link_click"),purchaseValue:action(i.action_values,"purchase"),roas:i.purchase_roas?.[0]?.value||"0"};
    });
    return res.status(200).json({range,ads,paging:result.paging||null});
  } catch(e) {
    const c=e.metaCode;
    const message=c===190?"رمز الوصول غير صالح أو منتهي.":c===200||c===10?"التوكن لا يملك ads_read أو لا يملك وصولاً لهذا الحساب.":"تعذر جلب بيانات الإعلانات من Meta.";
    return res.status(e.status||502).json({error:e.status?e.message:message,metaCode:c||null});
  }
};