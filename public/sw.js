const VERSION='hacx-v2';
const SHELL=['/','/favicon.svg','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(SHELL)));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('hacx-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(u.searchParams.get('refresh')==='1'||req.cache==='no-store'||req.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/account')||u.pathname.startsWith('/api/social')||u.pathname==='/api/notifications'||u.searchParams.get('action')==='notifications'||u.pathname.includes('auth'))return;
 const isData=u.pathname==='/api/hn'||u.pathname==='/api/preview';
 const isAsset=/\.(js|css|png|svg|woff2?)$/.test(u.pathname);
 if(!isData&&!isAsset&&req.mode!=='navigate')return;
 event.respondWith((async()=>{
  const cache=await caches.open(VERSION);
  if(isAsset){const hit=await cache.match(req);if(hit)return hit;}
  try{const r=await fetch(req);if(r.status>=500){const stale=await cache.match(req);if(stale)return stale;}if(r.ok&&!r.headers.has('set-cookie')&&!/no-store|private/i.test(r.headers.get('cache-control')||'')){await cache.put(req,r.clone());const keys=await cache.keys();if(keys.length>300)await cache.delete(keys.find(k=>new URL(k.url).pathname==='/api/hn')||keys[0]);}return r;}
  catch{const hit=await cache.match(req);if(hit)return hit;if(req.mode==='navigate'){const shell=await cache.match('/');if(shell)return shell;}return new Response(JSON.stringify({error:'This content has not been saved offline. Reconnect and try again.'}),{status:503,headers:{'Content-Type':'application/json'}});}
 })());
});
self.addEventListener('push',event=>{let d={};try{d=event.data.json();}catch{}event.waitUntil(self.registration.showNotification(d.title||'Hacx',{body:d.body||'A new conversation is waiting.',icon:'/icons/icon-192.png',data:{url:d.url||'/?view=notifications'}}));});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 let u=new URL(event.notification.data?.url||'/',location.origin);
 if(u.origin!==location.origin)u=new URL('/',location.origin);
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
