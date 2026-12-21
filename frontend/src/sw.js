import {precacheAndRoute,matchPrecache,cleanupOutdatedCaches} from 'workbox-precaching';
import {registerRoute} from 'workbox-routing';
import {isPrivateRequest,pwaPrecacheEntries} from './lib/pwaPolicy.js';

const entries=pwaPrecacheEntries(self.__WB_MANIFEST);
// Network-only is registered first, including authenticated navigations and API calls.
registerRoute(({request,url})=>isPrivateRequest(request,url,self.location.origin),({request})=>fetch(request));
precacheAndRoute(entries,{ignoreURLParametersMatching:[],directoryIndex:null,cleanURLs:false});
cleanupOutdatedCaches();
registerRoute(({request})=>request.mode==='navigate',async({request})=>{
 try{return await fetch(new Request(request,{cache:'no-store'}));}
 catch{return (await matchPrecache('/offline/index.html'))||Response.error();}
});
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
 if(event.data?.type!=='DOCUMENTA_UPDATE')return;
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(clients.length!==1){event.source?.postMessage({type:'DOCUMENTA_UPDATE_BLOCKED'});return;}
  await self.skipWaiting();
 })());
});
