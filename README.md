# ORB Meta Ads

Arabic, read-only Meta Ads dashboard deployed on Vercel.

## Features
- Server-side Meta Marketing API requests.
- Access token is never sent to the browser.
- Read-only account summary and campaign list.
- Date presets: today, yesterday, last 7/14/30 days, this month, last month.

## Deploy on Vercel
Import this repository as a Vercel project. No build command is required; the root `index.html` is served as a static page and `api/meta.js` runs as a serverless function.

Add these Environment Variables in Vercel (Production, and Preview if needed):
- `META_ACCESS_TOKEN`: your Meta access token. Never commit it to GitHub or paste it into the browser.
- `META_AD_ACCOUNT_ID`: your ad account ID, e.g. `act_123456789`.
- `META_API_VERSION`: optional Graph API version; default is `v27.0`.

Redeploy after adding or changing environment variables.

## Meta permissions
Use the minimum required permission: `ads_read`. The token's user or system user must also have access to the selected ad account. This project does not request campaign editing permissions and does not implement write operations.

## Security
- Keep the repository private where possible.
- Never add real tokens to Git, client-side JavaScript, screenshots, or logs.
- Rotate the token immediately if it is accidentally exposed.
