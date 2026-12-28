import {ApiError,json} from './security.js';
import {handleLibrary,cleanup} from './library.js';
import {handleSearch} from './search.js';

export function createWorker({fetcher=globalThis.fetch}={}){
 return {
  async fetch(req,env){
   const url=new URL(req.url),path=url.pathname;
   if(!path.startsWith('/api/'))return env.ASSETS.fetch(req);
   try {
    if(path==='/api/status'&&req.method==='GET'){
      await env.DB.prepare('SELECT 1 AS ready').first();
      return json({ok:true,backend:'d1',version:'8.0.0',webSearchConfigured:!!env.BRAVE_SEARCH_API_KEY,maxBooks:300});
    }
    const library=await handleLibrary(req,env,path);if(library)return library;
    const search=await handleSearch(req,env,url,fetcher);if(search)return search;
    return json({error:'API route or method not found'},404);
   }catch(error){
    // Do not log URLs, keys, session tokens, uploaded photos or full request bodies.
    if(error instanceof ApiError)return json({error:error.message},error.status,error.status===429?{'Retry-After':'60'}:{});
    console.error('Spine backend error:',error?.name||'Error',path.replace(/^\/api\/media\/.+$/,'/api/media/:id'));
    return json({error:'Service temporarily unavailable. Please retry.'},503);
   }
  },
  async scheduled(_controller,env,ctx){ctx.waitUntil(cleanup(env))}
 };
}
export default createWorker();
