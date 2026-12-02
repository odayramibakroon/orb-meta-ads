const { requireUser, requireAdmin } = require("../_lib/firebase-admin");
const VERSION = process.env.META_API_VERSION || "v26.0";
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
  try {
    const {decoded}=await requireUser(req); requireAdmin(decoded);
    const token=process.env.META_ACCESS_TOKEN, account=process.env.META_AD_ACCOUNT_ID;
    if(!token||!account)return res.status(503).json({error:"إعدادات Meta غير مكتملة في Vercel."});
    const b=req.body||{};
    const name=String(b.name||"").trim(), pageId=String(b.pageId||"").trim(), link=String(b.link||"").trim(), imageUrl=String(b.imageUrl||"").trim(), message=String(b.message||"").trim();
    const country=String(b.country||"EG").trim().toUpperCase();
    const ageMin=Math.max(18,Math.min(65,Number(b.ageMin)||18)), ageMax=Math.max(ageMin,Math.min(65,Number(b.ageMax)||45));
    const budget=Math.round(Number(b.dailyBudget)*100);
    if(name.length<3||name.length>100)return res.status(400).json({error:"اسم الحملة يجب أن يكون بين 3 و100 حرف."});
    if(!/^\d{5,30}$/.test(pageId))return res.status(400).json({error:"أدخل Facebook Page ID صحيحاً."});
    try { const u=new URL(link); if(u.protocol!=="https:")throw new Error(); } catch { return res.status(400).json({error:"رابط الوجهة يجب أن يبدأ بـ https://"}); }
    try { const u=new URL(imageUrl); if(u.protocol!=="https:")throw new Error(); } catch { return res.status(400).json({error:"رابط الصورة يجب أن يكون رابط HTTPS عاماً ومتاحاً لـ Meta."}); }
    if(!message||message.length>5000)return res.status(400).json({error:"أدخل نص الإعلان (حتى 5000 حرف)."});
    if(!Number.isFinite(budget)||budget<500||budget>100000000)return res.status(400).json({error:"الميزانية اليومية يجب أن تكون 5 جنيهات على الأقل."});
    if(!/^[A-Z]{2}$/.test(country))return res.status(400).json({error:"أدخل رمز دولة من حرفين مثل EG."});
    const base="https://graph.facebook.com/"+VERSION+"/", accountId=account.startsWith("act_")?account:"act_"+account;
    async function graph(path,params){
      const u=new URL(base+path),body=new URLSearchParams();
      Object.entries({...params,access_token:token}).forEach(([k,v])=>body.set(k,typeof v==="string"?v:JSON.stringify(v)));
      const r=await fetch(u,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
      const j=await r.json();
      if(!r.ok||j.error){const e=new Error(j.error?.message||"Meta API error");e.metaCode=j.error?.code;throw e;}
      return j;
    }
    // Create every object paused. Nothing starts spending until the owner reviews and activates it in Ads Manager.
    const campaign=await graph(accountId+"/campaigns",{name,objective:"OUTCOME_TRAFFIC",status:"PAUSED",special_ad_categories:"[]"});
    const adset=await graph(accountId+"/adsets",{name:name+" - Ad Set",campaign_id:campaign.id,daily_budget:String(budget),billing_event:"IMPRESSIONS",optimization_goal:"LINK_CLICKS",bid_strategy:"LOWEST_COST_WITHOUT_CAP",targeting:{geo_locations:{countries:[country]},age_min:ageMin,age_max:ageMax,publisher_platforms:["facebook","instagram"],facebook_positions:["feed"],instagram_positions:["stream"]},status:"PAUSED"});
    const creative=await graph(accountId+"/adcreatives",{name:name+" - Creative",object_story_spec:{page_id:pageId,link_data:{link,message,name, image_url:imageUrl,call_to_action:{type:"LEARN_MORE",value:{link}}}});
    const ad=await graph(accountId+"/ads",{name:name+" - Ad",adset_id:adset.id,creative:{creative_id:creative.id},status:"PAUSED"});
    return res.status(201).json({success:true,status:"PAUSED",message:"تم إنشاء الحملة والإعلان بحالة متوقفة للمراجعة. لم يبدأ الإنفاق.",campaignId:campaign.id,adsetId:adset.id,creativeId:creative.id,adId:ad.id});
  } catch(e) {
    const c=e.metaCode;
    const message=c===190?"رمز الوصول غير صالح أو منتهي.":c===200||c===10?"التوكن لا يملك ads_management أو لا يملك صلاحية إدارة هذا الحساب.":c===100?"رفضت Meta أحد إعدادات الحملة أو الإعلان. راجع Page ID وبيانات الاستهداف والميزانية.":"تعذر إنشاء الإعلان. لم نتمكن من تأكيد اكتمال العملية؛ افحص Ads Manager قبل إعادة المحاولة.";
    return res.status(e.status||502).json({error:e.status?e.message:message,metaCode:c||null});
  }
};