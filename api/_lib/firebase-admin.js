const admin = require("firebase-admin");
function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is missing in Vercel Environment Variables.");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON."); }
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: process.env.FIREBASE_PROJECT_ID || serviceAccount.project_id });
}
async function requireUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) { const e = new Error("يجب تسجيل الدخول أولاً."); e.status = 401; throw e; }
  const app = getAdminApp();
  const decoded = await app.auth().verifyIdToken(header.slice(7));
  const record = await app.auth().getUser(decoded.uid);
  if (record.disabled) { const e = new Error("هذا الحساب موقوف."); e.status = 403; throw e; }
  return { app, decoded, record };
}
function requireAdmin(decoded) {
  const expected = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (!expected) { const e = new Error("لم يتم إعداد ADMIN_EMAIL في Vercel."); e.status = 503; throw e; }
  if (!decoded.email || decoded.email.toLowerCase() !== expected) { const e = new Error("هذه العملية متاحة للمدير فقط."); e.status = 403; throw e; }
}
module.exports = { getAdminApp, requireUser, requireAdmin };