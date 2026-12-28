import { LibraryAPI, libraryDiff } from './api.js';
const $=id=>document.getElementById(id);
let books=[],filter='all',languageFilter='all',selected=null,uploadData=null,uploadRatio=0,toastTimer;
const shelf=$('shelf'),sort=$('sort');
const dialogs=[...document.querySelectorAll('dialog')];
function show(d){dialogs.forEach(o=>{if(o.open&&o!==d)o.close()});if(!d.open)d.showModal()}
function toast(s){clearTimeout(toastTimer);$('toast').textContent=s;$('toast').style.display='block';toastTimer=setTimeout(()=>$('toast').style.display='none',2900)}
let hasBackend=false,serverRevision=0,pendingSave=null,syncing=false,conflicted=false,ready=false,demoBooks=[],serverBooks=[],account=null,authBusy=false;
function storageStatus(message,error=false){$('storageStatus').textContent=message;$('storageStatus').toggleAttribute('data-error',error);$('syncRetry').hidden=!error||conflicted||!hasBackend}
function syncedLabel(){return account?.registered?'Synced · '+account.name:account?'Saved to your private library':'Demo · edit a book to start your library'}
function refreshAccountButton(){const b=$('accountButton');b.querySelector('span').textContent=account?.registered?account.name:'Account';b.setAttribute('aria-label',account?.registered?'Account: '+account.name:'Account')}
async function flush(){
 if(!hasBackend||syncing||conflicted||!pendingSave||authBusy)return;
 syncing=true;storageStatus('Saving to cloud database…');
 try{
  if(!account){const guest=await LibraryAPI.guest();account=guest.account;serverRevision=guest.revision;refreshAccountButton();if(serverRevision!==0){const e=Error('Library already changed. Reload to synchronize.');e.status=409;throw e}}
  while(pendingSave){
   const snapshot=pendingSave;pendingSave=null;
   try{
    const diff=libraryDiff(serverBooks,snapshot,serverRevision);
    const result=await LibraryAPI.patch(diff);serverRevision=result.revision;
    const replacement=result.replacements||{},before=new Map(snapshot.map(b=>[b.id,b.img]));
    const transform=list=>list.map(b=>replacement[b.id]&&before.get(b.id)===b.img?{...b,img:replacement[b.id]}:b);
    serverBooks=transform(snapshot);books=transform(books);if(pendingSave)pendingSave=transform(pendingSave);
   }catch(e){pendingSave=pendingSave||snapshot;throw e}
  }
  storageStatus(syncedLabel());
 }catch(e){conflicted=e.status===409;storageStatus(conflicted?'Library changed on another device. Reload to sync.':(e.message||'Database save failed')+' — retry sync.',true)}
 finally{syncing=false}
}
$('syncRetry').onclick=flush;
function save(next){
 if(!ready||authBusy){toast('Library is still loading or switching accounts');return false}
 if(!hasBackend){toast('Backend unavailable. Reload and try again.');return false}
 if(conflicted){toast('Reload before making more changes.');return false}
 if(next.length>300){toast('This library supports up to 300 books.');return false}
 books=next;pendingSave=next;flush();return true
}
window.addEventListener('beforeunload',e=>{if(syncing||pendingSave){e.preventDefault();e.returnValue=''}});
async function reloadLibrary(){
 const state=await LibraryAPI.load();if(!Array.isArray(state.books)||state.backend!=='d1')throw Error('Cloud database unavailable');
 account=state.account;serverRevision=state.revision;books=state.books;serverBooks=state.books;pendingSave=null;conflicted=false;hasBackend=true;ready=true;refreshAccountButton();storageStatus(syncedLabel());drawShelf();
}
function accountView(){
 const summary=$('accountSummary');summary.replaceChildren();
 const title=document.createElement('strong');title.textContent=account?.registered?account.name:account?'Private guest library':'Demo library';const detail=document.createElement('small');detail.textContent=account?.registered?'Recovery key sign-in · '+books.length+' books':account?'Saved in this browser’s session · '+books.length+' books':'Create an account or edit a demo book to begin';summary.append(title,detail);
 $('accountGuest').hidden=!!account?.registered;$('accountRegistered').hidden=!account?.registered;
}
function showRecovery(key){$('recoveryValue').value=key;$('accountRecovery').hidden=false;}
function clearRecovery(){$('accountRecovery').hidden=true;$('recoveryValue').value='';}
$('accountButton').onclick=()=>{clearRecovery();$('accountError').textContent='';accountView();show($('accountDialog'));};
async function accountAction(fn){
 if(syncing||pendingSave){$('accountError').textContent='Wait for your library to finish saving (or retry sync).';return}
 if(authBusy)return;authBusy=true;$('accountError').textContent='';clearRecovery();
 const controls=[...$('accountDialog').querySelectorAll('button,input')];controls.forEach(b=>b.disabled=true);
 try{await fn()}catch(e){$('accountError').textContent=e.message||'Account action failed'}
 finally{authBusy=false;controls.forEach(b=>b.disabled=false);accountView()}
}
$('registerForm').onsubmit=e=>{e.preventDefault();accountAction(async()=>{const r=await LibraryAPI.register($('accountName').value.trim());account=r.account;refreshAccountButton();showRecovery(r.recoveryKey);$('registerForm').reset();await reloadLibrary();})};
$('loginForm').onsubmit=e=>{e.preventDefault();if(account&&!account.registered&&!confirm('Switch to the existing account? Save this guest library as an account first if you want to keep it.'))return;accountAction(async()=>{await LibraryAPI.login($('loginKey').value.trim());$('loginForm').reset();await reloadLibrary();$('accountDialog').close();toast('Signed in');})};
$('logoutButton').onclick=()=>accountAction(async()=>{await LibraryAPI.logout();await reloadLibrary();$('accountDialog').close();toast('Signed out');});
$('rotateKey').onclick=()=>{if(confirm('Generate a new recovery key? The old key and other sessions will stop working.'))accountAction(async()=>{const r=await LibraryAPI.rotate();showRecovery(r.recoveryKey)})};
$('deleteAccount').onclick=()=>{if(confirm('Permanently delete your account, books and uploaded images? This cannot be undone.'))accountAction(async()=>{await LibraryAPI.deleteAccount();await reloadLibrary();$('accountDialog').close();toast('Account deleted')})};
$('copyRecovery').onclick=async()=>{try{await navigator.clipboard.writeText($('recoveryValue').value);toast('Recovery key copied')}catch{$('recoveryValue').select();$('accountError').textContent='Select and copy the key manually.'}};
$('dismissRecovery').onclick=clearRecovery;
$('accountDialog').addEventListener('cancel',e=>{if(authBusy)e.preventDefault()});
$('accountDialog').addEventListener('close',()=>{clearRecovery();$('loginForm').reset()});
function compactJPEG(canvas,quality=.87){let data=canvas.toDataURL('image/jpeg',quality);for(let q=.77;data.length>230000&&q>=.47;q-=.10)data=canvas.toDataURL('image/jpeg',q);if(data.length>230000){let c=document.createElement('canvas');let scale=Math.min(.85,Math.sqrt(220000/data.length));c.width=Math.max(1,Math.floor(canvas.width*scale));c.height=Math.max(1,Math.floor(canvas.height*scale));c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);data=c.toDataURL('image/jpeg',.68)}if(data.length>240000)throw Error('Image is too large. Choose a smaller crop.');return data;}
function heightOf(b){return Math.max(8,Math.min(45,Number(b.heightCm)||21))}
function bySize(a,b){return heightOf(b)-heightOf(a)||Number(b.ratio||.1)-Number(a.ratio||.1)}
function bookLanguage(b){return b.language||(/[\u0980-\u09ff]/.test(b.title)?'bn':'en')}
function current(){let list=books.filter(b=>(filter==='all'||(filter==='read'?b.read:!b.read))&&(languageFilter==='all'||bookLanguage(b)===languageFilter));let mode=sort.value;if(mode==='size')list.sort(bySize);else if(mode!=='added')list.sort((a,b)=>a[mode].localeCompare(b[mode]));return list}
// Fixed physical geometry: a compartment is 36 cm wide. At a given screen width,
// all books use exactly the same pixels/cm regardless of filter, sort, count or row.
const CABINET_WIDTH_CM=36, BOOK_GAP_CM=.10, MIN_BAY_CM=24, CLEARANCE_CM=3.2;
function spineWidthCm(b){return heightOf(b)*Math.max(.025,Math.min(.75,Number(b.ratio)||.1))}
function shelfGeometry(width,allBooks){
 const physicalHeight=Math.max(MIN_BAY_CM,Math.max(0,...allBooks.map(heightOf))+CLEARANCE_CM);
 const scale=Math.max(0.1,width/CABINET_WIDTH_CM);
 return {width,scale,gap:scale*BOOK_GAP_CM,compartmentHeight:physicalHeight*scale,physicalHeight};
}
function packRows(list,geometry){
 // Fixed dimensions remain untouched. First find the minimum number of physical
 // shelves, then distribute contiguous groups evenly where possible.
 const entries=list.map(b=>({b,h:heightOf(b),r:spineWidthCm(b)}));
 if(!entries.length)return [];
 const greedy=[];let row=[],used=0;
 for(const e of entries){const w=e.r*geometry.scale;
  if(row.length&&used+geometry.gap+w>geometry.width+.01){greedy.push(row);row=[];used=0}
  if(row.length)used+=geometry.gap;row.push(e);used+=w;
 }
 if(row.length)greedy.push(row);
 let groups=greedy,N=entries.length,K=greedy.length;
 if(K>1&&N<=400){
  const prefix=[0];for(const e of entries)prefix.push(prefix.at(-1)+e.r*geometry.scale+geometry.gap);
  const span=(j,i)=>prefix[i]-prefix[j]-geometry.gap;
  const ideal=(prefix[N]-geometry.gap*K)/K;
  const dp=Array.from({length:K+1},()=>Array(N+1).fill(Infinity)),cuts=Array.from({length:K+1},()=>Array(N+1).fill(-1));dp[0][0]=0;
  for(let k=1;k<=K;k++)for(let i=k;i<=N-(K-k);i++)for(let j=i-1;j>=k-1;j--){
    const w=span(j,i);if(w>geometry.width+.01)break;if(!Number.isFinite(dp[k-1][j]))continue;
    const cost=dp[k-1][j]+(w-ideal)**2;if(cost<dp[k][i]){dp[k][i]=cost;cuts[k][i]=j}
  }
  if(Number.isFinite(dp[K][N])){let last=N,next=[];for(let k=K;k>=1;k--){const j=cuts[k][last];if(j<0)break;next.unshift(entries.slice(j,last));last=j}if(last===0&&next.length===K)groups=next}
 }
 return groups.map(items=>({items,scale:geometry.scale,height:geometry.compartmentHeight,gap:geometry.gap}));
}

