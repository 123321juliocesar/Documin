import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FileText,FileClock,Archive,Plus,ArrowUpRight,Trash2,RotateCcw} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {Empty,DocumentsTableSkeleton,RequestError,Modal,SearchInput,dateLabel} from './UI.jsx';

function isAbort(error){return error?.name==='AbortError';}

export default function Documents({kind,navigate,notify,refresh,reload}){
 const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
 const [loadError,setLoadError]=useState(''),[retry,setRetry]=useState(0);
 const [search,setSearch]=useState(''),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false);
 const loaded=useRef(false),loadedKind=useRef(null);
 useEffect(()=>{
  const controller=new AbortController();let active=true;
  if(loaded.current&&loadedKind.current===kind)setRefreshing(true);else setLoading(true);
  setLoadError('');
  api.docs(kind==='archivados'?'archivado':undefined,controller.signal).then(result=>{
   if(!active)return;
   setItems(result);loaded.current=true;loadedKind.current=kind;
  }).catch(error=>{if(active&&!isAbort(error))setLoadError(error.message||'No se pudieron cargar los documentos.');})
   .finally(()=>{if(active){setLoading(false);setRefreshing(false);}});
  return()=>{active=false;controller.abort();};
 },[kind,reload,retry]);
 const retryLoad=()=>setRetry(value=>value+1);
 const list=useMemo(()=>items.filter(d=>(kind==='borradores'?(d.estado==='borrador'||Boolean(d.tiene_cambios_pendientes)):kind==='documentos'?(d.estado==='guardado'):(d.estado==='archivado'))&&(`${d.nombre} ${d.descripcion||''}`).toLowerCase().includes(search.toLowerCase())),[items,kind,search]);
 const titles={documentos:['Mis documentos','Documentos guardados y disponibles para continuar editando.'],borradores:['Mis borradores','Tu trabajo en progreso y los cambios pendientes de confirmar.'],archivados:['Archivados','Documentos que has archivado y puedes restaurar.']};
 async function act(id,action){
  if(busy)return;
  setBusy(true);
  try{
   if(action==='archive')await api.archive(id);
   else if(action==='restore')await api.unarchive(id);
   else await api.deleteArchivedDoc(id);
   notify(action==='archive'?'Documento archivado':action==='restore'?'Documento restaurado':'Documento eliminado definitivamente');
   setSelected(null);refresh();
  }catch(error){notify(error.message,'error');if(error.code==='DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED'){setSelected(null);refresh();}}
  finally{setBusy(false);}
 }
 const hasCurrentData=loaded.current&&loadedKind.current===kind;
 if(loading&&!hasCurrentData)return <DocumentsTableSkeleton kind={kind}/>;
 return <>
  <div className="page-heading"><div><h1 className="page-title">{titles[kind][0]}</h1><p className="page-subtitle">{titles[kind][1]}</p></div><button className="btn btn-primary" onClick={()=>navigate('plantillas')}>Nuevo documento <Plus size={16}/></button></div>
  {refreshing&&<span className="inline-loading" role="status"><span className="spinner" aria-hidden="true"/>Actualizando documentos...</span>}
  {loadError&&<RequestError message={loadError} onRetry={retryLoad}/>}
  <div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre o descripción..."/><span className="tag tag-neutral">{hasCurrentData?`${list.length} resultados`:'— resultados'}</span></div>
  {list.length?<div className="card table-wrap" aria-busy={refreshing}><table className="data-table"><thead><tr><th>Documento</th><th>Estado</th><th>Última actividad</th><th style={{textAlign:'right'}}>Acciones</th></tr></thead><tbody>{list.map(d=><tr key={d.id_documento}><td><div className="row"><span className="icon-chip" style={{height:34,width:34}}><FileText size={16}/></span><div><strong>{d.nombre}</strong><div className="hint">{d.descripcion||'Sin descripción'}</div></div></div></td><td><span className={'tag '+(d.estado==='guardado'&&!d.tiene_cambios_pendientes?'tag-success':d.estado==='archivado'?'tag-neutral':'tag-warning')}>{d.tiene_cambios_pendientes?'Cambios pendientes':d.estado}</span></td><td>{dateLabel(d.fecha_actualizacion)}</td><td><div className="row" style={{justifyContent:'flex-end',gap:4}}>{d.estado==='archivado'?<><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>act(d.id_documento,'restore')}><RotateCcw size={15}/> Restaurar</button><button title="Borrar definitivamente" aria-label={`Borrar definitivamente ${d.nombre}`} className="icon-button" disabled={busy} onClick={()=>setSelected(d)}><Trash2 size={16}/></button></>:<><button className="btn btn-outline btn-sm" onClick={()=>navigate('editor',d.id_documento)}><ArrowUpRight size={14}/> Editar</button><button title="Archivar" className="icon-button" onClick={()=>setSelected(d)}><Archive size={16}/></button></>}</div></td></tr>)}</tbody></table></div>
   :loadError?null:<div className="card"><Empty icon={kind==='archivados'?Archive:kind==='borradores'?FileClock:FileText} title={kind==='borradores'?'No tienes borradores pendientes':kind==='archivados'?'No hay documentos archivados':'Aún no tienes documentos guardados'} text={kind==='borradores'?'Los nuevos documentos aparecerán aquí mientras trabajas en ellos.':'Comienza con una plantilla y guarda tu primer documento.'} action={kind!=='archivados'?<button onClick={()=>navigate('plantillas')} className="btn btn-brand">Explorar plantillas</button>:null}/></div>}
  {selected&&kind==='archivados'&&<Modal title="Borrar documento definitivamente" onClose={()=>!busy&&setSelected(null)}><p className="muted" style={{fontSize:13}}>¿Quieres borrar <strong>{selected.nombre}</strong>? Se eliminarán el documento, sus versiones y archivos asociados. Esta acción no se puede deshacer.</p><div className="modal-actions"><button className="btn btn-outline" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button className="btn btn-danger" disabled={busy} onClick={()=>act(selected.id_documento,'delete')}>{busy?'Borrando...':'Sí, borrar definitivamente'}</button></div></Modal>}
  {selected&&kind!=='archivados'&&<Modal title="Archivar documento" onClose={()=>setSelected(null)}><p className="muted" style={{fontSize:13}}>¿Quieres archivar <strong>{selected.nombre}</strong>? No se eliminará definitivamente y podrás restaurarlo más adelante.</p><div className="modal-actions"><button className="btn btn-outline" onClick={()=>setSelected(null)}>Cancelar</button><button className="btn btn-danger" disabled={busy} onClick={()=>act(selected.id_documento,'archive')}>{busy?'Archivando...':'Sí, archivar'}</button></div></Modal>}
 </>;
}
