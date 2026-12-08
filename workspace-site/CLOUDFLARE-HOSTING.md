# Independent Research Desk deployment (free-tier target)

This path preserves the original application and catalog. It uses a separate Worker adapter and requires Cloudflare account authorization. It is not a migration of the already-hosted ChatGPT Site database or private object store.

## Before deploying

- Make a read-only backup of the existing workspace database, uploaded papers, figures, and encryption key, if available through the original host. Do not expose private records or upload credentials to GitHub.
- Use Workers Free and D1 Free. R2 Standard includes free monthly usage but requires a subscription/checkout and may incur charges above limits. **If zero spend cannot be enforced or accepted, do not activate R2 or deploy this configuration.** Review current pricing and account controls: https://developers.cloudflare.com/r2/pricing/ and https://developers.cloudflare.com/workers/platform/pricing/.
- Enable Cloudflare Zero Trust/Access on the free tier. Set a Worker-wide Access policy for production and previews, allowing only intended team members. Do not allow anonymous access to the research corpus. Set an explicit application audience. See https://developers.cloudflare.com/workers/configuration/cloudflare-access/.
- Create a separate D1 database and private R2 bucket with names in the example. Never attach the existing live data until backups and identity migration are reviewed.

## Deploy from this directory with Node 22.13+ and Wrangler

1. Install the pinned browser PDF renderer with `npm install --omit=optional --ignore-scripts`. Authenticate Wrangler using your own Cloudflare account (`npx wrangler login`). Create free-tier resources only after checking billing.
2. Copy `wrangler.toml.example` to `wrangler.toml`, fill in the D1 database ID and private bucket name, and keep the file local. Apply migrations to the **new** database: `npx wrangler d1 migrations apply fedtrace-dx --remote`.
3. Generate a random 32-byte base64 encryption secret locally. Set it with `npx wrangler secret put APP_ENCRYPTION_KEY`; set `ACCESS_AUD` to the exact audience and `WORKSPACE_OWNER_EMAIL` to the intended owner's verified email using the same secret command. If migrating encrypted settings, use the existing encryption key via a secure channel or reconfigure Groq.
4. Deploy using `npx wrangler deploy`. Enable the Worker-wide Access policy before sharing its URL. Without a matching verified Access context the adapter fails closed. The configured owner must be first to initialize the new database; teammates then redeem in-app invite codes.
5. Check the actual HTTPS URL and login, then test reader/editor roles, rejection of forged identity headers, PDF upload and read, manuscript save/reload, figure insertion and export. Verify data persists after a redeploy. The legacy host and the local Docker deployment are unchanged.
6. Use **PDF library → Import paper files** to select authorized extracted PDFs, including the available repository reference copies. The uploader checks the manifest's exact size and SHA-256 and never overwrites an existing object. The remaining original archive copies are not present in GitHub; import them from the owner's archives. Metadata alone is not a full text.
7. Migrating the original live database requires mapping original member IDs to verified Access identities and preserving relationships/version history. Do not simply attach the old database: a new Access identity cannot automatically acquire an existing owner role. Test in a separate copy before switching URLs.

## Tests

`node --test tests/*.test.mjs` exercises PDF checksum matching and the independent Access gate. `npm run build` compiles the existing site. Live access, real PDF rendering, storage limits and full data migration still require testing in the actual account. The Access wrapper deliberately keeps the research workspace authenticated rather than publishing restricted papers to anonymous visitors.

No paid resources are required by this repository configuration itself; the user must independently verify the R2 subscription, quotas, and spend settings before provisioning.

The optional PDF.js reader runs in the browser with same-origin assets. It provides page navigation, selectable page text, zoom and per-device page resume. Some PDFs may need the native reader (for example unusual font or image encodings); use the native reader button inside the workspace. No OCR or full-document search is added by this change.
