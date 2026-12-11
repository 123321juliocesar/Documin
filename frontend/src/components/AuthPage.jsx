import React,{useEffect,useId,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CheckCircle2,Eye,EyeOff,FileText,ShieldCheck,LockKeyhole,Mail,LoaderCircle} from '../lib/icons.jsx';
import {api,getSession,saveSession} from '../lib/api.js';
import {emitFeedback} from '../lib/multimodal/feedback.js';
import {Skeleton} from './UI.jsx';

const views={
 login:{flag:'BIENVENIDO DE NUEVO',title:'Qué bueno verte de nuevo.',subtitle:'Ingresa para continuar donde dejaste tus documentos.'},
 register:{flag:'CREA TU CUENTA',title:'Empieza a crear sin complicaciones.',subtitle:'Organiza tus documentos y edítalos en un solo lugar.'},
 forgot:{flag:'RECUPERA TU ACCESO',title:'¿Olvidaste tu contraseña?',subtitle:'Te enviaremos instrucciones a tu correo registrado o alternativo previamente verificado.'},
 reset:{flag:'PROTEGE TU CUENTA',title:'Crea una nueva contraseña.',subtitle:'Elige una contraseña única de al menos 10 caracteres.'},
 verify:{flag:'SEGURIDAD DE TU CUENTA',title:'Verificación del correo.',subtitle:'Estamos comprobando tu enlace para proteger tu cuenta.'}
};
export default function AuthPage({mode='login'}) {
 const [form,setForm]=useState({nombres:'',apellidos:'',correo:'',password:'',passwordNueva:'',repeat:''});
 const [show,setShow]=useState(false),[recordar,setRecordar]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[verified,setVerified]=useState(false),[verifying,setVerifying]=useState(false),[verifyAttempt,setVerifyAttempt]=useState(0);
 const [shakeCount,setShakeCount]=useState(0);
 const invalidEventPending=useRef(false);
 const baseId=useId().replace(/:/g,'');
 const token=typeof window==='undefined'?null:new URLSearchParams(window.location.search).get('token');
 const view=views[mode]||views.login;
 const field=(key)=>({value:form[key],onChange:e=>{setError('');setForm(v=>({...v,[key]:e.target.value}));}});
 function triggerErrorFeedback(){
  setShakeCount(count=>count+1);
  emitFeedback('error');
 }
 function handleInvalid(){
  if(invalidEventPending.current)return;
  invalidEventPending.current=true;
  triggerErrorFeedback();
  window.setTimeout(()=>{invalidEventPending.current=false;},0);
 }
 useEffect(()=>{if(getSession()?.token&&['login','register'].includes(mode))location.replace('/app');},[mode]);
 useEffect(()=>{if(mode!=='verify')return;if(!token){setError('El enlace de verificación no contiene un token válido.');return;}
  let active=true;const controller=new AbortController();setError('');setVerifying(true);
  api.verifyAlt(token,controller.signal).then(r=>{if(active){setVerified(true);setNotice(r.mensaje||'Correo verificado correctamente.');}}).catch(e=>{if(active&&e.name!=='AbortError')setError(e.message);}).finally(()=>{if(active)setVerifying(false);});
  return()=>{active=false;controller.abort();};
 },[mode,token,verifyAttempt]);
 async function submit(e){e.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');
  try{
   if(mode==='register'){
    await api.register({nombres:form.nombres.trim(),apellidos:form.apellidos.trim(),correo:form.correo.trim(),password:form.password});
    emitFeedback('exito');
    setNotice('Tu cuenta se creó correctamente. Ya puedes iniciar sesión.');
   }else if(mode==='login'){
    const session=await api.login({correo:form.correo.trim(),password:form.password});saveSession(session,recordar);const soundDuration=emitFeedback('exito');await new Promise(resolve=>window.setTimeout(resolve,soundDuration));location.assign('/app');
   }else if(mode==='forgot'){
    const result=await api.forgot(form.correo.trim());emitFeedback('exito');setNotice(result?.mensaje||'Si el correo corresponde a una cuenta, recibirás un enlace.');
   }else if(mode==='reset'){
    if(!token)throw new Error('El enlace no es válido o está incompleto.');
    if(form.passwordNueva!==form.repeat)throw new Error('Las contraseñas no coinciden.');
    const result=await api.reset(token,form.passwordNueva);emitFeedback('exito');setNotice(result?.mensaje||'Contraseña actualizada. Ya puedes iniciar sesión.');
   }
  }catch(e){setError(e?.message||'No se pudo completar la operación.');triggerErrorFeedback();}finally{setBusy(false);}
 }
 const passLength=(mode==='reset'?form.passwordNueva:form.password).length;
 return <div className="auth-v2">
  <aside className="auth-v2-panel" aria-label="Información sobre Documenta IA">
   <a href="/" className="brand-mark auth-v2-brand"><span className="brand-symbol" aria-hidden="true">▤</span>Documenta IA</a>
   <div className="auth-v2-panel-main"><div className="auth-v2-overline"><span className="mini-dot" aria-hidden="true"/> TU ESPACIO, TUS DOCUMENTOS</div><h1>Ideas claras.<br/><span>Documentos mejores.</span></h1><p>Desde la primera idea hasta el último detalle, trabajas con la tranquilidad de tener todo en un mismo lugar.</p>
    <div className="auth-preview" aria-hidden="true"><div className="auth-preview-heading"><span>▤</span> Documento de ejemplo <span className="auth-preview-dots">● ● ●</span></div><div className="auth-preview-body"><small>DOCUMENTO FORMAL</small><h3>Contrato de servicios</h3><div className="auth-preview-line wide"/><div className="auth-preview-line"/><div className="auth-preview-line short"/><div className="auth-preview-line wide"/><div className="auth-preview-line"/><div className="auth-preview-line short"/></div><div className="auth-preview-bubble">✓ Guardado automáticamente</div></div>
   </div>
   <div className="auth-v2-panel-bottom"><ShieldCheck size={18}/> Tus documentos. Tu control.</div>
  </aside>
  <main className="auth-v2-main" id="contenido-principal">
   <div className="auth-v2-top"><a href="/" className="back-link"><ArrowLeft size={17}/> Volver al inicio</a><span className="auth-v2-help">¿Necesitas ayuda? <a href="/#preguntas">Ver preguntas</a></span></div>
   <div className="auth-v2-form-container">
    <div className="auth-v2-mobile-brand"><a href="/" className="brand-mark"><span className="brand-symbol">▤</span> Documenta IA</a></div>
    {['login','register'].includes(mode)&&<nav className="auth-v2-tabs" aria-label="Acceso a la cuenta"><a href="/ingresar" className={mode==='login'?'current':''} aria-current={mode==='login'?'page':undefined}>Iniciar sesión</a><a href="/registro" className={mode==='register'?'current':''} aria-current={mode==='register'?'page':undefined}>Crear cuenta</a></nav>}
    <div className="auth-v2-heading"><div className="overline">{view.flag}</div><h2>{view.title}</h2><p>{view.subtitle}</p></div>
    {error&&<div role="alert" className="notice error auth-v2-alert"><span aria-hidden="true">!</span>{error}</div>}
    {notice&&<div role="status" className="notice success auth-v2-alert"><CheckCircle2 size={18}/>{notice} {mode==='register'&&<a href="/ingresar" className="inline-link">Inicia sesión aquí</a>}</div>}
    {mode==='verify'?<>{verifying?<div className="form-skeleton" role="status" aria-live="polite" aria-busy="true"><span className="sr-only">Comprobando enlace de verificación...</span><Skeleton style={{width:'90%'}}/><Skeleton style={{width:'72%'}}/></div>:<><p className="auth-v2-body-message">{verified?'Tu correo de recuperación está verificado.':'Puedes regresar a tu cuenta para solicitar otra verificación si el enlace expiró.'}</p>{error&&token&&<button type="button" className="btn btn-outline btn-full" onClick={()=>setVerifyAttempt(attempt=>attempt+1)}>Reintentar verificación</button>}</>}<a className="btn btn-primary btn-full" href="/ingresar">Ir al inicio de sesión <ArrowRight size={18}/></a></>:<form onSubmit={submit} onInvalid={handleInvalid} className="auth-v2-form">
     {mode==='register'&&<div className="auth-v2-name-grid"><div className="form-field"><label htmlFor={baseId+'nombres'}>Nombres</label><input id={baseId+'nombres'} className="input" autoComplete="given-name" required minLength={2} maxLength={100} placeholder="Tus nombres" {...field('nombres')}/></div><div className="form-field"><label htmlFor={baseId+'apellidos'}>Apellidos</label><input id={baseId+'apellidos'} className="input" autoComplete="family-name" required minLength={2} maxLength={100} placeholder="Tus apellidos" {...field('apellidos')}/></div></div>}
     {['login','register','forgot'].includes(mode)&&<div className="form-field"><label htmlFor={baseId+'correo'}>Correo electrónico</label><div className="field-icon-wrap"><Mail size={19}/><input id={baseId+'correo'} className="input" type="email" autoComplete="email" required maxLength={150} inputMode="email" placeholder="nombre@correo.com" {...field('correo')}/></div></div>}
     {['login','register'].includes(mode)&&<div className="form-field"><div className="field-heading"><label htmlFor={baseId+'password'}>Contraseña</label>{mode==='login'&&<a href="/recuperar" className="inline-link">¿La olvidaste?</a>}</div><div className="field-icon-wrap has-trailing"><LockKeyhole size={19}/><input id={baseId+'password'} className="input" autoComplete={mode==='login'?'current-password':'new-password'} type={show?'text':'password'} required minLength={mode==='register'?10:1} maxLength={100} placeholder="Ingresa tu contraseña" {...field('password')}/><button type="button" aria-label={show?'Ocultar contraseña':'Mostrar contraseña'} aria-pressed={show} title={show?'Ocultar contraseña':'Mostrar contraseña'} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={20}/>:<Eye size={20}/>}</button></div>{mode==='register'&&<div className="password-guidance"><span className={passLength>=10?'valid':''} aria-hidden="true">{passLength>=10?'✓':'○'}</span> Mínimo 10 caracteres</div>}</div>}
     {mode==='reset'&&<><div className="form-field"><label htmlFor={baseId+'nuevo'}>Nueva contraseña</label><div className="field-icon-wrap"><LockKeyhole size={19}/><input id={baseId+'nuevo'} className="input" type={show?'text':'password'} minLength={10} maxLength={100} autoComplete="new-password" required {...field('passwordNueva')}/></div></div><div className="form-field"><label htmlFor={baseId+'repetir'}>Repite la contraseña</label><div className="field-icon-wrap"><LockKeyhole size={19}/><input id={baseId+'repetir'} className="input" type={show?'text':'password'} minLength={10} maxLength={100} autoComplete="new-password" required {...field('repeat')}/></div></div><label className="auth-check"><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/> Mostrar contraseñas</label></>}
     {mode==='login'&&<label className="auth-check"><input type="checkbox" checked={recordar} onChange={e=>setRecordar(e.target.checked)}/> Recordarme en este dispositivo</label>}
     <button type="submit" disabled={busy} aria-busy={busy} className={`btn btn-primary btn-full auth-v2-submit${shakeCount?` auth-submit-shake-${shakeCount%2}`:''}`}>{busy?<><LoaderCircle className="rotate-loading" size={20}/> Procesando…</>:<>{({login:'Entrar a mi espacio',register:'Crear mi cuenta',forgot:'Enviar enlace de recuperación',reset:'Cambiar contraseña'})[mode]}<ArrowRight size={19}/></>}</button>
     {mode==='register'&&<p className="auth-v2-legal">Al registrarte, aceptas utilizar la IA como apoyo de redacción. Revisa el contenido antes de usarlo.</p>}
    </form>}
    {['login','register'].includes(mode)&&<p className="auth-v2-switch">{mode==='login'?<>¿Aún no tienes una cuenta? <a href="/registro">Regístrate</a></>:<>¿Ya tienes una cuenta? <a href="/ingresar">Inicia sesión</a></>}</p>}
    {['forgot','reset'].includes(mode)&&<a href="/ingresar" className="auth-v2-switch auth-v2-back"><ArrowLeft size={16}/> Volver a iniciar sesión</a>}
   </div>
   <div className="auth-v2-bottom"><ShieldCheck size={15}/> Acceso seguro a tu espacio de trabajo</div>
  </main>
 </div>;
}
