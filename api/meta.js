const { requireUser } = require("./_lib/firebase-admin");
const GRAPH_VERSION = process.env.META_API_VERSION || "v27.0";
const ALLOWED_PRESETS = new Set(["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month"]);
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({error:"Method not allowed"}); }
  try {
    await requireUser(req);
    const token=process.env.META_ACCESS_TOKEN, accountId=process.env.META_AD_ACCOUNT_ID;
    if(!token||!accountId)return res.status(503).json({configured:false,error:"إعدادات Meta غير مكتملة في Vercel."});
    const requested=String(req.query.range||"last_7d"),preset=ALLOWED_PRESETS.has(requested)?requested:"last_7d";
    const base=`https://graph.facebook.com/${GRAPH_VERSION}/`;
    async function graph(path,params={}){const url=new URL(base+path);for(const [k,v] of Object.entries({...params,access_token:token}))url.searchParams.set(k,v);const r=await fetch(url);const p=await r.json();if(!r.ok||p.error){const e=new Error(p.error?.message||"Meta API request failed");e.metaCode=p.error?.code;throw e}return p}
    const id=accountId.startsWith("act_")?accountId:"act_"+accountId;
    const [account,insights,campaigns]=await Promise.all([graph(id,{fields:"id,name,account_status,currency,timezone_name"}),graph(id+"/insights",{fields:"spend,impressions,reach,clicks,ctr,cpc,cpm,frequency",date_preset:preset}),graph(id+"/campaigns",{fields:"id,name,status,effective_status,objective",limit:"100"})]);
    return res.status(200).json({configured:true,range:preset,account:{id:account.id,name:account.name,status:account.account_status,currency:account.currency,timezone:account.timezone_name},totals:insights.data?.[0]||{},campaigns:campaigns.data||[]});
  } catch(error) {
    if(error.status)return res.status(error.status).json({error:error.message});
    const code=error.metaCode,message=code===190?"رمز الوصول غير صالح أو منتهي.":code===200||code===10?"التوكن لا يملك ads_read أو لا يملك وصولاً للحساب.":"تعذر جلب البيانات من Meta. راجع إعدادات الربط.";
    return res.status(502).json({error:message,metaCode:code||null});
  }
};