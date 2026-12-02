const { requireUser, requireAdmin } = require("../_lib/firebase-admin");
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");
  try {
    const {app,decoded}=await requireUser(req);requireAdmin(decoded);const auth=app.auth();
    if(req.method==="GET"){
      const result=await auth.listUsers(1000);
      return res.status(200).json({users:result.users.map(u=>({uid:u.uid,email:u.email||"",disabled:u.disabled,isAdmin:(u.email||"").toLowerCase()===(process.env.ADMIN_EMAIL||"").toLowerCase()}))});
    }
    if(req.method==="POST"){
      const email=String(req.body?.email||"").trim().toLowerCase(),displayName=String(req.body?.displayName||"").trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:"أدخل بريداً إلكترونياً صحيحاً."});
      if(email===(process.env.ADMIN_EMAIL||"").trim().toLowerCase())return res.status(400).json({error:"هذا البريد هو بريد المدير الأساسي."});
      const user=await auth.createUser({email,displayName:displayName||undefined, emailVerified:false, disabled:false});
      await auth.setCustomUserClaims(user.uid,{approved:true,role:"viewer"});
      const passwordResetLink=await auth.generatePasswordResetLink(email,{url:process.env.APP_URL||"https://orb-meta-ads.vercel.app"});
      return res.status(201).json({uid:user.uid,email:user.email,passwordResetLink});
    }
    if(req.method==="PATCH"){
      const uid=String(req.body?.uid||"");if(!uid||req.body?.disabled!==true)return res.status(400).json({error:"طلب إيقاف المستخدم غير صالح."});
      const target=await auth.getUser(uid);if((target.email||"").toLowerCase()===(process.env.ADMIN_EMAIL||"").toLowerCase())return res.status(400).json({error:"لا يمكن إيقاف المدير الأساسي."});
      await auth.updateUser(uid,{disabled:true});return res.status(200).json({success:true});
    }
    res.setHeader("Allow","GET, POST, PATCH");return res.status(405).json({error:"Method not allowed"});
  } catch(e){return res.status(e.status||400).json({error:e.message||"تعذر تنفيذ العملية."});}
};