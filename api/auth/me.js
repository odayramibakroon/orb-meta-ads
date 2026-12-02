const { requireUser, requireAdmin } = require("../_lib/firebase-admin");
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET")return res.status(405).json({error:"Method not allowed"});
  try { const {decoded}=await requireUser(req); let isAdmin=false; try{requireAdmin(decoded);isAdmin=true}catch(e){if(e.status!==403)throw e}
    return res.status(200).json({uid:decoded.uid,email:decoded.email||null,isAdmin});
  } catch(e){return res.status(e.status||401).json({error:e.message||"Unauthorized"});}
};