const PREFIX='digitalis-alairo-scope:'+encodeURIComponent(new URL('./',self.location.href).pathname)+':';
const CACHE=PREFIX+'v17-localpdf-3';
const CORE=['./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./vendor-assets.json','./vendor-integrity.json'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  const r=await fetch('./vendor-assets.json',{cache:'no-store'});
  if(!r.ok)throw Error('Missing local PDF asset manifest');
  const assets=await r.json();
  if(!Array.isArray(assets)||!assets.length||assets.some(p=>typeof p!=='string'||!/^vendor\/[a-zA-Z0-9_./-]+$/.test(p)||p.split('/').includes('..')))throw Error('Invalid asset manifest');
  await c.addAll([...CORE,...assets.map(p=>'./'+p)].map(p=>new Request(new URL(p,self.location.href),{cache:'reload'})));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url),base=new URL('./',self.location.href);
  if(u.origin!==base.origin)return;
  if(e.request.mode==='navigate'&&[base.href,new URL('index.html',base).href].includes(u.origin+u.pathname)){
    e.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||fetch(e.request)));return;
  }
  if(CORE.some(p=>new URL(p,base).href===u.href)||u.href.startsWith(new URL('vendor/',base).href)){
    e.respondWith(caches.open(CACHE).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));
  }
});
