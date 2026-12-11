import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,Save,Cloud,CloudOff,CheckCircle2,FileDown,Download,Sparkles,Paperclip,Upload,FileText,Clock3,RotateCcw,AlertTriangle,ChevronDown,Archive,Plus,Eye,History,ShieldCheck,Mic,Send} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {startProgressFeedback} from '../lib/multimodal/feedback.js';
import {EditorSkeleton,Empty,Modal,RequestError,Skeleton,dateLabel} from './UI.jsx';
import RichEditor from './RichEditor.jsx';
export default function EditorPage({id,navigate,notify,refresh}){
  const [doc,setDoc]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [loadError,setLoadError]=useState('');
  const [title,setTitle]=useState(''),[desc,setDesc]=useState(''),[form,setForm]=useState({}),[context,setContext]=useState(''),[html,setHtml]=useState('');
  const [schema,setSchema]=useState([]),[status,setStatus]=useState('saved'),[tab,setTab]=useState('campos');
  const [files,setFiles]=useState([]),[versions,setVersions]=useState([]),[fileDescription,setFileDescription]=useState('');
  const [filesLoading,setFilesLoading]=useState(true),[filesError,setFilesError]=useState('');
  const [versionsLoading,setVersionsLoading]=useState(true),[versionsError,setVersionsError]=useState('');
  const [modal,setModal]=useState(null),[savedRev,setSavedRev]=useState(0);
  const revision=useRef(0),dirty=useRef(false),saving=useRef(null),timer=useRef(null),payload=useRef({formData:{},contenido:'',contexto:''}),present=useRef(true),generation=useRef(null),loadedDocument=useRef(false),documentRequest=useRef(0),filesRequest=useRef(0),versionsRequest=useRef(0);
  const [generating,setGenerating]=useState(false),[generationStage,setGenerationStage]=useState('idle');
  const recognition=useRef(null),voiceBaseContext=useRef('');
  const [listening,setListening]=useState(false),[voiceInterim,setVoiceInterim]=useState('');
  const voiceSupported=typeof window==='undefined'?false:Boolean(window.SpeechRecognition||window.webkitSpeechRecognition);
  const loadFiles=useCallback(async(signal)=>{
    const request=++filesRequest.current;
    setFilesLoading(true);setFilesError('');
    try{const result=await api.files({documentoId:id},signal);if(present.current&&request===filesRequest.current&&!signal?.aborted)setFiles(result);}
    catch(error){if(error.name!=='AbortError'&&present.current&&request===filesRequest.current)setFilesError(error.message||'No se pudieron cargar los archivos.');}
    finally{if(present.current&&request===filesRequest.current&&!signal?.aborted)setFilesLoading(false);}
  },[id]);
  const loadVersions=useCallback(async(signal)=>{
    const request=++versionsRequest.current;
    setVersionsLoading(true);setVersionsError('');
    try{const result=await api.versions(id,signal);if(present.current&&request===versionsRequest.current&&!signal?.aborted)setVersions(result);}
    catch(error){if(error.name!=='AbortError'&&present.current&&request===versionsRequest.current)setVersionsError(error.message||'No se pudo cargar el historial.');}
    finally{if(present.current&&request===versionsRequest.current&&!signal?.aborted)setVersionsLoading(false);}
  },[id]);
  const load=useCallback(async(signal)=>{
    if(!id)return;
    const request=++documentRequest.current;
    setLoadError('');
    if(!loadedDocument.current)setLoading(true);
    const documentTask=(async()=>{
      try{
        const d=await api.doc(id,signal);
        if(!present.current||request!==documentRequest.current||signal?.aborted)return;
        setDoc(d);setTitle(d.nombre);setDesc(d.descripcion||'');
        const content=d.contenido||{};
        const contenidoBase=content.plantillaSnapshot?.estructura?.contenido_base;
        const restaurarContenidoBase=content.contenidoBaseAplicado!==true&&!String(content.contenido||'').trim()&&typeof contenidoBase==='string'&&Boolean(contenidoBase.trim());
        const contenido=restaurarContenidoBase?contenidoBase:content.contenido||'';
        revision.current=content.revision||0;
        setSavedRev(revision.current);
        payload.current={formData:content.formData||{},contenido,contexto:content.contexto||''};
        setForm(payload.current.formData);setHtml(contenido);setContext(payload.current.contexto);
        setSchema(content.plantillaSnapshot?.estructura?.campos||[]);
        dirty.current=restaurarContenidoBase;
        setStatus(restaurarContenidoBase?'dirty':'saved');
        loadedDocument.current=true;
        if(restaurarContenidoBase)timer.current=setTimeout(()=>persist().catch(()=>{}),1450);
      }catch(error){if(error.name!=='AbortError'&&present.current&&request===documentRequest.current)setLoadError(error.message||'No se pudo cargar el documento.');}
      finally{if(present.current&&request===documentRequest.current&&!signal?.aborted)setLoading(false);}
    })();
    await Promise.all([documentTask,loadFiles(signal),loadVersions(signal)]);
  },[id,loadFiles,loadVersions]);
  useEffect(()=>{present.current=true;const controller=new AbortController();load(controller.signal);return()=>{present.current=false;controller.abort();generation.current?.abort();clearTimeout(timer.current);};},[load]);
  useEffect(()=>{
    window.__documentaAntesSalir=async()=>{try{if(dirty.current||saving.current)await persist();return true;}catch{return false;}};
    return ()=>{delete window.__documentaAntesSalir;};
  });
  useEffect(()=>{
    const alertIfUnsaved=(e)=>{if(dirty.current||saving.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',alertIfUnsaved);
    return ()=>window.removeEventListener('beforeunload',alertIfUnsaved);
  },[]);
  function change(kind,value){payload.current={...payload.current,[kind]:value};if(kind==='formData')setForm(value);if(kind==='contenido')setHtml(value);if(kind==='contexto')setContext(value);dirty.current=true;setStatus('dirty');clearTimeout(timer.current);timer.current=setTimeout(()=>persist().catch(()=>{}),1450);}
  async function persist(force=false,{notifyError=true,reportProgress=true}={}){clearTimeout(timer.current);if(saving.current){await saving.current.catch(()=>{});}
    if(!dirty.current&&!force)return revision.current;
    const snap={formData:{...payload.current.formData},contenido:payload.current.contenido,contexto:payload.current.contexto,revisionEsperada:revision.current};dirty.current=false;setStatus('saving');
    const run=api.autosave(id,snap);saving.current=run;
    let stopProgress;const finishProgress=()=>{if(stopProgress){const stop=stopProgress;stopProgress=null;stop();}};const progressTimer=reportProgress?setTimeout(()=>{stopProgress=startProgressFeedback();},650):null;
    try{const response=await run;revision.current=response.revision;setSavedRev(response.revision);setStatus(dirty.current?'dirty':'saved');if(dirty.current){clearTimeout(timer.current);timer.current=setTimeout(()=>persist().catch(()=>{}),200);}return response.revision;}
    catch(e){finishProgress();dirty.current=true;setStatus('error');if(notifyError){if(e.code==='REVISION_CONFLICT')notify('El borrador cambió en otra pestaña. Copia tus cambios antes de recargar.','error');else notify('No se pudo autoguardar: '+e.message,'error');}throw e;}
    finally{if(progressTimer)clearTimeout(progressTimer);finishProgress();if(saving.current===run)saving.current=null;}
  }
  async function saveVersion(){setBusy(true);const stopProgress=startProgressFeedback();let result;try{await persist(!doc?.clave_blob_guardado,{notifyError:false,reportProgress:false});const res=await api.save(id);result={message:'Documento guardado: versión '+res.numero_version,type:'success'};refresh();await load();}catch(e){result={message:e.code==='NO_CHANGES'?'Este documento ya está guardado y no tiene cambios nuevos.':e.message,type:e.code==='NO_CHANGES'?'info':'error'};}finally{stopProgress();setBusy(false);}if(result)notify(result.message,result.type);}
  async function generate(){
    const controller=new AbortController();generation.current=controller;setGenerating(true);setGenerationStage('saving');setBusy(true);
    const stopProgress=startProgressFeedback();let result;
    try{
      await persist(false,{notifyError:false,reportProgress:false});
      if(controller.signal.aborted)result={message:'Se canceló la solicitud de generación. La petición no llegó a enviarse.',type:'cancelled'};
      else{
        setStatus('generating');setGenerationStage('generating');
        await api.generate(id,controller.signal);
        result={message:'Gemini generó un borrador para revisar.',type:'success'};
        setGenerationStage('refreshing');
        refresh();await load();
      }
    }catch(e){
      if(e.name==='AbortError')result={message:'Se interrumpió la solicitud de generación en este navegador. El servidor podría continuar procesándola.',type:'cancelled'};
      else if(e.code==='REQUIRED_FIELDS')result={message:'Completa todos los campos obligatorios antes de generar.',type:'error'};
      else result={message:e.message,type:'error'};
    }finally{
      stopProgress();
      if(generation.current===controller)generation.current=null;
      setGenerating(false);setGenerationStage('idle');setBusy(false);
      setStatus(current=>current==='generating'||current==='refreshing'?'saved':current);
    }
    if(result)notify(result.message,result.type);
  }
  function cancelGeneration(){if(generationStage==='generating')generation.current?.abort();}
  function stopVoice(send=true){
    voiceBaseContext.current=send?voiceBaseContext.current:context;
    if(!recognition.current)return;
    recognition.current.__sendAfterStop=send;
    recognition.current.stop();
  }
  function startVoice(){
    if(listening){stopVoice(true);return;}
    if(!voiceSupported){notify('Tu navegador no admite reconocimiento de voz. Usa Chrome o Edge.','error');return;}
    const SpeechRecognitionApi=window.SpeechRecognition||window.webkitSpeechRecognition;
    const instance=new SpeechRecognitionApi();
    voiceBaseContext.current=context;
    instance.lang='es-ES';
    instance.continuous=true;
    instance.interimResults=true;
    instance.__sendAfterStop=true;
    instance.__hasSpeech=false;
    instance.onstart=()=>{setListening(true);setVoiceInterim('');notify('Escuchando... habla ahora.','info');};
    instance.onresult=(event)=>{
      let finalText='',interimText='';
      for(let i=event.resultIndex;i<event.results.length;i++){
        const text=event.results[i][0].transcript.trim();
        if(event.results[i].isFinal)finalText+=`${text} `;
        else interimText+=text;
      }
      setVoiceInterim(interimText);
      if(finalText){
        instance.__hasSpeech=true;
        const next=[voiceBaseContext.current.trim(),finalText.trim()].filter(Boolean).join('\n');
        voiceBaseContext.current=next;
        change('contexto',next);
      }
    };
    instance.onerror=(event)=>{
      if(event.error==='not-allowed'||event.error==='service-not-allowed')notify('Permite el acceso al micrófono para usar la voz.','error');
      else if(event.error==='no-speech')notify('No se detectó ninguna voz. Inténtalo de nuevo.','info');
      else if(event.error!=='aborted')notify('No se pudo reconocer la voz: '+event.error,'error');
    };
    instance.onend=()=>{
      setListening(false);setVoiceInterim('');
      const send=instance.__sendAfterStop&&instance.__hasSpeech;
      if(recognition.current===instance)recognition.current=null;
      if(send)setTimeout(()=>generate(),120);
    };
    recognition.current=instance;
    try{instance.start();}
    catch(e){recognition.current=null;notify(e.message||'No se pudo iniciar el micrófono.','error');}
  }
  async function saveMeta(){setBusy(true);try{const updated=await api.editDoc(id,{nombre:title.trim(),descripcion:desc});setDoc(d=>({...d,...updated}));notify('Nombre y descripción actualizados.');setModal(null);refresh();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function upload(e){const file=e.target.files?.[0];if(!file)return;if(file.size>8*1024*1024){notify('El archivo supera los 8 MB permitidos.','error');return;}const fd=new FormData();fd.append('archivo',file);if(fileDescription)fd.append('descripcion',fileDescription);setBusy(true);try{await api.uploadDocFile(id,fd);await loadFiles();notify('Referencia adjuntada.');setFileDescription('');}catch(err){notify(err.message,'error');}finally{setBusy(false);e.target.value='';}}
  async function restore(number){setBusy(true);try{await persist();await api.restore(id,number);notify('Versión restaurada al borrador. Confirma con Guardar versión.');setModal(null);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function exportFile(fmt){setBusy(true);const stopProgress=startProgressFeedback();let result;try{await api.downloadDoc(id,fmt,undefined,title.replace(/[^\w\s-]/g,'').trim().replace(/\s+/g,'_'));result={message:fmt==='pdf'?'PDF descargado.':'Word descargado.',type:'success'};}catch(e){result={message:e.message,type:'error'};}finally{stopProgress();setBusy(false);}if(result)notify(result.message,result.type);}
  if(!id)return <div className="card"><Empty title="Elige un documento" text="Vuelve a Plantillas o Documentos para abrir el editor." action={<button className="btn btn-brand" onClick={()=>navigate('plantillas')}>Explorar plantillas</button>}/></div>;
  if(loading)return <EditorSkeleton/>;
  if(!doc)return <div className="card"><RequestError message={loadError||'No se pudo abrir este documento.'} onRetry={()=>load()}/></div>;
  return <><div className="page-heading" style={{marginBottom:15}}><div style={{minWidth:0,flex:1}}><button className="btn btn-ghost btn-sm" onClick={async()=>{if(dirty.current){try{await persist();}catch(e){return;}}navigate('documentos');}} style={{marginBottom:11,paddingLeft:0}}><ArrowLeft size={15}/> Volver a documentos</button><div className="row" style={{alignItems:'center'}}><input aria-label="Nombre del documento" className="editor-title-input" value={title} onChange={e=>setTitle(e.target.value)} onBlur={()=>{if(title.trim()&&title!==doc.nombre)api.editDoc(id,{nombre:title.trim()}).then(d=>setDoc(prev=>({...prev,...d}))).catch(e=>notify(e.message,'error'));}}/><button className="icon-button" title="Editar descripción" onClick={()=>setModal('metadata')}><FileText size={15}/></button></div><div className="row" style={{marginTop:6,flexWrap:'wrap'}}><span className="tag tag-neutral">{doc.estado}</span><span className={'save-status '+(status==='saved'?'saved':'')} role="status" aria-live="polite">{status==='saving'?<><span className="spinner"/> Guardando automáticamente...</>:status==='generating'?<><span className="spinner"/> Generando documento...</>:status==='saved'?<><CheckCircle2 size={14}/> Guardado automático</>:status==='dirty'?<><Cloud size={14}/> Cambios pendientes...</>:<><CloudOff size={14}/> Error al guardar</>}</span></div></div><div className="editor-top-actions"><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>exportFile('docx')}><Download size={15}/> Word</button><button className="btn btn-outline btn-sm" disabled={busy} onClick={()=>exportFile('pdf')}><Download size={15}/> PDF</button><button className="btn btn-brand btn-sm" disabled={busy||status==='error'} onClick={saveVersion}><Save size={15}/> {busy?'Procesando...':'Guardar versión'}</button></div></div>
  {loadError&&<RequestError message={loadError} onRetry={()=>load()}/>}
  <div className="editor-shell"><div className="editor-canvas"><RichEditor value={html} onChange={value=>change('contenido',value)}/>{generating&&<div className="generation-loading-overlay" role="status" aria-live="polite" aria-busy="true"><div className="generation-loading-heading"><span className="spinner" aria-hidden="true"/>{generationStage==='saving'?'Guardando cambios antes de generar...':generationStage==='refreshing'?'Actualizando el documento generado...':'Gemini está generando tu documento'}</div><Skeleton style={{width:'74%'}}/><div className="generation-page-skeleton">{[1,2,3,4,5,6,7,8,9,10,11,12].map(key=><Skeleton key={key} style={{width:key===1?'62%':key%4===0?'71%':key%3===0?'86%':'100%',height:key===1?22:14,marginBottom:key===1?28:14}}/>)}</div><span className="sr-only">Tus campos y contexto permanecen guardados mientras se completa la solicitud.</span></div>}{doc.contenido?.plantillaSnapshot&&(typeof doc.contenido.plantillaSnapshot.estructura?.contenido_base!=='string'||!doc.contenido.plantillaSnapshot.estructura.contenido_base.trim())&&<div className="notice" style={{margin:'16px 0'}}>Esta plantilla no tiene contenido base configurado. El PDF/DOCX original se guarda como referencia y no se inserta automáticamente en la hoja; un administrador debe completar “Contenido base de la plantilla”.</div>}<div className="hint" style={{textAlign:'center',marginBottom:24}}>Documento editable · Revisa el resultado antes de utilizarlo</div></div><aside className="editor-side">
    <div className="card"><div className="row-between"><h3 style={{margin:0}}>Asistente inteligente</h3><span className="icon-chip" style={{width:30,height:30}}><Sparkles size={16}/></span></div><p className="hint" style={{marginTop:9}}>Completa los datos de la plantilla. La IA redactará un borrador sin reemplazar automáticamente tu revisión.</p>{listening&&<button type="button" className="btn btn-ghost btn-full" style={{marginTop:6}} onClick={()=>{if(recognition.current){recognition.current.__sendAfterStop=false;recognition.current.stop();}}}>Cancelar dictado</button>}{(listening||voiceInterim)&&<p className="hint" style={{marginTop:8,color:'#7c3aed'}}>{listening?'Escuchando':null}{voiceInterim?`${listening?' · ':''}${voiceInterim}`:''}</p>} {generating&&<button type="button" className="btn btn-outline btn-full" style={{marginTop:8}} onClick={cancelGeneration}>Cancelar solicitud</button>}</div>
    <div className="card"><div className="tabs" style={{width:'100%',marginBottom:12}}><button className="tab" style={{flex:1}} aria-selected={tab==='campos'} onClick={()=>setTab('campos')}>Campos</button><button className="tab" style={{flex:1}} aria-selected={tab==='archivos'} onClick={()=>setTab('archivos')}>Archivos</button><button className="tab" style={{flex:1}} aria-selected={tab==='versiones'} onClick={()=>setTab('versiones')}>Versiones</button></div>
      {tab==='campos'&&<><h3>Datos del documento</h3>{!schema.length&&<p className="hint">Este documento no tiene campos predefinidos. Puedes redactar libremente.</p>}{schema.map(c=><div key={c.clave} className="form-field"><label htmlFor={'f-'+c.clave}>{c.etiqueta} {c.obligatorio&&<span className="field-required">*</span>}</label>{c.tipo==='texto_largo'?<textarea id={'f-'+c.clave} className="textarea" rows={3} value={form[c.clave]??''} onChange={e=>change('formData',{...payload.current.formData,[c.clave]:e.target.value})}/>:c.tipo==='seleccion'?<select id={'f-'+c.clave} className="select" value={form[c.clave]??''} onChange={e=>change('formData',{...payload.current.formData,[c.clave]:e.target.value})}><option value="">Seleccionar</option>{(c.opciones||[]).map(o=><option key={o}>{o}</option>)}</select>:<input id={'f-'+c.clave} className="input" type={c.tipo==='fecha'?'date':c.tipo==='numero'||c.tipo==='moneda'?'number':c.tipo==='correo'?'email':'text'} step={c.tipo==='moneda'?'0.01':undefined} value={form[c.clave]??''} onChange={e=>change('formData',{...payload.current.formData,[c.clave]:c.tipo==='numero'||c.tipo==='moneda'?(e.target.value===''?'':Number(e.target.value)):e.target.value})} placeholder={'Ingresa '+c.etiqueta.toLowerCase()}/>}</div>)}<div className="form-field"><label htmlFor="contexto">Contexto adicional para la IA</label><textarea id="contexto" className="textarea" rows={4} placeholder="Explica cualquier condición o detalle importante..." value={context} onChange={e=>change('contexto',e.target.value)}/></div><div style={{display:'flex',gap:8,marginTop:8}}><button type="button" className="icon-button" style={{width:42,height:42,flex:'0 0 42px',color:'#000',background:'#fff'}} disabled={busy&&!listening||status==='error'} onClick={startVoice} title={voiceSupported?(listening?'Terminar y generar':'Hablar instrucciones por voz y generar'):'Reconocimiento de voz no disponible'} aria-label={listening?'Terminar dictado y generar':'Dictar instrucciones por voz y generar'} aria-pressed={listening}><Mic size={20}/></button><button type="button" className="btn btn-brand" style={{flex:1}} disabled={busy||status==='error'} onClick={generate}><Send size={15}/> Enviar</button></div></>}
      {tab==='archivos'&&<>
        <h3>Archivos de referencia</h3><p className="hint">Admite PDF, DOCX y TXT hasta 8 MB por archivo.</p>
        <input className="input" placeholder="Descripción (opcional)" value={fileDescription} onChange={e=>setFileDescription(e.target.value)}/>
        <label className="btn btn-outline btn-full" style={{marginTop:10,cursor:busy?'not-allowed':'pointer'}}><Upload size={15}/> Adjuntar archivo<input type="file" accept=".pdf,.docx,.txt" hidden disabled={busy} onChange={upload}/></label>
        {filesLoading&&files.length>0&&<span className="inline-loading" role="status">Actualizando archivos...</span>}
        {filesLoading&&!files.length&&<div className="reference-skeleton" aria-busy="true" role="status"><span className="sr-only">Cargando archivos de referencia...</span>{[1,2].map(key=><div className="skeleton-list-row" key={key}><Skeleton className="skeleton-icon"/><div><Skeleton style={{width:145}}/><Skeleton style={{width:90,marginTop:8}}/></div></div>)}</div>}
        {filesError&&<RequestError message={filesError} onRetry={()=>loadFiles()}/>}
        {!filesLoading&&!filesError&&!files.length&&<Empty icon={Paperclip} title="Sin archivos de referencia" text="Adjunta PDF, DOCX o TXT para dar contexto a la IA."/>}
        {files.map(f=><div className="recent-item" key={f.id_archivo}><FileText size={16} color="#171717"/><div className="meta"><strong>{f.nombre}</strong><small>{dateLabel(f.fecha_subida)}</small></div><button className="icon-button" onClick={()=>api.downloadFile(f.id_archivo,f.nombre).catch(e=>notify(e.message,'error'))}><Download size={16}/></button></div>)}
      </>}
      {tab==='versiones'&&<>
        <h3>Historial de versiones</h3><p className="hint">Restaurar una versión la copia al borrador actual, sin eliminar otras versiones.</p>
        {versionsLoading&&versions.length>0&&<span className="inline-loading" role="status">Actualizando versiones...</span>}
        {versionsLoading&&!versions.length&&<div className="reference-skeleton" aria-busy="true" role="status"><span className="sr-only">Cargando historial de versiones...</span>{[1,2,3].map(key=><div className="skeleton-list-row" key={key}><Skeleton className="skeleton-icon"/><div><Skeleton style={{width:125}}/><Skeleton style={{width:90,marginTop:8}}/></div></div>)}</div>}
        {versionsError&&<RequestError message={versionsError} onRetry={()=>loadVersions()}/>}
        {!versionsLoading&&!versionsError&&!versions.length&&<Empty icon={History} title="Todavía no hay versiones" text="Guarda una versión para conservar el historial del documento."/>}
        {versions.map(v=><div key={v.id_version} className="recent-item"><Clock3 size={15} color="#171717"/><div className="meta"><strong>Versión {v.numero_version}</strong><small>{dateLabel(v.fecha_guardado)}</small></div><button className="icon-button" title="Restaurar versión" onClick={()=>setModal({restore:v.numero_version})}><RotateCcw size={15}/></button></div>)}
      </>}
    </div><div className="notice">Las descargas utilizan la última versión confirmada. Si editaste el documento, presiona <strong>Guardar versión</strong> primero.</div>
  </aside></div>
  {modal==='metadata'&&<Modal title="Detalles del documento" onClose={()=>setModal(null)}><div className="stack"><div className="form-field"><label>Nombre</label><input className="input" value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/></div><div className="form-field"><label>Descripción</label><textarea className="textarea" rows={4} value={desc} onChange={e=>setDesc(e.target.value)}/></div><div className="modal-actions"><button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button><button className="btn btn-brand" onClick={saveMeta} disabled={busy||title.trim().length<3}>Guardar cambios</button></div></div></Modal>}
  {modal?.restore&&<Modal title={'Restaurar versión '+modal.restore} onClose={()=>setModal(null)}><div className="notice">Se copiará esta versión al borrador actual. Los cambios pendientes actuales pueden ser reemplazados; las versiones ya confirmadas permanecen intactas.</div><div className="modal-actions"><button className="btn btn-outline" onClick={()=>setModal(null)}>Cancelar</button><button className="btn btn-brand" disabled={busy} onClick={()=>restore(modal.restore)}>Restaurar versión</button></div></Modal>}
  </>;
}
