import React,{useEffect,useRef,useState} from 'react';

export default function PwaControls({enabled=true}){
 const [install,setInstall]=useState(null),[ios,setIos]=useState(false),[installed,setInstalled]=useState(false),[instructions,setInstructions]=useState(false);
 const [waiting,setWaiting]=useState(false),[message,setMessage]=useState(''),[updating,setUpdating]=useState(false);
 const registration=useRef(null),accepted=useRef(false),dirtyForms=useRef(new WeakSet());
 useEffect(()=>{
  const media=window.matchMedia('(display-mode: standalone)');
  const sync=()=>setInstalled(media.matches||navigator.standalone===true);
  sync();setInstall(window.__documentaInstallPrompt||null);setIos(/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
  const prompt=event=>{event.preventDefault();window.__documentaInstallPrompt=event;setInstall(event);};
  const done=()=>{window.__documentaInstallPrompt=null;setInstalled(true);setInstall(null);setInstructions(false);};
  const dirty=event=>{const form=event.target.closest?.('form');if(form)dirtyForms.current.add(form);};
  window.addEventListener('beforeinstallprompt',prompt);window.addEventListener('appinstalled',done);media.addEventListener('change',sync);
  document.addEventListener('input',dirty,true);document.addEventListener('change',dirty,true);
  let active=true;
  const controllerChanged=async()=>{
   setWaiting(Boolean(registration.current?.waiting));
   if(!accepted.current)return;
   const changed=()=>[...document.querySelectorAll('form')].some(form=>dirtyForms.current.has(form));
   try{
    if(changed()||(window.__documentaAntesSalir&&!await window.__documentaAntesSalir())||changed()){
     accepted.current=false;setUpdating(false);setMessage('Guarda o termina tu formulario antes de actualizar.');return;
    }
    window.location.reload();
   }catch{accepted.current=false;setUpdating(false);setMessage('No se pudo actualizar. Guarda tus cambios e inténtalo de nuevo.');}
  };
  const workerMessage=event=>{if(event.data?.type==='DOCUMENTA_UPDATE_BLOCKED'){accepted.current=false;setUpdating(false);setMessage('Cierra las otras ventanas de Documenta IA antes de actualizar.');}};
  const notice=()=>{if(active&&registration.current?.waiting)setWaiting(true);};
  if(enabled&&'serviceWorker'in navigator&&window.isSecureContext){
   navigator.serviceWorker.addEventListener('controllerchange',controllerChanged);
   navigator.serviceWorker.addEventListener('message',workerMessage);
   navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{
    if(!active)return;registration.current=reg;notice();
    reg.addEventListener('updatefound',()=>{const worker=reg.installing;worker?.addEventListener('statechange',()=>{notice();if(active&&worker.state==='installed'&&navigator.serviceWorker.controller)setWaiting(true);});});
   }).catch(()=>{if(active&&navigator.onLine!==false)setMessage('No se pudo preparar el modo sin conexión. Puedes seguir usando la aplicación.');});
  }
  return()=>{active=false;window.removeEventListener('beforeinstallprompt',prompt);window.removeEventListener('appinstalled',done);media.removeEventListener('change',sync);document.removeEventListener('input',dirty,true);document.removeEventListener('change',dirty,true);navigator.serviceWorker?.removeEventListener('controllerchange',controllerChanged);navigator.serviceWorker?.removeEventListener('message',workerMessage);};
 },[enabled]);
 async function installApp(){
  if(!install){setInstructions(value=>!value);return;}
  await install.prompt();await install.userChoice;window.__documentaInstallPrompt=null;setInstall(null);
 }
 async function updateApp(){
  if(updating||!registration.current?.waiting)return;
  if([...document.querySelectorAll('form')].some(form=>dirtyForms.current.has(form))){setMessage('Guarda o termina tu formulario antes de actualizar.');return;}
  setUpdating(true);
  try{
   if(window.__documentaAntesSalir&&!await window.__documentaAntesSalir()){setUpdating(false);return;}
   accepted.current=true;registration.current.waiting.postMessage({type:'DOCUMENTA_UPDATE'});
  }catch{setUpdating(false);setMessage('No se pudo actualizar. Guarda tus cambios e inténtalo de nuevo.');}
 }
 return <>
  {!installed&&(install||ios)&&<button type="button" className="btn btn-outline btn-sm pwa-install" onClick={installApp} aria-expanded={instructions}>Instalar aplicación</button>}
  {instructions&&!installed&&<div className="pwa-instructions" role="status"><p>En Safari, abre Compartir y elige Añadir a pantalla de inicio.</p><button type="button" className="btn btn-outline btn-sm" onClick={()=>setInstructions(false)}>Cerrar</button></div>}
  {(waiting||message)&&<aside className="pwa-update" role="status">{waiting&&<><p>Hay una nueva versión disponible.</p><button type="button" className="btn btn-primary btn-sm" disabled={updating} onClick={updateApp}>Actualizar aplicación</button><button type="button" className="btn btn-ghost btn-sm" onClick={()=>{setWaiting(false);setMessage('');}}>Más tarde</button></>}{message&&<p>{message}</p>}</aside>}
 </>;
}
