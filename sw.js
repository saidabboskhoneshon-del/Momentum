/* Momentum service worker v15: офлайн-кэш + push-уведомления с сервера */
const CACHE='momentum-v20';
const ASSETS=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png','./icon-maskable-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).catch(()=>{}).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
  /* Network-first: свежая версия при наличии сети, кэш — для офлайна */
  e.respondWith(fetch(req).then(resp=>{if(resp&&resp.status===200&&resp.type==='basic'){const copy=resp.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return resp;})
    .catch(()=>caches.match(req).then(r=>r||caches.match('./index.html'))));
});
self.addEventListener('push',e=>{
  let d={title:'Momentum',body:''};
  try{if(e.data)d=Object.assign(d,e.data.json());}catch(_){try{if(e.data)d.body=e.data.text();}catch(__){}}
  e.waitUntil(self.registration.showNotification(d.title,{body:d.body||'',icon:'icon-192.png',badge:'icon-192.png',tag:d.tag||'mom-push',renotify:true,vibrate:[120,60,120],data:d.data||{}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const tag=e.notification.tag||'';const url=(tag.indexOf('mom-brief@')===0||tag.indexOf('mom-eve@')===0)?'./?a=brief':'./';
  e.waitUntil((async()=>{const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of all){if(url!=='./'&&'navigate'in c){try{await c.navigate(url);}catch(_){}}if('focus'in c)return c.focus();}if(self.clients.openWindow)return self.clients.openWindow(url);})());
});
