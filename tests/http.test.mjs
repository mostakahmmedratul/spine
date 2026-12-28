import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {libraryDiff} from '../public/api.js';
async function freePort(){const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;await new Promise(r=>server.close(r));return port;}
test('local HTTP server serves application and persists the signed-in library across a restart',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'spine-http-')),port=await freePort(),base='http://127.0.0.1:'+port;
 let child;
 async function start(){
  child=spawn(process.execPath,['scripts/local-server.mjs','--port',String(port)],{env:{...process.env,SPINE_DB_PATH:path.join(root,'db.sqlite')},stdio:['ignore','pipe','pipe']});
  let output='';child.stderr.on('data',x=>output+=x);for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(output);try{if((await fetch(base+'/api/status')).ok)return}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('Server startup timeout: '+output);
 }
 async function stop(){if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}}
 const req=(url,method='GET',body,cookie)=>fetch(base+url,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
  await start();let r=await req('/');assert.equal(r.status,200);assert.match(await r.text(),/id="shelf"/);assert.match(r.headers.get('content-security-policy'),/media-src 'self' blob:/);
  for(const a of ['/app.js','/styles.css','/api.js','/manifest.webmanifest','/assets/v2/lighthouse.jpg'])assert.equal((await req(a)).status,200,a);
  assert.equal((await req('/src/worker.js')).status,404);
  r=await req('/api/auth/register','POST',{name:'HTTP Reader'});assert.equal(r.status,201);const cookie=r.headers.get('set-cookie').split(';')[0],reg=await r.json();
  const state=await (await req('/api/library','GET',null,cookie)).json();const modified=state.books.map((b,i)=>i===0?{...b,heightCm:29}:b);
  r=await req('/api/library','PATCH',libraryDiff(state.books,modified,state.revision),cookie);assert.equal(r.status,200);
  await stop();await start();
  r=await req('/api/auth/login','POST',{key:reg.recoveryKey});assert.equal(r.status,200);const fresh=r.headers.get('set-cookie').split(';')[0],after=await (await req('/api/library','GET',null,fresh)).json();
  assert.equal(after.account.name,'HTTP Reader');assert.equal(after.books[0].heightCm,29);assert.equal(after.revision,1);
 }finally{await stop();await rm(root,{recursive:true,force:true});}
});
