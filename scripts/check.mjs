import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {demoBooks,bookAssets} from '../src/catalog.js';
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?files(path.join(dir,x.name)):[path.join(dir,x.name)])}
for(const f of ['src','scripts','tests','public'].flatMap(files).filter(f=>/\.(?:js|mjs)$/.test(f))){const check=spawnSync(process.execPath,['--check',f],{encoding:'utf8'});assert.equal(check.status,0,check.stderr)}
const cfg=JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'));assert.equal(cfg.main,'src/worker.js');assert.equal(cfg.d1_databases[0].binding,'DB');assert(cfg.assets.run_worker_first.includes('/api/*'));
assert.equal(demoBooks.length,65);assert.equal(demoBooks.filter(b=>b.language==='bn').length,17);
for(const asset of bookAssets)assert(fs.existsSync(path.join('public',asset)),asset);
const html=fs.readFileSync('public/index.html','utf8'),js=fs.readFileSync('public/app.js','utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,'duplicate HTML ID');
for(const match of js.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(match[1]),'Missing DOM target: '+match[1]);
for(const match of html.matchAll(/(?:src|href)="((?:assets\/|[\w-]+\.(?:css|js|webmanifest))[^"]*)"/g))assert(fs.existsSync(path.join('public',match[1])),'Missing asset: '+match[1]);
console.log('Source syntax, configuration, 65 demo books, '+bookAssets.size+' image assets and DOM references verified.');
