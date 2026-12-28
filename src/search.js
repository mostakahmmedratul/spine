import {ApiError,limitedBytes,json,rateLimit,sign,timingEqual,now} from './security.js';
const publicPaths={
 'openlibrary.org':/^\/(?:search\.json|isbn\/[0-9X]+\.json|works\/OL\d+W\/editions\.json|books\/OL\d+M\.json)$/,
 'archive.org':/^\/(?:advancedsearch\.php|metadata\/[a-zA-Z0-9_.-]+)$/,
 'commons.wikimedia.org':/^\/w\/api\.php$/,
 'bn.wikipedia.org':/^\/w\/api\.php$/,
 'www.wikidata.org':/^\/w\/api\.php$/,
 'api.openverse.org':/^\/v1\/images\/?$/,
 'www.googleapis.com':/^\/books\/v1\/volumes(?:\/[a-zA-Z0-9_-]+)?$/
};
const params={
 'openlibrary.org':new Set(['q','fields','limit','lang','page','offset']),
 'archive.org':new Set(['q','fl[]','rows','output','page']),
 'commons.wikimedia.org':new Set(['action','generator','gsrsearch','gsrnamespace','gsrlimit','prop','iiprop','iiurlwidth','format','formatversion','origin','titles','redirects','ppprop']),
 'bn.wikipedia.org':new Set(['action','titles','redirects','prop','ppprop','format','formatversion','origin']),
 'www.wikidata.org':new Set(['action','search','language','uselang','limit','format','origin','ids','props','languages']),
 'api.openverse.org':new Set(['q','aspect_ratio','page_size','license']),
 'www.googleapis.com':new Set(['q','maxResults','langRestrict'])
};
function safeUrl(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null}catch{return null}}
function catalogURL(value){
 const u=safeUrl(value);if(!u||u.href.length>3500||!publicPaths[u.hostname]?.test(u.pathname))return null;
 if([...u.searchParams.keys()].some(k=>!params[u.hostname].has(k)))return null;
 const actions=u.searchParams.get('action');if(u.hostname==='commons.wikimedia.org'||u.hostname==='bn.wikipedia.org'){if(actions!=='query')return null}
 if(u.hostname==='www.wikidata.org'&&!['wbsearchentities','wbgetentities'].includes(actions))return null;
 if(u.hostname==='commons.wikimedia.org'&&u.searchParams.get('generator')!=='search')return null;
 for(const f of ['limit','rows','page_size','gsrlimit','maxResults']){const n=Number(u.searchParams.get(f)||10);if(!Number.isFinite(n)||n<1||n>30)return null}
 if(u.hostname==='archive.org'&&u.pathname==='/advancedsearch.php'&&u.searchParams.get('output')!=='json')return null;
 return u;
}
const smallCache=new Map();
async function boundedFetch(url,fetcher,options,limit,allowedRedirect=null){
 let res;
 for(let i=0;i<3;i++){res=await fetcher(url,{...options,redirect:'manual',signal:AbortSignal.timeout(8500)});if(res.status>=300&&res.status<400){const next=allowedRedirect?.(new URL(res.headers.get('location')||'',url));if(!next)throw new ApiError(502,'Unexpected provider redirect');url=next;continue;}break}
 if(!res?.ok)throw new ApiError(502,'Book source not available right now');
 const len=Number(res.headers.get('content-length')||0);if(len>limit)throw new ApiError(413,'Source response is too large');
 return {bytes:await limitedBytes(res.body,limit),type:res.headers.get('content-type')||''};
}
async function publicCatalog(req,env,url,fetcher){
 const input=url.searchParams.get('url')||'',u=catalogURL(input);if(!u)throw new ApiError(403,'Catalog source is not allowed');
 await rateLimit(env,req,'catalog',180,60);
 const key=u.href,hit=smallCache.get(key);if(hit&&now()-hit.time<120)return new Response(hit.bytes,{headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'public,max-age=60','X-Content-Type-Options':'nosniff'}});
 const requestURL=new URL(u);
 if(requestURL.hostname==='www.googleapis.com'&&env.GOOGLE_BOOKS_API_KEY)requestURL.searchParams.set('key',env.GOOGLE_BOOKS_API_KEY);
 const result=await boundedFetch(requestURL,fetcher,{headers:{Accept:'application/json','User-Agent':'SpineReader/8.0 (book metadata lookup)'}},1_500_000,(v)=>catalogURL(v.href));
 if(!/json/i.test(result.type))throw new ApiError(502,'Catalog did not return JSON');
 if(result.bytes.length<180000){if(smallCache.size>=18)smallCache.delete(smallCache.keys().next().value);smallCache.set(key,{bytes:result.bytes,time:now()})}
 return new Response(result.bytes,{headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'public,max-age=60','X-Content-Type-Options':'nosniff'}});
}
function braveThumb(u){const x=safeUrl(u);return x?.hostname==='imgs.search.brave.com'?x:null}
function commonsPhoto(u){const x=safeUrl(u);return x?.hostname==='upload.wikimedia.org'&&x.pathname.startsWith('/wikipedia/commons/')&&/\.(?:jpe?g|png|webp|avif)(?:\/[^/]*)?$/i.test(x.pathname)?x:null}
async function webImageSearch(req,env,url,fetcher){
 if(!env.BRAVE_SEARCH_API_KEY)return json({configured:false,results:[]});
 const q=(url.searchParams.get('q')||'').trim();if(!q||q.length>300)throw new ApiError(400,'Enter a valid book title.');
 await rateLimit(env,req,'webimages',30,3600);
 const u=new URL('https://api.search.brave.com/res/v1/images/search');
 u.searchParams.set('q',q);u.searchParams.set('count','25');u.searchParams.set('safesearch','strict');u.searchParams.set('country','ALL');
 const r=await boundedFetch(u,fetcher,{headers:{Accept:'application/json','X-Subscription-Token':env.BRAVE_SEARCH_API_KEY}},1_000_000);
 const body=JSON.parse(new TextDecoder().decode(r.bytes)),expires=now()+900;
 const valid=(Array.isArray(body.results)?body.results:[]).filter(x=>safeUrl(x.properties?.url)&&safeUrl(x.url)&&braveThumb(x.thumbnail?.src)).slice(0,16);
 const results=await Promise.all(valid.map(async(x,i)=>{
  const thumb=x.thumbnail.src,sig=await sign(thumb+'|'+expires,env.BRAVE_SEARCH_API_KEY);
  return {key:'web-'+i+'-'+x.properties.url,title:String(x.title||'').slice(0,300),img:thumb,originalPhoto:x.properties.url,sourcePage:x.url,proxyUrl:'/api/spine-image?'+new URLSearchParams({url:thumb,expires:String(expires),sig}),width:x.properties?.width||x.thumbnail?.width,height:x.properties?.height||x.thumbnail?.height,provider:'Brave Search'};
 }));
 return json({configured:true,results});
}
async function imageProxy(req,env,url,fetcher){
 const src=url.searchParams.get('url')||'';let u=commonsPhoto(src);
 if(!u&&env.BRAVE_SEARCH_API_KEY){const expires=Number(url.searchParams.get('expires')),sig=url.searchParams.get('sig')||'';if(Number.isInteger(expires)&&expires>=now()&&expires<=now()+900&&braveThumb(src)&&timingEqual(sig,await sign(src+'|'+expires,env.BRAVE_SEARCH_API_KEY)))u=braveThumb(src)}
 if(!u)throw new ApiError(403,'Image source is not allowed');
 await rateLimit(env,req,'photo',40,600);
 const r=await boundedFetch(u,fetcher,{headers:{Accept:'image/jpeg,image/png,image/webp,image/avif'}},5_000_000,(v)=>commonsPhoto(v.href));
 if(!/^image\/(jpeg|png|webp|avif)(?:;|$)/i.test(r.type))throw new ApiError(502,'Image is not a supported photograph');
 return new Response(r.bytes,{headers:{'Content-Type':r.type,'Cache-Control':'private,max-age=300','X-Content-Type-Options':'nosniff'}});
}
export async function handleSearch(req,env,url,fetcher=fetch){
 if(req.method!=='GET')return null;
 if(url.pathname==='/api/proxy')return publicCatalog(req,env,url,fetcher);
 if(url.pathname==='/api/spine-search')return webImageSearch(req,env,url,fetcher);
 if(url.pathname==='/api/spine-image')return imageProxy(req,env,url,fetcher);
 return null;
}
