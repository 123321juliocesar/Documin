import React,{lazy,Suspense,startTransition,useCallback,useEffect,useRef,useState} from 'react';
import {SidebarBackdrop,ViewTransition} from './Transitions.jsx';
import BrandMark from './BrandMark.jsx';
import {FileText,LayoutDashboard,Library,FolderOpen,FileClock,Settings,HelpCircle,LogOut,Plus,ShieldCheck,Users,Tags,PanelLeftClose,Menu,ChevronRight,Bell,AlertCircle,CheckCircle2,Info,Archive,Sparkles} from '../lib/icons.jsx';
import { api,clearSession,getSession,saveSession,isAdmin } from '../lib/api.js';
import { emitFeedback } from '../lib/multimodal/feedback.js';
import {Loading,WorkspaceSkeleton,getInitials} from './UI.jsx';
const Dashboard=lazy(()=>import('./Dashboard.jsx'));
const ChatPage=lazy(()=>import('./ChatPage.jsx'));
const Templates=lazy(()=>import('./Templates.jsx'));
const Documents=lazy(()=>import('./Documents.jsx'));
const EditorPage=lazy(()=>import('./EditorPage.jsx'));
const AdminPanel=lazy(()=>import('./AdminPanel.jsx'));
const SettingsPage=lazy(()=>import('./SettingsPage.jsx'));
const SoundSettings=lazy(()=>import('./SoundSettings.jsx'));
import ScrollRail from './ScrollRail.jsx';
import GlobalControlsHost from './GlobalControlsHost.jsx';

