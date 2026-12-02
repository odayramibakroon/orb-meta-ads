const { requireUser, requireAdmin } = require("./_lib/firebase-admin");
const VERSION = process.env.META_API_VERSION || "v26.0";
function fail(message,status=400){const e=new Error(message);e.status=status;throw e}
function clean(v,n){return String(v||"").trim().slice(0,n)}
function validHttps(v){try{const u=new URL(v);return u.protocol==="https:"}catch{return false}}
module.exports=async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");
  try{
    const {decoded}=await requireUser(req);requireAdmin(decoded);
    if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"})}
    const token=process.env.META_ACCESS_TOKEN,accountValue=process.env.META_AD_ACCOUNT_ID;
    if(!token||!accountValue)fail("إعدادات Meta غير مكتملة في Vercel.",503);
    const input=req.body||{},name=clean(input.name,100),pageId=clean(input.pageId,40),website=clean(input.website,2000);
    const mediaUrl=clean(input.mediaUrl,4000),mediaType=input.mediaType==="video"?"video":"image";
    const text=clean(input.text,2000),headline=clean(input.headline,100),description=clean(input.description,200);
    const dailyBudget=Number(input.dailyBudget),country=clean(input.country,2).toUpperCase();
    const ageMin=Number(input.ageMin||18),ageMax=Number(input.ageMax||65);
    const cta=["LEARN_MORE","SHOP_NOW","SIGN_UP","CONTACT_US","GET_OFFER"].includes(input.cta)?input.cta:"LEARN_MORE";
    if(!name||!pageId||!website||!mediaUrl||!text||!headline)fail("أكمل بيانات الحملة واختر صورة أو فيديو.");
    if(!validHttps(website)||!validHttps(mediaUrl))fail("روابط الموقع والوسائط يجب أن تكون HTTPS.");
    const media=new URL(mediaUrl);
    if(media.hostname!=="firebasestorage.googleapis.com")fail("ملف الوسائط يجب أن يكون مرفوعاً إلى تخزين Firebase المرتبط بالمشروع.");
    const expectedBucket=process.env.FIREBASE_STORAGE_BUCKET||"aipro-6e4a2.firebasestorage.app";
    if(!media.pathname.includes("/v0/b/"+encodeURIComponent(expectedBucket)+"/"))fail("ملف الوسائط ليس من مساحة التخزين المعتمدة.");
    if(!/^\\d{5,30}$/.test(pageId))fail("أدخل رقم Facebook Page ID صحيحاً.");
    if(!Number.isFinite(dailyBudget)||dailyBudget<50||dailyBudget>1000000)fail("الميزانية اليومية يجب أن تكون بين 50 و1,000,000 جنيه مصري.");
    if(!/^[A-Z]{2}$/.test(country))fail("أدخل رمز دولة من حرفين مثل EG.");
    if(!Number.isInteger(ageMin)||!Number.isInteger(ageMax)||ageMin<18||ageMax>65||ageMin>ageMax)fail("تحقق من نطاق العمر (18 إلى 65).");
    const mediaResponse=await fetch(mediaUrl);
    if(!mediaResponse.ok)fail("تعذر تنزيل ملف الوسائط من Firebase Storage. تحقق من قواعد التخزين.");
    const contentType=mediaResponse.headers.get("content-type")||"";
    const bytes=Buffer.from(await mediaResponse.arrayBuffer());
    if(!bytes.length||bytes.length>100*1024*1024)fail("حجم الملف غير صالح أو أكبر من 100 ميجابايت.");
    const allowed=mediaType==="image"?["image/jpeg","image/png","image/webp"]:["video/mp4","video/quicktime"];
    if(!allowed.includes(contentType.split(";")[0]))fail("امتداد/نوع الملف لا يطابق نوع الوسائط المختار.");
    const account=accountValue.startsWith("act_")?accountValue:"act_"+accountValue;
    const base="https://graph.facebook.com/"+VERSION+"/";
    async function graph(path,values){
      const body=new URLSearchParams({...values,access_token:token});
      const r=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
      const d=await r.json();if(!r.ok||d.error){const e=new Error(d.error?.error_user_msg||d.error?.message||"Meta API error");e.metaCode=d.error?.code;throw e}return d;
    }
    const uploadForm=new FormData();
    uploadForm.append("source",new Blob([bytes],{type:contentType}),mediaType==="image"?"creative-image": "creative-video.mp4");
    const uploadUrl=new URL(base+account+(mediaType==="image"?"/adimages":"/advideos"));
    uploadUrl.searchParams.set("access_token",token);
    const uploadResponse=await fetch(uploadUrl,{method:"POST",body:uploadForm});
    const uploaded=await uploadResponse.json();
    if(!uploadResponse.ok||uploaded.error){const e=new Error(uploaded.error?.message||"Meta media upload failed");e.metaCode=uploaded.error?.code;throw e}
    let mediaId;
    if(mediaType==="image"){
      const images=uploaded.images||{},first=Object.values(images)[0];mediaId=first?.hash;
      if(!mediaId)fail("Meta لم تُرجع معرّف الصورة.");
    }else{
      mediaId=uploaded.id;if(!mediaId)fail("Meta لم تُرجع معرّف الفيديو.");
    }
    const campaign=await graph(account+"/campaigns",{name,objective:"OUTCOME_TRAFFIC",status:"PAUSED",special_ad_categories:"[]",is_adset_budget_sharing_enabled:"false"});
    const adset=await graph(account+"/adsets",{name:name+" - Ad Set",campaign_id:campaign.id,daily_budget:String(Math.round(dailyBudget*100)),billing_event:"IMPRESSIONS",optimization_goal:"LINK_CLICKS",destination_type:"WEBSITE",targeting:JSON.stringify({geo_locations:{countries:[country]},age_min:ageMin,age_max:ageMax}),status:"PAUSED"});
    let story;
    if(mediaType==="image"){
      story={page_id:pageId,link_data:{link:website,image_hash:mediaId,message:text,name:headline,description,call_to_action:{type:cta,value:{link:website}}}};
    }else{
      story={page_id:pageId,video_data:{video_id:mediaId,message:text,title:headline,link_description:description,call_to_action:{type:cta,value:{link:website}}}};
    }
    const creative=await graph(account+"/adcreatives",{name:name+" - Creative",object_story_spec:JSON.stringify(story)});
    const ad=await graph(account+"/ads",{name:name+" - Ad",adset_id:adset.id,creative:JSON.stringify({creative_id:creative.id}),status:"PAUSED"});
    return res.status(201).json({success:true,status:"PAUSED",mediaType,message:"تم إنشاء الحملة والإعلان بحالة متوقفة. لن يبدأ الإنفاق حتى تفعّلها يدوياً.",ids:{campaign:campaign.id,adset:adset.id,creative:creative.id,ad:ad.id}});
  }catch(error){
    const code=error.metaCode;
    const message=code===190?"رمز الوصول غير صالح أو منتهي.":code===200||code===10?"التوكن لا يملك ads_management أو لا يملك صلاحية على الحساب أو الصفحة.":error.message||"تعذر إنشاء الحملة.";
    return res.status(error.status||502).json({error:message,metaCode:code||null});
  }
};
