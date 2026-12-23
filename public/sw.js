import { PUSH_STORE_VERSION, readPushState, seenPush, markPushSeen } from './push-store.js?v=2';
const VERSION='hacx-v10';
const SHELL=['/','/feed','/favicon.svg','/icons/favicon-32.png','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png'];
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  try{await (await caches.open(VERSION)).addAll(SHELL);}catch{}
  // Wait for the page to offer an update.
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  try{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('hacx-')&&k!==VERSION).map(k=>caches.delete(k)));}catch{}
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(u.searchParams.get('refresh')==='1'||req.cache==='no-store'||req.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/account')||u.pathname.startsWith('/api/push')||u.pathname.startsWith('/api/social')||u.pathname==='/api/notifications'||u.searchParams.get('action')==='notifications'||u.pathname.includes('auth'))return;
 const isData=u.pathname==='/api/hn'||u.pathname==='/api/preview';
 const isAsset=/\.(js|css|png|svg|woff2?)$/.test(u.pathname);
 if(!isData&&!isAsset&&req.mode!=='navigate')return;
 event.respondWith((async()=>{
  const cache=Promise.resolve().then(()=>caches.open(VERSION)).catch(()=>undefined);
  const cached=async key=>{try{return await (await cache)?.match(key);}catch{}};
  if(isAsset){const hit=await cached(req);if(hit)return hit;}
  let response;
  try{response=await fetch(req);}
  catch{
   const hit=await cached(req);if(hit)return hit;
   if(req.mode==='navigate'){const shell=await cached('/feed')||await cached('/');if(shell)return shell;}
   return new Response(JSON.stringify({error:'This content has not been saved offline. Reconnect and try again.'}),{status:503,headers:{'Content-Type':'application/json'}});
  }
  if(response.status>=500){const stale=await cached(req);if(stale)return stale;}
  if(response.ok&&!response.headers.has('set-cookie')&&!/no-store|private/i.test(response.headers.get('cache-control')||'')){
   const copy=response.clone();
   // Storage is optional; quota or cleanup must never replace a healthy response.
   event.waitUntil((async()=>{
    try{
     const store=await cache;
     if(!store){void copy.body?.cancel().catch(()=>{});return;}
     await store.put(req,copy);
     const keys=await store.keys();
     if(keys.length>300){
      const expendable=keys.filter(key=>{const url=new URL(key.url);return !SHELL.includes(url.pathname+url.search);});
      const oldest=expendable.find(key=>new URL(key.url).pathname==='/api/hn')||expendable[0];
      if(oldest)await store.delete(oldest);
     }
    }catch{}
   })());
  }
  return response;
 })());
});
let pushChain=Promise.resolve();
self.addEventListener('message',event=>{
 if(event.data?.type==='hacx-push-capabilities')event.ports[0]?.postMessage({version:PUSH_STORE_VERSION});
 if(event.data?.type==='hacx-activate-update')void self.skipWaiting();
});
function replyPostId(url){
 if(typeof url!=='string')return null;
 const match=/^\/(?:feed)?\?post=([1-9]\d{0,15})$/.exec(url);
 if(!match)return null;
 const id=Number(match[1]);
 return Number.isSafeInteger(id)?match[1]:null;
}
function validReplyPush(d){
 const postId=replyPostId(d?.url);
 return Boolean(d&&typeof d.owner==='string'&&/^[\w-]{1,32}$/.test(d.owner)&&
  typeof d.device==='string'&&/^[a-f0-9]{64}$/.test(d.device)&&Number.isSafeInteger(d.registered)&&d.registered>0&&
  postId&&d.tag===`hacx-reply-${postId}`&&typeof d.title==='string'&&d.title.length>0&&d.title.length<200&&
  typeof d.body==='string'&&d.body.length<=300);
}
const matchesPush=(state,d)=>state?.enabled&&state.owner===d.owner&&state.device===d.device&&state.registered===d.registered;
async function deliverReplyPush(d){
 if(!validReplyPush(d))return;
 const postId=replyPostId(d.url);
 let state;
 try{state=await readPushState();}catch{return;}
 if(!matchesPush(state,d))return;
 const key=`reply:${d.owner}:${postId}`;
 try{
  if(await seenPush(key,Date.now()))return;
  const response=await fetch(`/api/account/push?owner=${encodeURIComponent(d.owner)}`,{
   credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
  });
  if(!response.ok){await response.body?.cancel().catch(()=>{});return;}
  const current=await response.json();
  if(current.device!==d.device||current.registered!==d.registered)return;
  state=await readPushState();
  if(!matchesPush(state,d))return;
  await self.registration.showNotification(d.title,{body:d.body,icon:'/icons/icon-192.png',
   tag:d.tag,renotify:false,data:{url:d.url,owner:d.owner,device:d.device,registered:d.registered,hacx:true}});
  await markPushSeen(key,Date.now());
 }catch{/* Reject unverifiable or expired ownership; never display another account's content. */}
}
async function showReplyPush(d){
 const locks=self.navigator?.locks;
 if(typeof locks?.request==='function'){
  await locks.request('hacx-push-device',()=>deliverReplyPush(d));
  return;
 }
 await deliverReplyPush(d);
}
self.addEventListener('push',event=>{
 let d;try{d=event.data.json();}catch{return;}
 pushChain=pushChain.catch(()=>{}).then(()=>showReplyPush(d));
 event.waitUntil(pushChain);
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 let u=new URL(event.notification.data?.url||'/feed',location.origin);
 if(u.origin!==location.origin)u=new URL('/feed',location.origin);
 event.waitUntil((async()=>{
  const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(client=>new URL(client.url).origin===location.origin);
  if(existing){
   await existing.focus();
   const channel=new MessageChannel();
   const handled=await new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(false),500);
    channel.port1.onmessage=event=>{if(event.data==='navigated'){clearTimeout(timer);resolve(true);}};
    existing.postMessage({type:'hacx-navigate',url:u.href},[channel.port2]);
   });
   channel.port1.close();
   if(!handled)await existing.navigate(u.href);
  }
  else await clients.openWindow(u.href);
 })());
});
