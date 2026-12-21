import {ModalPresence} from './Transitions.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FileText,FileClock,Archive,Plus,ArrowUpRight,Trash2,RotateCcw} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {Empty,DocumentsTableSkeleton,RequestError,Modal,SearchInput,dateLabel} from './UI.jsx';
import PaginatedList from './PaginatedList.jsx';

function isAbort(error){return error?.name==='AbortError';}
function belongsToList(document,kind){
 if(kind==='borradores')return document.estado!=='archivado'&&(document.estado==='borrador'||Boolean(document.tiene_cambios_pendientes));
 return document.estado===(kind==='documentos'?'guardado':'archivado');
}

export default function Documents({kind,navigate,notify,refresh,reload}){
 const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
 const [loadError,setLoadError]=useState(''),[retry,setRetry]=useState(0);
 const [search,setSearch]=useState(''),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false);
 const [bulk,setBulk]=useState(null),[bulkProgress,setBulkProgress]=useState(0);
 const mutation=useRef(false);
 const loaded=useRef(false),loadedKind=useRef(null);
 useEffect(()=>{setSelected(null);setBulk(null);},[kind]);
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
 const kindItems=useMemo(()=>items.filter(document=>belongsToList(document,kind)),[items,kind]);
 const list=useMemo(()=>kindItems.filter(d=>(`${d.nombre} ${d.descripcion||''}`).toLowerCase().includes(search.toLowerCase())),[kindItems,search]);
 const titles={documentos:['Mis documentos','Documentos guardados y disponibles para continuar editando.'],borradores:['Mis borradores','Tu trabajo en progreso y los cambios pendientes de confirmar.'],archivados:['Archivados','Documentos que has archivado y puedes restaurar.']};
 async function act(id,action){
  if(busy||mutation.current)return;
  mutation.current=true;
  setBusy(true);
  try{
   if(action==='archive')await api.archive(id);
   else if(action==='restore')await api.unarchive(id);
   else await api.deleteArchivedDoc(id);
   notify(action==='archive'?'Documento archivado':action==='restore'?'Documento restaurado':'Documento eliminado definitivamente');
   setSelected(null);refresh();
  }catch(error){notify(error.message,'error');if(error.code==='DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED'){setSelected(null);refresh();}}
  finally{mutation.current=false;setBusy(false);}
 }
 function confirmBulk(){
  if(mutation.current||busy||refreshing||loadError||!kindItems.length||!['borradores','archivados'].includes(kind))return;
  setBulkProgress(0);
  setBulk({kind,documents:[...kindItems]});
 }
 async function actOnAll(){
  if(!bulk||mutation.current||busy)return;
  const batch=bulk,removing=batch.kind==='archivados';
  mutation.current=true;setBusy(true);
  const completed=new Set();let firstError=null,cleanupWarnings=0;
  try{
   for(let index=0;index<batch.documents.length;index++){
    const document=batch.documents[index];
    try{
     if(removing)await api.deleteArchivedDoc(document.id_documento);
     else await api.archive(document.id_documento);
     completed.add(document.id_documento);
    }catch(error){
     if(removing&&error.code==='DOCUMENT_DELETED_STORAGE_CLEANUP_FAILED'){
      completed.add(document.id_documento);cleanupWarnings++;
     }else{
      firstError ||= error;
      if([401,403].includes(error.status)||['NETWORK','REQUEST_TIMEOUT'].includes(error.code))break;
     }
    }finally{setBulkProgress(index+1);}
   }
   if(loadedKind.current===batch.kind)setItems(current=>current.filter(document=>!completed.has(document.id_documento)));
   const count=completed.size,total=batch.documents.length;
   const summary=removing?`Se ${count===1?'eliminó':'eliminaron'} ${count} de ${total} ${total===1?'documento archivado':'documentos archivados'}.`:`Se ${count===1?'archivó':'archivaron'} ${count} de ${total} ${total===1?'borrador':'borradores'}.`;
   if(firstError)notify(`${summary} Algunos no se pudieron procesar. ${firstError.message||'Vuelve a intentarlo.'}`,count?'partial':'error');
   else if(cleanupWarnings)notify(`${summary} Quedó pendiente limpiar algunos archivos asociados. Revisa el almacenamiento.`,'partial');
   else notify(summary,'success');
   setBulk(null);refresh();retryLoad();
  }finally{mutation.current=false;setBusy(false);}
 }
 const hasCurrentData=loaded.current&&loadedKind.current===kind;
 if(loading&&!hasCurrentData)return <DocumentsTableSkeleton kind={kind}/>;
 return <>
  <div className="page-heading"><div><h1 className="page-title">{titles[kind][0]}</h1><p className="page-subtitle">{titles[kind][1]}</p></div><button className="btn btn-primary" disabled={busy} onClick={()=>navigate('plantillas')}>Nuevo documento <Plus size={16}/></button></div>
  {refreshing&&<span className="inline-loading" role="status"><span className="spinner" aria-hidden="true"/>Actualizando documentos...</span>}
  {loadError&&<RequestError message={loadError} onRetry={retryLoad} retained={hasCurrentData}/>}
  <div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre o descripción..."/><span className="tag tag-neutral">{hasCurrentData?`${list.length} resultados`:'— resultados'}</span>{['borradores','archivados'].includes(kind)&&<button type="button" className={'btn btn-sm '+(kind==='archivados'?'btn-danger':'btn-outline')} title={kind==='archivados'?'Eliminar todos los documentos archivados':'Archivar todos los borradores'} disabled={busy||refreshing||loading||!hasCurrentData||Boolean(loadError)||!kindItems.length} onClick={confirmBulk}>{kind==='archivados'?<Trash2 size={16}/>:<Archive size={16}/>} {kind==='archivados'?'Eliminar todo':'Archivar todo'}</button>}</div>
  {list.length?<div className="card" aria-busy={refreshing||busy}><PaginatedList items={list} label={kind} resetKey={kind+':'+search} busy={refreshing}>{pageItems=><div className="table-wrap"><table className="data-table"><thead><tr><th>Documento</th><th>Estado</th><th>Última actividad</th><th style={{textAlign:'right'}}>Acciones</th></tr></thead><tbody>{pageItems.map(d=><tr key={d.id_documento}><td><div className="row"><span className="icon-chip" style={{height:34,width:34}}><FileText size={16}/></span><div><strong>{d.nombre}</strong><div className="hint">{d.descripcion||'Sin descripción'}</div></div></div></td><td><span className={'tag '+(d.estado==='guardado'&&!d.tiene_cambios_pendientes?'tag-success':d.estado==='archivado'?'tag-neutral':'tag-warning')}>{d.tiene_cambios_pendientes?'Cambios pendientes':d.estado}</span></td><td>{dateLabel(d.fecha_actualizacion)}</td><td><div className="row" style={{justifyContent:'flex-end',gap:4}}>{d.estado==='archivado'?<><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>act(d.id_documento,'restore')}><RotateCcw size={15}/> Restaurar</button><button title="Borrar definitivamente" aria-label={`Borrar definitivamente ${d.nombre}`} className="icon-button" disabled={busy} onClick={()=>setSelected(d)}><Trash2 size={16}/></button></>:<><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>navigate('editor',d.id_documento)}><ArrowUpRight size={14}/> Editar</button><button title="Archivar" className="icon-button" disabled={busy} onClick={()=>setSelected(d)}><Archive size={16}/></button></>}</div></td></tr>)}</tbody></table></div>}</PaginatedList></div>
   :loadError?null:search&&kindItems.length?<div className="card"><Empty title="No hay resultados para esta búsqueda" text="Prueba con otro nombre o limpia la búsqueda para ver tus documentos." action={<button type="button" className="btn btn-outline" onClick={()=>setSearch('')}>Limpiar búsqueda</button>}/></div>:<div className="card"><Empty icon={kind==='archivados'?Archive:kind==='borradores'?FileClock:FileText} title={kind==='borradores'?'No tienes borradores pendientes':kind==='archivados'?'No hay documentos archivados':'Aún no tienes documentos guardados'} text={kind==='borradores'?'Los nuevos documentos aparecerán aquí mientras trabajas en ellos.':'Comienza con una plantilla y guarda tu primer documento.'} action={kind!=='archivados'?<button onClick={()=>navigate('plantillas')} className="btn btn-brand">Explorar plantillas</button>:null}/></div>}
