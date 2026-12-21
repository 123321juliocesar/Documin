import {ModalPresence} from './Transitions.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FileText,Plus,ArrowRight,ShieldCheck} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {startProgressFeedback} from '../lib/multimodal/feedback.js';
import {Empty,RequestError,Skeleton,TemplateGridSkeleton,Modal,SearchInput} from './UI.jsx';
import PaginatedList from './PaginatedList.jsx';

function isAbort(error){return error?.name==='AbortError';}

export default function Templates({navigate,notify,refresh,admin,reload}){
 const [items,setItems]=useState([]),[types,setTypes]=useState([]);
 const [itemsLoading,setItemsLoading]=useState(true),[typesLoading,setTypesLoading]=useState(true);
 const [itemsRefreshing,setItemsRefreshing]=useState(false),[itemsError,setItemsError]=useState(''),[typesError,setTypesError]=useState('');
 const [retry,setRetry]=useState(0),[search,setSearch]=useState(''),[type,setType]=useState('todos');
 const itemsLoaded=useRef(false),typesLoaded=useRef(false);
 const [selected,setSelected]=useState(null),[nombre,setNombre]=useState(''),[descripcion,setDescripcion]=useState(''),[busy,setBusy]=useState(false);

 useEffect(()=>{
  const controller=new AbortController();let active=true;
  if(itemsLoaded.current)setItemsRefreshing(true);else setItemsLoading(true);
  if(!typesLoaded.current)setTypesLoading(true);
  Promise.allSettled([api.templates('',controller.signal),api.types(controller.signal)]).then(([itemsResult,typesResult])=>{
   if(!active)return;
   if(itemsResult.status==='fulfilled'){setItems(itemsResult.value);itemsLoaded.current=true;setItemsError('');}
   else if(!isAbort(itemsResult.reason))setItemsError(itemsResult.reason.message||'No se pudieron cargar las plantillas.');
   if(typesResult.status==='fulfilled'){setTypes(typesResult.value);typesLoaded.current=true;setTypesError('');}
   else if(!isAbort(typesResult.reason))setTypesError(typesResult.reason.message||'No se pudieron cargar los tipos de documento.');
  }).finally(()=>{if(active){setItemsLoading(false);setTypesLoading(false);setItemsRefreshing(false);}});
  return()=>{active=false;controller.abort();};
 },[reload,retry]);

 const retryLoad=()=>setRetry(value=>value+1);
 const filtered=useMemo(()=>items.filter(t=>(type==='todos'||String(t.id_tipo_documento)===type)&&(`${t.nombre} ${t.descripcion||''} ${t.tipo_documento||''}`).toLowerCase().includes(search.toLowerCase())),[items,search,type]);
 async function begin(e){
  e.preventDefault();if(busy)return;
  setBusy(true);const stopProgress=startProgressFeedback();let result;
  try{
   const d=await api.newDoc({id_plantilla:selected.id_plantilla,nombre:nombre.trim(),descripcion:descripcion.trim()});
   result={message:'Documento creado. Ya puedes editarlo.',type:'success'};refresh();navigate('editor',d.id_documento);
  }catch(err){result={message:err.message,type:'error'};}
  finally{stopProgress();setBusy(false);}
  if(result)notify(result.message,result.type);
 }
 if(itemsLoading&&!itemsLoaded.current)return <TemplateGridSkeleton/>;
 return <>
  <div className="page-heading"><div><h1 className="page-title">Plantillas de documentos</h1><p className="page-subtitle">Escoge una plantilla. El formulario se adaptará a la información que necesita.</p></div>{admin&&<button className="btn btn-outline" onClick={()=>navigate('administracion')}>Administrar plantillas <ShieldCheck size={15}/></button>}</div>
  {itemsRefreshing&&<span className="inline-loading" role="status"><span className="spinner" aria-hidden="true"/>Actualizando plantillas...</span>}
  {itemsError&&itemsLoaded.current&&<RequestError message={itemsError} onRetry={retryLoad} retained/>}
  <div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Buscar contrato, carta o solicitud..."/>{typesLoading&&!typesLoaded.current?<Skeleton className="skeleton-select"/>:typesError&&!typesLoaded.current?<span className="hint">No se pudo cargar el filtro de tipos.</span>:<select className="select" aria-label="Filtrar por tipo" value={type} onChange={e=>setType(e.target.value)} style={{width:205}}><option value="todos">Todos los tipos</option>{types.map(t=><option key={t.id_tipo_documento} value={t.id_tipo_documento}>{t.nombre}</option>)}</select>}</div>
  {typesError&&<RequestError message={typesError} onRetry={retryLoad}/>}
  <div className="row-between" style={{marginBottom:16}}><div className="hint">{itemsLoaded.current?`${filtered.length} ${filtered.length===1?'plantilla disponible':'plantillas disponibles'}`:<Skeleton style={{width:130}}/>}</div><span className="tag tag-neutral">Solo se pueden crear documentos con una cuenta</span></div>
  {itemsLoading&&!itemsLoaded.current?<div className="template-grid" aria-busy="true">{[1,2,3,4,5,6].map(key=><div key={key} className="card template-card skeleton-template"><div className="row-between"><Skeleton className="skeleton-icon"/><Skeleton className="skeleton-pill"/></div><Skeleton className="skeleton-title" style={{width:'72%'}}/><Skeleton style={{width:'100%'}}/><Skeleton style={{width:'83%'}}/><Skeleton style={{width:'56%',marginTop:'auto'}}/></div>)}</div>
   :itemsError&&!itemsLoaded.current?<RequestError message={itemsError} onRetry={retryLoad}/>
   :filtered.length?<PaginatedList items={filtered} label="plantillas" resetKey={type+':'+search} busy={itemsRefreshing}>{pageItems=><div className="template-grid" aria-busy={itemsLoading}>{pageItems.map(t=><article className="card template-card" key={t.id_plantilla}><div className="row-between"><div className="icon-chip"><FileText size={19}/></div><span className="tag tag-neutral">{t.tipo_documento||'Documento'}</span></div><h3>{t.nombre}</h3><p>{t.descripcion||'Plantilla preparada para crear un documento personalizado.'}</p><div className="template-card-footer"><span className="hint">Revisión {t.revision}</span><button className="btn btn-ghost btn-sm" style={{color:'var(--brand)'}} onClick={()=>{setSelected(t);setNombre(t.nombre+' — Nuevo');setDescripcion('');}}>Usar plantilla <ArrowRight size={15}/></button></div></article>)}</div>}</PaginatedList>
   :itemsError?<RequestError message={itemsError} onRetry={retryLoad}/>:<div className="card"><Empty title={items.length?"No hay resultados para estos filtros":"Aún no hay plantillas"} text={items.length?"Cambia la búsqueda o limpia los filtros para ver todos los resultados.":"Un administrador puede crear la primera plantilla desde Administración."} icon={FileText} action={items.length?<button type="button" className="btn btn-outline" onClick={()=>{setSearch('');setType('todos');}}>Limpiar filtros</button>:admin?<button type="button" className="btn btn-outline" onClick={()=>navigate('administracion')}>Administrar plantillas</button>:null}/></div>}
<ModalPresence>
  {selected&&<Modal key="dialog-1" title="Crear documento" onClose={()=>!busy&&setSelected(null)}><div className="notice" style={{marginBottom:16}}><strong>{selected.nombre}</strong><div style={{fontSize:12}}>Al continuar se creará un borrador vinculado a esta plantilla.</div></div><form onSubmit={begin} className="stack"><div className="form-field"><label htmlFor="new-document-name">Nombre del documento *</label><input id="new-document-name" className="input" required minLength={3} maxLength={200} value={nombre} onChange={e=>setNombre(e.target.value)}/></div><div className="form-field"><label htmlFor="new-document-context">Describe qué documento necesitas (opcional)</label><textarea id="new-document-context" className="textarea" rows={4} maxLength={10000} value={descripcion} onChange={e=>setDescripcion(e.target.value)} placeholder="Describe el contexto y los datos disponibles. La IA dejará vacíos los campos sin información suficiente."/></div><div className="modal-actions"><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button type="submit" disabled={busy} className="btn btn-brand" aria-busy={busy}>{busy?'Creando...':'Crear borrador'} <ArrowRight size={15}/></button></div></form></Modal>}
</ModalPresence>
 </>;
}
