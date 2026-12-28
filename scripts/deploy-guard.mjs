import fs from 'node:fs/promises';
const c=JSON.parse(await fs.readFile('wrangler.jsonc','utf8'));
if(!c.d1_databases?.[0]?.database_id||c.d1_databases[0].database_id==='00000000-0000-4000-8000-000000000000'){console.error('Create your D1 database, then run npm run cf:configure -- REAL-DATABASE-UUID');process.exit(1)}
