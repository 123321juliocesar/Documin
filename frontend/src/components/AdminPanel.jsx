import React,{useEffect,useRef,useState} from 'react';
import {Plus,Library,Tags,Users,ShieldCheck,Upload,Trash2,Save,FileText,Edit3,CheckCircle2,Eye,EyeOff,ArrowRight,Download} from '../lib/icons.jsx';
import {api,getSession} from '../lib/api.js';
import {AdminPanelSkeleton,Empty,FormSkeleton,RequestError,Modal,SearchInput,Skeleton} from './UI.jsx';
const tiposCampo=[['texto','Texto corto'],['texto_largo','Texto largo'],['numero','Número'],['moneda','Monto'],['fecha','Fecha'],['correo','Correo electrónico'],['seleccion','Lista desplegable']];
const emptyField=()=>({clave:'',etiqueta:'',tipo:'texto',obligatorio:true});
const emptyTemplate=()=>({id_tipo_documento:'',nombre:'',descripcion:'',estructura:{campos:[{clave:'nombre_completo',etiqueta:'Nombre completo',tipo:'texto',obligatorio:true}],contenido_base:'',instrucciones_ia:'Redacta de forma profesional sin inventar datos.'}});
export default function AdminPanel({notify,refresh}){
 const [tab,setTab]=useState('plantillas'),[types,setTypes]=useState([]),[templates,setTemplates]=useState([]),[users,setUsers]=useState([]),[roles,setRoles]=useState([]);
 const [loaded,setLoaded]=useState({tipos:false,plantillas:false,usuarios:false,roles:false}),[loadErrors,setLoadErrors]=useState({}),[loading,setLoading]=useState(true);
 const [modal,setModal]=useState(null),[search,setSearch]=useState(''),[busy,setBusy]=useState(false),[templateToDeactivate,setTemplateToDeactivate]=useState(null);
 const [template,setTemplate]=useState(emptyTemplate()),[typeForm,setTypeForm]=useState({nombre:'',descripcion:''}),[templateFile,setTemplateFile]=useState(null),[refs,setRefs]=useState([]);
 const [openingTemplate,setOpeningTemplate]=useState(null),[templateLoadError,setTemplateLoadError]=useState(''),[refsLoading,setRefsLoading]=useState(false),[refsError,setRefsError]=useState('');
 const loadController=useRef(null),templateController=useRef(null),refsController=useRef(null);
 async function load(){
  loadController.current?.abort();
  const controller=new AbortController();loadController.current=controller;
  setLoading(true);setLoadErrors({});
  const resources=[
   ['tipos',()=>api.types(controller.signal),setTypes],
   ['plantillas',()=>api.templates('?inactivas=true',controller.signal),setTemplates],
   ['usuarios',()=>api.users(controller.signal),setUsers],
   ['roles',()=>api.roles(controller.signal),setRoles]
  ];
  await Promise.all(resources.map(async([key,request,setValue])=>{
   try{
    const result=await request();
    if(controller.signal.aborted)return;
    setValue(result);setLoaded(current=>({...current,[key]:true}));
   }catch(error){
    if(controller.signal.aborted||error.name==='AbortError')return;
    setLoadErrors(current=>({...current,[key]:error.message||'No se pudo cargar esta información.'}));
   }
  }));
  if(!controller.signal.aborted&&loadController.current===controller)setLoading(false);
 }
 useEffect(()=>{load();return()=>{loadController.current?.abort();templateController.current?.abort();refsController.current?.abort();};},[]);
 function updateTemplate(patch){setTemplate(t=>({...t,...patch}));}
 function updateSchema(patch){setTemplate(t=>({...t,estructura:{...t.estructura,...patch}}));}
 function updateField(index,patch){setTemplate(t=>({...t,estructura:{...t.estructura,campos:t.estructura.campos.map((c,i)=>i===index?{...c,...patch}:c)}}));}
 function addField(){updateSchema({campos:[...template.estructura.campos,emptyField()]});}
 function removeField(index){updateSchema({campos:template.estructura.campos.filter((_,i)=>i!==index)});}
 async function loadRefs(templateId){
  refsController.current?.abort();
  const controller=new AbortController();refsController.current=controller;
  setRefsLoading(true);setRefsError('');
  try{const result=await api.files({plantillaId:templateId},controller.signal);if(controller.signal.aborted)return null;setRefs(result);return true;}
  catch(error){if(controller.signal.aborted)return null;setRefsError(error.message||'No se pudieron cargar las referencias.');return false;}
  finally{if(!controller.signal.aborted&&refsController.current===controller)setRefsLoading(false);}
 }
 function closeTemplateModal(){
  templateController.current?.abort();refsController.current?.abort();
  setBusy(false);setModal(null);
 }
 async function openEdit(item){
  if(busy)return;
  templateController.current?.abort();refsController.current?.abort();
  const controller=new AbortController();templateController.current=controller;
  setOpeningTemplate(item);setTemplateLoadError('');setRefsError('');setRefs([]);setRefsLoading(false);setTemplateFile(null);setModal('template-loading');setBusy(true);
  loadRefs(item.id_plantilla);
  try{
   const detail=await api.template(item.id_plantilla,controller.signal);
   if(controller.signal.aborted)return;
   setTemplate({...detail,estructura:detail.estructura});setModal('template');
  }catch(error){if(!controller.signal.aborted){setTemplateLoadError(error.message||'No se pudo cargar la plantilla.');setModal('template-error');}}
  finally{if(!controller.signal.aborted)setBusy(false);}
 }
 function openNew(){closeTemplateModal();setTemplate({...emptyTemplate(),id_tipo_documento:types[0]?.id_tipo_documento||''});setTemplateFile(null);setRefs([]);setRefsError('');setRefsLoading(false);setModal('template');}
 async function saveTemplate(e){e.preventDefault();if(!template.estructura.campos.length){notify('Agrega al menos un campo para el formulario.','error');return;}
   if(!template.id_plantilla&&!templateFile){notify('Adjunta un archivo PDF o DOCX para crear la plantilla.','error');return;}
   if(templateFile&&templateFile.size>8*1024*1024){notify('El archivo no debe superar los 8 MB.','error');return;}
   const keys=template.estructura.campos.map(x=>x.clave);if(new Set(keys).size!==keys.length){notify('Las claves de los campos no pueden repetirse.','error');return;}
   setBusy(true);try{const data={id_tipo_documento:Number(template.id_tipo_documento),nombre:template.nombre.trim(),descripcion:template.descripcion||'',estructura:{campos:template.estructura.campos.map(c=>({...c,opciones:c.tipo==='seleccion'?(Array.isArray(c.opciones)?c.opciones:[]):undefined})),contenido_base:template.estructura.contenido_base||'',instrucciones_ia:template.estructura.instrucciones_ia||''}};
   let resultado;if(template.id_plantilla)await api.editTemplate(template.id_plantilla,data);else{const form=new FormData();form.append('datos',JSON.stringify(data));form.append('archivo',templateFile);resultado=await api.newTemplate(form);}
   const contenidoManual=data.estructura.contenido_base.trim().length>0;
   const mensaje=template.id_plantilla?'Plantilla actualizada.':contenidoManual?'Plantilla publicada.':resultado?.contenido_base_extraido?'Plantilla publicada; el texto del archivo se extrajo automáticamente.':'Plantilla publicada, pero no se encontró texto extraíble. Completa Contenido base manualmente si el PDF está escaneado.';
   notify(mensaje);setTemplateFile(null);closeTemplateModal();await load();refresh();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
 async function addRef(file){if(!file||!template.id_plantilla)return;const fd=new FormData();fd.append('archivo',file);setBusy(true);setRefsLoading(true);setRefsError('');try{await api.uploadTemplateFile(template.id_plantilla,fd);const refreshed=await loadRefs(template.id_plantilla);if(refreshed===null)return;if(!refreshed){notify('La referencia se subió, pero no se pudo actualizar la lista.','error');return;}notify('Archivo de referencia guardado.');}catch(e){setRefsError(e.message||'No se pudo guardar la referencia.');notify(e.message,'error');}finally{setBusy(false);setRefsLoading(false);}}
 async function createType(e){e.preventDefault();setBusy(true);try{await api.newType(typeForm);notify('Tipo de documento creado.');setTypeForm({nombre:'',descripcion:''});setModal(null);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
 async function toggleType(t){try{await api.editType(t.id_tipo_documento,{estado:t.estado==='activo'?'inactivo':'activo'});notify('Tipo actualizado.');await load();}catch(e){notify(e.message,'error');}}
 async function toggleTemplate(t){try{if(t.estado==='activa')await api.deactivateTemplate(t.id_plantilla);else await api.editTemplate(t.id_plantilla,{estado:'activa'});notify('Estado de plantilla actualizado.');await load();refresh();}catch(e){notify(e.message,'error');}}
 async function deactivateSelectedTemplate(){if(!templateToDeactivate)return;setBusy(true);try{await api.deactivateTemplate(templateToDeactivate.id_plantilla);notify('Plantilla retirada de la biblioteca. Puedes reactivarla desde Administración.');setTemplateToDeactivate(null);await load();refresh();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
 async function changeRole(u,role){if(String(u.id_usuario)===String(getSession()?.usuario?.id_usuario))return;try{await api.userRole(u.id_usuario,Number(role));notify('Rol de usuario actualizado.');await load();}catch(e){notify(e.message,'error');}}
 async function toggleUser(u){if(String(u.id_usuario)===String(getSession()?.usuario?.id_usuario))return;try{await api.userState(u.id_usuario,u.estado==='activo'?'inactivo':'activo');notify('Estado de usuario actualizado.');await load();}catch(e){notify(e.message,'error');}}
 const activeResource=tab==='plantillas'?'plantillas':tab==='tipos'?'tipos':'usuarios';
 if(loading&&!loaded[activeResource])return <AdminPanelSkeleton/>;
 return <><div className="page-heading"><div><h1 className="page-title">Administración</h1><p className="page-subtitle">Gestiona plantillas, categorías y usuarios desde un espacio protegido.</p></div><span className="tag"><ShieldCheck size={14}/> Solo administradores</span></div>
 <div className="tabs">{[['plantillas','Plantillas',Library],['tipos','Tipos de documento',Tags],['usuarios','Usuarios',Users]].map(([value,label,I])=><button key={value} className="tab row" aria-selected={tab===value} onClick={()=>setTab(value)}><I size={15}/>{label}</button>)}</div>
 {loading&&<span className="inline-loading" role="status"><span className="spinner" aria-hidden="true"/>Actualizando datos...</span>}
 {loadErrors[activeResource]&&<RequestError message={loadErrors[activeResource]} onRetry={load}/>}
 {tab==='plantillas'&&<><div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Buscar plantilla..."/><button className="btn btn-brand" onClick={openNew}><Plus size={15}/> Nueva plantilla</button></div>{loaded.plantillas&&<div className="card table-wrap" aria-busy={loading}><table className="data-table"><thead><tr><th>Plantilla</th><th>Tipo</th><th>Revisión</th><th>Estado</th><th style={{textAlign:'right'}}>Acciones</th></tr></thead><tbody>{templates.filter(t=>t.nombre.toLowerCase().includes(search.toLowerCase())).map(t=><tr key={t.id_plantilla}><td><strong>{t.nombre}</strong><div className="hint">{t.descripcion||'Sin descripción'}</div></td><td>{t.tipo_documento}</td><td>{t.revision}</td><td><span className={'tag '+(t.estado==='activa'?'tag-success':'tag-neutral')}>{t.estado}</span></td><td><div className="row" style={{justifyContent:'flex-end'}}><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>openEdit(t)}><Edit3 size={14}/> Editar</button><button className="btn btn-ghost btn-sm" disabled={busy} onClick={()=>toggleTemplate(t)}>{t.estado==='activa'?'Desactivar':'Activar'}</button>{t.estado==='activa'&&<button className="btn btn-ghost btn-sm" style={{color:'var(--danger)'}} onClick={()=>setTemplateToDeactivate(t)} title="Retirar de la biblioteca"><Trash2 size={14}/> Borrar</button>}</div></td></tr>)}</tbody></table>{!templates.length&&<Empty title="Aún no tienes plantillas" text="Crea la primera plantilla, define sus campos y publícala." action={<button className="btn btn-brand" onClick={openNew}>Nueva plantilla</button>}/>}</div>}</>}
 {tab==='tipos'&&<><div className="row-between" style={{marginBottom:18}}><span className="hint">Categorías de documentos en tu sistema</span><button className="btn btn-brand" onClick={()=>setModal('type')}><Plus size={15}/> Nuevo tipo</button></div>{loaded.tipos&&<div className="card table-wrap" aria-busy={loading}><table className="data-table"><thead><tr><th>Tipo</th><th>Descripción</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{types.map(t=><tr key={t.id_tipo_documento}><td><strong>{t.nombre}</strong></td><td>{t.descripcion||'—'}</td><td><span className={'tag '+(t.estado==='activo'?'tag-success':'tag-neutral')}>{t.estado}</span></td><td><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>toggleType(t)}>{t.estado==='activo'?'Desactivar':'Activar'}</button></td></tr>)}</tbody></table>{!types.length&&<Empty icon={Tags} title="Aún no hay tipos de documento" text="Crea un tipo para clasificar las plantillas." action={<button className="btn btn-brand" onClick={()=>setModal('type')}>Nuevo tipo</button>}/>}</div>}</>}
 {tab==='usuarios'&&<>{loadErrors.roles&&<RequestError message={loadErrors.roles} onRetry={load}/>} {loaded.usuarios&&<div className="card table-wrap" aria-busy={loading}><table className="data-table"><thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Gestión</th></tr></thead><tbody>{users.map(u=><tr key={u.id_usuario}><td><strong>{u.nombres} {u.apellidos}</strong></td><td>{u.correo}</td><td><select className="select" style={{minWidth:130}} title="Cambiar rol" value={u.id_rol} disabled={!loaded.roles||String(u.id_usuario)===String(getSession()?.usuario?.id_usuario)} onChange={e=>changeRole(u,e.target.value)}>{roles.map(r=><option value={r.id_rol} key={r.id_rol}>{r.nombre}</option>)}</select></td><td><span className={'tag '+(u.estado==='activo'?'tag-success':'tag-neutral')}>{u.estado}</span></td><td><button className="btn btn-outline btn-sm" onClick={()=>toggleUser(u)} disabled={busy||String(u.id_usuario)===String(getSession()?.usuario?.id_usuario)}>{u.estado==='activo'?'Desactivar':'Activar'}</button></td></tr>)}</tbody></table>{!users.length&&<Empty icon={Users} title="No hay usuarios" text="Los usuarios registrados aparecerán aquí."/>}</div>}</>}
 {modal==='type'&&<Modal title="Nuevo tipo de documento" onClose={()=>setModal(null)}><form onSubmit={createType} className="stack"><div className="form-field"><label>Nombre del tipo</label><input className="input" required minLength={3} value={typeForm.nombre} onChange={e=>setTypeForm(x=>({...x,nombre:e.target.value}))} placeholder="Ej.: Contrato"/></div><div className="form-field"><label>Descripción</label><textarea className="textarea" value={typeForm.descripcion} onChange={e=>setTypeForm(x=>({...x,descripcion:e.target.value}))}/></div><div className="modal-actions"><button type="button" onClick={()=>setModal(null)} className="btn btn-outline">Cancelar</button><button disabled={busy} className="btn btn-brand">Crear tipo</button></div></form></Modal>}
 {templateToDeactivate&&<Modal title="Borrar plantilla" onClose={()=>!busy&&setTemplateToDeactivate(null)}><p className="muted" style={{fontSize:13}}>¿Quieres retirar <strong>{templateToDeactivate.nombre}</strong> de la biblioteca? Se desactivará, pero los documentos existentes no se borrarán y podrás reactivarla desde Administración.</p><div className="modal-actions"><button className="btn btn-outline" disabled={busy} onClick={()=>setTemplateToDeactivate(null)}>Cancelar</button><button className="btn btn-danger" disabled={busy} onClick={deactivateSelectedTemplate}>{busy?'Retirando...':'Sí, retirar plantilla'}</button></div></Modal>}
 {modal==='template-loading'&&<Modal title="Cargando plantilla" onClose={closeTemplateModal}><FormSkeleton rows={5}/></Modal>}
 {modal==='template-error'&&<Modal title="No se pudo abrir la plantilla" onClose={closeTemplateModal}><RequestError message={templateLoadError} onRetry={()=>openingTemplate&&openEdit(openingTemplate)}/></Modal>}
 {modal==='template'&&<Modal title={template.id_plantilla?'Editar plantilla':'Crear plantilla'} onClose={closeTemplateModal}><form onSubmit={saveTemplate} className="stack" style={{gap:18}}><div className="profile-grid"><div className="form-field"><label>Nombre *</label><input className="input" required minLength={3} maxLength={150} value={template.nombre} onChange={e=>updateTemplate({nombre:e.target.value})}/></div><div className="form-field"><label>Tipo *</label><select required className="select" value={template.id_tipo_documento} onChange={e=>updateTemplate({id_tipo_documento:e.target.value})}><option value="">Selecciona uno</option>{types.filter(t=>t.estado==='activo').map(t=><option key={t.id_tipo_documento} value={t.id_tipo_documento}>{t.nombre}</option>)}</select></div></div>{loadErrors.tipos&&!loaded.tipos&&<RequestError message={loadErrors.tipos} onRetry={load}/>}<div className="form-field"><label>Descripción</label><textarea className="textarea" rows={2} value={template.descripcion||''} onChange={e=>updateTemplate({descripcion:e.target.value})}/></div>
 {!template.id_plantilla&&<div className="form-field"><label htmlFor="template-original-file">Archivo original de plantilla (PDF o DOCX) *</label><input id="template-original-file" className="input" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required disabled={busy} onChange={e=>setTemplateFile(e.target.files?.[0]||null)}/><small className="hint">Se guardará en Cloudinary y quedará asociado a la plantilla.</small><small className="hint">Para conservar el formato al exportar DOCX, coloca <code>{'{contenido}'}</code> donde debe ir el texto generado. Los campos se rellenan con marcadores como <code>{'{nombre_cliente}'}</code>.</small></div>}
 <div className="row-between"><strong style={{fontSize:14}}>Campos del formulario dinámico</strong><button type="button" className="btn btn-outline btn-sm" onClick={addField}><Plus size={14}/> Agregar campo</button></div>
 {template.estructura.campos.map((f,i)=><div key={i} style={{border:'1px solid var(--line)',padding:15,borderRadius:12,background:'#f9f9f8'}}><div className="row-between" style={{marginBottom:12}}><strong style={{fontSize:12}}>Campo {i+1}</strong><button type="button" className="icon-button" title="Eliminar campo" onClick={()=>removeField(i)}><Trash2 size={16}/></button></div><div className="profile-grid" style={{gap:10}}><div className="form-field"><label>Clave técnica *</label><input className="input" required pattern="[a-z][a-z0-9_]{1,79}" title="Mínimo dos caracteres, letras minúsculas, números y guiones bajos" placeholder="ej: nombre_cliente" value={f.clave} onChange={e=>updateField(i,{clave:e.target.value})}/></div><div className="form-field"><label>Etiqueta *</label><input required minLength={2} className="input" placeholder="Nombre completo" value={f.etiqueta} onChange={e=>updateField(i,{etiqueta:e.target.value})}/></div><div className="form-field"><label>Tipo de input</label><select className="select" value={f.tipo} onChange={e=>updateField(i,{tipo:e.target.value,opciones:e.target.value==='seleccion'?['Opción 1','Opción 2']:undefined})}>{tiposCampo.map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></div><div className="form-field"><label>Obligatoriedad</label><select className="select" value={f.obligatorio?'si':'no'} onChange={e=>updateField(i,{obligatorio:e.target.value==='si'})}><option value="si">Obligatorio</option><option value="no">Opcional</option></select></div></div>{f.tipo==='seleccion'&&<div className="form-field" style={{marginTop:11}}><label>Opciones (separadas por coma)</label><input className="input" value={(f.opciones||[]).join(', ')} onChange={e=>updateField(i,{opciones:e.target.value.split(',').map(x=>x.trim()).filter(Boolean)})}/></div>}</div>)}
 <div className="form-field"><label>Contenido base de la plantilla</label><textarea className="textarea" rows={4} value={template.estructura.contenido_base||''} onChange={e=>updateSchema({contenido_base:e.target.value})} placeholder="CONTRATO DE..."/><small className="hint">Si lo dejas vacío, se intentará extraer el texto del archivo original. Los PDF escaneados requieren completar este campo manualmente; el archivo se conserva como referencia.</small></div><div className="form-field"><label>Instrucciones para Gemini</label><textarea className="textarea" rows={3} value={template.estructura.instrucciones_ia||''} onChange={e=>updateSchema({instrucciones_ia:e.target.value})}/></div>
 {template.id_plantilla&&<div className="card" style={{padding:15}} aria-busy={refsLoading}>
  <div className="row-between"><strong style={{fontSize:13}}>Referencias de la plantilla</strong><label className="btn btn-outline btn-sm" style={{cursor:'pointer'}}><Upload size={15}/> Subir referencia<input type="file" hidden accept=".pdf,.docx,.txt" disabled={busy||refsLoading} onChange={e=>{addRef(e.target.files?.[0]);e.target.value='';}}/></label></div>
  {refsLoading&&refs.length>0&&<span className="inline-loading" role="status">Actualizando referencias...</span>}
  {refsLoading&&!refs.length&&<div className="reference-skeleton" aria-busy="true" role="status"><span className="sr-only">Cargando referencias de la plantilla...</span><Skeleton style={{width:'80%'}}/><Skeleton style={{width:'58%'}}/></div>}
  {refsError&&<RequestError message={refsError} onRetry={()=>loadRefs(template.id_plantilla)}/>}
  {refs.length?refs.map(f=><div className="recent-item" key={f.id_archivo}><FileText size={16}/><div className="meta"><strong>{f.nombre}</strong></div><button type="button" className="icon-button" title="Descargar referencia" onClick={()=>api.downloadFile(f.id_archivo,f.nombre).catch(e=>notify(e.message,'error'))}><Download size={15}/></button></div>):!refsLoading&&!refsError&&<p className="hint" style={{margin:'12px 0 0'}}>Todavía no se han subido archivos de referencia.</p>}
 </div>}
 <div className="modal-actions"><button type="button" className="btn btn-outline" onClick={closeTemplateModal}>Cancelar</button><button type="submit" className="btn btn-brand" disabled={busy} aria-busy={busy}>{busy?'Guardando...':'Guardar plantilla'} <Save size={15}/></button></div></form></Modal>}
 </>;
}
