# Deployment & release checklist

## Architecture

Cloudflare serves the static mobile UI from public/ and passes /api/* to one Worker. The Worker reads and writes D1 using parameterized SQL. Book metadata and photo bytes are separate, account-scoped records; revisions plus atomic batches prevent concurrent clients overwriting each other silently. No provider credentials are shipped to the client. Video rendering occurs in the browser. Node development uses the same handler with a real persistent SQLite adapter, not an in-memory fake API.

## Production deployment

Use README.md for first-time creation, database UUID configuration, migration and deploy. Use the Cloudflare dashboard Workers & Pages to inspect logs, D1 and binding information. Official documentation:

- https://developers.cloudflare.com/workers/static-assets/
- https://developers.cloudflare.com/d1/get-started/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

Cloudflare's Free plans have quotas; they are not unlimited. Review Workers request and CPU quotas, D1 read/write/storage limits, and search provider quotas before increasing traffic. The app currently uses D1 for small compressed private images; high traffic or many large collections may need R2, caching, or a paid plan. The app caps each library at 300 books, each image data URI at 240,000 characters, and limits requests/rate by route. Demo sessions are created only at first edit/registration, not on anonymous reads.

### GitHub automatic checks and manual deployment

The included CI runs on pushes and pull requests. To run the deployment workflow:

1. Finish the initial Cloudflare setup and commit configured wrangler.jsonc.
2. Create a Cloudflare API token limited to the target account, with the Workers Scripts Edit and D1 Edit permissions needed to deploy and migrate. If Cloudflare asks for additional permissions to set up routes or assets, use only those actually required.
3. GitHub repository Settings → Secrets and variables → Actions → New repository secret. Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
4. Actions → Deploy Spine to Cloudflare → Run workflow → main. This runs tests first, then migrations and deploy. Use a trusted branch only.
5. Check the URL emitted by Wrangler. If desired, attach a domain in the Worker dashboard.

If you instead use Cloudflare's Git repository integration, import the repo as a Worker application, use `npm install` and `npm run cf:deploy`. Apply database migrations separately before deployment. Do not deploy this as a GitHub Pages-only static app.

### Smoke test on the actual published URL

- Page loads over HTTPS, wooden cabinet stays within mobile width, no horizontal scrollbar.
- Open a fresh session: demo 65 spines, 17 Bengali books; book height invariant under filtering.
- Create a guest library by editing a book; refresh and verify change.
- Create named account, securely save the recovery key. Sign in on a second browser using this key.
- Edit and delete a book; upload/crop an owned spine image; verify image remains private and persists.
- Search a Bengali title and an English title. Confirm edition/source and dimensions. Test a title absent from the bundled catalog, especially when optional search keys are set.
- Preview and export a vertical video on desktop and mobile. MP4 where supported, otherwise WebM. Test download playback.
- Rotate recovery key and check the old key no longer works; delete a disposable test account and check data removal.
- Check logs, costs and D1 storage after these tests. Monitor before inviting real users.

## Operations and privacy

Use the D1 dashboard's backup/export tools and store exports securely outside GitHub. Backups can contain private metadata, images and hashed credentials; restrict access and apply a retention policy. Deploy migrations before dependent code, and back up first when changing the schema. Use HTTPS, not plain HTTP, for real users. Do not expose recovery keys in analytics/error logs. The app sends queries to book/image search providers. Publishing operator should provide their own privacy notice, contact details, retention and abuse policies before a public launch. Do not store sensitive personal information in book metadata. Confirm photo and art rights before publishing (see ASSET_CREDITS.md).
