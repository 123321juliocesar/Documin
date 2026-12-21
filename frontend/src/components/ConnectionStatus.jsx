import React,{useEffect,useRef,useState} from 'react';
import OfflineState from './OfflineState.jsx';

export default function ConnectionStatus(){
 const [offline,setOffline]=useState(false),[dismissed,setDismissed]=useState(false),[checking,setChecking]=useState(false),[message,setMessage]=useState('');
 const [serverFailure,setServerFailure]=useState(null);
 const [hasInternet,setHasInternet]=useState(true);
 const request=useRef(null);
 useEffect(()=>{
  const failed=()=>{setHasInternet(navigator.onLine!==false);setServerFailure(window.__documentaConnectionFailure?.probeUrl||'/api/tipos-documento');setOffline(true);setDismissed(false);setMessage('');};
  const update=()=>{setHasInternet(navigator.onLine!==false);if(window.__documentaConnectionFailure){failed();return;}const disconnected=navigator.onLine===false;setOffline(disconnected);setDismissed(false);setMessage('');};
  const recover=()=>{update();if(window.__documentaConnectionFailure)retry();};
  update();window.addEventListener('offline',update);window.addEventListener('online',recover);
  window.addEventListener('documenta:connection-failed',failed);
  return()=>{window.removeEventListener('offline',update);window.removeEventListener('online',recover);window.removeEventListener('documenta:connection-failed',failed);request.current?.abort();};
 },[]);
 async function retry(){
  if(request.current)return;
  setHasInternet(navigator.onLine!==false);
  if(navigator.onLine===false){setMessage('Sigues sin conexión. Activa el wifi o los datos e inténtalo de nuevo.');return;}
  const controller=new AbortController();request.current=controller;setChecking(true);setMessage('');
  const timeout=window.setTimeout(()=>controller.abort(),6000);
  try{
   // Public resource only: never replay mutations, credentials or private documents.
   const response=await fetch(serverFailure||window.__documentaConnectionFailure?.probeUrl||`/?connection=${Date.now()}`,{cache:'no-store',credentials:'omit',signal:controller.signal});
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
  <OfflineState title={title} checking={checking} message={message} onRetry={retry}/>
 </section>;
}
