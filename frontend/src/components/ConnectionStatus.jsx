import React,{useEffect,useRef,useState} from 'react';

export default function ConnectionStatus(){
 const [offline,setOffline]=useState(false),[dismissed,setDismissed]=useState(false),[checking,setChecking]=useState(false),[message,setMessage]=useState('');
 const [serverFailure,setServerFailure]=useState(null);
 const [hasInternet,setHasInternet]=useState(true);
 const request=useRef(null);
 useEffect(()=>{
  const failed=()=>{setHasInternet(navigator.onLine!==false);setServerFailure(window.__documentaConnectionFailure?.probeUrl||'/api/tipos-documento');setOffline(true);setDismissed(false);setMessage('');};
  const update=()=>{setHasInternet(navigator.onLine!==false);if(window.__documentaConnectionFailure){failed();return;}const disconnected=navigator.onLine===false;setOffline(disconnected);setDismissed(false);setMessage('');};
  update();window.addEventListener('offline',update);window.addEventListener('online',update);
  window.addEventListener('documenta:connection-failed',failed);
  return()=>{window.removeEventListener('offline',update);window.removeEventListener('online',update);window.removeEventListener('documenta:connection-failed',failed);request.current?.abort();};
 },[]);
 async function retry(){
  if(request.current)return;
  setHasInternet(navigator.onLine!==false);
  if(navigator.onLine===false){setMessage('Sigues sin conexión. Activa el wifi o los datos e inténtalo de nuevo.');return;}
  const controller=new AbortController();request.current=controller;setChecking(true);setMessage('');
  const timeout=window.setTimeout(()=>controller.abort(),6000);
  try{
   // Public resource only: never replay mutations, credentials or private documents.
   const response=await fetch(serverFailure||`/brand-mark.svg?connection=${Date.now()}`,{cache:'no-store',credentials:'omit',signal:controller.signal});
   if(!response.ok)throw new Error('unavailable');
   if(!controller.signal.aborted&&navigator.onLine!==false){
    window.__documentaConnectionFailure=null;setServerFailure(null);setOffline(false);
    window.dispatchEvent(new Event('documenta:connection-restored'));
   }
  }catch{
   setMessage('Todavía no podemos conectar. Revisa tu conexión e inténtalo de nuevo.');
  }finally{window.clearTimeout(timeout);request.current=null;setChecking(false);}
 }
 const title=serverFailure&&hasInternet?'No podemos conectar con el servidor':'Sin conexión a internet';
 return <section className="offline-status" hidden={!offline||dismissed} aria-label={title} data-ui-state="offline">
  <button type="button" className="offline-dismiss icon-button" aria-label="Cerrar aviso de conexión" onClick={()=>setDismissed(true)}>×</button>
  <div className="offline-art" aria-hidden="true">
   <svg className="offline-wifi" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M3 10a22 22 0 0 1 23-2M7 15a15 15 0 0 1 15-2M11 20a8 8 0 0 1 6-2M16 25h.01M4 28 28 4"/></svg>
   <img src="/offline-bear.png" width="512" height="768" alt="" loading="eager" decoding="async"/>
  </div>
  <div role="alert"><h2>{title}</h2><p>Revisa tu conexión e inténtalo de nuevo.</p></div>
  <button type="button" className="btn btn-primary offline-retry" disabled={checking} aria-busy={checking} onClick={retry}>
   {checking?<span className="spinner" aria-hidden="true"/>:<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5 8a7 7 0 0 1 12-3l3 3M4 16l3 3a7 7 0 0 0 12-3"/></svg>}
   {checking?'Comprobando conexión...':'Intentar de nuevo'}
  </button>
  {message&&<p className="offline-detail" role="status">{message}</p>}
 </section>;
}
