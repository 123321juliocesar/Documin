import React,{useEffect,useId,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CheckCircle2,Eye,EyeOff,FileText,ShieldCheck,LockKeyhole,Mail,LoaderCircle} from '../lib/icons.jsx';
import {api,getSession,saveSession} from '../lib/api.js';
import {emitFeedback} from '../lib/multimodal/feedback.js';
import {Skeleton} from './UI.jsx';
import PasswordRecoveryForm from './PasswordRecoveryForm.jsx';
import BrandMark from './BrandMark.jsx';
import Personaje3D from './Personaje3D.jsx';
import GoogleMark from './GoogleMark.jsx';
import {googleErrors} from '../lib/googleAuth.js';
import {ContentTransition,useStablePanel} from './Transitions.jsx';
import {accountDirection,accountModeForPath,shouldHandleAccountLink} from '../lib/motion.js';
import {describeAuthError,authFieldMessage} from '../lib/authErrors.js';

const views={
 login:{flag:'BIENVENIDO DE NUEVO',title:'Qué bueno verte de nuevo.',subtitle:'Ingresa para continuar donde dejaste tus documentos.'},
 register:{flag:'CREA TU CUENTA',title:'Empieza a crear sin complicaciones.',subtitle:'Organiza tus documentos y edítalos en un solo lugar.'},
 forgot:{flag:'RECUPERA TU ACCESO',title:'¿Olvidaste tu contraseña?',subtitle:'Te enviaremos instrucciones a tu correo registrado o alternativo previamente verificado.'},
 reset:{flag:'PROTEGE TU CUENTA',title:'Crea una nueva contraseña.',subtitle:'Elige una contraseña única de al menos 10 caracteres.'},
 verify:{flag:'SEGURIDAD DE TU CUENTA',title:'Verificación del correo.',subtitle:'Estamos comprobando tu enlace para proteger tu cuenta.'}
};
export default function AuthPage({mode:initialMode='login'}) {
 const [mode,setMode]=useState(initialMode),[direction,setDirection]=useState(1);
 const [form,setForm]=useState({nombres:'',apellidos:'',correo:'',password:'',passwordNueva:'',repeat:''});
 const [show,setShow]=useState(false),[recordar,setRecordar]=useState(false),[busy,setBusy]=useState(false);
 const [googleBusy,setGoogleBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[verified,setVerified]=useState(false),[verifying,setVerifying]=useState(false),[verifyAttempt,setVerifyAttempt]=useState(0);
 const [shakeCount,setShakeCount]=useState(0);
 const [fieldErrors,setFieldErrors]=useState({}),[errorKind,setErrorKind]=useState('');
 const submitting=useRef(false);
 const invalidEventPending=useRef(false);
 const visualPanel=useRef(null);
 useStablePanel(visualPanel);
 const baseId=useId().replace(/:/g,'')+'-'+mode+'-';
 const token=typeof window==='undefined'?null:new URLSearchParams(window.location.search).get('token');
 const recoveryMode=['forgot','reset'].includes(mode);
 const view=views[mode]||views.login;
 const field=(key)=>({value:form[key],disabled:busy||googleBusy,'aria-invalid':Boolean(fieldErrors[key])||undefined,'aria-describedby':fieldErrors[key]?baseId+key+'-error':undefined,
  onBlur:e=>{const message=authFieldMessage(e.target.validity);setFieldErrors(current=>({...current,[key]:message||current[key]||''}));},
  onChange:e=>{setError('');setFieldErrors(current=>errorKind==='credentials'?{}:{...current,[key]:''});setErrorKind('');setForm(v=>({...v,[key]:e.target.value}));}});
 const fieldError=key=>fieldErrors[key]&&<p id={baseId+key+'-error'} className="auth-field-error"><span aria-hidden="true">!</span>{fieldErrors[key]}</p>;
 useEffect(()=>{
  if(error&&!busy){const first=Object.keys(fieldErrors).find(key=>fieldErrors[key]);document.getElementById?.(baseId+(first||'error'))?.focus();}
 },[error,busy]);
 function changeAccount(next,push=true){
  if(next===mode)return;
  setDirection(accountDirection(mode,next));setMode(next);setError('');setFieldErrors({});setErrorKind('');setNotice('');setShow(false);setRecordar(false);
  setForm({nombres:'',apellidos:'',correo:'',password:'',passwordNueva:'',repeat:''});
  if(push)window.history.pushState(window.history.state,'',next==='login'?'/ingresar':'/registro');
 }
 function accountLink(event,next){
  if(!shouldHandleAccountLink(event))return;
  event.preventDefault();
  if(!busy&&!googleBusy)changeAccount(next);
 }
 useEffect(()=>{
  if(!['login','register'].includes(mode))return;
  document.title=(mode==='login'?'Iniciar sesión':'Crear cuenta')+' · Documenta IA';
  const onPop=()=>{const next=accountModeForPath(window.location.pathname);if(next)changeAccount(next,false);};
  window.addEventListener('popstate',onPop);
  return()=>window.removeEventListener('popstate',onPop);
 },[mode]);
 function triggerErrorFeedback(){
  setShakeCount(count=>count+1);
  emitFeedback('error');
 }
 function handleInvalid(event){
  const key=event.target?.id?.slice(baseId.length);
  if(key)setFieldErrors(current=>({...current,[key]:authFieldMessage(event.target.validity)}));
  if(invalidEventPending.current)return;
  invalidEventPending.current=true;
  triggerErrorFeedback();
  window.setTimeout(()=>{invalidEventPending.current=false;},0);
 }
 useEffect(()=>{if(getSession()?.token&&['login','register'].includes(mode))location.replace('/app');},[mode]);
 useEffect(()=>{
  if(!['login','register'].includes(mode))return;
  const code=new URLSearchParams(window.location.search).get('google_error');
  if(code&&Object.hasOwn(googleErrors,code))setError(googleErrors[code]);
 },[mode]);
 useEffect(()=>{if(mode!=='verify')return;if(!token){setError('El enlace de verificación no contiene un token válido.');return;}
  let active=true;const controller=new AbortController();setError('');setVerifying(true);
  api.verifyAlt(token,controller.signal).then(r=>{if(active){setVerified(true);setNotice(r.mensaje||'Correo verificado correctamente.');}}).catch(e=>{if(active&&e.name!=='AbortError')setError(e.message);}).finally(()=>{if(active)setVerifying(false);});
  return()=>{active=false;controller.abort();};
 },[mode,token,verifyAttempt]);
 async function submit(e){e.preventDefault();if(submitting.current||busy||googleBusy)return;
  if(mode==='register'&&new TextEncoder().encode(form.password).length>72){
   setFieldErrors(current=>({...current,password:'La contraseña es demasiado larga. Usa hasta 72 bytes; reduce los caracteres o emojis.'}));
   document.getElementById?.(baseId+'password')?.focus();triggerErrorFeedback();return;
  }
  submitting.current=true;setBusy(true);setError('');setFieldErrors({});setErrorKind('');setNotice('');
  try{
   if(mode==='register'){
    await api.register({nombres:form.nombres.trim(),apellidos:form.apellidos.trim(),correo:form.correo.trim(),password:form.password});
    emitFeedback('exito');
    setNotice('Tu cuenta se creó correctamente. Ya puedes iniciar sesión.');
   }else if(mode==='login'){
    const session=await api.login({correo:form.correo.trim(),password:form.password});saveSession(session,recordar);const soundDuration=emitFeedback('exito');await new Promise(resolve=>window.setTimeout(resolve,soundDuration));location.assign('/app');

   }
  }catch(e){const failure=describeAuthError(e,mode);setError(failure.message);setFieldErrors(failure.fields);setErrorKind(failure.kind);triggerErrorFeedback();
  }finally{submitting.current=false;setBusy(false);}
 }
 useEffect(()=>{if(mode==='login'&&new URLSearchParams(window.location.search).get('recuperada')==='1')setNotice('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');},[mode]);
 const passLength=(mode==='reset'?form.passwordNueva:form.password).length;
 const accountMode=['login','register'].includes(mode);
 return <div className="auth-v2">
  <aside className="auth-v2-panel" aria-label="Información sobre Documenta IA">
   <a href="/" className="brand-mark auth-v2-brand"><BrandMark/>Documenta IA</a>
   <div ref={visualPanel} className={`auth-v2-panel-main${accountMode?' auth-v2-panel-mascot':''}`}><div className="auth-v2-overline"><span className="mini-dot" aria-hidden="true"/> TU ESPACIO, TUS DOCUMENTOS</div>
    {!accountMode&&<><h1>Ideas claras.<br/><span>Documentos mejores.</span></h1><p>Desde la primera idea hasta el último detalle, trabajas con la tranquilidad de tener todo en un mismo lugar.</p></>}
    {accountMode?<div className="auth-character"><Personaje3D/></div>:<div className="auth-preview" aria-hidden="true"><div className="auth-preview-heading"><span>▤</span> Documento de ejemplo <span className="auth-preview-dots">● ● ●</span></div><div className="auth-preview-body"><small>DOCUMENTO FORMAL</small><h3>Contrato de servicios</h3><div className="auth-preview-line wide"/><div className="auth-preview-line"/><div className="auth-preview-line short"/><div className="auth-preview-line wide"/><div className="auth-preview-line"/><div className="auth-preview-line short"/></div><div className="auth-preview-bubble">✓ Guardado automáticamente</div></div>}
   </div>
   <div className="auth-v2-panel-bottom"><ShieldCheck size={18}/> Tus documentos. Tu control.</div>
  </aside>
  <main className="auth-v2-main" id="contenido-principal">
   <div className="auth-v2-top"><a href="/" className="back-link"><ArrowLeft size={17}/> Volver al inicio</a><span className="auth-v2-help">¿Necesitas ayuda? <a href="/#preguntas">Ver preguntas</a></span></div>
   <div className="auth-v2-form-container">
    <div className="auth-v2-mobile-brand"><a href="/" className="brand-mark"><BrandMark/> Documenta IA</a></div>
    {accountMode&&<nav className="auth-v2-tabs has-indicator" aria-label="Acceso a la cuenta"><span className="auth-v2-tab-indicator" aria-hidden="true" style={{transform:mode==='register'?'translateX(calc(100% + 4px))':'translateX(0)'}}/><a href="/ingresar" className={mode==='login'?'current':''} aria-current={mode==='login'?'page':undefined} aria-disabled={busy||googleBusy} onClick={event=>accountLink(event,'login')}>Iniciar sesión</a><a href="/registro" className={mode==='register'?'current':''} aria-current={mode==='register'?'page':undefined} aria-disabled={busy||googleBusy} onClick={event=>accountLink(event,'register')}>Crear cuenta</a></nav>}
    <ContentTransition transitionKey={mode} direction={direction} label={view.title}>
    {!recoveryMode&&<div className="auth-v2-heading"><div className="overline">{view.flag}</div><h2>{view.title}</h2><p>{view.subtitle}</p></div>}
    {error&&<div id={baseId+'error'} tabIndex={-1} role="alert" className="notice error auth-v2-alert auth-error-summary"><span aria-hidden="true">!</span><div>{error}{['connection','service'].includes(errorKind)&&<button type="button" className="btn btn-outline btn-sm" disabled={busy||googleBusy} onClick={()=>document.getElementById(baseId+'form')?.requestSubmit()}>Reintentar</button>}</div></div>}
    {notice&&<div role="status" className="notice success auth-v2-alert"><CheckCircle2 size={18}/>{notice} {mode==='register'&&<a href="/ingresar" className="inline-link" onClick={event=>accountLink(event,'login')}>Inicia sesión aquí</a>}</div>}
    {accountMode&&<><button type="button" className="btn btn-outline btn-full auth-google" disabled={busy||googleBusy} aria-busy={googleBusy} onClick={()=>{setGoogleBusy(true);window.location.assign(api.googleStartUrl(mode,recordar));}}>{googleBusy?<LoaderCircle className="rotate-loading" size={20}/>:<GoogleMark/>}{googleBusy?'Conectando con Google…':'Continuar con Google'}</button><div className="auth-google-divider"><span>o continúa con tu correo</span></div></>}
    {mode==='verify'?<>{verifying?<div className="form-skeleton" role="status" aria-live="polite" aria-busy="true"><span className="sr-only">Comprobando enlace de verificación...</span><Skeleton style={{width:'90%'}}/><Skeleton style={{width:'72%'}}/></div>:<><p className="auth-v2-body-message">{verified?'Tu correo de recuperación está verificado.':'Puedes regresar a tu cuenta para solicitar otra verificación si el enlace expiró.'}</p>{error&&token&&<button type="button" className="btn btn-outline btn-full" onClick={()=>setVerifyAttempt(attempt=>attempt+1)}>Reintentar verificación</button>}</>}<a className="btn btn-primary btn-full" href="/ingresar">Ir al inicio de sesión <ArrowRight size={18}/></a></>:recoveryMode?<PasswordRecoveryForm/>:<form id={baseId+'form'} onSubmit={submit} onInvalid={handleInvalid} className="auth-v2-form">
     {mode==='register'&&<div className="auth-v2-name-grid"><div className="form-field"><label htmlFor={baseId+'nombres'}>Nombres</label><input id={baseId+'nombres'} className="input" autoComplete="given-name" required minLength={2} maxLength={100} placeholder="Tus nombres" {...field('nombres')}/>{fieldError('nombres')}</div><div className="form-field"><label htmlFor={baseId+'apellidos'}>Apellidos</label><input id={baseId+'apellidos'} className="input" autoComplete="family-name" required minLength={2} maxLength={100} placeholder="Tus apellidos" {...field('apellidos')}/>{fieldError('apellidos')}</div></div>}
     {['login','register'].includes(mode)&&<div className="form-field"><label htmlFor={baseId+'correo'}>Correo electrónico</label><div className="field-icon-wrap"><Mail size={19}/><input id={baseId+'correo'} className="input" type="email" autoComplete="email" required maxLength={150} inputMode="email" placeholder="nombre@correo.com" {...field('correo')}/></div>{fieldError('correo')}</div>}
     {['login','register'].includes(mode)&&<div className="form-field"><div className="field-heading"><label htmlFor={baseId+'password'}>Contraseña</label>{mode==='login'&&<a href="/recuperar" className="inline-link">¿Olvidaste tu contraseña?</a>}</div><div className="field-icon-wrap has-trailing"><LockKeyhole size={19}/><input id={baseId+'password'} className="input" autoComplete={mode==='login'?'current-password':'new-password'} type={show?'text':'password'} required minLength={mode==='register'?10:1} maxLength={100} placeholder="Ingresa tu contraseña" {...field('password')}/><button type="button" aria-label={show?'Ocultar contraseña':'Mostrar contraseña'} aria-pressed={show} title={show?'Ocultar contraseña':'Mostrar contraseña'} onClick={()=>setShow(v=>!v)}>{show?<EyeOff size={20}/>:<Eye size={20}/>}</button></div>{fieldError('password')}{mode==='register'&&<div className="password-guidance"><span className={passLength>=10?'valid':''} aria-hidden="true">{passLength>=10?'✓':'○'}</span> Mínimo 10 caracteres</div>}</div>}
     {mode==='login'&&<label className="auth-check"><input type="checkbox" checked={recordar} onChange={e=>setRecordar(e.target.checked)}/> Recordarme en este dispositivo</label>}
     <button type="submit" disabled={busy||googleBusy} aria-busy={busy} className={`btn btn-primary btn-full auth-v2-submit${shakeCount?` auth-submit-shake-${shakeCount%2}`:''}`}>{busy?<><LoaderCircle className="rotate-loading" size={20}/> Procesando…</>:<>{({login:'Entrar a mi espacio',register:'Crear mi cuenta',forgot:'Enviar enlace de recuperación',reset:'Cambiar contraseña'})[mode]}<ArrowRight size={19}/></>}</button>
     {mode==='register'&&<p className="auth-v2-legal">Al registrarte, aceptas utilizar la IA como apoyo de redacción. Revisa el contenido antes de usarlo.</p>}
    </form>}
    </ContentTransition>
    {accountMode&&<p className="auth-v2-switch">{mode==='login'?<>¿Aún no tienes una cuenta? <a href="/registro" aria-disabled={busy||googleBusy} onClick={event=>accountLink(event,'register')}>Regístrate</a></>:<>¿Ya tienes una cuenta? <a href="/ingresar" aria-disabled={busy||googleBusy} onClick={event=>accountLink(event,'login')}>Inicia sesión</a></>}</p>}
   </div>
   <div className="auth-v2-bottom"><ShieldCheck size={15}/> Acceso seguro a tu espacio de trabajo</div>
  </main>
 </div>;
}
