import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openLocalDB} from '../scripts/local-d1.mjs';
import {createWorker} from '../src/worker.js';
import {demoBooks} from '../src/catalog.js';
import {libraryDiff} from '../public/api.js';
const origin='https://spine-test.workers.dev';
const photo=await readFile(new URL('../public/assets/v2/lighthouse.jpg',import.meta.url));
const picture='data:image/jpeg;base64,'+photo.toString('base64');
function harness(fetcher,vars={}){
 const DB=openLocalDB(),env={DB,ASSETS:{fetch:()=>new Response('asset')},...vars},worker=createWorker({fetcher});
 async function call(path,{method='GET',body,cookie,headers={},ip='203.0.113.10'}={}){
  const h={'CF-Connecting-IP':ip,...headers};if(body!==undefined)h['Content-Type']='application/json';if(cookie)h.Cookie=cookie;
  return worker.fetch(new Request(origin+path,{method,headers:h,...(body!==undefined?{body:JSON.stringify(body)}:{})}),env)
 }
 const getCookie=r=>r.headers.get('set-cookie')?.split(';')[0];
 const send=async(path,method,body,cookie)=>call(path,{method,body,cookie});
 const state=async cookie=>(await call('/api/library',{cookie})).json();
 const guest=async()=>{let r=await send('/api/auth/guest','POST',{});assert.equal(r.status,201);return getCookie(r)};
 return {DB,env,call,send,state,guest,getCookie,close:()=>DB.close()};
}
const fixtureBook={id:'my-first-book',title:'আমার বই',author:'লেখক',heightCm:22,ratio:.12,read:false,img:picture,source:'user-cropped-online'};
test('anonymous preview has 65 real books and does not create a DB account',async()=>{const h=harness();try{const r=await h.call('/api/status');assert.equal(r.status,200);assert.equal((await r.json()).backend,'d1');const s=await h.state();assert.equal(s.account,null);assert.equal(s.books.length,65);assert.equal(s.books.filter(b=>b.language==='bn').length,17);assert.equal((await h.DB.prepare('SELECT COUNT(*) n FROM accounts').first()).n,0)}finally{h.close()}});
test('private account persistence, incremental updates, photo storage, book removal, cross-device recovery',async()=>{const h=harness();try{
 const cookie=await h.guest(),first=await h.state(cookie);assert.equal(first.account.registered,false);
 const original=first.books[0];const next=[fixtureBook,...first.books.slice(0,-1).map((b,i)=>i===0?{...b,read:!b.read,heightCm:23}:b)];
 const patch=libraryDiff(first.books,next,0);assert.equal(patch.upserts.length,2);assert.equal(patch.removes.length,1);
 const r=await h.send('/api/library','PATCH',patch,cookie);assert.equal(r.status,200,await r.clone().text());const result=await r.json();assert.equal(result.revision,1);assert.equal(result.replacements[fixtureBook.id],'/api/media/'+fixtureBook.id);
 const s=await h.state(cookie);assert.equal(s.books[0].id,fixtureBook.id);assert.equal(s.books[0].img,'/api/media/'+fixtureBook.id);assert.equal(s.books[1].heightCm,23);assert.equal(s.books[1].read,!original.read);assert.equal(s.books.length,65);
 let media=await h.call('/api/media/'+fixtureBook.id,{cookie});assert.equal(media.status,200);assert.equal(media.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await media.arrayBuffer()),photo);
 const other=await h.guest();assert.equal((await h.call('/api/media/'+fixtureBook.id,{cookie:other})).status,404);
 assert.equal((await h.state(other)).books[0].id,original.id);
 const registered=await h.send('/api/auth/register','POST',{name:'Ratul reader'},cookie);assert.equal(registered.status,201,await registered.clone().text());const reg=await registered.json(),registeredCookie=h.getCookie(registered);assert.match(reg.recoveryKey,/^spine_[a-f0-9]{64}$/);assert.equal(reg.account.registered,true);assert.equal((await h.state(registeredCookie)).revision,1);assert.equal((await h.state(cookie)).account,null);
 const stored=await h.DB.prepare('SELECT recovery_hash FROM accounts WHERE id=?').bind(reg.account.id).first();assert.notEqual(stored.recovery_hash,reg.recoveryKey);
 const login=await h.send('/api/auth/login','POST',{key:reg.recoveryKey});assert.equal(login.status,200);const device=h.getCookie(login),onDevice=await h.state(device);assert.equal(onDevice.account.id,reg.account.id);assert.equal(onDevice.books[0].id,fixtureBook.id);
 assert.equal((await h.call('/api/media/'+fixtureBook.id,{cookie:device})).status,200);
 const removed=await h.send('/api/library','PATCH',libraryDiff(onDevice.books,onDevice.books.filter(b=>b.id!==fixtureBook.id),onDevice.revision),device);
 assert.equal(removed.status,200);assert.equal((await h.call('/api/media/'+fixtureBook.id,{cookie:device})).status,404);
 assert.equal((await h.state(registeredCookie)).books.length,64);
 const rotate=await h.send('/api/auth/rotate','POST',{},device);assert.equal(rotate.status,200);assert.notEqual((await rotate.json()).recoveryKey,reg.recoveryKey);assert.equal((await h.state(registeredCookie)).account,null);assert.equal((await h.send('/api/auth/login','POST',{key:reg.recoveryKey})).status,401);
 const deleted=await h.send('/api/account','DELETE',{confirm:'DELETE'},device);assert.equal(deleted.status,200);assert.equal((await h.state(device)).account,null);assert.equal((await h.DB.prepare('SELECT count(*) n FROM books WHERE account_id=?').bind(reg.account.id).first()).n,0);
 }finally{h.close()}});
