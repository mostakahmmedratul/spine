/** Same-origin cloud API. Session tokens are secure HttpOnly cookies. */
async function request(path, options={}, timeout=12000) {
 const response=await fetch(path,{...options,credentials:'same-origin',signal:AbortSignal.timeout(timeout),headers:{Accept:'application/json',...(options.headers||{})}});
 if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('Backend unavailable');
 const data=await response.json();
 if(!response.ok){const e=new Error(data.error||'Request failed');e.status=response.status;throw e;}
 return data;
}
const payload=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
export const LibraryAPI={
 load:()=>request('/api/library'),
 guest:()=>request('/api/auth/guest',payload('POST',{})),
 patch:(data)=>request('/api/library',payload('PATCH',data),18000),
 register:name=>request('/api/auth/register',payload('POST',{name})),
 login:key=>request('/api/auth/login',payload('POST',{key})),
 logout:()=>request('/api/auth/logout',payload('POST',{})),
 rotate:()=>request('/api/auth/rotate',payload('POST',{})),
 deleteAccount:()=>request('/api/account',payload('DELETE',{confirm:'DELETE'})),
 proxy:(url,timeout=8500)=>request('/api/proxy?url='+encodeURIComponent(url),{},timeout),
 status:()=>request('/api/status')
};
export function libraryDiff(previous,next,revision){
 const old=new Map(previous.map(b=>[b.id,b])),ids=new Set(next.map(b=>b.id));
 return {revision,upserts:next.filter(b=>!old.has(b.id)||JSON.stringify(old.get(b.id))!==JSON.stringify(b)),removes:previous.filter(b=>!ids.has(b.id)).map(b=>b.id),order:next.map(b=>b.id)}
}
