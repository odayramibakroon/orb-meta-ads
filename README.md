# ORB Meta Ads
Private Arabic Meta Ads dashboard on Vercel with Firebase Authentication.

## Security setup (required before opening the dashboard)
1. In Firebase Authentication, create the owner account manually. Public sign-up is not provided.
2. In Firebase Project Settings > Service accounts, generate a private key. Keep it secret.
3. In Vercel Environment Variables (Production), add:
   - `FIREBASE_PROJECT_ID=aipro-6e4a2`
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete service-account JSON as one value. Never commit it.
   - `ADMIN_EMAIL`: the exact email used by the owner account.
   - `APP_URL=https://orb-meta-ads.vercel.app`
   - `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, and optional `META_API_VERSION`.
4. Redeploy. The owner can then sign in and invite additional users from the dashboard. The generated password-reset link must be sent to each invited user privately.
5. In Firebase Authentication > Settings > Authorized domains, ensure `orb-meta-ads.vercel.app` is listed.

## Security model
- No public self-registration.
- API routes verify Firebase ID tokens server-side using Firebase Admin SDK.
- Only `ADMIN_EMAIL` can list, create, or disable users.
- Signed-in, non-disabled users can view Meta Ads data.
- Meta access token and Firebase service-account credentials remain server-side in Vercel environment variables.
- The dashboard is read-only; it does not edit campaigns.

## Meta
The Meta token needs only `ads_read` and access to the configured ad account.
