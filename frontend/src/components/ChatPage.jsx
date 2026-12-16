import React,{useEffect,useRef,useState} from 'react';
import {Mic,Send,Sparkles} from '../lib/icons.jsx';
import {api} from '../lib/api.js';
import {formatAiQuota,formatAiQuotaError} from '../lib/aiQuota.js';
import {Skeleton} from './UI.jsx';

const bienvenida={
 role:'assistant',
 content:'¡Hola! Soy tu asistente para documentos. Puedes preguntarme algo o decirme qué documento necesitas; si hay una plantilla disponible, crearé un borrador y lo abriré para que lo completes.'
};

export default function ChatPage({navigate,notify,refresh}){
 const [messages,setMessages]=useState([bienvenida]);
 const [draft,setDraft]=useState('');
 const [busy,setBusy]=useState(false);
 const [listening,setListening]=useState(false);
 const [interim,setInterim]=useState('');
 const listRef=useRef(null);
 const recognition=useRef(null);

 useEffect(()=>{listRef.current?.scrollTo({top:listRef.current.scrollHeight,behavior:'smooth'});},[messages,interim,busy]);
 useEffect(()=>()=>{if(recognition.current){recognition.current.__sendAfterStop=false;recognition.current.stop();}},[]);

 async function submitMessage(text){
  const mensaje=text.trim();
  if(!mensaje||busy)return;
  const historial=messages.slice(-12).map(({role,content})=>({role,content}));
  setDraft('');
  setMessages(current=>[...current,{role:'user',content:mensaje}]);
  setBusy(true);
  try{
   const result=await api.chat({mensaje,historial});
   setMessages(current=>[...current,{role:'assistant',content:[result.respuesta,formatAiQuota(result.quota)].filter(Boolean).join('\n\n')}]);
   if(result.plantilla){
    notify(`Encontré la plantilla “${result.plantilla.nombre}”. Creando tu borrador...`,'info');
    const documento=await api.newDoc({
     id_plantilla:result.plantilla.id_plantilla,
     nombre:`${result.plantilla.nombre} — Nuevo`
    });
    refresh();
    notify('Borrador creado. Completa los datos de la plantilla.');
    navigate('editor',documento.id_documento);
   }
   if(result.usageLogged===false)notify('La respuesta se generó, pero no se pudo registrar el consumo de tokens. Revisa la configuración de MySQL.','error');
  }catch(error){
   setMessages(current=>[...current,{role:'assistant',content:'No pude completar esa solicitud. Puedes intentarlo de nuevo o revisar la configuración del servicio.'}]);
   notify(formatAiQuotaError(error),'error');
  }finally{
   setBusy(false);
  }
 }

 async function sendMessage(event){
  event.preventDefault();
  if(recognition.current){
   recognition.current.__sendAfterStop=false;
   recognition.current.stop();
  }
  await submitMessage(draft);
 }

 function toggleVoice(){
  if(listening){recognition.current?.stop();return;}
  const SpeechRecognitionApi=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SpeechRecognitionApi){notify('Tu navegador no admite reconocimiento de voz. Usa Chrome o Edge o escribe el mensaje.','error');return;}
  const instance=new SpeechRecognitionApi();
  instance.lang='es-PE';
  instance.continuous=true;
  instance.interimResults=true;
  instance.__transcript=draft.trim();
  instance.__hasSpeech=false;
  instance.__sendAfterStop=true;
  instance.onstart=()=>{setListening(true);setInterim('');};
  instance.onresult=event=>{
   let finalText='',interimText='';
   for(let index=event.resultIndex;index<event.results.length;index++){
    const text=event.results[index][0].transcript.trim();
    if(event.results[index].isFinal)finalText+=`${text} `;
    else interimText+=text;
   }
   if(finalText){
    instance.__hasSpeech=true;
    instance.__transcript=[instance.__transcript,finalText.trim()].filter(Boolean).join(' ');
    setDraft(instance.__transcript);
   }
   setInterim(interimText);
  };
  instance.onerror=event=>{
   if(event.error==='not-allowed'||event.error==='service-not-allowed')notify('Permite el acceso al micrófono para dictar tu mensaje.','error');
   else if(event.error==='no-speech')notify('No se detectó voz. Inténtalo de nuevo.','info');
   else if(event.error!=='aborted')notify(`No se pudo reconocer la voz: ${event.error}`,'error');
  };
  instance.onend=()=>{
   setListening(false);
   setInterim('');
   if(recognition.current===instance)recognition.current=null;
   if(instance.__sendAfterStop&&instance.__hasSpeech)submitMessage(instance.__transcript);
  };
  recognition.current=instance;
  try{instance.start();}
  catch(error){recognition.current=null;notify(error.message||'No se pudo iniciar el micrófono.','error');}
 }

 return <section className="chat-page">
  <div className="page-heading"><div><h1 className="page-title">Chat con tu asistente</h1><p className="page-subtitle">Conversa, dicta instrucciones y encuentra la plantilla adecuada sin buscarla manualmente.</p></div><span className="tag tag-neutral"><Sparkles size={14}/> Asistente de documentos</span></div>
  <div className="card" style={{maxWidth:940,margin:'0 auto',overflow:'hidden'}}>
   <div ref={listRef} role="log" aria-live="polite" aria-label="Conversación con el asistente" aria-busy={busy} style={{height:'min(58vh,620px)',minHeight:300,overflowY:'auto',padding:22,display:'flex',flexDirection:'column',gap:16}}>
    {messages.map((message,index)=><div key={`${index}-${message.role}`} style={{display:'flex',justifyContent:message.role==='user'?'flex-end':'flex-start'}}>
     <article className={message.role==='user'?'chat-message chat-message-user':'chat-message chat-message-assistant'} style={{maxWidth:'82%',padding:'13px 16px',borderRadius:16,background:message.role==='user'?'#191919':'var(--canvas)',color:message.role==='user'?'#fff':'var(--ink)',border:message.role==='user'?'1px solid #191919':'1px solid var(--line)',whiteSpace:'pre-wrap',lineHeight:1.55,fontSize:14}}>
      <strong style={{display:'block',fontSize:11,opacity:.75,marginBottom:5}}>{message.role==='user'?'Tú':'Asistente'}</strong>
      {message.content}
     </article>
    </div>)}
    {busy&&<div className="chat-loading-bubble" role="status" aria-busy="true"><div className="generation-loading-heading"><span className="spinner" aria-hidden="true"/> El asistente está preparando una respuesta</div><Skeleton style={{width:'92%'}}/><Skeleton style={{width:'78%'}}/><Skeleton style={{width:'55%'}}/></div>}
   </div>
   <form className="chat-composer" onSubmit={sendMessage} style={{padding:16,borderTop:'1px solid var(--line)',background:'var(--surface,#fff)'}}>
    {listening&&<p className="hint" role="status" style={{margin:'0 0 9px'}}>Escuchando... {interim}</p>}
    <label htmlFor="gemini-chat-input" className="hint" style={{display:'block',marginBottom:6}}>Mensaje</label>
    <textarea id="gemini-chat-input" className="textarea" rows={3} maxLength={4000} value={draft} onChange={event=>setDraft(event.target.value)} placeholder="Escribe una instrucción o menciona el tipo de documento que necesitas..." disabled={busy}/>
    <div className="row-between" style={{marginTop:10,flexWrap:'wrap',gap:8}}>
     <div className="row" style={{gap:8,flexWrap:'wrap'}}>
      <button type="button" className="icon-button" onClick={toggleVoice} disabled={busy} aria-pressed={listening} aria-label={listening?'Detener y enviar dictado':'Dictar mensaje por voz'} title={listening?'Detener y enviar dictado':'Dictar mensaje por voz'} style={{width:42,height:42,color:'#000',background:'#fff'}}><Mic size={20}/></button>
      <span className="hint">Al detener el dictado, el texto reconocido se envía al chat.</span>
     </div>
     <button type="submit" className="btn btn-brand" disabled={busy||!draft.trim()}>{busy?'Enviando...':'Enviar'} <Send size={15}/></button>
    </div>
   </form>
  </div>
  <p className="hint" style={{maxWidth:940,margin:'12px auto 0'}}>Los documentos creados desde el chat empiezan como borradores. Revisa y completa sus campos antes de guardarlos.</p>
 </section>;
}
