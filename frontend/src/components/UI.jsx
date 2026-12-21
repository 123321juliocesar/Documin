import React,{useEffect,useId,useRef} from 'react';
import {FileText,X,Search,Info,AlertCircle,AlertTriangle,CheckCircle2} from '../lib/icons.jsx';
import {motion,useIsPresent,useReducedMotion} from 'motion/react';
import {transitionFor} from '../lib/motion.js';

export const Skeleton=({className='',style={}})=><span className={`skeleton ${className}`.trim()} style={style} aria-hidden="true"/>;
export const Loading=({text='Cargando información...'})=><div className="loading" data-ui-state="loading" role="status" aria-live="polite" aria-busy="true"><span className="spinner" aria-hidden="true"/>{text}</div>;
export const Empty=({icon:Icon=FileText,title='No hay información todavía',text='',action})=><div className="empty ui-state-empty" data-ui-state="empty" role="status"><div className="icon-chip" aria-hidden="true"><Icon size={23}/></div><h3>{title}</h3>{text&&<p>{text}</p>}{action}</div>;
const stateDetails={
 loading:{title:'Cargando información...',icon:Info},
 partial:{title:'Información parcial',icon:Info},
 imperfect:{title:'Faltan datos por completar',icon:AlertTriangle},
 error:{title:'No se pudo completar la operación',icon:AlertCircle},
 success:{title:'Operación completada',icon:CheckCircle2},
};
export function StateNotice({state='partial',title,description,action,children}){
 const details=stateDetails[state]||stateDetails.partial,Icon=details.icon;
 return <div className={`ui-state ui-state-${state}`} data-ui-state={state} role={state==='error'?'alert':'status'} aria-busy={state==='loading'||undefined}>
  <span className="ui-state-icon" aria-hidden="true">{state==='loading'?<span className="spinner"/>:<Icon size={19}/>}</span>
  <div className="ui-state-copy"><strong>{title||details.title}</strong>{description&&<p>{description}</p>}{children}</div>
  {action&&<div className="ui-state-action">{action}</div>}
 </div>;
}
export function RequestError({message='No se pudo cargar la información.',onRetry,retained=false}){
 return <ErrorState state={retained?'partial':'error'} description={message} action={onRetry&&<button type="button" className="btn btn-primary" onClick={onRetry}><span aria-hidden="true">↻</span>Intentar de nuevo</button>}>
  {retained&&<p>Mostramos los últimos datos disponibles. Pueden haber cambiado; vuelve a actualizar.</p>}
 </ErrorState>;
}
export function ErrorState({state='error',description,action,children}){
 const connection=description?.includes('No se pudo contactar con el servidor')||description?.includes('El servidor tardó demasiado');
 const title=connection?'No podemos conectar con el servidor':state==='partial'?'Información parcial':'No se pudo cargar la información.';
 return <section className={`request-error-state is-${state}${connection?' is-connection':''}`} data-ui-state={state} role={state==='error'?'alert':'status'}>
  <div className="request-error-art" aria-hidden="true">
   {connection&&<svg className="request-error-wifi" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M3 10a22 22 0 0 1 23-2M7 15a15 15 0 0 1 15-2M11 20a8 8 0 0 1 6-2M16 25h.01M4 28 28 4"/></svg>}
   <img src="/offline-bear.png" width="512" height="768" alt="" loading="eager" decoding="async"/>
  </div>
  <div className="request-error-copy"><h2>{title}</h2>
   <p className="request-error-message"><span aria-hidden="true">!</span><span>{description}</span></p>
   {children}{action&&<div className="request-error-actions">{action}</div>}
  </div>
 </section>;
}
function SkeletonStatus({children}){return <span className="sr-only" role="status" aria-live="polite">{children}</span>;}
export function DashboardSkeleton(){
 return <div className="dashboard-skeleton" aria-busy="true"><SkeletonStatus>Cargando el panel principal...</SkeletonStatus>
  <div className="page-heading"><div><Skeleton className="skeleton-title" style={{width:190}}/><Skeleton style={{width:340,maxWidth:'70vw',marginTop:9}}/></div><Skeleton className="skeleton-button" style={{width:155}}/></div>
  <div className="stats-grid">{[1,2,3].map(key=><div className="card stat" key={key}><Skeleton style={{width:'55%'}}/><Skeleton className="skeleton-number" style={{width:70,marginTop:16}}/><Skeleton className="skeleton-icon"/></div>)}</div>
  <section className="card skeleton-banner"><div className="skeleton-circle"/><div className="skeleton-banner-copy"><Skeleton style={{width:180}}/><Skeleton style={{width:'min(530px,70vw)',marginTop:10}}/></div><Skeleton className="skeleton-button" style={{width:125}}/></section>
  <div className="skeleton-section-heading"><Skeleton className="skeleton-title" style={{width:190}}/><Skeleton style={{width:88}}/></div>
  <div className="dash-grid">{[1,2,3].map(key=><div className="card dash-template skeleton-template" key={key}><Skeleton className="skeleton-icon"/><Skeleton className="skeleton-title" style={{width:'70%'}}/><Skeleton style={{width:'100%'}}/><Skeleton style={{width:'83%'}}/><Skeleton style={{width:'55%',marginTop:'auto'}}/></div>)}</div>
  <div className="dashboard-bottom"><section className="card skeleton-list-card"><Skeleton className="skeleton-title" style={{width:170,marginBottom:15}}/>{[1,2,3,4].map(key=><div className="skeleton-list-row" key={key}><Skeleton className="skeleton-icon"/><div><Skeleton style={{width:150}}/><Skeleton style={{width:95,marginTop:8}}/></div></div>)}</section><section className="card skeleton-promo"><Skeleton className="skeleton-icon"/><Skeleton className="skeleton-title" style={{width:'82%',marginTop:15}}/><Skeleton style={{width:'100%',marginTop:12}}/><Skeleton style={{width:'65%',marginTop:8}}/></section></div>
 </div>;
}
export function TemplateGridSkeleton(){
 return <div className="template-skeleton" aria-busy="true"><SkeletonStatus>Cargando plantillas...</SkeletonStatus>
  <div className="page-heading"><div><Skeleton className="skeleton-title" style={{width:260}}/><Skeleton style={{width:390,maxWidth:'75vw',marginTop:9}}/></div><Skeleton className="skeleton-button" style={{width:165}}/></div>
  <div className="toolbar"><Skeleton className="skeleton-search"/><Skeleton className="skeleton-select"/></div><div className="skeleton-result-row"><Skeleton style={{width:130}}/><Skeleton style={{width:220}}/></div>
  <div className="template-grid">{[1,2,3,4,5,6].map(key=><div className="card template-card skeleton-template" key={key}><div className="row-between"><Skeleton className="skeleton-icon"/><Skeleton className="skeleton-pill"/></div><Skeleton className="skeleton-title" style={{width:'72%'}}/><Skeleton style={{width:'100%'}}/><Skeleton style={{width:'87%'}}/><Skeleton style={{width:'56%',marginTop:'auto'}}/></div>)}</div>
 </div>;
}
export function DocumentsTableSkeleton({kind='documentos'}){
 const title=kind==='borradores'?'Mis borradores':kind==='archivados'?'Archivados':'Mis documentos';
 return <div className="documents-skeleton" aria-busy="true"><SkeletonStatus>Cargando {title.toLowerCase()}...</SkeletonStatus>
  <div className="page-heading"><div><Skeleton className="skeleton-title" style={{width:190}}/><Skeleton style={{width:360,maxWidth:'75vw',marginTop:9}}/></div><Skeleton className="skeleton-button" style={{width:145}}/></div>
  <div className="toolbar"><Skeleton className="skeleton-search"/><Skeleton className="skeleton-pill"/></div>
  <div className="card table-wrap skeleton-table-card"><div className="skeleton-table-head">{[1,2,3,4].map(key=><Skeleton key={key} style={{width:'70%'}}/>)}</div>{[1,2,3,4,5].map(key=><div className="skeleton-table-row" key={key}><div className="skeleton-table-name"><Skeleton className="skeleton-icon"/><div><Skeleton style={{width:150}}/><Skeleton style={{width:105,marginTop:8}}/></div></div><Skeleton className="skeleton-pill"/><Skeleton style={{width:95}}/><div className="skeleton-table-actions"><Skeleton className="skeleton-button"/><Skeleton className="skeleton-icon"/></div></div>)}</div>
 </div>;
}
export function AdminPanelSkeleton(){
 return <div className="admin-skeleton" aria-busy="true"><SkeletonStatus>Cargando herramientas de administración...</SkeletonStatus>
  <div className="page-heading"><div><Skeleton className="skeleton-title" style={{width:200}}/><Skeleton style={{width:410,maxWidth:'75vw',marginTop:9}}/></div><Skeleton className="skeleton-pill" style={{width:145}}/></div>
  <div className="tabs skeleton-tabs">{[1,2,3].map(key=><Skeleton className="skeleton-button" key={key} style={{width:key===2?150:115}}/>)}</div>
  <div className="toolbar"><Skeleton className="skeleton-search"/><Skeleton className="skeleton-button" style={{width:145}}/></div>
  <div className="card table-wrap skeleton-table-card"><div className="skeleton-table-head">{[1,2,3,4,5].map(key=><Skeleton key={key} style={{width:'70%'}}/>)}</div>{[1,2,3,4,5].map(key=><div className="skeleton-table-row admin-skeleton-row" key={key}>{[1,2,3,4,5].map(column=><Skeleton key={column} style={{width:column===1?'78%':'65%'}}/>)}</div>)}</div>
 </div>;
}
export function EditorSkeleton(){
 return <div className="editor-skeleton" aria-busy="true"><SkeletonStatus>Abriendo documento y borrador...</SkeletonStatus>
  <div className="page-heading"><div><Skeleton className="skeleton-button" style={{width:115,marginBottom:12}}/><Skeleton className="skeleton-title" style={{width:280}}/><Skeleton style={{width:150,marginTop:10}}/></div><div className="skeleton-actions"><Skeleton className="skeleton-button" style={{width:78}}/><Skeleton className="skeleton-button" style={{width:78}}/><Skeleton className="skeleton-button" style={{width:125}}/></div></div>
  <div className="editor-shell"><div className="editor-canvas"><div className="editor-toolbar skeleton-toolbar">{[1,2,3,4,5,6,7,8].map(key=><Skeleton className="skeleton-icon" key={key}/>)}</div><div className="editor-paper skeleton-paper"><Skeleton className="skeleton-title" style={{width:'58%',margin:'0 auto 34px'}}/>{[1,2,3,4,5,6,7,8,9,10,11].map(key=><Skeleton key={key} style={{width:key%4===0?'64%':key%3===0?'86%':'100%',marginBottom:14}}/>)}</div></div>
   <aside className="editor-side"><section className="card skeleton-side-card"><Skeleton className="skeleton-title" style={{width:'70%'}}/><Skeleton style={{width:'100%',marginTop:15}}/><Skeleton style={{width:'83%',marginTop:8}}/></section><section className="card skeleton-side-card"><div className="row-between"><Skeleton className="skeleton-button" style={{width:'30%'}}/><Skeleton className="skeleton-button" style={{width:'30%'}}/><Skeleton className="skeleton-button" style={{width:'30%'}}/></div><Skeleton style={{width:'72%',marginTop:22}}/>{[1,2,3,4].map(key=><div key={key}><Skeleton style={{width:'38%',marginTop:14}}/><Skeleton className="skeleton-input" style={{marginTop:7}}/></div>)}</section></aside>
  </div>
 </div>;
}
export function FormSkeleton({rows=4}){
 return <div className="form-skeleton" aria-busy="true"><SkeletonStatus>Cargando formulario...</SkeletonStatus>{Array.from({length:rows},(_,index)=><div className="form-field" key={index}><Skeleton style={{width:`${35+(index%3)*12}%`}}/><Skeleton className="skeleton-input"/></div>)}</div>;
}
export function WorkspaceSkeleton(){
 return <div className="app-layout workspace-skeleton" aria-busy="true"><SkeletonStatus>Preparando tu espacio de trabajo...</SkeletonStatus><aside className="sidebar"><div className="logo"><Skeleton className="skeleton-icon"/><Skeleton style={{width:115}}/></div><Skeleton style={{width:85,margin:'12px 13px'}}/>{[1,2,3,4,5,6,7].map(key=><div className="workspace-nav-skeleton" key={key}><Skeleton className="skeleton-icon"/><Skeleton style={{width:`${55+(key%3)*15}%`}}/></div>)}<div className="sidebar-bottom"><div className="user-mini"><Skeleton className="skeleton-circle"/><div className="meta"><Skeleton style={{width:100}}/><Skeleton style={{width:70,marginTop:8}}/></div></div></div></aside><div className="app-main"><header className="app-topbar"><Skeleton style={{width:185}}/><div className="row"><Skeleton className="skeleton-pill" style={{width:110}}/><Skeleton className="skeleton-circle"/></div></header><main className="app-content"><DashboardSkeleton/></main></div></div>;
}
export function Modal({title,children,onClose,actions}){
 const dialogRef=useRef(null),id=useId();
 const present=useIsPresent(),reduced=useReducedMotion();
 useEffect(()=>{
  if(!present)return;
  const previous=document.activeElement;
  const dialog=dialogRef.current;
  const focusable=()=>[...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]')].filter(el=>el.getClientRects().length);
  const first=focusable()[0];(first||dialog)?.focus();
  function keyboard(e){if(e.key==='Escape'){e.preventDefault();onClose?.();return;}
   if(e.key!=='Tab')return;const list=focusable();if(!list.length)return;const f=list[0],l=list.at(-1);
   if(e.shiftKey&&document.activeElement===f){e.preventDefault();l.focus();}
   else if(!e.shiftKey&&document.activeElement===l){e.preventDefault();f.focus();}
  }
  document.addEventListener('keydown',keyboard);
  return()=>{document.removeEventListener('keydown',keyboard);previous?.focus?.();};
 },[present]);
 return <motion.div className="modal-overlay" role="presentation" aria-hidden={!present} onMouseDown={e=>{if(present&&e.target===e.currentTarget)onClose?.();}}
  initial={{opacity:reduced?1:0}} animate={{opacity:1}} exit={{opacity:0}} transition={transitionFor('overlay',reduced)}>
  <motion.section ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} inert={!present}
   initial={{y:reduced?0:6}} animate={{y:0}} exit={{y:reduced?0:4}} transition={transitionFor('overlay',reduced)}>
    <header className="modal-head"><h2 id={id}>{title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar ventana"><X size={19}/></button></header>
    {children}{actions&&<div className="modal-actions">{actions}</div>}
  </motion.section>
 </motion.div>;
}
export const SearchInput=({value,onChange,placeholder='Buscar...'})=><div className="search-wrap"><Search size={18}/><input type="search" className="input" value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} aria-label="Buscar"/></div>;
export const dateLabel=value=>{if(!value)return '—';const d=new Date(value);return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('es-PE',{year:'numeric',month:'short',day:'numeric'}).format(d);};
export const getInitials=u=>((u?.nombres?.[0]||'')+(u?.apellidos?.[0]||'')).toUpperCase()||'US';
