# Independent FedTRACE-Dx deployment

The Research Desk uses Cloudflare Workers Free for HTTPS and the application, D1 for workspace records, and private SQLite-backed Durable Objects for PDFs and images. Cloudflare Access verifies identity before the Worker returns research material. The Node and ChatGPT Sites adapters keep their existing storage configuration.

## Account and cost

Verify that the intended Cloudflare account is on **Workers Free** and use the **Zero Trust Free** plan for the approved team. The example deploys no R2 bucket. Cloudflare's free Durable Object and D1 quotas reject excess usage. Before provisioning, review existing account-wide usage and seat availability.

- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)

The media adapter caps each paper shard's raw file total at 448 MiB, with eight paper shards including reference material. Figure uploads have a separate 128 MiB budget. SQLite metadata and page overhead count toward provider limits. Objects are created transactionally and existing paper keys are immutable. A new upload is refused if the shard lacks capacity. Raising app limits requires reviewing the free-plan limits, physical storage consumption and expected SQLite overhead.

## First deployment

1. Export and verify the existing production database, figures and papers if the original host allows it. Store the export and encryption key separately with owner-only access. Preserve original object names, manuscript versions and the mapping from current member IDs to verified email identities. Keep the original host in service while migration is tested.
2. In the approved account, enable Access for the specific Worker using a production policy scoped to the intended team. Use a separate test deployment and D1 database for synthetic data. Keep preview endpoints disabled.
3. Install project dependencies with `npm install --include=optional --ignore-scripts`. Copy `wrangler.toml.example` to `wrangler.toml`, set the intended Worker name and D1 ID, and apply migrations with `npx wrangler d1 migrations apply fedtrace-dx --remote`. Review the target account and bindings before running deployment.
4. Set the Worker secrets `ACCESS_AUD`, `WORKSPACE_OWNER_EMAIL` and `APP_ENCRYPTION_KEY` through the account's secure interface. Use the exact Access application audience and the owner's verified email. The encryption key is 32 random bytes encoded as Base64. Keep the original key with any backup that includes encrypted Groq settings, or configure Groq separately on the new deployment. Never commit secrets.
5. Deploy with `npx wrangler deploy`. Enable the approved production Access policy before distributing the URL. The adapter requires a matching, platform-verified Access identity. The configured owner opens the site first. Editors and readers must pass Access and redeem the appropriate owner-issued invitation. Test a fresh anonymous session and an authorized reader before importing private papers.
6. Run the checksum preflight below and upload approved copies through **PDF library → Import paper files** as the owner. Repeatable imports leave stored PDFs intact. Compare the resulting storage inventory to the verified list and confirm checksums by downloading the stored files privately. Test large records, nonzero byte ranges, manuscript persistence, and figures on actual HTTPS before switching the team link.

## Corpus preflight

```sh
python3 verify-corpus.py \
  --plan /private/fedtrace/FedTRACE-private-import-plan.jsonl \
  --previous-hashes /private/fedtrace/FedTRACE-recovered-PDF-hashes.jsonl \
  --inputs /private/fedtrace/archives /private/fedtrace/samples \
  --verified /private/fedtrace/verified-papers \
  --report /private/fedtrace/import-report.json
```

The script checks every source against both current repository metadata and the private plan. Its output files carry the original IDs. Give the importer these files, and keep the report and extracted corpus outside the source checkout. Zero production uploads in the preflight report means the upload phase has yet to run.

## Backup and restore

- Export D1 to a private directory with `npx wrangler d1 export fedtrace-dx --remote --output /private/fedtrace/fedtrace.sql`. Record the database ID, app version, date and SHA-256. Store secrets separately.
- Keep the original verified PDFs as an independent backup with their JSONL manifest. Preserve images under their original `figures/<uuid>` keys to keep manuscript links valid. A D1 export does not include Durable Object media. Preserve media data separately and use provider recovery for exceptional incidents. Live media export and cross-deployment media restoration require additional tooling.
- Restore a D1 SQL export to a new empty database with `npx wrangler d1 execute <restore-db> --remote --file /private/fedtrace/fedtrace.sql`. Check table counts, versions and the original role assignments before connecting it to a Worker. Keep the free test environment separate. If restoring from another host, map existing IDs to verified Access identities before sign-in. Reimport the verified paper collection and check private reads.
- For local Wrangler simulation, stop the Worker before copying the entire persistence directory. Point a new run at the copy and confirm data and permissions. The smoke test does this with synthetic data.

## Testing

`npm test` exercises import matching, the independent Access gate and figure history. `npm run build` compiles the original site and bundles PDF.js. `npm run test:browser` checks browser workflows against local storage. `npm run test:cloudflare` performs a Worker-size check and uses local Access, D1 and Durable Objects with synthetic data. Live account and HTTPS checks remain separate.

## GitHub sign-in without Zero Trust checkout

For Workers Free accounts whose Zero Trust enrollment requires a payment card or an overage agreement, deploy with `WORKSPACE_AUTH_MODE=github`. Register a dedicated GitHub OAuth app with the production Worker URL as its homepage and `/auth/github/callback` on that exact HTTPS origin as its callback. The app uses only the public GitHub identity and does not request repository permissions. Use a separate OAuth app for any other environment.

Set the following Worker variables or secrets. Mark the client secret, session key, and encryption key as secrets and exclude them from the repository.

| Name | Value |
|---|---|
| `WORKSPACE_AUTH_MODE` | `github` |
| `WORKSPACE_ORIGIN` | Exact Worker HTTPS origin, without a trailing slash |
| `WORKSPACE_OWNER_GITHUB_ID` | Verified numeric GitHub user ID of the workspace owner |
| `GITHUB_CLIENT_ID` | Client ID of the dedicated OAuth app |
| `GITHUB_CLIENT_SECRET` | Client secret of the dedicated OAuth app |
| `WORKSPACE_SESSION_KEY` | 32 random bytes encoded as unpadded Base64URL, such as `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` |
| `APP_ENCRYPTION_KEY` | The application encryption key described above |

GitHub authenticates the user and the Worker issues an eight-hour session. Application invitations still govern reader and editor access. The configured GitHub owner signs in first. If restoring an existing database, explicitly map the old member IDs to verified numeric GitHub IDs before enabling sign-in. Test the provider callback, owner role, guest denial and private media access before importing papers.
