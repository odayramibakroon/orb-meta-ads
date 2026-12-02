const { requireUser } = require("./_lib/firebase-admin");
const VERSION=process.env.META_API_VERSION||"v26.0";
const PRESETS=new Set(["today","yesterday","last_7d","last_14d","last_30d","this_month","last_month"]);
module.exports=async(req,res)=>{
 res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"})}
 try{
  await requireUser(req);
  const token=process.env.META_ACCESS_TOKEN,account=process.env.META_AD_ACCOUNT_ID;
  if(!token||!account)return res.status(503).json({error:"إعدادات Meta غير مكتملة في Vercel."});
  const adId=String(req.query.adId||"").trim();
  if(!/^\d{5,30}$/.test(adId))return res.status(400).json({error:"معرّف الإعلان غير صحيح."});
  const preset=PRESETS.has(String(req.query.range||""))?String(req.query.range):"last_7d";
  const accountId=account.startsWith("act_")?account:"act_"+account;
  const verifyUrl=new URL("https://graph.facebook.com/"+VERSION+"/"+adId);
  verifyUrl.searchParams.set("fields","account_id");
  verifyUrl.searchParams.set("access_token",token);
  const verifyResponse=await fetch(verifyUrl),verifyData=await verifyResponse.json();
  if(!verifyResponse.ok||verifyData.error)throw new Error(verifyData.error?.message||"تعذر التحقق من الإعلان.");
  if(verifyData.account_id!==accountId.replace("act_",""))return res.status(403).json({error:"هذا الإعلان لا يتبع الحساب الإعلاني المحدد."});
  const base="https://graph.facebook.com/"+VERSION+"/";
  async function graph(params){
   const url=new URL(base+adId+"/insights");
   for(const [k,v] of Object.entries({...params,access_token:token}))url.searchParams.set(k,v);
   const r=await fetch(url),data=await r.json();
   if(!r.ok||data.error){const e=new Error(data.error?.error_user_msg||data.error?.message||"Meta insights request failed");e.code=data.error?.code;throw e}
   return data.data||[];
  }
  const fields="spend,impressions,reach,clicks,ctr,cpc,cpm,frequency";
  const queries=[
   ["platform",{breakdowns:"publisher_platform"}],
   ["placement",{breakdowns:"publisher_platform,platform_position"}],
   ["region",{breakdowns:"region"}],
   ["ageGender",{breakdowns:"age,gender"}],
   ["device",{breakdowns:"device_platform"}],
   ["impressionDevice",{breakdowns:"publisher_platform,impression_device"}]
  ];
  const results=await Promise.all(queries.map(async ([key,extra])=>{
   try{return [key,await graph({fields,date_preset:preset,...extra,limit:"500"})]}
   catch(e){return [key,{error:e.message,code:e.code||null}]}
  }));
  const breakdowns={};
  for(const [key,rows] of results)breakdowns[key]=Array.isArray(rows)?rows:[];
  const errors=results.filter(([,v])=>!Array.isArray(v)).map(([key,v])=>({breakdown:key,error:v.error,code:v.code}));
  const currency="";
  return res.status(200).json({adId,range:preset,currency,breakdowns,errors});
 }catch(e){
  const code=e.code;
  const msg=code===190?"رمز الوصول غير صالح أو منتهي.":code===200||code===10?"التوكن لا يملك ads_read أو لا يملك صلاحية على هذا الإعلان.":e.message||"تعذر جلب تفاصيل الإعلان.";
  return res.status(502).json({error:msg,metaCode:code||null});
 }
};
