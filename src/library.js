import {demoBooks,bookAssets} from './catalog.js';
import {ApiError,randomHex,sha256,cookie,getToken,now,SESSION_SECONDS,rateLimit,readJSON,json} from './security.js';

export const MAX_BOOKS=300,MAX_IMAGE_LENGTH=240000,MAX_PATCH_ITEMS=100;
const idRegex=/^[A-Za-z0-9_-]{1,160}$/;
const recoveryRegex=/^spine_[a-f0-9]{64}$/;
const metadataFields=['source','language','isbn','credit','sizeConfidence','editionLabel','sourcePage','dimensionUrl','licenseUrl','originalPhoto'];
const urlFields=new Set(['sourcePage','dimensionUrl','licenseUrl','originalPhoto']);
const identity=a=>a?{id:a.id,name:a.display_name,registered:!!a.recovery_hash}:null;
const changes=r=>Number(r?.meta?.changes||0);
export async function accountFor(env,req){
 const token=getToken(req);if(!token)return null;const hash=await sha256(token);
 const row=await env.DB.prepare('SELECT a.*, s.token_hash FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?').bind(hash,now()).first();
 return row||null;
}
function requireAccount(a){if(!a)throw new ApiError(401,'Please reload or sign in to your library.');return a}
const bookOrder=a=>{try{const ids=JSON.parse(a.book_order);return Array.isArray(ids)?ids:[]}catch{return []}};
function safeUrl(s){try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}}
function inspectImage(data){
 const m=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
 if(!m||data.length>MAX_IMAGE_LENGTH||m[2].length%4!==0)throw new ApiError(400,'Spine photo must be JPEG, PNG or WebP, optimized under 180 KB.');
 let prefix;try{prefix=atob(m[2].slice(0,24))}catch{throw new ApiError(400,'Invalid image encoding')}
 const valid=m[1]==='image/jpeg'?prefix.charCodeAt(0)===255&&prefix.charCodeAt(1)===216&&prefix.charCodeAt(2)===255:m[1]==='image/png'?prefix.startsWith('\x89PNG\r\n\x1a\n'):prefix.startsWith('RIFF')&&prefix.slice(8,12)==='WEBP';
 if(!valid)throw new ApiError(400,'Image content does not match its format');
 return {mime:m[1],encoded:m[2]};
}
function normalizeBook(input,old){
 if(!input||typeof input!=='object'||Array.isArray(input)||!idRegex.test(input.id||'')||typeof input.title!=='string'||input.title.trim().length<1||input.title.length>300||typeof input.author!=='string'||input.author.trim().length<1||input.author.length>300||typeof input.read!=='boolean'||!Number.isFinite(input.heightCm)||input.heightCm<8||input.heightCm>45||!Number.isFinite(input.ratio)||input.ratio<.02||input.ratio>.75||typeof input.img!=='string')throw new ApiError(400,'Invalid book details. Check title, author, photo and dimensions.');
 const b={id:input.id,title:input.title.trim(),author:input.author.trim(),heightCm:Math.round(input.heightCm*10)/10,ratio:input.ratio,read:input.read,img:input.img};
 let media=null;
 if(input.img.startsWith('data:')){media=inspectImage(input.img);b.img='/api/media/'+b.id;}
 else if(input.img==='/api/media/'+b.id){if(old?.img!==input.img)throw new ApiError(400,'Unrecognized private media reference')}
 else if(!bookAssets.has(input.img))throw new ApiError(400,'Invalid spine image path');
 for(const key of metadataFields){const value=input[key];if(typeof value==='string'&&value.length&&value.length<=(urlFields.has(key)?2000:700)&&(!urlFields.has(key)||safeUrl(value)))b[key]=value;}
 b.language=/[\u0980-\u09ff]/.test(b.title)?'bn':b.language==='bn'?'bn':'en';
 return {book:b,media};
}
function seedStatements(env,id){return [env.DB.prepare("INSERT INTO books(account_id,id,data) SELECT ?,json_extract(value,'$.id'),value FROM json_each(?)").bind(id,JSON.stringify(demoBooks))]}
async function createAccount(env,req,name='Guest',registered=false){
 const id=randomHex(16),token=randomHex(),key=registered?'spine_'+randomHex():null,t=now(),hash=await sha256(token);
 const statements=[env.DB.prepare('INSERT INTO accounts(id,display_name,recovery_hash,book_order,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(id,name,key?await sha256(key):null,JSON.stringify(demoBooks.map(b=>b.id)),t,t),...seedStatements(env,id),env.DB.prepare('INSERT INTO sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(hash,id,t+SESSION_SECONDS)];
 await env.DB.batch(statements);
 const account={id,display_name:name,recovery_hash:key?'registered':null};
 return {account:identity(account),revision:0,books:demoBooks,recoveryKey:key,headers:{'Set-Cookie':cookie(req,token)}};
}
async function createSession(env,req,account){
 const token=randomHex(),hash=await sha256(token),t=now();
 const old=getToken(req),queries=[env.DB.prepare('INSERT INTO sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(hash,account.id,t+SESSION_SECONDS),env.DB.prepare('UPDATE accounts SET updated_at=? WHERE id=?').bind(t,account.id)];
 if(old)queries.push(env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(old)));
 await env.DB.batch(queries);
 return {'Set-Cookie':cookie(req,token)};
}
async function getState(env,a){
 if(!a)return {backend:'d1',account:null,revision:0,books:demoBooks,created:false};
 // Atomic consistent snapshot: account revision and book rows from one D1 batch.
 const [acc,rows]=await env.DB.batch([env.DB.prepare('SELECT id,display_name,recovery_hash,revision,book_order FROM accounts WHERE id=?').bind(a.id),env.DB.prepare('SELECT data FROM books WHERE account_id=?').bind(a.id)]);
 const live=acc.results?.[0];if(!live)throw new ApiError(401,'Account not found');
 const map=new Map(rows.results.map(r=>{const b=JSON.parse(r.data);return [b.id,b]}));
 const list=bookOrder(live).map(id=>map.get(id)).filter(Boolean);const included=new Set(list.map(b=>b.id));for(const b of map.values())if(!included.has(b.id))list.push(b);
 return {backend:'d1',account:identity(live),revision:live.revision,books:list,created:false};
}
async function patch(env,a,body){
 requireAccount(a);
 const {revision,upserts,removes,order}=body;
 if(!Number.isInteger(revision)||revision<0||!Array.isArray(upserts)||upserts.length>MAX_PATCH_ITEMS||!Array.isArray(removes)||removes.length>MAX_BOOKS||!Array.isArray(order)||order.length>MAX_BOOKS||!order.every(x=>typeof x==='string'&&idRegex.test(x))||!removes.every(x=>typeof x==='string'&&idRegex.test(x))||new Set(order).size!==order.length||new Set(removes).size!==removes.length)throw new ApiError(400,'Invalid library patch');
 if(a.revision!==revision)throw new ApiError(409,'Library changed on another device. Reload and try again.');
 const oldRows=await env.DB.prepare('SELECT data FROM books WHERE account_id=?').bind(a.id).all();
 const old=new Map(oldRows.results.map(r=>{const b=JSON.parse(r.data);return [b.id,b]}));
 const items=upserts.map(x=>normalizeBook(x,old.get(x?.id)));
 if(new Set(items.map(x=>x.book.id)).size!==items.length||items.some(x=>removes.includes(x.book.id)))throw new ApiError(400,'Duplicate book in patch');
 const removed=new Set(removes);const next=new Set([...old.keys()].filter(id=>!removed.has(id)));for(const x of items)next.add(x.book.id);
 if(next.size>MAX_BOOKS||next.size!==order.length||order.some(id=>!next.has(id)))throw new ApiError(400,'Book order does not match the updated library');
 // All statements are executed in one D1 transaction. A unique write token guards
 // every mutation, so a lost revision race cannot delete or overwrite another write.
 const write=randomHex(16),t=now(),guard='EXISTS(SELECT 1 FROM accounts WHERE id=? AND write_token=?)',statements=[env.DB.prepare('UPDATE accounts SET revision=revision+1,write_token=?,book_order=?,updated_at=? WHERE id=? AND revision=?').bind(write,JSON.stringify(order),t,a.id,revision)],replacements={};
 // Group changes using SQLite JSON arrays to stay within D1 Free query and bind limits.
 if(removes.length)statements.push(env.DB.prepare('DELETE FROM books WHERE account_id=? AND id IN (SELECT value FROM json_each(?)) AND '+guard).bind(a.id,JSON.stringify(removes),a.id,write));
 if(items.length)statements.push(env.DB.prepare("INSERT INTO books(account_id,id,data) SELECT ?,json_extract(value,'$.id'),value FROM json_each(?) WHERE "+guard+" ON CONFLICT(account_id,id) DO UPDATE SET data=excluded.data").bind(a.id,JSON.stringify(items.map(x=>x.book)),a.id,write));
 const deleteMedia=items.filter(x=>!x.media&&!x.book.img.startsWith('/api/media/')).map(x=>x.book.id);
 if(deleteMedia.length)statements.push(env.DB.prepare('DELETE FROM media WHERE account_id=? AND book_id IN (SELECT value FROM json_each(?)) AND '+guard).bind(a.id,JSON.stringify(deleteMedia),a.id,write));
 // At most 100 small photo changes per patch; chunk to keep individual SQL values small.
 const photos=items.filter(x=>x.media).map(({book,media})=>({id:book.id,...media}));
 let chunk=[],length=0;
 function addPhotos(){if(chunk.length)statements.push(env.DB.prepare("INSERT INTO media(account_id,book_id,mime,encoded) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.mime'),json_extract(value,'$.encoded') FROM json_each(?) WHERE "+guard+" ON CONFLICT(account_id,book_id) DO UPDATE SET mime=excluded.mime,encoded=excluded.encoded").bind(a.id,JSON.stringify(chunk),a.id,write));chunk=[];length=0}
 for(const photo of photos){if(length+photo.encoded.length>800000)addPhotos();chunk.push(photo);length+=photo.encoded.length;replacements[photo.id]='/api/media/'+photo.id;}
 addPhotos();
 const results=await env.DB.batch(statements);
 if(!changes(results[0]))throw new ApiError(409,'Library changed on another device. Reload and try again.');
 return {backend:'d1',revision:revision+1,replacements};
}
function nameOf(name){if(typeof name!=='string'||!name.trim()||name.trim().length>70)throw new ApiError(400,'Enter a display name (1–70 characters).');return name.trim()}
export async function handleLibrary(req,env,path){
 const method=req.method;
 if(path==='/api/library'&&method==='GET')return json(await getState(env,await accountFor(env,req)));
 if(path==='/api/library'&&method==='PATCH'){const body=await readJSON(req);return json(await patch(env,await accountFor(env,req),body))}
 if(path==='/api/session'&&method==='GET')return json({account:identity(await accountFor(env,req))});
 if(path==='/api/auth/guest'&&method==='POST'){
  await readJSON(req,2000);const current=await accountFor(env,req);if(current)return json({account:identity(current),revision:current.revision});
  await rateLimit(env,req,'guest',24);const result=await createAccount(env,req);return json({account:result.account,revision:result.revision},201,result.headers);
 }
 if(path==='/api/auth/register'&&method==='POST'){
  const p=await readJSON(req,2000),name=nameOf(p.name);await rateLimit(env,req,'register',20);
  const a=await accountFor(env,req);
  if(!a){const r=await createAccount(env,req,name,true);return json({account:r.account,recoveryKey:r.recoveryKey},201,r.headers)}
  if(a.recovery_hash)throw new ApiError(409,'This library already has a recovery key.');
  const key='spine_'+randomHex(),hash=await sha256(key);
  const result=await env.DB.prepare('UPDATE accounts SET display_name=?,recovery_hash=?,updated_at=? WHERE id=? AND recovery_hash IS NULL').bind(name,hash,now(),a.id).run();
  if(!changes(result))throw new ApiError(409,'Account was already registered.');
  const headers=await createSession(env,req,a);
  return json({account:{id:a.id,name,registered:true},recoveryKey:key},201,headers);
 }
 if(path==='/api/auth/login'&&method==='POST'){
  const {key}=await readJSON(req,2000);await rateLimit(env,req,'login',60);
  if(typeof key!=='string'||!recoveryRegex.test(key.trim()))throw new ApiError(401,'Invalid recovery key.');
  const a=await env.DB.prepare('SELECT * FROM accounts WHERE recovery_hash=?').bind(await sha256(key.trim())).first();
  if(!a)throw new ApiError(401,'Invalid recovery key.');
  return json({account:identity(a)},200,await createSession(env,req,a));
 }
 if(path==='/api/auth/logout'&&method==='POST'){
  await readJSON(req,1000);const token=getToken(req);if(token)await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
  return json({ok:true},200,{'Set-Cookie':cookie(req,'',0)});
 }
 if(path==='/api/auth/rotate'&&method==='POST'){
  await readJSON(req,1000);const a=requireAccount(await accountFor(env,req));if(!a.recovery_hash)throw new ApiError(400,'Create an account first.');
  await rateLimit(env,req,'rotate',12);const key='spine_'+randomHex(),hash=await sha256(key);
  await env.DB.batch([env.DB.prepare('UPDATE accounts SET recovery_hash=?,updated_at=? WHERE id=?').bind(hash,now(),a.id),env.DB.prepare('DELETE FROM sessions WHERE account_id=? AND token_hash<>?').bind(a.id,a.token_hash)]);
  return json({recoveryKey:key});
 }
 if(path==='/api/account'&&method==='DELETE'){
  const body=await readJSON(req,1000);if(body.confirm!=='DELETE')throw new ApiError(400,'Confirm account deletion first.');const a=requireAccount(await accountFor(env,req));
  await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(a.id).run();return json({ok:true},200,{'Set-Cookie':cookie(req,'',0)});
 }
 if(path.startsWith('/api/media/')&&(method==='GET'||method==='HEAD')){
  const a=requireAccount(await accountFor(env,req)),id=path.slice('/api/media/'.length);
  if(!idRegex.test(id))throw new ApiError(404,'Image not found');
  const media=await env.DB.prepare('SELECT mime,encoded FROM media WHERE account_id=? AND book_id=?').bind(a.id,id).first();if(!media)throw new ApiError(404,'Image not found');
  // A private response never survives logout in any browser/shared cache.
  const binary=atob(media.encoded),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return new Response(method==='HEAD'?null:bytes,{headers:{'Content-Type':media.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 return null;
}
export async function cleanup(env){const t=now();await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(t),env.DB.prepare('DELETE FROM rate_limits WHERE expiry<=?').bind(t),env.DB.prepare('DELETE FROM accounts WHERE recovery_hash IS NULL AND updated_at<? AND NOT EXISTS(SELECT 1 FROM sessions WHERE account_id=accounts.id AND expires_at>?)').bind(t-90*86400,t)]);}
