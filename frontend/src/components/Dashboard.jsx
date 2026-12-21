import React,{useEffect,useRef,useState} from 'react';
import {Plus,FileText,Library,FileClock,ArrowUpRight,ArrowRight,Sparkles,Clock3} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {Empty,RequestError,StateNotice,Skeleton,dateLabel} from './UI.jsx';
import PaginatedList from './PaginatedList.jsx';

function isAbort(error){return error?.name==='AbortError';}

export default function Dashboard({navigate,reload,notify}){
 const [docs,setDocs]=useState([]),[templates,setTemplates]=useState([]);
 const [docsLoading,setDocsLoading]=useState(true),[templatesLoading,setTemplatesLoading]=useState(true);
 const [docsRefreshing,setDocsRefreshing]=useState(false),[templatesRefreshing,setTemplatesRefreshing]=useState(false);
 const [docsError,setDocsError]=useState(''),[templatesError,setTemplatesError]=useState('');
 const [retry,setRetry]=useState(0);
 const docsLoaded=useRef(false),templatesLoaded=useRef(false);

 useEffect(()=>{
  const controller=new AbortController();let active=true;
  if(docsLoaded.current)setDocsRefreshing(true);else setDocsLoading(true);
  if(templatesLoaded.current)setTemplatesRefreshing(true);else setTemplatesLoading(true);
  Promise.allSettled([api.docs(),api.templates('',controller.signal)]).then(([documentsResult,templatesResult])=>{
   if(!active)return;
   if(documentsResult.status==='fulfilled'){
    setDocs(documentsResult.value);docsLoaded.current=true;setDocsError('');
   }else if(!isAbort(documentsResult.reason))setDocsError(documentsResult.reason.message||'No se pudieron cargar los documentos.');
   if(templatesResult.status==='fulfilled'){
    setTemplates(templatesResult.value);templatesLoaded.current=true;setTemplatesError('');
   }else if(!isAbort(templatesResult.reason))setTemplatesError(templatesResult.reason.message||'No se pudieron cargar las plantillas.');
  }).finally(()=>{
   if(active){setDocsLoading(false);setTemplatesLoading(false);setDocsRefreshing(false);setTemplatesRefreshing(false);}
  });
  return()=>{active=false;controller.abort();};
 },[reload,retry]);

 const retryLoad=()=>setRetry(value=>value+1);
 const total=docs.filter(d=>d.estado==='guardado').length;
 const drafts=docs.filter(d=>d.estado==='borrador'||d.tiene_cambios_pendientes).length;
 const stats=[
  {title:'Documentos guardados',count:total,loaded:docsLoaded.current,loading:docsLoading,icon:FileText,click:'documentos'},
  {title:'Plantillas disponibles',count:templates.length,loaded:templatesLoaded.current,loading:templatesLoading,icon:Library,click:'plantillas'},
  {title:'Borradores',count:drafts,loaded:docsLoaded.current,loading:docsLoading,icon:FileClock,click:'borradores'}
 ];

 return <div aria-busy={docsLoading||templatesLoading}>
  <div className="page-heading"><div><h1 className="page-title">Dashboard</h1><p className="page-subtitle">Plataforma para la gestión y generación de documentos asistida por IA.</p></div><button className="btn btn-primary" onClick={()=>navigate('plantillas')}>Nuevo documento <Plus size={17}/></button></div>
  {Boolean(docsError)!==Boolean(templatesError)&&<StateNotice state="partial" description="Una sección no se pudo actualizar. Puedes seguir usando las secciones disponibles."/>}
  <div className="stats-grid">{stats.map(s=><button key={s.title} onClick={()=>navigate(s.click)} className="card stat" style={{textAlign:'left',cursor:'pointer'}} aria-busy={s.loading&&!s.loaded}><div className="stat-label">{s.title}</div><div className="stat-value">{s.loading&&!s.loaded?<Skeleton style={{width:64,height:30}}/>:s.loaded?String(s.count).padStart(2,'0'):'—'}</div><div className="stat-icon"><s.icon size={19}/></div></button>)}</div>
  <section className="card" style={{padding:22,marginBottom:32,display:'flex',alignItems:'center',justifyContent:'space-between',gap:18,flexWrap:'wrap'}}>
   <div className="row" style={{alignItems:'flex-start',gap:14}}><span className="icon-chip"><Sparkles size={20}/></span><div><h2 style={{fontSize:18,margin:'0 0 5px'}}>Chat con IA</h2><p className="muted" style={{fontSize:13,margin:0}}>Pide ayuda o menciona el documento que necesitas. El asistente detectará una plantilla y abrirá un borrador automáticamente.</p></div></div>
   <button className="btn btn-brand" onClick={()=>navigate('chat')}>Abrir chat <ArrowRight size={15}/></button>
  </section>
  <div className="row-between" style={{marginBottom:17}}><h2 style={{fontSize:20,margin:0}}>Plantillas populares</h2><button onClick={()=>navigate('plantillas')} className="btn btn-ghost btn-sm">Ver todas <ArrowRight size={15}/></button></div>
  {templatesError&&templatesLoaded.current&&<RequestError message={templatesError} onRetry={retryLoad} retained/>}
  {templatesRefreshing&&<span className="sr-only" role="status">Actualizando plantillas...</span>}
  {templatesLoading&&!templatesLoaded.current?<div className="dash-grid" aria-busy="true">{[1,2,3].map(key=><div key={key} className="card dash-template skeleton-template"><Skeleton className="skeleton-icon"/><Skeleton className="skeleton-title" style={{width:'72%'}}/><Skeleton style={{width:'100%'}}/><Skeleton style={{width:'83%'}}/><Skeleton style={{width:'55%',marginTop:'auto'}}/></div>)}</div>
   :templates.length?<PaginatedList items={templates} label="plantillas populares" busy={templatesRefreshing}>{pageItems=><div className="dash-grid">{pageItems.map(t=><div key={t.id_plantilla} className="card dash-template"><div className="row-between"><div className="icon-chip"><FileText size={18}/></div><button className="icon-button" title={'Usar '+t.nombre} onClick={()=>navigate('plantillas')}><ArrowUpRight size={18}/></button></div><h3>{t.nombre}</h3><p>{t.descripcion||'Crea y personaliza un documento con esta plantilla.'}</p><div className="dash-template-footer"><span>{t.tipo_documento}</span><button className="btn btn-ghost btn-sm" style={{color:'var(--brand)'}} onClick={()=>navigate('plantillas')}>Usar plantilla →</button></div></div>)}</div>}</PaginatedList>
   :templatesError?<RequestError message={templatesError} onRetry={retryLoad}/>:<div className="card"><Empty icon={Library} title="Aún no hay plantillas" text="Un administrador puede crear la primera plantilla desde Administración." action={<button onClick={()=>navigate('plantillas')} className="btn btn-outline">Ver biblioteca</button>}/></div>}
  <div className="dashboard-bottom"><section className="card" aria-busy={docsLoading&&!docsLoaded.current}><div className="row-between" style={{marginBottom:10}}><h2 style={{fontSize:17,margin:0}}>Actividad reciente</h2>{docsRefreshing?<span className="inline-loading" role="status"><span className="spinner" aria-hidden="true"/>Actualizando</span>:<Clock3 size={17} color="#919191"/>}</div>
   {docsError&&docsLoaded.current&&<RequestError message={docsError} onRetry={retryLoad} retained/>}
   {docsLoading&&!docsLoaded.current?<div aria-busy="true">{[1,2,3,4].map(key=><div className="skeleton-list-row" key={key}><Skeleton className="skeleton-icon"/><div><Skeleton style={{width:150}}/><Skeleton style={{width:95,marginTop:8}}/></div></div>)}</div>
    :docs.length?<PaginatedList items={docs} label="documentos recientes" busy={docsRefreshing}>{pageItems=><div className="recent-list">{pageItems.map(d=><div key={d.id_documento} className="recent-item"><div className="icon-chip"><FileText size={17}/></div><div className="meta"><strong>{d.nombre}</strong><small>Actualizado {dateLabel(d.fecha_actualizacion)}</small></div><span className={'tag '+(d.estado==='guardado'?'tag-success':'tag-warning')}>{d.estado}</span><button className="icon-button" title={'Abrir '+d.nombre} onClick={()=>navigate('editor',d.id_documento)}><ArrowUpRight size={16}/></button></div>)}</div>}</PaginatedList>
    :docsError?<RequestError message={docsError} onRetry={retryLoad}/>:<p className="muted" style={{fontSize:13}}>Aquí aparecerán tus últimos documentos.</p>}
  </section>
  <section className="card" style={{background:'linear-gradient(145deg,#f2f2f1,white)'}}><div className="icon-chip" style={{marginBottom:16}}><Sparkles size={19}/></div><h2 style={{fontSize:20}}>Tu próximo documento empieza aquí</h2><p className="muted" style={{fontSize:13}}>Elige una plantilla, completa los datos y crea tu propio documento con asistencia de IA.</p><button className="btn btn-brand" onClick={()=>navigate('plantillas')}>Explorar plantillas <ArrowRight size={15}/></button></section></div>
 </div>;
}
