const { requireUser } = require("./_lib/firebase-admin");
const GRAPH_VERSION = process.env.META_API_VERSION || "v26.0";
const PRESETS = new Set(["today","yesterday","last_7d","last_14d","last_30d","this_month","last_month"]);

function outputText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text.trim();
  const parts = [];
  for (const item of data.output || []) {
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) if (part.type === "output_text" && part.text) parts.push(part.text);
  }
  return parts.join("\n").trim();
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({error:"Method not allowed"}); }

  try {
    await requireUser(req);
    const openaiKey = process.env.OPENAI_API_KEY;
    const metaToken = process.env.META_ACCESS_TOKEN;
    const configuredAccount = process.env.META_AD_ACCOUNT_ID;
    if (!openaiKey) return res.status(503).json({error:"أضف OPENAI_API_KEY إلى Vercel Environment Variables."});
    if (!metaToken || !configuredAccount) return res.status(503).json({error:"إعدادات Meta غير مكتملة في Vercel."});

    const body = req.body || {};
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    if (!rawMessages.length || rawMessages.length > 10) return res.status(400).json({error:"أرسل من 1 إلى 10 رسائل للمحادثة."});
    const messages = [];
    for (const m of rawMessages) {
      if (!m || !["user","assistant"].includes(m.role) || typeof m.content !== "string" || !m.content.trim() || m.content.length > 2000)
        return res.status(400).json({error:"صيغة رسائل المحادثة غير صحيحة."});
      messages.push({role:m.role,content:m.content.trim()});
    }
    if (messages[messages.length - 1].role !== "user") return res.status(400).json({error:"آخر رسالة يجب أن تكون سؤالاً من المستخدم."});

    const preset = PRESETS.has(String(body.range || "")) ? String(body.range) : "last_7d";
    const accountId = configuredAccount.startsWith("act_") ? configuredAccount : "act_" + configuredAccount;
    const graphBase = "https://graph.facebook.com/" + GRAPH_VERSION + "/";
    async function graph(path, params = {}) {
      const url = new URL(graphBase + path);
      for (const [key,value] of Object.entries({...params,access_token:metaToken})) url.searchParams.set(key,String(value));
      const response = await fetch(url);
      const data = await response.json();
      if (!response.ok || data.error) {
        const err = new Error(data.error?.message || "Meta API request failed");
        err.metaCode = data.error?.code;
        throw err;
      }
      return data;
    }

    const [account, totals, campaigns, adInsights] = await Promise.all([
      graph(accountId,{fields:"id,name,account_status,currency,timezone_name"}),
      graph(accountId + "/insights",{fields:"spend,impressions,reach,clicks,ctr,cpc,cpm,frequency",date_preset:preset}),
      graph(accountId + "/campaigns",{fields:"id,name,status,effective_status,objective",limit:"100"}),
      graph(accountId + "/insights",{level:"ad",fields:"ad_id,ad_name,campaign_name,adset_name,spend,impressions,reach,clicks,ctr,cpc,actions,action_values",date_preset:preset,limit:"500"})
    ]);

    const purchaseTypes = ["purchase","omni_purchase","offsite_conversion.fb_pixel_purchase","onsite_conversion.purchase"];
    const ads = (adInsights.data || []).map(row => {
      const purchase = (row.actions || []).find(x => purchaseTypes.includes(x.action_type));
      const value = (row.action_values || []).find(x => purchaseTypes.includes(x.action_type));
      const spend = Number(row.spend || 0), revenue = Number(value?.value || 0);
      return {
        name:row.ad_name || "إعلان بدون اسم",
        campaign:row.campaign_name || "",
        adset:row.adset_name || "",
        spend:Number(row.spend || 0),
        impressions:Number(row.impressions || 0),
        reach:Number(row.reach || 0),
        clicks:Number(row.clicks || 0),
        ctr:Number(row.ctr || 0),
        cpc:Number(row.cpc || 0),
        purchases:Number(purchase?.value || 0),
        purchaseValue:revenue,
        roas:spend > 0 && revenue > 0 ? Number((revenue/spend).toFixed(2)) : null
      };
    }).sort((a,b)=>b.spend-a.spend);

    let selectedAd = null;
    const requestedAdId = typeof body.adId === "string" ? body.adId.trim() : "";
    if (requestedAdId) {
      if (!/^\d{5,30}$/.test(requestedAdId)) return res.status(400).json({error:"معرّف الإعلان غير صحيح."});
      const owned = (adInsights.data || []).find(x => x.ad_id === requestedAdId);
      if (!owned) return res.status(403).json({error:"الإعلان المحدد ليس ضمن نتائج الحساب والفترة الحالية."});
      selectedAd = ads.find(x => x.name === (owned.ad_name || "إعلان بدون اسم") && x.campaign === (owned.campaign_name || "")) || null;
    }

    const context = {
      currency:account.currency,
      account:{name:account.name,status:account.account_status,timezone:account.timezone_name},
      dateRange:preset,
      totals:totals.data?.[0] || {},
      campaigns:(campaigns.data || []).map(c=>({name:c.name,objective:c.objective,status:c.effective_status || c.status})),
      ads:ads.slice(0,100),
      selectedAd
    };

    const instructions = [
      "أنت مساعد أداء إعلاني داخل لوحة ORB Meta Ads. أجب بالعربية الواضحة وبأسلوب عملي.",
      "اعتمد حصراً على بيانات Meta المرفقة. لا تخترع نتائج أو مشتريات أو أسباباً غير مثبتة.",
      "اشرح المقاييس باختصار، وقارن الإنفاق والنتائج وCTR وCPC والمشتريات وقيمة الشراء وROAS عندما تكون متاحة.",
      "إذا كانت بيانات الشراء أو قيمته غير موجودة فقل إنها غير متاحة/غير مسجلة ولا تفترض أنها صفر فعلياً.",
      "ميّز بين الارتباط والسببية. قدم توصيات قابلة للاختبار ولا تعد بنتائج مضمونة.",
      "أنت للقراءة والتحليل فقط: لا تدّع أنك أنشأت أو عدّلت أو أوقفت إعلاناً، ولا تطلب كلمات المرور أو رموز الوصول.",
      "إذا لم تكف البيانات للإجابة، اذكر تحديداً ما البيانات الناقصة."
    ].join("\n");
    const input = [
      {role:"user",content:"بيانات حساب Meta الفعلية (JSON):\n" + JSON.stringify(context)},
      ...messages
    ];
    const model = process.env.OPENAI_MODEL || "gpt-5.5";
    const aiResponse = await fetch("https://api.openai.com/v1/responses",{
      method:"POST",
      headers:{"Authorization":"Bearer "+openaiKey,"Content-Type":"application/json"},
      body:JSON.stringify({model,instructions,input,max_output_tokens:1400,store:false})
    });
    const aiData = await aiResponse.json();
    if (!aiResponse.ok) {
      const err = new Error(aiData.error?.message || "OpenAI API request failed");
      err.openaiStatus = aiResponse.status;
      throw err;
    }
    const answer = outputText(aiData);
    if (!answer) throw new Error("لم يرجع نموذج الذكاء الاصطناعي نصاً. جرّب السؤال مرة أخرى.");
    return res.status(200).json({answer,range:preset,model});
  } catch (error) {
    if (error.status) return res.status(error.status).json({error:error.message});
    if (error.metaCode) {
      const message = error.metaCode === 190 ? "رمز Meta غير صالح أو منتهي." : "تعذر قراءة بيانات Meta. تحقق من صلاحية ads_read.";
      return res.status(502).json({error:message,metaCode:error.metaCode});
    }
    const message = error.openaiStatus ? "تعذر الاتصال بخدمة OpenAI API. تحقق من المفتاح والرصيد وإعدادات المشروع." : (error.message || "حدث خطأ أثناء تحليل البيانات.");
    return res.status(502).json({error:message});
  }
};
