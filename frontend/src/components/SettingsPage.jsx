import React,{useEffect,useState} from 'react';
import {UserRound,KeyRound,Mail,Camera,CheckCircle2,ShieldCheck,Info,Save,Eye,EyeOff} from '../lib/icons.jsx';
import {api,API_BASE_URL,getSession} from '../lib/api.js';
import {getMultimodalPreferences,saveMultimodalPreferences} from '../lib/multimodal/feedback.js';
import {getInitials,RequestError,Skeleton} from './UI.jsx';
export default function SettingsPage({user,onUpdated,notify}){
  const [form,setForm]=useState({nombres:user?.nombres||'',apellidos:user?.apellidos||''});
  const [pass,setPass]=useState({passwordActual:'',passwordNueva:''});
  const [email,setEmail]=useState(user?.correo_recuperacion||'');
  const [busy,setBusy]=useState(false),[picture,setPicture]=useState(null),[pictureLoading,setPictureLoading]=useState(false),[pictureError,setPictureError]=useState(''),[pictureRetry,setPictureRetry]=useState(0),[show,setShow]=useState(false);
  const [multimodal,setMultimodal]=useState(getMultimodalPreferences);
  const [appearance,setAppearance]=useState(()=>({
    theme:typeof document==='undefined'?'light':document.documentElement.dataset.theme||'light',
    contrast:typeof document==='undefined'?'normal':document.documentElement.dataset.contrast||'normal'
  }));
  useEffect(()=>{
    const syncAppearance=()=>setAppearance({
      theme:document.documentElement.dataset.theme||'light',
      contrast:document.documentElement.dataset.contrast||'normal'
    });
    window.addEventListener('documenta:appearance-change',syncAppearance);
    return()=>window.removeEventListener('documenta:appearance-change',syncAppearance);
  },[]);
  function updateAppearance(setting,value){
    const key=setting==='theme'?'documenta-theme':'documenta-contrast';
    const dataKey=setting==='theme'?'theme':'contrast';
    document.documentElement.dataset[dataKey]=value;
    setAppearance(current=>({...current,[setting]:value}));
    try{localStorage.setItem(key,value);}
    catch(e){notify('El cambio se aplicó, pero no se pudo guardar en este dispositivo: '+e.message,'error');}
    window.dispatchEvent(new CustomEvent('documenta:appearance-change'));
  }
  function updateMultimodal(changes){
    try{setMultimodal(saveMultimodalPreferences({...multimodal,...changes}));}
    catch(e){notify('No se pudieron guardar las preferencias multimodales: '+e.message,'error');}
  }
  useEffect(()=>{
    let url=null,active=true;
    const controller=new AbortController();
    setPictureError('');
    if(user?.foto_perfil_url){setPicture(user.foto_perfil_url);setPictureLoading(false);}
    else if(user?.foto_perfil_clave_blob){
      setPicture(null);setPictureLoading(true);
      const token=getSession()?.token;
      const loadPhoto=async()=>{
        try{
          if(!token)throw new Error('Inicia sesión nuevamente para cargar la foto de perfil.');
          const response=await fetch(API_BASE_URL+'/usuarios/me/foto',{headers:{Authorization:`Bearer ${token}`},signal:controller.signal,cache:'no-store'});
          if(!response.ok)throw new Error('No se pudo cargar la foto de perfil.');
          const blob=await response.blob();
          if(!blob.size)throw new Error('La foto de perfil recibida está vacía.');
          if(!active)return;
          url=URL.createObjectURL(blob);setPicture(url);
        }catch(error){if(active&&!controller.signal.aborted)setPictureError(error.message||'No se pudo cargar la foto de perfil.');}
        finally{if(active&&!controller.signal.aborted)setPictureLoading(false);}
      };
      loadPhoto();
    }else{setPicture(null);setPictureLoading(false);}
    return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  },[user?.foto_perfil_url,user?.foto_perfil_clave_blob,pictureRetry]);
  async function updateProfile(e){e.preventDefault();setBusy(true);try{const u=await api.profile(form);onUpdated(u);notify('Tu perfil se actualizó.');}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function changePassword(e){e.preventDefault();setBusy(true);try{await api.password(pass);setPass({passwordActual:'',passwordNueva:''});notify('Contraseña cambiada correctamente.');}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function setAlternate(e){e.preventDefault();if(email.trim()===user.correo){notify('El correo alternativo debe ser distinto al principal.','error');return;}setBusy(true);try{await api.setAlt(email.trim());notify('Enviamos un enlace de verificación al correo alternativo.');onUpdated(await api.me());}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function changePhoto(e){const f=e.target.files?.[0];if(!f)return;if(f.size>3*1024*1024){notify('La foto no debe superar los 3 MB.','error');return;}const form=new FormData();form.append('foto',f);setBusy(true);try{await api.photo(form);onUpdated(await api.me());notify('Foto de perfil actualizada.');}catch(err){notify(err.message,'error');}finally{setBusy(false);e.target.value='';}}
  return <><div className="page-heading"><div><h1 className="page-title">Configuración</h1><p className="page-subtitle">Actualiza tu perfil, foto y opciones de seguridad.</p></div></div>
   <div style={{maxWidth:850}}><section className="card settings-card">
    <div className="row-between" style={{marginBottom:20}}><div><h3>Información de perfil</h3><p>Estos datos aparecerán asociados a tu cuenta.</p></div><UserRound color="#171717"/></div>
    <div className="row" style={{marginBottom:23,gap:18}}><div className="avatar" style={{width:67,height:67,borderRadius:19,fontSize:21}} aria-busy={pictureLoading}>{pictureLoading?<><Skeleton className="profile-photo-skeleton"/><span className="sr-only" role="status">Cargando foto de perfil...</span></>:picture?<img src={picture} alt="Foto de perfil"/>:getInitials(user)}</div><div><strong style={{fontSize:13}}>{user.nombres} {user.apellidos}</strong><div className="hint" style={{margin:'4px 0 8px'}}>{user.correo}</div><label className="btn btn-outline btn-sm" aria-busy={busy}><Camera size={14}/>{busy?'Subiendo foto...':'Cambiar foto'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={changePhoto} disabled={busy}/></label></div></div>
    {pictureError&&<RequestError message={pictureError} onRetry={()=>setPictureRetry(value=>value+1)}/>}
    <form onSubmit={updateProfile}><div className="profile-grid"><div className="form-field"><label>Nombres</label><input required minLength={2} className="input" value={form.nombres} onChange={e=>setForm(v=>({...v,nombres:e.target.value}))}/></div><div className="form-field"><label>Apellidos</label><input required minLength={2} className="input" value={form.apellidos} onChange={e=>setForm(v=>({...v,apellidos:e.target.value}))}/></div></div><div style={{marginTop:18}}><button disabled={busy} className="btn btn-primary"><Save size={15}/> Guardar perfil</button></div></form>
   </section>
   <section className="card settings-card"><div className="row-between"><div><h3>Accesibilidad visual</h3><p>Configura el modo de pantalla y el contraste por separado.</p></div><Eye color="#171717"/></div><div className="visual-settings" style={{marginTop:18}}><fieldset className="visual-setting"><legend>Modo de pantalla</legend><label className="auth-check"><input type="radio" name="documenta-display-theme" value="light" checked={appearance.theme==='light'} onChange={()=>updateAppearance('theme','light')}/> Modo día</label><label className="auth-check"><input type="radio" name="documenta-display-theme" value="dark" checked={appearance.theme==='dark'} onChange={()=>updateAppearance('theme','dark')}/> Modo noche</label></fieldset><fieldset className="visual-setting"><legend>Contraste (independiente)</legend><label className="auth-check"><input type="radio" name="documenta-contrast-mode" value="normal" checked={appearance.contrast==='normal'} onChange={()=>updateAppearance('contrast','normal')}/> Estándar</label><label className="auth-check"><input type="radio" name="documenta-contrast-mode" value="white" checked={appearance.contrast==='white'} onChange={()=>updateAppearance('contrast','white')}/> Alto contraste blanco</label><label className="auth-check"><input type="radio" name="documenta-contrast-mode" value="black" checked={appearance.contrast==='black'} onChange={()=>updateAppearance('contrast','black')}/> Alto contraste negro</label></fieldset></div><p className="hint" style={{margin:'12px 0 0'}}>La selección de contraste no cambia el modo día/noche guardado.</p></section>
   <section className="card settings-card"><div className="row-between"><div><h3>Correo de recuperación</h3><p>Protege tu cuenta con un correo alternativo verificado.</p></div><Mail color="#171717"/></div><div style={{margin:'15px 0'}} className="notice">El correo principal es <strong>{user.correo}</strong>. Puedes agregar otro correo que controles. No podrá utilizarse hasta verificarlo.</div><form onSubmit={setAlternate} className="row" style={{alignItems:'end',flexWrap:'wrap'}}><div className="form-field" style={{flex:'1 1 280px'}}><label>Correo alternativo</label><input required type="email" className="input" placeholder="otro@correo.com" value={email} onChange={e=>setEmail(e.target.value)}/></div><button disabled={busy} className="btn btn-brand">Enviar verificación</button></form><div style={{marginTop:12}}>{user.correo_recuperacion_verificado_en?<span className="tag tag-success"><CheckCircle2 size={12}/> Correo verificado</span>:user.correo_recuperacion?<span className="tag tag-warning">Pendiente de verificación</span>:<span className="hint">Todavía no configuraste un correo alternativo.</span>}</div></section>
   <section className="card settings-card"><div className="row-between"><div><h3>Contraseña</h3><p>Utiliza una contraseña única con al menos 10 caracteres.</p></div><KeyRound color="#171717"/></div><form onSubmit={changePassword} className="stack" style={{marginTop:18}}><div className="form-field"><label>Contraseña actual</label><input required className="input" autoComplete="current-password" type={show?'text':'password'} value={pass.passwordActual} onChange={e=>setPass(v=>({...v,passwordActual:e.target.value}))}/></div><div className="form-field"><label>Nueva contraseña</label><input required className="input" minLength={10} autoComplete="new-password" type={show?'text':'password'} value={pass.passwordNueva} onChange={e=>setPass(v=>({...v,passwordNueva:e.target.value}))}/></div><label className="auth-check"><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/> Mostrar contraseña</label><button disabled={busy} className="btn btn-outline" style={{alignSelf:'start'}}>Actualizar contraseña</button></form></section>
   <section className="card settings-card"><div className="row-between"><div><h3>Preferencias multimodales</h3><p>Controla cómo se comunican el éxito, los errores, las cancelaciones y el progreso.</p></div><Info color="#171717"/></div><div className="stack" style={{marginTop:18}}>
    <label className="auth-check"><input type="checkbox" checked={multimodal.soundEnabled} onChange={e=>updateMultimodal({soundEnabled:e.target.checked})}/> Activar sonidos</label>
    <label className="auth-check"><input type="checkbox" checked={multimodal.hapticsEnabled} onChange={e=>updateMultimodal({hapticsEnabled:e.target.checked})}/> Activar vibración cuando el dispositivo sea compatible</label>
    <div className="form-field"><label htmlFor="multimodal-volume">Volumen de las señales: {Math.round(multimodal.volume*100)} %</label><input id="multimodal-volume" type="range" min="0" max="1" step="0.05" value={multimodal.volume} onChange={e=>updateMultimodal({volume:Number(e.target.value)})} aria-valuetext={`${Math.round(multimodal.volume*100)} por ciento`}/></div>
    <p className="hint">Las señales se reproducen como respuesta a acciones del sistema, nunca al cargar la página. El navegador puede bloquear el audio; las notificaciones visuales seguirán disponibles. {typeof navigator!=='undefined'&&typeof navigator.vibrate!=='function'?'Este navegador no ofrece vibración.':''}</p>
   </div></section></div>
  </>;
}
