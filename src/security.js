export const COOKIE = 'spine_session';
export const SESSION_SECONDS = 30 * 86400;
export const now = () => Math.floor(Date.now()/1000);
export function randomHex(bytes=32){return [...crypto.getRandomValues(new Uint8Array(bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')}
export async function sha256(value){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')}
export async function sign(value,secret){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const h=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value));return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('')}
export function timingEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
export function getToken(req){const val=(req.headers.get('cookie')||'').split(';').map(t=>t.trim()).find(t=>t.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);return /^[a-f0-9]{64}$/.test(val||'')?val:null}
export function cookie(req,token,age=SESSION_SECONDS){return COOKIE+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(new URL(req.url).protocol==='https:'?'; Secure':'')}
export class ApiError extends Error{constructor(status,message){super(message);this.status=status}}
export function sameOrigin(req){const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');if(site==='cross-site'||(origin&&origin!==new URL(req.url).origin))throw new ApiError(403,'Cross-origin request blocked')}
export function json(body,status=200,headers={}){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers}})}
export async function limitedBytes(stream,limit){if(!stream)return new Uint8Array();const reader=stream.getReader();let size=0,parts=[];try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw new ApiError(413,'Request or image exceeds the size limit');parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length}return out}
export async function readJSON(req,limit=2_000_000){sameOrigin(req);if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))throw new ApiError(415,'Use application/json');const len=Number(req.headers.get('content-length')||0);if(len>limit)throw new ApiError(413,'Request too large');try{const data=JSON.parse(new TextDecoder().decode(await limitedBytes(req.body,limit)));if(!data||typeof data!=='object'||Array.isArray(data))throw Error();return data}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,'Invalid JSON')}}
export async function rateLimit(env,req,category,limit,period=3600){
 const ip=req.headers.get('CF-Connecting-IP')||'local',slot=Math.floor(now()/period),bucket=category+':'+slot+':'+(await sha256(ip)).slice(0,32);
 const result=await env.DB.prepare('INSERT INTO rate_limits(bucket,hits,expiry) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits < ?').bind(bucket,(slot+2)*period,limit).run();
 if(!result.meta.changes)throw new ApiError(429,'Too many requests. Please try again later.');
}
