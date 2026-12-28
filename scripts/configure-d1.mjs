import fs from 'node:fs/promises';
const id=process.argv[2],name=process.argv[3];
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||'')||id==='00000000-0000-4000-8000-000000000000'){console.error('Usage: npm run cf:configure -- YOUR-D1-DATABASE-UUID [worker-name]');process.exit(1)}
const cfg=JSON.parse(await fs.readFile('wrangler.jsonc','utf8'));cfg.d1_databases[0].database_id=id;
if(name){if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)){console.error('Invalid worker name');process.exit(1)}cfg.name=name;}
await fs.writeFile('wrangler.jsonc',JSON.stringify(cfg,null,2)+'\n');
console.log('D1 binding configured. Run npm run cf:migrate then npm run cf:deploy.');