const views={inicio:'Panel principal',chat:'Chat con IA',plantillas:'Plantillas',documentos:'Documentos',borradores:'Borradores',archivados:'Archivados',editor:'Editor de documentos',configuracion:'Configuración',sonidos:'Sonidos de estado',administracion:'Administración',ayuda:'Centro de ayuda'};
const SIDEBAR_KEY='documenta_sidebar_collapsed';
function currentRoute(){const q=new URLSearchParams(location.search);return {view:views[q.get('vista')]?q.get('vista'):'inicio',id:q.get('id')};}
export default function AppShell(){
  const [route,setRoute]=useState({view:'inicio',id:null});const [session,setSession]=useState(null); const [profile,setProfile]=useState(null);
  const [ready,setReady]=useState(false); const [toasts,setToasts]=useState([]); const [counts,setCounts]=useState({});
  const [mobileOpen,setMobileOpen]=useState(false); const [reload,setReload]=useState(0);
  const [sidebarCollapsed,setSidebarCollapsed]=useState(()=>{try{return localStorage.getItem(SIDEBAR_KEY)==='true';}catch{return false;}});
  const [isMobile,setIsMobile]=useState(false);
  const sidebarToggle=useRef(null);
  const closeSidebar=useCallback(()=>{sidebarToggle.current?.focus({preventScroll:true});setMobileOpen(false);},[]);
  useEffect(()=>{
    const query=window.matchMedia('(max-width:800px)');
    const update=()=>{setIsMobile(query.matches);setMobileOpen(false);};
    update();query.addEventListener('change',update);
    return()=>query.removeEventListener('change',update);
  },[]);
  useEffect(()=>{try{localStorage.setItem(SIDEBAR_KEY,String(sidebarCollapsed));}catch{}},[sidebarCollapsed]);
  const sidebarOpen=isMobile?mobileOpen:!sidebarCollapsed;
  const toggleSidebar=()=>{if(isMobile)setMobileOpen(value=>!value);else setSidebarCollapsed(value=>!value);};
  const sidebarToggleLabel=sidebarOpen?'Ocultar menú lateral':'Mostrar menú lateral';
  const announce=useCallback((message,type='info')=>{const id=Math.random().toString(36).slice(2);setToasts(t=>[...t,{id,message,type}]);if(!['error','partial'].includes(type))setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)),6000);},[]);
  const notify=useCallback((message,type='success')=>{
    if(type==='error')emitFeedback('error',{message,onVisual:announce});
    else if(type==='cancelled')emitFeedback('cancelacion',{message,onVisual:announce});
    else if(type==='success')emitFeedback('exito',{message,onVisual:announce});
    else announce(message,type);
  },[announce]);
  const nav=useCallback(async(view,id)=>{if(typeof window!=='undefined'&&window.__documentaAntesSalir){const autorizado=await window.__documentaAntesSalir();if(!autorizado)return;}const params=new URLSearchParams(); if(view!=='inicio')params.set('vista',view);if(id)params.set('id',String(id));history.pushState({},'',`/app${params.size?'?'+params.toString():''}`);startTransition(()=>setRoute({view,id:id||null}));setMobileOpen(false);document.querySelector(".app-main")?.scrollTo({top:0,behavior:"instant"});},[]);
  const refresh=useCallback(()=>setReload(x=>x+1),[]);
  useEffect(()=>{window.addEventListener('documenta:connection-restored',refresh);return()=>window.removeEventListener('documenta:connection-restored',refresh);},[refresh]);
  useEffect(()=>{const onEsc=(e)=>{if(e.key==='Escape'&&mobileOpen)closeSidebar();};window.addEventListener('keydown',onEsc);return()=>window.removeEventListener('keydown',onEsc);},[mobileOpen,closeSidebar]);
  useEffect(()=>{const routeHandler=()=>startTransition(()=>setRoute(currentRoute())); routeHandler();window.addEventListener('popstate',routeHandler);return()=>window.removeEventListener('popstate',routeHandler);},[]);
  useEffect(()=>{
    const voiceHandler=(event)=>{
      const view=event.detail?.view;
      if(view&&views[view])nav(view);
    };
    window.addEventListener('documenta:voice-navigate',voiceHandler);
    return()=>window.removeEventListener('documenta:voice-navigate',voiceHandler);
  },[nav]);
  useEffect(()=>{const s=getSession();if(!s?.token){location.replace('/ingresar');return;}
    setSession(s);
    const controller=new AbortController();
    api.me(controller.signal).then(u=>{setProfile(u);setReady(true);}).catch(e=>{if(controller.signal.aborted)return;if(e.status===401){clearSession();location.replace('/ingresar');return;}notify(e.message,'error');setProfile(s.usuario);setReady(true);});
    const unauthorized=()=>{clearSession();location.replace('/ingresar');};window.addEventListener('documenta:unauthorized',unauthorized);return()=>{controller.abort();window.removeEventListener('documenta:unauthorized',unauthorized);};
  },[]);
  useEffect(()=>{if(!ready)return;let active=true;api.docs().then(docs=>{if(active)setCounts({docs:docs.length,drafts:docs.filter(d=>d.estado==='borrador'||d.tiene_cambios_pendientes).length});}).catch(error=>{if(active)notify(error.message,'error');});return()=>{active=false;};},[reload,ready,notify]);
  async function logout(){if(window.__documentaAntesSalir){const ok=await window.__documentaAntesSalir();if(!ok)return;}clearSession();location.assign('/');}
  const user=profile||session?.usuario;const admin=isAdmin(user);
  const mainMenu=[{key:'inicio',icon:LayoutDashboard,name:'Panel principal'},{key:'chat',icon:Sparkles,name:'Chat con IA'},{key:'plantillas',icon:Library,name:'Plantillas'},{key:'documentos',icon:FolderOpen,name:'Documentos'},{key:'borradores',icon:FileClock,name:'Borradores',count:counts.drafts},{key:'archivados',icon:Archive,name:'Archivados'},{key:'sonidos',icon:Bell,name:'Sonidos de estado'}];
  if(!ready)return <WorkspaceSkeleton/>;
  return <div className={'app-layout'+(sidebarCollapsed?' sidebar-collapsed':'')}>
    <SidebarBackdrop visible={isMobile&&mobileOpen} onClose={closeSidebar}/>
    <aside id="menu-lateral" className={'sidebar '+(mobileOpen?'open':'')} aria-label="Menú lateral" aria-hidden={!sidebarOpen} inert={!sidebarOpen}>
      <a href="/app" className="logo" onClick={e=>{e.preventDefault();nav('inicio');}}><BrandMark/>Documenta IA</a>
      <div className="sidebar-label">Mi espacio</div>
      <nav aria-label="Principal">{mainMenu.map(i=><button key={i.key} title={i.name} type="button" className="nav-item" aria-current={route.view===i.key?'page':undefined} onClick={()=>nav(i.key)}><i.icon size={17}/><span>{i.name}</span>{i.count>0&&<span className="nav-badge">{i.count}</span>}</button>)}</nav>
      {admin&&<><div className="sidebar-label">Administrador</div><button type="button" className="nav-item" title="Administración" aria-current={route.view==='administracion'?'page':undefined} onClick={()=>nav('administracion')}><ShieldCheck size={17}/><span>Administración</span></button></>}
      <div className="sidebar-bottom"><button title="Configuración" className="nav-item" aria-current={route.view==='configuracion'?'page':undefined} onClick={()=>nav('configuracion')}><Settings size={17}/><span>Configuración</span></button><button title="Ayuda" className="nav-item" aria-current={route.view==='ayuda'?'page':undefined} onClick={()=>nav('ayuda')}><HelpCircle size={17}/><span>Centro de ayuda</span></button><button title="Cerrar sesión" className="nav-item" onClick={logout}><LogOut size={17}/><span>Cerrar sesión</span></button><div className="user-mini"><div className="avatar">{getInitials(user)}</div><div className="meta"><strong>{user?.nombres} {user?.apellidos}</strong><small>● {admin?'Administrador':'Cuenta activa'}</small></div></div></div>
    </aside>
    <div className="app-main"><header className="app-topbar"><div className="row"><button type="button" aria-label={sidebarToggleLabel} title={sidebarToggleLabel} aria-expanded={sidebarOpen} aria-controls="menu-lateral" ref={sidebarToggle} className="icon-button sidebar-toggle" onClick={toggleSidebar}>{sidebarOpen?<PanelLeftClose size={19}/>:<Menu size={19}/>}</button><div className="breadcrumbs"><span>Mi espacio</span><ChevronRight size={13}/><strong style={{color:'var(--ink)'}}>{views[route.view]}</strong></div></div><div className="row app-account-actions"><span className="tag tag-neutral" style={{whiteSpace:'nowrap'}}>{admin?'Administrador':'Mi cuenta'}</span><button className="icon-button" type="button" title="Configuración" onClick={()=>nav('configuracion')}><Settings size={18}/></button><div className="avatar" style={{width:32,height:32}}>{getInitials(user)}</div></div><GlobalControlsHost/></header>
      <main className="app-content" id="contenido-principal" tabIndex={-1}>
        <Suspense fallback={<Loading text="Cargando sección..."/>}>
        <ViewTransition transitionKey={route.view+':'+(route.id||'')}>
        {route.view==='inicio'&&<Dashboard navigate={nav} reload={reload} notify={notify}/>}
        {route.view==='chat'&&<ChatPage navigate={nav} notify={notify} refresh={refresh}/>}
        {route.view==='plantillas'&&<Templates navigate={nav} notify={notify} refresh={refresh} admin={admin} reload={reload}/>}
        {['documentos','borradores','archivados'].includes(route.view)&&<Documents kind={route.view} navigate={nav} notify={notify} refresh={refresh} reload={reload}/>}
        {route.view==='editor'&&<EditorPage key={route.id||'nuevo'} id={route.id} navigate={nav} notify={notify} refresh={refresh}/>}
        {route.view==='configuracion'&&<SettingsPage user={user} onUpdated={(u)=>{setProfile(u);refresh();}} notify={notify}/>}
        {route.view==='sonidos'&&<SoundSettings navigate={nav}/>}
        {route.view==='administracion'&&(admin?<AdminPanel notify={notify} refresh={refresh}/>:<div className="notice error">Acceso exclusivo para administradores.</div>)}
        {route.view==='ayuda'&&<HelpPage navigate={nav}/>}
        </ViewTransition>
        </Suspense>
      </main>
    </div>
    <ScrollRail target=".app-main" />
    <div className="toast-stack">{toasts.map(t=><div key={t.id} role={t.type==='error'?'alert':'status'} data-ui-state={t.type} className={'toast '+t.type}>{t.type==='error'?<AlertCircle size={17}/>:t.type==='success'?<CheckCircle2 size={17}/>:<Info size={17}/>}<span style={{flex:1}}>{t.type==='partial'&&<strong>Resultado parcial. </strong>}{t.message}</span><button type="button" aria-label="Cerrar notificación" onClick={()=>setToasts(ts=>ts.filter(x=>x.id!==t.id))} style={{color:'inherit',border:0,background:'transparent',cursor:'pointer'}}>×</button></div>)}</div>
  </div>;
}
function HelpPage({navigate}){return <><div className="page-heading"><div><h1 className="page-title">Centro de ayuda</h1><p className="page-subtitle">Respuestas rápidas para continuar trabajando.</p></div></div><div style={{display:'grid',gap:12,maxWidth:800}}>{[
['¿Cómo comienzo un documento?','Ingresa a Plantillas, elige una categoría y pulsa Usar plantilla. El formulario se adaptará a los campos de esa plantilla.'],
['¿Se guarda automáticamente?','Sí, cuando cambias los campos o el texto, el editor envía el borrador al servidor tras una breve pausa. Espera a ver “Guardado automático” antes de cerrar.'],
['¿Cómo edito un documento guardado?','Abre Documentos y pulsa Editar. Tus cambios quedarán en borrador hasta que confirmes con Guardar versión.'],
['¿Qué hago si el proveedor de IA no responde?','Verifica la clave del proveedor seleccionado, completa los campos obligatorios e intenta de nuevo. También puedes editar sin utilizar la IA.'],
['¿Cómo descargo Word o PDF?','Abre un documento, guarda la versión actual y selecciona PDF o Word en el menú de descargas.'],
['¿Cómo recupero mi contraseña?','En Iniciar sesión selecciona “¿Olvidaste tu contraseña?” y utiliza tu correo registrado o alternativo verificado.']].map(([q,a])=><details key={q} className="card" style={{padding:'18px 22px'}}><summary style={{fontWeight:800,cursor:'pointer',fontSize:14}}>{q}</summary><p className="muted" style={{fontSize:13,marginTop:12,marginBottom:0}}>{a}</p></details>)}<button className="btn btn-brand" style={{alignSelf:'start'}} onClick={()=>navigate('plantillas')}>Explorar plantillas <ChevronRight size={15}/></button></div></>}