<ModalPresence>
  {selected&&kind==='archivados'&&<Modal key="dialog-1" title="Borrar documento definitivamente" onClose={()=>!mutation.current&&setSelected(null)}><p className="muted" style={{fontSize:13}}>¿Quieres borrar <strong>{selected.nombre}</strong>? Se eliminarán el documento, sus versiones y archivos asociados. Esta acción no se puede deshacer.</p><div className="modal-actions"><button className="btn btn-outline" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button className="btn btn-danger" disabled={busy} onClick={()=>act(selected.id_documento,'delete')}>{busy?'Borrando...':'Sí, borrar definitivamente'}</button></div></Modal>}
  {selected&&kind!=='archivados'&&<Modal key="dialog-2" title="Archivar documento" onClose={()=>!mutation.current&&setSelected(null)}><p className="muted" style={{fontSize:13}}>¿Quieres archivar <strong>{selected.nombre}</strong>? No se eliminará definitivamente y podrás restaurarlo más adelante.</p><div className="modal-actions"><button className="btn btn-outline" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button className="btn btn-danger" disabled={busy} onClick={()=>act(selected.id_documento,'archive')}>{busy?'Archivando...':'Sí, archivar'}</button></div></Modal>}
  {bulk&&<Modal key="dialog-3" title={bulk.kind==='archivados'?'Eliminar todos los archivados':'Archivar todos los borradores'} onClose={()=>!mutation.current&&setBulk(null)}>
   <p>{bulk.kind==='archivados'?'¿Estás seguro de que quieres eliminar todo?':'¿Estás seguro de que quieres archivar todo?'}</p>
   <p className="muted" style={{fontSize:13}}>{bulk.kind==='archivados'?`Se ${bulk.documents.length===1?'eliminará':'eliminarán'} definitivamente ${bulk.documents.length} ${bulk.documents.length===1?'documento archivado':'documentos archivados'}, sus versiones y archivos asociados. Esta acción no se puede deshacer.`:`Se ${bulk.documents.length===1?'archivará':'archivarán'} ${bulk.documents.length} ${bulk.documents.length===1?'borrador':'borradores'}. Podrás restaurarlos desde Archivados.`} Incluye todas las páginas, aunque hayas realizado una búsqueda.</p>
   {busy&&<p role="status" aria-live="polite">{bulk.kind==='archivados'?'Eliminando':'Archivando'} {bulkProgress} de {bulk.documents.length}…</p>}
   <div className="modal-actions"><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setBulk(null)}>No</button><button type="button" className={'btn '+(bulk.kind==='archivados'?'btn-danger':'btn-brand')} disabled={busy} onClick={actOnAll}>{busy?'Procesando…':'Sí'}</button></div>
  </Modal>}
</ModalPresence>
 </>;
}