test('concurrent revision race is atomic, stale updates cannot modify any book',async()=>{const h=harness();try{
 const cookie=await h.guest(),s=await h.state(cookie),a=[...s.books],b=[...s.books];a[0]={...a[0],heightCm:25};b[0]={...b[0],heightCm:30};
 const results=await Promise.all([h.send('/api/library','PATCH',libraryDiff(s.books,a,0),cookie),h.send('/api/library','PATCH',libraryDiff(s.books,b,0),cookie)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const after=await h.state(cookie);assert.equal(after.revision,1);assert.equal(after.books[0].heightCm,results[0].status===200?25:30);
 }finally{h.close()}});
test('reject cross-origin requests, missing session, spoofed images, invalid order and paths',async()=>{const h=harness();try{
 const cookie=await h.guest(),s=await h.state(cookie);
 assert.equal((await h.call('/api/auth/logout',{method:'POST',body:{},cookie,headers:{Origin:'https://evil.example'}})).status,403);
 assert.equal((await h.send('/api/library','PATCH',{revision:0,upserts:[],removes:[],order:s.books.map(b=>b.id)})).status,401);
 for(const bad of [{...fixtureBook,ratio:1},{...fixtureBook,img:'https://example.com/a.jpg'},{...fixtureBook,img:'data:image/png;base64,'+photo.toString('base64')},{...fixtureBook,img:'/api/media/'+fixtureBook.id}]){
  const r=await h.send('/api/library','PATCH',libraryDiff(s.books,[bad,...s.books],s.revision),cookie);assert.equal(r.status,400,await r.clone().text());
 }
 assert.equal((await h.send('/api/library','PATCH',{revision:0,upserts:[],removes:[],order:[]} ,cookie)).status,400);
 assert.equal((await h.state(cookie)).revision,0);assert.equal((await h.call('/api/media/not-owned',{cookie})).status,404);
 const out=await h.send('/api/auth/logout','POST',{},cookie);assert.equal(out.status,200);assert.equal((await h.state(cookie)).account,null);
 }finally{h.close()}});
test('safe catalog gateway, optional web search and signed image access',async()=>{const calls=[];const fetcher=async(u,options)=>{const href=String(u);calls.push(href);if(href.includes('api.search.brave.com'))return Response.json({results:[{title:'Book spine',url:'https://example.com/book',properties:{url:'https://example.com/spine.jpg',width:50,height:300},thumbnail:{src:'https://imgs.search.brave.com/123'}}]});if(href.startsWith('https://imgs.search.brave.com/'))return new Response(photo,{headers:{'Content-Type':'image/jpeg'}});if(href.includes('redirect-test'))return new Response(null,{status:302,headers:{location:'https://localhost/private'}});return Response.json({docs:[{title:'A real book'}]})};
 const h=harness(fetcher,{BRAVE_SEARCH_API_KEY:'test-key-not-real'});try{
 let r=await h.call('/api/proxy?url='+encodeURIComponent('https://openlibrary.org/search.json?q=book&limit=8'));assert.equal(r.status,200);assert.equal((await r.json()).docs[0].title,'A real book');
 for(const bad of ['http://127.0.0.1/','https://example.com/','https://commons.wikimedia.org/w/api.php?action=edit','https://openlibrary.org/search.json?q=book&limit=999','https://openlibrary.org@evil.example/search.json'])assert.equal((await h.call('/api/proxy?url='+encodeURIComponent(bad))).status,403,bad);
 r=await h.call('/api/proxy?url='+encodeURIComponent('https://openlibrary.org/search.json?q=redirect-test'));assert.equal(r.status,502);assert(!calls.some(x=>x.includes('localhost')));
 r=await h.call('/api/spine-search?q=test+book+spine');assert.equal(r.status,200);const web=await r.json();assert.equal(web.configured,true);assert.equal(web.results.length,1);assert.equal((await h.call(web.results[0].proxyUrl)).status,200);
 assert.equal((await h.call('/api/spine-image?url='+encodeURIComponent('https://imgs.search.brave.com/123'))).status,403);
 assert.equal((await h.call(web.results[0].proxyUrl.replace(/sig=[^&]+/,'sig=bad'))).status,403);
 }finally{h.close()}
 const noKey=harness(fetcher);try{assert.equal((await (await noKey.call('/api/spine-search?q=book')).json()).configured,false)}finally{noKey.close()}});
test('rate limiting and cleanup use persistent records',async()=>{const h=harness();try{for(let i=0;i<24;i++){const r=await h.send('/api/auth/guest','POST',{});assert.equal(r.status,201)}const x=await h.send('/api/auth/guest','POST',{});assert.equal(x.status,429)}finally{h.close()}});
