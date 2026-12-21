// Only these build-generated/public assets may enter the PWA cache.
export function isPublicPwaAsset(path){
 if(/[?#]/.test(path))return false;
 let value;try{value=decodeURIComponent(path.split('?')[0]).replace(/^\//,'');}catch{return false;}
 if(value.includes('..'))return false;
 return /^_astro\/[\w./-]+\.(?:m?js|css|woff2?|png|webp|svg|jpg|jpeg|avif)$/.test(value)
  || /^(?:offline\/index\.html|manifest\.webmanifest|offline-bear\.png|brand-mark(?:-dark)?\.svg|icons\/pwa-(?:192|512|maskable|apple)\.png)$/.test(value);
}
export function normalizePwaUrl(url){
 const path=url.replace(/^\//,'');
 // Astro's integration rewrites generated HTML entries to route URLs.
 return /^offline\/?$/.test(path)?'offline/index.html':path;
}
export function pwaPrecacheEntries(entries){
 const unique=new Map();
 for(const entry of entries){const item=typeof entry==='string'?{url:entry,revision:null}:entry;const url=normalizePwaUrl(item.url);if(isPublicPwaAsset(url))unique.set(url,{...item,url});}
 return [...unique.values()];
}
export function isPrivateRequest(request,url,origin){
 return url.origin!==origin||request.method!=='GET'||request.headers.has('authorization')
  || /^\/api(?:\/|$)/.test(url.pathname)||/\.(?:pdf|docx?|glb|json)$/i.test(url.pathname)
  || /(?:token|code|state|ticket|password|credential)/i.test(url.search);
}
