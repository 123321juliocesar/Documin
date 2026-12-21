// Used only by the public fallback page, which contains no editable form.
export function setupOfflineRecovery(button,status,browser=window,connection=navigator,network=fetch){
 if(!button||!status)return()=>{};
 const label=button.querySelector('.offline-retry-label');
 let checking=false;
 async function retry(){
  if(checking)return;
  if(connection.onLine===false){status.textContent='Sigues sin conexión. Activa el wifi o los datos e inténtalo de nuevo.';return;}
  checking=true;button.disabled=true;button.setAttribute('aria-busy','true');button.classList.add('is-checking');
  if(label)label.textContent='Comprobando conexión...';
  status.textContent='';
  const controller=new AbortController(),timeout=browser.setTimeout(()=>controller.abort(),6000);
  try{
   const response=await network(`/?connection=${Date.now()}`,{cache:'no-store',credentials:'omit',signal:controller.signal});
   if(!response.ok||connection.onLine===false)throw new Error('unavailable');
   browser.location.reload();
  }catch{status.textContent='Todavía no podemos conectar. Revisa tu conexión e inténtalo de nuevo.';}
  finally{
   browser.clearTimeout(timeout);checking=false;button.disabled=false;button.setAttribute('aria-busy','false');button.classList.remove('is-checking');
   if(label)label.textContent='Intentar de nuevo';
  }
 }
 button.addEventListener('click',retry);browser.addEventListener('online',retry);
 return()=>{button.removeEventListener('click',retry);browser.removeEventListener('online',retry);};
}
