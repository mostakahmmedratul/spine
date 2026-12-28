import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {openLocalDB} from './local-d1.mjs';
import worker from '../src/worker.js';
const root=fileURLToPath(new URL('../public/',import.meta.url));
const getArg=name=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:undefined};
const port=Number(getArg('--port')||process.env.PORT)||8765,host=getArg('--host')||process.env.HOST||'127.0.0.1';
const filename=process.env.SPINE_DB_PATH||fileURLToPath(new URL('../data/spine.sqlite',import.meta.url));
const db=openLocalDB(filename);
const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.avif':'image/avif','.json':'application/json;charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self' https:; media-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; worker-src 'self' blob:";
const assets={async fetch(req){try{
 const url=new URL(req.url);if(req.method!=='GET'&&req.method!=='HEAD')return new Response('Method not allowed',{status:405});const rel=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).replace(/^\//,'');
 if(rel.startsWith('.')||rel==='\x5fheaders'||rel.includes('\\'))return new Response('Not found',{status:404});const file=path.resolve(root,rel);
 if(!file.startsWith(root))return new Response('Not found',{status:404});
 const buf=await fs.readFile(file);
 return new Response(req.method==='HEAD'?null:buf,{headers:{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}});
 }catch{return new Response('Not found',{status:404})}}};
const env={DB:db,ASSETS:assets,BRAVE_SEARCH_API_KEY:process.env.BRAVE_SEARCH_API_KEY,GOOGLE_BOOKS_API_KEY:process.env.GOOGLE_BOOKS_API_KEY};
const server=http.createServer(async(req,res)=>{
 try{
  const url='http://'+(req.headers.host||host+':'+port)+req.url;const headers=new Headers();
  for(const [k,v] of Object.entries(req.headers))if(v!==undefined){if(Array.isArray(v))v.forEach(x=>headers.append(k,x));else headers.set(k,v)}
  const request=new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
  const r=await worker.fetch(request,env);res.statusCode=r.status;for(const [k,v] of r.headers)if(k!=='set-cookie')res.setHeader(k,v);const cookies=r.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
  if(r.body)Readable.fromWeb(r.body).pipe(res);else res.end();
 }catch(e){if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Local server error'}));}
});
server.listen(port,host,()=>console.log('Spine v8 local preview: http://'+host+':'+port+' | persistent SQLite adapter'));
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{server.close(()=>{db.close();process.exit(0)});});