function drawShelf(){
 const oldRects=new Map([...shelf.querySelectorAll('.book')].map(el=>[el.dataset.bookId,el.getBoundingClientRect()])); 
 const list=current();$('readCount').textContent=books.filter(b=>b.read).length;$('totalCount').textContent=books.length;$('shelfNote').textContent=list.length+' '+(list.length===1?'book':'books')+' · '+(sort.value==='size'?'Sorted by size':sort.value==='added'?'Recently added':sort.value==='title'?'Sorted by title':'Sorted by author');
 // Geometry depends on the physical cabinet width and FULL collection, never the filtered result.
 const styles=getComputedStyle(shelf),available=Math.max(1,shelf.clientWidth-parseFloat(styles.paddingLeft)-parseFloat(styles.paddingRight)-4);
 const geom=shelfGeometry(available,books);
 shelf.style.setProperty('--book-gap',geom.gap+'px');
 shelf.replaceChildren();
 const rows=packRows(list,geom);
 if(!rows.length){const row=document.createElement('div');row.className='row-shelf';row.style.height=geom.compartmentHeight+'px';const empty=document.createElement('div');empty.className='empty';empty.innerHTML='<div>No books in this view.</div><button class="btn secondary">Add a book</button>';empty.querySelector('button').onclick=()=>openAdd();row.append(empty);shelf.append(row);return}
 rows.forEach(({items,height,scale})=>{const row=document.createElement('div');row.className='row-shelf';row.style.height=height+'px';for(const {b,h,r} of items){const el=document.createElement('button');el.className='book';el.dataset.bookId=b.id;el.style.width=(r*scale)+'px';el.style.height=(h*scale)+'px';el.setAttribute('aria-label',b.title+' by '+b.author);el.title=b.title+' — '+b.author+' · '+heightOf(b)+' cm';const img=document.createElement('img');img.src=b.img;img.alt=b.title;el.append(img);el.onclick=()=>openDetail(b.id);row.append(el)}shelf.append(row)})
 if(oldRects.size&&!matchMedia('(prefers-reduced-motion: reduce)').matches){for(const el of shelf.querySelectorAll('.book')){const old=oldRects.get(el.dataset.bookId),now=el.getBoundingClientRect();if(old){const dx=old.x-now.x,dy=old.y-now.y;if(Math.abs(dx)+Math.abs(dy)>1)el.animate([{transform:'translate('+dx+'px,'+dy+'px)',opacity:.65},{transform:'translate(0,0)',opacity:1}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'})}else el.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:210,easing:'ease-out'})}}
}

function openManual(prefill={}){ $('bookForm').reset(); uploadData=null;uploadRatio=0;$('uploadLabel').classList.remove('has');$('uploadImage').removeAttribute('src');$('uploadText').innerHTML='Upload spine photo<small>JPG, PNG or WebP · tall, narrow image</small>';$('addError').textContent='';$('title').value=prefill.title||'';$('author').value=prefill.author||'';$('heightCm').value=prefill.heightCm||21;show($('addDialog'))}
function openDetail(id){selected=id;const b=books.find(x=>x.id===id);if(!b)return;$('detailImg').src=b.img;$('detailImg').alt=b.title+' spine';$('detailTitle').textContent=b.title;$('detailAuthor').textContent=b.author;$('detailStatus').textContent=(b.read?'Read':'To read')+' · '+heightOf(b)+' cm tall';$('detailHeight').value=heightOf(b);$('toggleRead').textContent=b.read?'Mark to read':'Mark as read';$('detailCredit').textContent=(b.credit||(b.source==='stack2026'?'Photographed spine · Shagil Muzhappilangad (CC BY-SA 4.0)':b.source==='roald'?'Photographed spine · solarisgirl (CC BY-SA 2.0)':'User-uploaded spine'))+' · '+(b.sizeConfidence==='documented'?'documented edition height; thickness from photo':b.sizeConfidence==='user'?'user-confirmed height':b.sizeConfidence==='reference'?'reference edition height; edition match not confirmed':'estimated height');for(const [id,url] of [['detailSource',b.sourcePage],['detailDimSource',b.dimensionUrl]]){const a=$(id);a.hidden=!url;if(url&&url.startsWith("https://"))a.href=url;else a.removeAttribute('href')};show($('detailDialog'))}
$('saveHeight').onclick=()=>{const h=Number($('detailHeight').value);if(!Number.isFinite(h)||h<8||h>45){toast('Enter a height between 8 and 45 cm');return}if(save(books.map(b=>b.id===selected?{...b,heightCm:h,sizeConfidence:'user'}:b))){drawShelf();openDetail(selected);toast('Book size updated')}};
$('toggleRead').onclick=()=>{let b=books.find(x=>x.id===selected);if(b&&save(books.map(x=>x.id===selected?{...x,read:!x.read}:x))){drawShelf();openDetail(selected);toast('Reading status updated')}};
$('removeBook').onclick=()=>{if(save(books.filter(x=>x.id!==selected))){$('detailDialog').close();drawShelf();toast('Book removed')}};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',x===b?'true':'false')});drawShelf()});
let lightsOn=true;try{lightsOn=localStorage.getItem('spine-lights')!=='off'}catch{}
function applyLights(){document.querySelector('.shelf-stage').classList.toggle('lights-off',!lightsOn);$('lightingToggle').setAttribute('aria-pressed',String(lightsOn));$('lightingToggle').querySelector('span').textContent=lightsOn?'Lights on':'Lights off'}
$('lightingToggle').onclick=()=>{lightsOn=!lightsOn;applyLights();try{localStorage.setItem('spine-lights',lightsOn?'on':'off')}catch{}};
applyLights();
const demoIds=()=>new Set(demoBooks.map(b=>b.id));
function updateLibraryInfo(){const count=books.filter(b=>demoIds().has(b.id)).length;$('libraryInfo').textContent=books.length+' books · '+count+' demo books · '+(hasBackend?'Cloudflare D1 database':'Offline device storage');$('removeDemo').disabled=!count;$('restoreDemo').disabled=count===demoBooks.length}
$('libraryManage').onclick=()=>{updateLibraryInfo();show($('libraryDialog'))};
$('removeDemo').onclick=()=>{if(save(books.filter(b=>!demoIds().has(b.id)))){drawShelf();updateLibraryInfo();toast('Demo books removed')}};
$('restoreDemo').onclick=()=>{const additions=demoBooks.filter(b=>!duplicate(b));if(save([...books,...additions])){drawShelf();updateLibraryInfo();toast('Demo books restored')}};
sort.onchange=drawShelf;$('language').onchange=()=>{languageFilter=$('language').value;drawShelf()};$('credits').onclick=()=>show($('creditDialog'));
document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{if(b.dataset.action==='add')openAdd();else if(b.dataset.action==='video')openVideo();else window.scrollTo({top:0,behavior:'smooth'})});
$('findSpine').onclick=()=>{let q=($('title').value+' '+$('author').value+' book spine photo').trim();window.open('https://www.google.com/search?tbm=isch&q='+encodeURIComponent(q),'_blank','noopener,noreferrer')};
$('spineFile').onchange=async()=>{uploadData=null;let file=$('spineFile').files[0];$('addError').textContent='';if(!file)return;try{if(file.size>15*1024*1024)throw Error('Choose an image smaller than 15 MB.'); const url=URL.createObjectURL(file);const img=new Image();try{img.src=url;await img.decode();if(img.width/img.height>.75||img.width/img.height<.02)throw Error('Choose a tall, narrow crop of the actual spine, not the front cover.');uploadRatio=img.width/img.height;let c=document.createElement('canvas');let scale=Math.min(1,700/img.height,240/img.width);c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);c.getContext('2d').drawImage(img,0,0,c.width,c.height);uploadData=compactJPEG(c,.84);$('uploadImage').src=uploadData;$('uploadLabel').classList.add('has');$('uploadText').innerHTML='Spine photo ready<small>Tap to choose a different image</small>'}finally{URL.revokeObjectURL(url)}}catch(e){$('addError').textContent=e.message||'Cannot read image';$('spineFile').value='';$('uploadLabel').classList.remove('has')}};
$('bookForm').onsubmit=e=>{e.preventDefault();const title=$('title').value.trim(),author=$('author').value.trim();if(!title||!author||!uploadData){$('addError').textContent='Enter the title, author and a valid spine photo.';return}const book={id:globalThis.crypto?.randomUUID?.()||('book-'+Date.now()),title,author,img:uploadData,ratio:uploadRatio,heightCm:Number($('heightCm').value)||21,sizeConfidence:'user',read:$('status').value==='read',source:'user'};if(save([book,...books])){$('addDialog').close();filter='all';languageFilter='all';$('language').value='all';document.querySelectorAll('[data-filter]').forEach(b=>{const active=b.dataset.filter==='all';b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});drawShelf();toast('Added to your bookshelf')}};
// Search: one user-initiated lookup, with explicit image and dimension provenance.
let catalog=[],lookupEpoch=0;
const catalogReady=fetch('catalog-v3.json').then(r=>{if(!r.ok)throw Error('No index');return r.json()}).then(x=>catalog=x).catch(()=>[]);
const normalize=s=>normalizedText(s);
const digits=s=>bnDigits(s).replace(/[^0-9Xx]/g,'').toUpperCase();
const isISBN=s=>/^(?:\d{9}[\dX]|\d{13})$/.test(bnDigits(s).replace(/[\s-]/g,'').toUpperCase());
const clean=s=>{let doc=new DOMParser().parseFromString(String(s||''),'text/html');return doc.body.textContent.trim()};
const https=u=>typeof u==='string'&&u.startsWith('https://');
function exactTitle(a,b){return normalize(a)===normalize(b)}
function titleAndAuthorMatch(q,b){
 const x=normalize(q),t=normalize(b.title),a=normalize(b.author);
 return x===t||x===t+' '+a||x===a+' '+t||(isISBN(q)&&digits(b.isbn)===digits(q));
}
function duplicate(b){return books.some(x=>x.id===b.id||(exactTitle(x.title,b.title)&&exactTitle(x.author,b.author)))}
function setLookup(text,loading=false){$('lookupStatus').textContent=text;$('lookupStatus').classList.toggle('loading',loading)}
function addFound(b,notice){if(!String(b.author||'').trim()){toast('Confirm the author before adding');openCrop(b);return false}if(duplicate(b)){toast('Already on your bookshelf');return false}const next={...b,id:b.id||('online-'+Date.now()),read:true};if(save([next,...books])){if($('searchDialog').open)$('searchDialog').close();filter='all';languageFilter='all';$('language').value='all';sort.value='size';document.querySelectorAll('[data-filter]').forEach(x=>{const active=x.dataset.filter==='all';x.classList.toggle('active',active);x.setAttribute('aria-pressed',String(active))});drawShelf();$('homeQuery').value='';window.scrollTo({top:0,behavior:'smooth'});toast(notice||'Original spine added');return true}return false}
function openAdd(q=''){$('lookupResults').replaceChildren();$('lookupQuery').value=q;setLookup('Search any English or বাংলা book title or ISBN. Verified editions add automatically.');show($('searchDialog'));if(q.trim())lookup(q.trim())}
$('homeSearch').onsubmit=e=>{e.preventDefault();let q=$('homeQuery').value.trim();if(q)openAdd(q)};
$('lookupForm').onsubmit=e=>{e.preventDefault();lookup($('lookupQuery').value.trim())};
document.querySelectorAll('[data-query]').forEach(x=>x.onclick=()=>{$('lookupQuery').value=x.dataset.query;lookup(x.dataset.query)});
$('manualAdd').onclick=()=>openCrop({title:$('lookupQuery').value});
$('searchDialog').addEventListener('close',()=>{lookupEpoch++;$('lookupButton').disabled=false});
async function timedFetch(url,ms=9000){const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),ms);try{const response=await fetch(url,{signal:ctrl.signal,credentials:'omit'});if(!response.ok)throw Error('HTTP '+response.status);return response}finally{clearTimeout(timer)}}
async function jsonGet(url,ms=8500){let j;if(hasBackend&&url.startsWith('https://')){try{j=await LibraryAPI.proxy(url,ms)}catch(e){if(e.status===429)throw e}}if(!j){const response=await timedFetch(url,ms);j=await response.json()}if(j.error)throw Error(j.error.info||j.error||'Search unavailable');return j}
async function loadImageBitmap(url,crop){
 // CORS-safe downloaded image data is stored locally, so the canvas video can still export.
 let response;try{response=await timedFetch(url,10000)}catch(e){if(url.startsWith('https://upload.wikimedia.org/wikipedia/commons/'))response=await timedFetch('/api/spine-image?'+new URLSearchParams({url}),10000);else throw e}const blob=await response.blob();
 if(blob.size>18*1024*1024)throw Error('Image exceeds download limit');
 if(!blob.type.startsWith('image/'))throw Error('Not an image');
 let temp=URL.createObjectURL(blob);
 try{let img=new Image();img.src=temp;await img.decode();let [x,y,w,h]=crop||[0,0,1,1];let sx=img.naturalWidth*x,sy=img.naturalHeight*y,sw=img.naturalWidth*w,sh=img.naturalHeight*h;const ratio=sw/sh;if(ratio>.75||ratio<.02)throw Error('Not a tall spine');let scale=Math.min(1,750/sh,230/sw);const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));canvas.getContext('2d').drawImage(img,sx,sy,sw,sh,0,0,canvas.width,canvas.height);return {img:compactJPEG(canvas,.89),ratio}}finally{URL.revokeObjectURL(temp)}
}
function parseHeight(str){
 if(!str)return null;
 let s=String(str).toLowerCase();
 if(!/(?:cm|mm|inch|inches|\bin\b|")/.test(s))return null;
 let nums=(s.match(/\d+(?:\.\d+)?/g)||[]).map(Number);
 if(!nums.length)return null;
 const unit=/\bmm\b/.test(s)?.1:/inch|\bin\b|"/.test(s)?2.54:1;
 let height=Math.max(...nums)*unit;
 if(height<8||height>45)return null;
 return Math.round(height*10)/10
}
async function openLibrarySearch(q){
 let u='https://openlibrary.org/search.json?'+new URLSearchParams({q:isISBN(q)?'isbn:'+digits(q):q,fields:'key,title,author_name,first_publish_year,edition_key',limit:'8',lang:bangla(q)?'bn':'en'});
 let data=await jsonGet(u);
 let docs=(data.docs||[]).filter(x=>x.title&&x.key?.startsWith('/works/')).map(x=>({...x,author:(x.author_name||[]).join(', ')}));
 if(!docs.length)return {docs:[],reference:null};
 let best=docs.find(x=>titleAndAuthorMatch(q,x))||docs[0];
 let ref=null;
 try{
  let editionData;
  if(isISBN(q))editionData={entries:[await jsonGet('https://openlibrary.org/isbn/'+digits(q)+'.json',6500)]};
  else editionData=await jsonGet('https://openlibrary.org'+best.key+'/editions.json?limit=20',6500);
  const entries=(editionData.entries||[]).filter(e=>parseHeight(e.physical_dimensions||e.pagination));
  const sorted=entries.sort((a,b)=>(b.languages?.some(l=>l.key==='/languages/eng')?1:0)-(a.languages?.some(l=>l.key==='/languages/eng')?1:0));
  const ed=sorted[0];
  if(ed){let height=parseHeight(ed.physical_dimensions||ed.pagination);ref={title:best.title,author:best.author,heightCm:height,isbn:ed.isbn_13?.[0]||ed.isbn_10?.[0]||null,editionLabel:[ed.publishers?.[0],ed.publish_date,ed.physical_format].filter(Boolean).join(' · '),dimensionUrl:'https://openlibrary.org'+ed.key,physicalDimensions:ed.physical_dimensions||ed.pagination,sizeConfidence:'reference'}}
 }catch{}
 return {docs,reference:ref}
}
function matchImageMetadata(needle,text){
 const q=normalize(needle),t=normalize(text);
 if(q.length<4)return false;
 const titlePresent=t.includes(q)&&(/\bspine\b/.test(t)||/\bbookspine\b/.test(t));
 return titlePresent&&!/\b(book spines|bookshelf|spines of books|book stack|stack of books|spine poetry)\b/.test(t)
}
function licenseAllowed(v){return /^(?:cc[ -]?0|pdm|public domain|cc[ -]?by(?:[ -]?sa)?(?:[ -]|$)|attribution(?:[ -]sharealike)?(?:[ -]|$))/i.test(String(v||'').trim())&&!/(?:\bnd\b|noncommercial|\bnc\b)/i.test(String(v||''))}
async function commonsSearch(q){
 const u='https://commons.wikimedia.org/w/api.php?'+new URLSearchParams({action:'query',generator:'search',gsrsearch:'"'+q.replace(/"/g,'')+'" spine',gsrnamespace:'6',gsrlimit:'8',prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'400',format:'json',formatversion:'2',origin:'*'});
 let j=await jsonGet(u);
 return (j.query?.pages||[]).flatMap(p=>{
  const i=p.imageinfo?.[0];if(!i||!i.width||!i.height||i.width/i.height>.32||i.width/i.height<.025||!/^image\/(jpeg|png|webp)$/i.test(i.mime||''))return [];
  const meta=i.extmetadata||{},description=clean(meta.ImageDescription?.value),name=clean(p.title),text=name+' '+description;
  const lic=clean(meta.LicenseShortName?.value);if(!licenseAllowed(lic)||!matchImageMetadata(q,text)||!https(i.url)||!https(i.descriptionurl))return [];
  return [{key:'commons-'+p.pageid,img:i.thumburl||i.url,originalPhoto:i.size>12e6?(i.thumburl||i.url):i.url,ratio:i.width/i.height,sourcePage:i.descriptionurl,credit:[clean(meta.Artist?.value)||'Wikimedia Commons',lic].join(' · '),licenseUrl:meta.LicenseUrl?.value,metadata:text,provider:'Wikimedia Commons'}]
 })
}
async function openverseSearch(q){
 const u='https://api.openverse.org/v1/images/?'+new URLSearchParams({q:'"'+q.replace(/"/g,'')+'" spine',aspect_ratio:'tall',page_size:'12',license:'cc0,pdm,by,by-sa'});
 let data=await jsonGet(u);
 return (data.results||[]).flatMap(i=>{let text=(i.title||'')+' '+(i.tags||[]).map(t=>t.name).join(' ');if(!i.width||!i.height||i.width/i.height>.32||i.width/i.height<.025||!matchImageMetadata(q,text)||!https(i.url)||!https(i.foreign_landing_url))return [];return [{key:'openverse-'+i.id,img:i.thumbnail||i.url,originalPhoto:i.url,ratio:i.width/i.height,sourcePage:i.foreign_landing_url,credit:(i.creator||'Openverse source')+' · '+(i.license||'')+' '+(i.license_version||''),licenseUrl:i.license_url,metadata:text,provider:'Openverse'}]})
}
function addLink(container,label,url){if(!https(url))return;let a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.textContent=label;container.append(a)}
function node(tag,cls,text){let e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function resultCard(candidate,{online=false,reference=null}={}){
 const card=node('article','result');const img=node('img','result-img');img.src=candidate.img;img.alt=(candidate.title||'Book')+' photographed spine';img.onerror=()=>{img.alt='Image unavailable'};card.append(img);
 const body=node('div','result-body');body.append(node('h3','',candidate.title),node('p','',candidate.author||'Author not confirmed'));
 let conf=candidate.sizeConfidence||(reference?'reference':'estimated');
 let height=candidate.heightCm||reference?.heightCm||21;
 let sizeMsg=conf==='documented'?'Documented height for photographed edition: '+height+' cm':conf==='reference'?'Reference edition: '+height+' cm. Confirm your edition.':'Height not verified. Enter the measured book height.';
 body.append(node('p','',sizeMsg));if(candidate.editionLabel||reference?.editionLabel)body.append(node('p','',candidate.editionLabel||reference.editionLabel));
 if(online)body.append(node('p','','Online image candidate · check that this is the correct spine and edition.'));
 else body.append(node('p','','Real photographed spine · indexed source'));
 const links=node('div','result-source');addLink(links,'Spine source',candidate.sourcePage);addLink(links,'Size source',candidate.dimensionUrl||reference?.dimensionUrl);body.append(links);
 if(duplicate(candidate)){const msg=node('p','','Already in your bookshelf');body.append(msg);card.append(body);return card}
 const controls=node('div','result-controls');const wrapper=node('div');let label=node('label','','Height (cm)'),input=node('input','sizefield');input.type='number';input.min='8';input.max='45';input.step='.1';input.value=height;input.setAttribute('aria-label',candidate.title+' height in centimeters');wrapper.append(label,input);
 const btn=node('button','btn primary',online?'Confirm & add':'Add to shelf');btn.type='button';btn.onclick=async()=>{let h=Number(input.value);if(!Number.isFinite(h)||h<8||h>45){toast('Enter a valid book height');return}btn.disabled=true;btn.textContent='Adding…';let b={...candidate,heightCm:h,read:true,sizeConfidence:conf==='documented'&&h===height?'documented':conf==='reference'&&h===height?'reference':'user',dimensionUrl:candidate.dimensionUrl||reference?.dimensionUrl||null};
  try {if(online){const data=await loadImageBitmap(candidate.originalPhoto);b={...b,...data,id:'online-'+Date.now(),source:'online-spine'}}if(!addFound(b,'Original spine added')){btn.disabled=false;btn.textContent='Add to shelf'}}catch(e){toast('Image download failed. Use its source link to download and upload the spine.');btn.disabled=false;btn.textContent='Confirm & add'}
 };
 controls.append(wrapper,btn);body.append(controls);card.append(body);return card
}
function metadataRow(d,reference){const row=node('div','metadata-row');const v=node('div');v.append(node('h3','',d.title),node('p','',d.author||'Author not found'));if(reference&&exactTitle(reference.title,d.title))v.append(node('p','',reference.heightCm+' cm · reference edition'));const b=node('button','btn secondary','Upload spine');b.onclick=()=>openManual({title:d.title,author:d.author,heightCm:reference&&exactTitle(reference.title,d.title)?reference.heightCm:21});row.append(v,b);return row}
// Unicode-aware and locale-aware discovery. Catalog is a cache, not a search boundary.
const bangla=s=>/[\u0980-\u09ff]/.test(s||"");
const bnDigits=s=>String(s||'').replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x9e6));
const normalizedText=s=>bnDigits(s).normalize('NFC').replace(/[\u200c\u200d\uFEFF]/g,'').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
const titleContains=(a,b)=>{a=normalizedText(a);b=normalizedText(b);return b.length>=2&&a.includes(b)};
const SPINE_WORDS=/(?:\bspines?\b|\bbookspine\b|\bbook[- ]?jacket\b|\bdust jacket\b|\bwrap[- ]?around\b|\bfull cover\b|\bcover spread\b|\bfront and back cover\b|স্পাইন|বইয়ের পিঠ|বইয়ের পিঠ|বইয়ের মেরুদণ্ড|বইয়ের মেরুদণ্ড|বাঁধাই)/iu;
const isSpineText=s=>SPINE_WORDS.test(s||'');
const queryLabel=(q)=>bangla(q)?'বাংলা ও English sources':'international book and image sources';
function sourceQuery(title,kind='spine'){return title+(kind==='bn'?' স্পাইন বইয়ের পিঠ':kind==='jacket'?' book jacket full cover spine':' book spine')}
function mergeDocuments(a){const out=[];for(let d of a){if(!d.title)continue;let old=out.find(x=>exactTitle(x.title,d.title)&&(!x.author||!d.author||exactTitle(x.author,d.author)));if(old){if(!old.author)old.author=d.author;old.aliases=[...new Set([...(old.aliases||[]),...(d.aliases||[])])]}else out.push(d)}return out}
function rankDoc(d,q){return (exactTitle(d.title,q)?20:0)+(d.aliases||[]).some(t=>exactTitle(t,q))*18+(titleContains(d.title,q)?6:0)+(d.author?2:0)+(d.isbn&&isISBN(q)&&digits(d.isbn)===digits(q)?45:0)+(d.bookVerified?6:0)}
function apiURL(root,p){return root+'?'+new URLSearchParams(p)}
async function archiveBookSearch(q){
 const safe=q.replace(/["\\]/g,' ').trim();
 const query=isISBN(q)?'isbn:'+digits(q):'title:"'+safe+'"';
 const url=apiURL('https://archive.org/advancedsearch.php',{q:query+' AND mediatype:texts','fl[]':'identifier,title,creator,isbn,language,publicdate',rows:'8',output:'json'});
 // Archive needs independent repeated fl parameters.
 const request=new URL(url);request.searchParams.delete('fl[]');['identifier','title','creator','isbn','language','publicdate'].forEach(x=>request.searchParams.append('fl[]',x));
 const j=await jsonGet(request.href,7800);
 return (j.response?.docs||[]).filter(x=>x.title&&x.identifier&&x.creator).map(x=>({title:Array.isArray(x.title)?x.title[0]:x.title,author:Array.isArray(x.creator)?x.creator.join(', '):x.creator,isbn:Array.isArray(x.isbn)?x.isbn[0]:x.isbn,sourcePage:'https://archive.org/details/'+encodeURIComponent(x.identifier),provider:'Internet Archive',archiveId:x.identifier}));
}
async function wikidataBookSearch(q){
 if(isISBN(q))return [];
 const lang=bangla(q)?'bn':'en',base='https://www.wikidata.org/w/api.php';
 const search=await jsonGet(apiURL(base,{action:'wbsearchentities',search:q,language:lang,uselang:lang,limit:'7',format:'json',origin:'*'}),6500);
 let ids=(search.search||[]).map(x=>x.id).filter(x=>/^Q\d+$/.test(x));if(bangla(q)){try{const wiki=await jsonGet(apiURL('https://bn.wikipedia.org/w/api.php',{action:'query',titles:q,redirects:'1',prop:'pageprops',ppprop:'wikibase_item',format:'json',formatversion:'2',origin:'*'}),3500);const id=wiki.query?.pages?.[0]?.pageprops?.wikibase_item;if(/^Q\d+$/.test(id||''))ids=[...new Set([id,...ids])]}catch{}}if(!ids.length)return [];
 const details=await jsonGet(apiURL(base,{action:'wbgetentities',ids:ids.join('|'),props:'labels|aliases|claims|descriptions',languages:'bn|en',format:'json',origin:'*'}),7000);
 const getValues=(e,p)=>(e.claims?.[p]||[]).map(x=>x.mainsnak?.datavalue?.value).filter(Boolean);
 // Written works identify their author with P50. Film directors are not authors.
 const entityList=Object.values(details.entities||{}).filter(e=>getValues(e,'P50').length&&[e.labels?.bn?.value,e.labels?.en?.value,...Object.values(e.aliases||{}).flat().map(x=>x.value)].filter(Boolean).some(v=>exactTitle(v,q)||titleContains(v,q)));
 const authors=[...new Set(entityList.flatMap(e=>getValues(e,'P50').map(x=>x.id)).filter(x=>/^Q\d+$/.test(x)))];
 let authorData={};
 if(authors.length){const res=await jsonGet(apiURL(base,{action:'wbgetentities',ids:authors.join('|'),props:'labels',languages:'bn|en',format:'json',origin:'*'}),7000).catch(()=>({}));authorData=res.entities||{}}
 return entityList.map(e=>{const title=e.labels?.[lang]?.value||e.labels?.en?.value||q;const alias=[e.labels?.en?.value,e.labels?.bn?.value,...Object.values(e.aliases||{}).flat().map(x=>x.value)].filter(Boolean);return {title,author:getValues(e,'P50').map(x=>authorData[x.id]?.labels?.[lang]?.value||authorData[x.id]?.labels?.en?.value).filter(Boolean).join(', '),aliases:[...new Set(alias)],sourcePage:'https://www.wikidata.org/wiki/'+e.id,provider:'Wikidata',bookVerified:true}})
}
async function googleBookSearch(q){
 const url=apiURL('https://www.googleapis.com/books/v1/volumes',{q:isISBN(q)?'isbn:'+digits(q):q,maxResults:'8',...(bangla(q)?{langRestrict:'bn'}:{})});
 const j=await jsonGet(url,6500);
 return (j.items||[]).flatMap(v=>{const i=v.volumeInfo;if(!i?.title)return [];return [{title:i.title,author:(i.authors||[]).join(', '),provider:'Google Books',sourcePage:'https://books.google.com/books?id='+encodeURIComponent(v.id),isbn:i.industryIdentifiers?.find(x=>x.type==='ISBN_13')?.identifier}]})
}
async function archiveSpineSearch(docs,q){
 // Only explicitly named spine/jacket image files, not text scans or cover replacements.
 const candidates=docs.filter(x=>x.archiveId&&(exactTitle(x.title,q)||titleContains(x.title,q))).slice(0,3);
 const settled=await Promise.allSettled(candidates.map(async d=>{const j=await jsonGet('https://archive.org/metadata/'+encodeURIComponent(d.archiveId),6500);if(j.metadata?.access-restricted-item==='true')return [];
 return (j.files||[]).filter(f=>/\.(?:jpe?g|png|webp)$/i.test(f.name)&&isSpineText(f.name)&&Number(f.size||0)<15000000&&!f.private).slice(0,5).map(f=>({title:d.title,author:d.author,key:'archive-'+d.archiveId+'-'+f.name,img:'https://archive.org/download/'+encodeURIComponent(d.archiveId)+'/'+f.name.split('/').map(encodeURIComponent).join('/'),originalPhoto:'https://archive.org/download/'+encodeURIComponent(d.archiveId)+'/'+f.name.split('/').map(encodeURIComponent).join('/'),sourcePage:d.sourcePage,provider:'Internet Archive',credit:'Archive image · verify rights and edition',metadata:d.title+' '+f.name,requiresCrop:true,rightsUnverified:true}))}));
 return settled.flatMap(x=>x.status==='fulfilled'?x.value:[])
}
async function commonsBroad(q,kind='spine'){
 const params={action:'query',generator:'search',gsrsearch:sourceQuery(q,kind),gsrnamespace:'6',gsrlimit:'18',prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'400',format:'json',formatversion:'2',origin:'*'};
 const j=await jsonGet(apiURL('https://commons.wikimedia.org/w/api.php',params),7500);
 return (j.query?.pages||[]).flatMap(p=>{const i=p.imageinfo?.[0];if(!i||!i.width||!i.height||!/^image\/(jpeg|png|webp)$/i.test(i.mime||''))return [];const m=i.extmetadata||{},meta=clean(p.title)+' '+clean(m.ImageDescription?.value)+' '+clean(m.ObjectName?.value),lic=clean(m.LicenseShortName?.value);
 if(!licenseAllowed(lic)||!titleContains(meta,q)||!isSpineText(meta)||!https(i.url)||!https(i.descriptionurl))return [];
 const ratio=i.width/i.height,spineOnly=ratio>=.025&&ratio<=.34&&/spine|স্পাইন|পিঠ/i.test(meta)&&!/stack|bookshelf|spines of|book spines/i.test(meta);
 return [{key:'commons-'+p.pageid,img:i.thumburl||i.url,originalPhoto:i.size>15000000?(i.thumburl||i.url):i.url,ratio,sourcePage:i.descriptionurl,credit:[clean(m.Artist?.value)||'Wikimedia Commons',lic].join(' · '),licenseUrl:m.LicenseUrl?.value,metadata:meta,provider:'Wikimedia Commons',requiresCrop:!spineOnly}]})
}
async function openverseBroad(q,kind='spine'){
 const j=await jsonGet(apiURL('https://api.openverse.org/v1/images/',{q:sourceQuery(q,kind),page_size:'20',license:'cc0,pdm,by,by-sa'}),7500);
 return (j.results||[]).flatMap(i=>{const meta=(i.title||'')+' '+(i.tags||[]).map(t=>t.name).join(' ');if(!i.width||!i.height||!titleContains(meta,q)||!isSpineText(meta)||!https(i.url)||!https(i.foreign_landing_url))return [];const ratio=i.width/i.height;return [{key:'openverse-'+i.id,img:i.thumbnail||i.url,originalPhoto:i.url,ratio,sourcePage:i.foreign_landing_url,credit:(i.creator||'Openverse source')+' · '+i.license+' '+i.license_version,licenseUrl:i.license_url,metadata:meta,provider:'Openverse',requiresCrop:ratio>.34||ratio<.025}]})
}
let webSearchStatus=null;
async function searchWebAPI(q){
 if(location.protocol==='file:')return [];
 if(webSearchStatus===false)return [];
 try{
 const u=apiURL('/api/spine-search',{q:sourceQuery(q,bangla(q)?'bn':'spine')});
 const j=await jsonGet(u,10000);webSearchStatus=j.configured===true;if(!webSearchStatus)return [];
 return (j.results||[]).flatMap(i=>{const meta=i.title||'';if(!https(i.originalPhoto)||!https(i.sourcePage)||!i.img)return [];const ratio=i.width&&i.height?i.width/i.height:0;
 // A broad web hit is a suggestion, never proof of an exact edition.
 if(!isSpineText(meta)&&!(ratio>.025&&ratio<.40))return [];
 return [{...i,title:undefined,metadata:meta,ratio,requiresCrop:true,rightsUnverified:true,provider:'Web image search',credit:'Web image · check source rights'}]})
 }catch{webSearchStatus=null;return []}
}
function externalSearchRow(q,book){const row=node('section','web-fallback');row.append(node('h3','',bangla(q)?'আরও খুঁজুন · Search the web':'Search beyond the image indexes'),node('p','',bangla(q)?'আসল স্পাইন না পেলে নিচের image search খুলে ছবি এনে crop করুন।':'Open broader image results, or import an actual spine photo or wraparound jacket. Front covers are not substituted.'));const links=node('div','web-links');
 for(const [label,url] of [['Google Images','https://www.google.com/search?tbm=isch&q='+encodeURIComponent(q+' book spine '+(bangla(q)?'স্পাইন মলাট':''))],['Bing Images','https://www.bing.com/images/search?q='+encodeURIComponent(q+' book spine')],...(bangla(q)?[['Rokomari','https://www.rokomari.com/search?term='+encodeURIComponent(q)]]:[])]){const a=node('a','btn secondary',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a)}
 const hint=node('p','',webSearchStatus===true?'General web image search is enabled. Confirm the actual spine and edition.':'Automatic general-web image search needs an image-search API key on the optional server. Public sources remain available.');row.append(hint);const b=node('button','btn primary','Import online image');b.onclick=()=>openCrop({title:book?.title||q,author:book?.author||'',heightCm:book?.heightCm||21});links.append(b);row.append(links);return row}
function metadataRowV4(d,ref){const row=node('div','metadata-row');const v=node('div');v.append(node('h3','',d.title),node('p','',[(d.author||'Author not confirmed'),d.provider].filter(Boolean).join(' · ')));if(ref&&exactTitle(ref.title,d.title))v.append(node('p','',ref.heightCm+' cm · reference edition'));addLink(v,'Book information',d.sourcePage);const b=node('button','btn secondary','Find / import spine');b.onclick=()=>openCrop({title:d.title,author:d.author,heightCm:ref&&exactTitle(ref.title,d.title)?ref.heightCm:21});row.append(v,b);return row}
async function lookupV4(q){
 if(!q||normalizedText(q).length<2){setLookup('Enter a book title or ISBN.');return}
 const epoch=++lookupEpoch,results=$('lookupResults');results.replaceChildren();$('lookupButton').disabled=true;
 setLookup(bangla(q)?'বাংলা ও English book sources-এ খোঁজা হচ্ছে…':'Searching live book and image sources…',true);
 await catalogReady;if(epoch!==lookupEpoch)return;
 const matches=catalog.filter(x=>titleAndAuthorMatch(q,x)||titleContains(x.title,q)).sort((a,b)=>Number(titleAndAuthorMatch(q,b))-Number(titleAndAuthorMatch(q,a))).slice(0,6);
 const exact=matches.find(x=>titleAndAuthorMatch(q,x)&&x.sizeConfidence==='documented'&&!duplicate(x));
 if(exact){setLookup('Exact documented edition found. Downloading original spine…',true);let b={...exact};try{if(exact.originalPhoto&&exact.crop)b={...b,...await loadImageBitmap(exact.originalPhoto,exact.crop),downloadedFromSource:true}}catch{}if(epoch!==lookupEpoch)return;if(addFound(b,b.downloadedFromSource?'Original spine downloaded and added · '+b.heightCm+' cm':'Verified indexed spine added · '+b.heightCm+' cm'))return}
 const metaP=Promise.allSettled([openLibrarySearch(q),archiveBookSearch(q),wikidataBookSearch(q),googleBookSearch(q)]);
 const imageP=Promise.allSettled(isISBN(q)?[]:[commonsBroad(q),openverseBroad(q),searchWebAPI(q),...(bangla(q)?[commonsBroad(q,'bn'),openverseBroad(q,'bn')]:[])]);
 if(matches.length){results.append(node('div','lookup-divider','Cached real spine matches'));for(const b of matches)results.append(resultCard(b))}
 const quickFallback=externalSearchRow(q,null);results.append(quickFallback);
 let meta=await metaP;if(epoch!==lookupEpoch)return;
 const ol=meta[0].status==='fulfilled'?meta[0].value:{docs:[],reference:null};const ref=ol.reference;
 const docs=mergeDocuments([...(ol.docs||[]).map(x=>({...x,provider:'Open Library',sourcePage:'https://openlibrary.org'+x.key})),...meta.slice(1).flatMap(x=>x.status==='fulfilled'?x.value:[])]).sort((a,b)=>rankDoc(b,q)-rankDoc(a,q));
 const best=docs[0]||null;
 if(docs.length){results.append(node('div','lookup-divider',bangla(q)?'বইয়ের তথ্য পাওয়া গেছে · Book matches':'Book matches'));for(const doc of docs.slice(0,4))results.append(metadataRowV4(doc,ref))}
 const names=[...new Set([best?.title,...(best?.aliases||[])].filter(x=>x&&normalizedText(x)!==normalizedText(q)))].slice(0,3);
 const moreP=Promise.allSettled([...names.flatMap(t=>[commonsBroad(t),openverseBroad(t),searchWebAPI(t)]),archiveSpineSearch(docs,q),...(!isISBN(q)?[commonsBroad(q,'jacket')]:[])]);
 setLookup('Checking image sources, aliases and edition information…',true);
 const raw=[...await imageP,...await moreP];if(epoch!==lookupEpoch)return;
 const found=raw.flatMap(x=>x.status==='fulfilled'?x.value:[]).filter((x,i,a)=>a.findIndex(v=>v.originalPhoto===x.originalPhoto||v.key===x.key)===i).slice(0,16);
 const bookTitle=best?.title||q,bookAuthor=best?.author||'';
 const eligible=found.map(x=>({...x,title:x.title||bookTitle,author:x.author||bookAuthor,source:'online-spine',heightCm:ref?.heightCm||21,sizeConfidence:ref?'reference':'estimated',editionLabel:ref?.editionLabel,dimensionUrl:ref?.dimensionUrl}));
 const precise=eligible.filter(x=>!x.requiresCrop&&!x.rightsUnverified&&ref?.isbn&&digits(x.metadata).includes(digits(ref.isbn))&&ref.heightCm&&(!isISBN(q)||digits(q)===digits(ref.isbn)));
 if(precise.length===1&&!duplicate(precise[0])){setLookup('Exact edition spine found. Downloading…',true);try{const data=await loadImageBitmap(precise[0].originalPhoto);if(epoch!==lookupEpoch)return;if(addFound({...precise[0],...data,id:'online-'+Date.now(),sizeConfidence:'documented'},'Exact edition spine added · '+ref.heightCm+' cm'))return}catch{}}
 if(eligible.length){results.append(node('div','lookup-divider','Actual spine / jacket photo candidates'));for(const b of eligible)results.append(b.requiresCrop?cropCandidateCard(b):resultCard(b,{online:true,reference:ref}))}
 quickFallback.replaceWith(externalSearchRow(q,best?{...best,heightCm:ref?.heightCm}:null));
 setLookup(eligible.length||matches.length?'Review the real spine or crop the original photo. Only exact documented editions are added automatically.':(bangla(q)?'বিশ্বস্ত আসল spine image পাওয়া যায়নি। বইয়ের তথ্য বা image search থেকে ছবি import করুন।':'No verified original spine image found. Try an ISBN, alternate spelling, or import an online spine image.'));
 $('lookupButton').disabled=false
}

let cropImage=null,cropCandidate=null,cropData=null,cropRotation=0;
function cropCandidateCard(b){
 const card=node('article','result');const img=node('img','result-img');img.src=b.img;img.alt='Original photo candidate';img.loading='lazy';card.append(img);
 const body=node('div','result-body');body.append(node('h3','',b.title),node('p','',b.author||'Author not confirmed'),node('p','',b.provider+' · inspect and crop the real spine'));if(b.rightsUnverified)body.append(node('p','','Image rights and edition not verified.'));const links=node('div','result-source');addLink(links,'Original source',b.sourcePage);body.append(links);const btn=node('button','btn primary','Inspect & crop');btn.onclick=()=>openCrop(b);body.append(btn);card.append(body);return card
}
function openCrop(b={}){
 cropCandidate=b;cropImage=null;cropData=null;cropRotation=0;$('cropForm').reset();$('cropTitle').value=b.title||'';$('cropAuthor').value=b.author||'';$('cropHeight').value=b.heightCm||21;$('cropURL').value=b.originalPhoto||'';$('cropSource').value=https(b.sourcePage)?b.sourcePage:'';$('cropMessage').textContent='Choose an image file or load the image URL. Then select only the true spine.';$('cropWorkspace').hidden=true;$('cropSubmit').disabled=true;show($('cropDialog'));if(b.originalPhoto)loadCropURL()
}
async function decodeCrop(blob){
 if(!blob.type.startsWith('image/')||blob.size>18*1024*1024)throw Error('Choose an image under 18 MB.');const u=URL.createObjectURL(blob);
 try{const i=new Image();i.src=u;await i.decode();const scale=Math.min(1,1400/Math.max(i.naturalWidth,i.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*scale));c.height=Math.max(1,Math.round(i.naturalHeight*scale));c.getContext('2d').drawImage(i,0,0,c.width,c.height);cropImage=c;cropRotation=0;resetCrop();$('cropWorkspace').hidden=false;$('cropMessage').textContent='Adjust the rectangle to isolate the spine; rotate if the book is sideways.'}finally{URL.revokeObjectURL(u)}
}
async function loadCropURL(){
 let url=$('cropURL').value.trim();if(!https(url)){ $('cropMessage').textContent='Paste a direct HTTPS image URL, or choose a downloaded photo.';return}
 $('cropMessage').textContent='Downloading original image…';$('cropLoad').disabled=true;
 try{let r;try{r=await timedFetch(url,9000);}catch(e){if(cropCandidate?.proxyUrl&&url===cropCandidate.originalPhoto)r=await timedFetch(cropCandidate.proxyUrl,8500);else if(url.startsWith('https://upload.wikimedia.org/wikipedia/commons/'))r=await timedFetch('/api/spine-image?'+new URLSearchParams({url}),10000);else throw e;}await decodeCrop(await r.blob())}catch(e){$('cropMessage').textContent='The image server blocks direct downloads or the image is unavailable. Open its source, save the photo, then choose the file below.'}finally{$('cropLoad').disabled=false}
}
function resetCrop(){if(!cropImage)return;let width=cropImage.width/cropImage.height<.25?100:Math.max(5,Math.min(25,Math.round(cropImage.height*.18/cropImage.width*100)));$('cropX').value=(100-width)/2;$('cropY').value=0;$('cropW').value=width;$('cropH').value=100;$('cropConfirm').checked=false;renderCrop()}
function renderCrop(){
 if(!cropImage)return;const original=$('cropOriginal'),preview=$('cropPreview');original.width=cropImage.width;original.height=cropImage.height;let ctx=original.getContext('2d');ctx.drawImage(cropImage,0,0);
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));let x=clamp(Number($('cropX').value)/100,0,.99),y=clamp(Number($('cropY').value)/100,0,.99),w=clamp(Number($('cropW').value)/100,.01,1-x),h=clamp(Number($('cropH').value)/100,.01,1-y);const sx=x*original.width,sy=y*original.height,sw=w*original.width,sh=h*original.height;
 ctx.fillStyle='rgba(12,10,8,.59)';ctx.fillRect(0,0,original.width,sy);ctx.fillRect(0,sy,sx,sh);ctx.fillRect(sx+sw,sy,original.width-sx-sw,sh);ctx.fillRect(0,sy+sh,original.width,original.height-sy-sh);ctx.strokeStyle='#f3c271';ctx.lineWidth=Math.max(2,original.width/250);ctx.strokeRect(sx,sy,sw,sh);
 const ratio=sw/sh,scale=Math.min(1,750/sh,240/sw);preview.width=Math.max(1,Math.round(sw*scale));preview.height=Math.max(1,Math.round(sh*scale));preview.getContext('2d').drawImage(cropImage,sx,sy,sw,sh,0,0,preview.width,preview.height);
 cropData=ratio>=.02&&ratio<=.65?{img:compactJPEG(preview,.90),ratio}:null;$('cropRatio').textContent=cropData?'Spine shape ready':'Crop a tall, narrow spine (not the front cover)';$('cropSubmit').disabled=!cropData||!$('cropConfirm').checked
}
$('cropLoad').onclick=loadCropURL;
$('cropFile').onchange=async()=>{let f=$('cropFile').files[0];if(f)try{await decodeCrop(f)}catch(e){$('cropMessage').textContent=e.message}};
for(const id of ['cropX','cropY','cropW','cropH','cropConfirm'])$(id).oninput=renderCrop;
$('cropRotate').onclick=()=>{if(!cropImage)return;const c=document.createElement('canvas');c.width=cropImage.height;c.height=cropImage.width;const z=c.getContext('2d');z.translate(c.width,0);z.rotate(Math.PI/2);z.drawImage(cropImage,0,0);cropImage=c;resetCrop()};
$('cropForm').onsubmit=e=>{e.preventDefault();if(!cropData||!$('cropConfirm').checked)return;let title=$('cropTitle').value.trim(),author=$('cropAuthor').value.trim(),h=Number($('cropHeight').value);if(!title||!author||!Number.isFinite(h)||h<8||h>45)return;$('cropSubmit').disabled=true;let b={title,author,heightCm:h,...cropData,source:'user-cropped-online',sizeConfidence:'user',sourcePage:https($('cropSource').value)?$('cropSource').value:null,originalPhoto:https($('cropURL').value)?$('cropURL').value:null,credit:cropCandidate?.credit||'User-confirmed actual spine crop',dimensionUrl:cropCandidate?.dimensionUrl||null,id:'crop-'+Date.now(),read:true};if(addFound(b,'Original spine crop added'))$('cropDialog').close();else $('cropSubmit').disabled=false};

const lookup=lookupV4;
let vc=$('videoCanvas'),ctx=vc.getContext('2d'),images=new Map(),vlist=[],vrows=[],vheight=0,frame=0,startTime=0,elapsed=0,playing=false,exporting=false,recorder=null,chunks=[],videoReady=false;
const VW=540,VH=960,VIDEO_DPR=2;
vc.width=VW*VIDEO_DPR;vc.height=VH*VIDEO_DPR;
const woodImage=new Image();woodImage.src='assets/walnut.jpg';
const woodVertical=new Image();woodVertical.src='assets/walnut-vertical.jpg';
const roomImage=new Image();roomImage.src='assets/reading-room.jpg';
let videoLightsOn=true;
const VIDEO_CABINET={pad:43,rail:14,deck:15,topRail:20,bottomRail:23,top:143};
let videoPanels=[],videoSceneBottom=0,videoCredits=[];
function woodPaint(c,x,y,w,h,vertical=false,shade=''){
 if(w<=0||h<=0)return;
 c.fillStyle='#8a5d3c';c.fillRect(x,y,w,h);
 const im=vertical?woodVertical:woodImage;
 if(im.complete&&im.naturalWidth){let tw=Math.min(im.naturalWidth,Math.max(1,im.naturalWidth*w/(vertical?65:500))),th=Math.min(im.naturalHeight,Math.max(1,im.naturalHeight*h/(vertical?460:500)));c.drawImage(im,0,0,tw,th,x,y,w,h)}
 if(shade){c.fillStyle=shade;c.fillRect(x,y,w,h)}
}
function cabinetLip(c,x,y,w,h){woodPaint(c,x,y,w,h,false,'#6d432a23');const g=c.createLinearGradient(0,y,0,y+h);g.addColorStop(0,'#2c1709bb');g.addColorStop(.16,'#edc09569');g.addColorStop(.57,'#bb8c6145');g.addColorStop(.84,'#64412867');g.addColorStop(1,'#25120adb');c.fillStyle=g;c.fillRect(x,y,w,h)}
function makeVideoPanel(row,last){
 const {pad,rail,deck}=VIDEO_CABINET,sceneW=VW-pad*2,inside=sceneW-2*rail,bay=row.height,deckH=last?0:deck;
 const panel=document.createElement('canvas');panel.width=Math.ceil(sceneW*VIDEO_DPR);panel.height=Math.ceil((bay+deckH)*VIDEO_DPR);const c=panel.getContext('2d');c.scale(VIDEO_DPR,VIDEO_DPR);
 woodPaint(c,0,0,sceneW,bay+deckH,false,'#3b220d35');
 woodPaint(c,rail,0,inside,bay,false,'#3e211746');
 const glow=c.createRadialGradient(sceneW*.47,0,8,sceneW*.47,18,inside*.65);glow.addColorStop(0,'#fff0bdc4');glow.addColorStop(.22,'#ffdc995e');glow.addColorStop(.64,'#efb77116');glow.addColorStop(1,'#ffd89900');if(videoLightsOn){c.fillStyle=glow;c.fillRect(rail,0,inside,bay);}
 const depth=c.createLinearGradient(0,0,0,bay);depth.addColorStop(0,'#23110954');depth.addColorStop(.15,'#fff1c80b');depth.addColorStop(.72,'#30180719');depth.addColorStop(1,'#160b06a3');c.fillStyle=depth;c.fillRect(rail,0,inside,bay);
 let x=rail+2;
 for(const {b,h,r} of row.items){
  const iw=r*row.scale,ih=h*row.scale,y=bay-ih,img=images.get(b.id);
  c.fillStyle='#b9a18a';c.fillRect(x,y,iw,ih);
  if(img)c.drawImage(img,x,y,iw,ih);
  // Preserve spine shape and real colors; warm top falloff and contact shadow.
  const lighting=c.createLinearGradient(0,y,0,bay);lighting.addColorStop(0,'#fff2c84a');lighting.addColorStop(.26,'#ffe6b820');lighting.addColorStop(.63,'#edb77b06');lighting.addColorStop(1,'#1a0a0632');c.fillStyle=videoLightsOn?lighting:'#1e130b75';c.fillRect(x,y,iw,ih);
  c.fillStyle='#28110656';c.fillRect(x,y,Math.min(.8,iw/3),ih);c.fillStyle='#fff3d227';c.fillRect(x+iw-.5,y,.5,ih);x+=iw+row.gap
 }
 // Ambient occlusion on the recessed side walls.
 const left=c.createLinearGradient(rail,0,rail+12,0);left.addColorStop(0,'#1a0b05bb');left.addColorStop(1,'#180c0600');c.fillStyle=left;c.fillRect(rail,0,12,bay);
 const right=c.createLinearGradient(sceneW-rail-12,0,sceneW-rail,0);right.addColorStop(0,'#180c0600');right.addColorStop(1,'#180c05c6');c.fillStyle=right;c.fillRect(sceneW-rail-12,0,12,bay);
 if(!last)cabinetLip(c,rail,bay,inside,deckH);
 // Real vertical-grain side rails and recessed light fixture.
 woodPaint(c,0,0,rail,bay+deckH,true,'#51301c44');woodPaint(c,sceneW-rail,0,rail,bay+deckH,true,'#4d2d195b');
 const lg=c.createLinearGradient(0,0,rail,0);lg.addColorStop(0,'#e9bd8c55');lg.addColorStop(.44,'#8b542c21');lg.addColorStop(1,'#1b0c06b9');c.fillStyle=lg;c.fillRect(0,0,rail,bay+deckH);
 const rg=c.createLinearGradient(sceneW-rail,0,sceneW,0);rg.addColorStop(0,'#1a0e07bd');rg.addColorStop(.44,'#88553131');rg.addColorStop(1,'#c7966555');c.fillStyle=rg;c.fillRect(sceneW-rail,0,rail,bay+deckH);
 if(videoLightsOn){c.save();c.shadowColor='#ffd493';c.shadowBlur=24;c.shadowOffsetY=4;c.fillStyle='#fff4d4';c.fillRect(rail+inside*.08,4,inside*.84,3);c.shadowBlur=4;c.fillStyle='#fffde9';c.fillRect(rail+inside*.10,4,inside*.80,2);c.restore();}
 return {canvas:panel,height:bay+deckH}
}
function prepareVideoScene(){
 const {pad,rail,deck,top,topRail,bottomRail}=VIDEO_CABINET;
 const g=shelfGeometry(VW-pad*2-rail*2-4,vlist);
 vrows=packRows(vlist,g);vheight=vrows.reduce((sum,r,i)=>sum+r.height+(i===vrows.length-1?0:deck),0);
 videoPanels=vrows.map((r,i)=>makeVideoPanel(r,i===vrows.length-1));
 videoSceneBottom=top+topRail+vheight+bottomRail;
 const names=new Set();
 for(const b of vlist){if(b.source==='stack2026')names.add('Shagil Muzhappilangad');else if(b.source==='roald')names.add('solarisgirl');else if(b.credit){const author=b.credit.split(' · ')[0];if(author&&author.length<85)names.add(author)}}
 videoCredits=[...names].slice(0,10);
}
function filmBackground(c,camera){
 c.fillStyle='#211b17';c.fillRect(0,0,VW,VH);
 if(roomImage.complete&&roomImage.naturalWidth){const iw=roomImage.naturalWidth,ih=roomImage.naturalHeight,sc=Math.max(VW/iw,VH/ih)*1.10,w=iw*sc,h=ih*sc;const travel=Math.min(h-VH,Math.max(0,camera*.034));c.drawImage(roomImage,(VW-w)/2,-travel,w,h)}
 c.fillStyle=videoLightsOn?'#120d081f':'#0b08075c';c.fillRect(0,0,VW,VH);
}
function motionProgress(p){
 // A brief opening hold, eased acceleration/deceleration, then a readable closing hold.
 const t=Math.max(0,Math.min(1,(p-.05)/.84));
 const ramp=.16,D=1-ramp;
 if(t<ramp)return t*t/(2*ramp*D);
 if(t>1-ramp)return 1-(1-t)*(1-t)/(2*ramp*D);
 return (t-ramp/2)/D
}
function renderVideo(t){
 const {top,pad,rail,topRail,bottomRail}=VIDEO_CABINET,sceneW=VW-pad*2;
 const p=Math.max(0,Math.min(1,t)),cameraTravel=Math.max(95,videoSceneBottom+125-(VH-22)),camera=cameraTravel*motionProgress(p);
 ctx.setTransform(VIDEO_DPR,0,0,VIDEO_DPR,0,0);
 filmBackground(ctx,camera);
 ctx.save();ctx.translate(0,-camera);
 // Opening card is spatially attached to the wall; it naturally scrolls off screen.
 ctx.textAlign='center';ctx.fillStyle='#e4d6b8';ctx.font='700 24px -apple-system, sans-serif';ctx.fillText('spine.',VW/2,39);
 ctx.fillStyle='#fff4df';ctx.font='600 35px Georgia, serif';ctx.fillText('My reading journey',VW/2,89);
 ctx.fillStyle='#e4d1b5';ctx.font='15px -apple-system, sans-serif';ctx.fillText(vlist.filter(b=>b.read).length+' read  ·  '+vlist.length+' in my collection',VW/2,116);
 // Draw the visible cabinet as composited, high-resolution photo-textured panels.
 ctx.save();ctx.shadowColor='#030a06bd';ctx.shadowBlur=24;ctx.shadowOffsetX=5;ctx.shadowOffsetY=10;ctx.fillStyle='#392517';ctx.fillRect(pad,top,sceneW,videoSceneBottom-top);ctx.restore();
 cabinetLip(ctx,pad,top,sceneW,topRail);
 let y=top+topRail;
 for(const panel of videoPanels){if(y+panel.height>camera-30&&y<camera+VH+30)ctx.drawImage(panel.canvas,pad,y,sceneW,panel.height);y+=panel.height}
 cabinetLip(ctx,pad,y,sceneW,bottomRail);
 ctx.fillStyle='#f1ddbc';ctx.font='600 26px Georgia, serif';ctx.fillText('One shelf, many stories.',VW/2,videoSceneBottom+50);
 ctx.fillStyle='#d9c1a0';ctx.font='13px -apple-system, sans-serif';ctx.fillText(vlist.length+' books · '+vlist.filter(b=>bookLanguage(b)==='bn').length+' বাংলা',VW/2,videoSceneBottom+74);
 if(videoCredits.length){ctx.font='9px sans-serif';ctx.fillStyle='#b9bbaf';const words=videoCredits.join(' • ');let line='',lines=[];for(const token of words.split(' ')){const next=line?line+' '+token:token;if(ctx.measureText(next).width>VW-66){lines.push(line);line=token}else line=next}if(line)lines.push(line);ctx.fillText('Spine photos · Wikimedia Commons · CC BY / BY-SA',VW/2,videoSceneBottom+93);lines.slice(0,3).forEach((l,i)=>ctx.fillText(l,VW/2,videoSceneBottom+105+i*11))}
 ctx.restore();
 // A subtle photographic vignette; no letterboxes, UI, overlays or controls in export.
 const vignette=ctx.createRadialGradient(VW/2,VH*.49,VW*.36,VW/2,VH*.49,VH*.69);vignette.addColorStop(0,'#0c130b00');vignette.addColorStop(.63,'#080d0900');vignette.addColorStop(1,'#07110b55');ctx.fillStyle=vignette;ctx.fillRect(0,0,VW,VH);
 $('progress').style.width=(p*100)+'%';
}

function animate(now){if(!playing)return;const d=Number($('duration').value)*1000;elapsed=now-startTime;const p=Math.min(1,elapsed/d);renderVideo(p);if(p<1)frame=requestAnimationFrame(animate);else {playing=false;$('playVideo').textContent='Play';if(exporting&&recorder?.state==='recording')recorder.stop()}}
function play(reset=false){if(!videoReady)return;cancelAnimationFrame(frame);if(reset||elapsed>=Number($('duration').value)*1000)elapsed=0;startTime=performance.now()-elapsed;playing=true;$('playVideo').textContent='Pause';frame=requestAnimationFrame(animate)}
function pause(){playing=false;cancelAnimationFrame(frame);$('playVideo').textContent='Play'}
async function openVideo(){if(!books.length){toast('Add some books first');return}if(exporting)return;pause();videoReady=false;show($('videoDialog'));$('exportVideo').disabled=true;$('videoNote').textContent='Preparing your reading journey…';vlist=[...books].sort(bySize);videoLightsOn=lightsOn;images=new Map();await Promise.all(vlist.map(async b=>{try{const img=new Image();img.src=b.img;await img.decode();images.set(b.id,img)}catch{}}));if(!$('videoDialog').open)return;await Promise.allSettled([woodImage.decode(),woodVertical.decode(),roomImage.decode()]);if(!$('videoDialog').open)return;prepareVideoScene();elapsed=0;videoReady=true;renderVideo(0);$('exportVideo').disabled=false;$('videoNote').textContent='9:16 · Full HD · 30 fps · Silent';play(true)}
$('playVideo').onclick=()=>{if(exporting)return;playing?pause():play()};
$('replayVideo').onclick=()=>{if(!exporting)play(true)};
$('duration').onchange=()=>{if(!exporting)play(true)};
$('videoDialog').addEventListener('close',()=>{pause();if(recorder?.state==='recording')recorder.stop()});
$('exportVideo').onclick=async()=>{if(exporting||!videoReady)return;if(!vc.captureStream||!window.MediaRecorder){$('videoNote').textContent='Video export is not supported on this browser. Try Chrome or Edge.';return}try{
 pause();elapsed=0;renderVideo(0);let stream=vc.captureStream(30);let opts=['video/mp4;codecs=avc1.640028','video/mp4;codecs=avc1.420034','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));recorder=new MediaRecorder(stream,opts?{mimeType:opts,videoBitsPerSecond:9000000}:undefined);chunks=[];exporting=true;$('exportVideo').disabled=true;$('playVideo').disabled=true;$('replayVideo').disabled=true;$('duration').disabled=true;$('videoNote').textContent='Rendering your video — keep this window open…';recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());exporting=false;$('exportVideo').disabled=false;$('playVideo').disabled=false;$('replayVideo').disabled=false;$('duration').disabled=false;const mime=recorder.mimeType||'video/webm',blob=new Blob(chunks,{type:mime});if($('videoDialog').open&&blob.size&&elapsed>=Number($('duration').value)*1000-100){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='spine-reading-journey-1080x1920.'+(mime.includes('mp4')?'mp4':'webm');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);$('videoNote').textContent='Downloaded · 1080 × 1920 · '+(mime.includes('mp4')?'MP4':'WebM')}else $('videoNote').textContent='Rendering cancelled. Replay or try again.'};recorder.start(250);play(true)
}catch(e){exporting=false;$('exportVideo').disabled=false;$('videoNote').textContent='Could not export on this browser. Try Chrome or Edge.'}};
let previousShelfWidth=-1;let ro=new ResizeObserver(()=>{if(shelf.clientWidth!==previousShelfWidth){previousShelfWidth=shelf.clientWidth;drawShelf()}});ro.observe(shelf);
(async()=>{
 try{
  demoBooks=await fetch('books-v2.json').then(r=>{if(!r.ok)throw Error('No demo data');return r.json()});
  try{await reloadLibrary()}catch{books=demoBooks;serverBooks=demoBooks;ready=true;hasBackend=false;storageStatus('Database unavailable · read-only demo. Reload to connect.',true);drawShelf()}
 }catch{storageStatus('Could not load your library.',true);toast('Unable to load demo books')}
})();
