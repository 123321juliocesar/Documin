import React, { useId, useRef } from 'react';
import { Plus, Mic, Send, X, FileText, ChevronDown } from '../lib/icons.jsx';

export default function AIComposer({ value, onChange, onSend, provider, onProviderChange, providers, providersLoading, providersError, onRetryProviders, attachments = [], uploading = [], onAttach, onRemove, busy, canSend, listening, interim, onMicrophone, maxLength = 20000, placeholder = 'Escribe los datos o cambios que necesitas…' }) {
  const input = useRef(null), id = useId();
  const submit = event => { event.preventDefault(); if (!busy && canSend && !listening) onSend(event); };
  return <form className="ai-composer" onSubmit={submit} aria-label="Mensaje al asistente">
    {(attachments.length > 0 || uploading.length > 0) && <div className="ai-composer-attachments" aria-label="Archivos adjuntos">
      {attachments.map(file => <div key={file.id_archivo} className="ai-attachment" title={file.nombre}>
        <span className="ai-attachment-icon"><FileText size={20}/></span>
        <span className="ai-attachment-info"><strong>{file.nombre}</strong><small>{file.nombre.split('.').at(-1).toUpperCase()} · {Math.max(1, Math.round(Number(file.tamano_bytes || 0) / 1024))} KB</small></span>
        <button type="button" className="ai-composer-icon ai-attachment-remove" aria-label={`Quitar ${file.nombre}`} title="Quitar archivo" disabled={busy || listening} onClick={() => onRemove(file)}><X size={14}/></button>
      </div>)}
      {uploading.map((file, index) => <div key={`upload-${index}`} className="ai-attachment is-uploading" role="status"><span className="spinner" aria-hidden="true"/><span className="ai-attachment-info"><strong>{file.name}</strong><small>Subiendo archivo…</small></span></div>)}
    </div>}
    <label htmlFor={id} className="sr-only">Datos e instrucciones para el asistente</label>
    <textarea id={id} className="ai-composer-input" rows={3} value={value} maxLength={maxLength} placeholder={placeholder} disabled={busy || listening} onChange={event => onChange(event.target.value)} onKeyDown={event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) { event.preventDefault(); if (canSend && !busy && !listening) event.currentTarget.form?.requestSubmit(); }
    }}/>
    {(listening || interim) && <p className="ai-composer-listening" role="status">{listening ? 'Escuchando… ' : ''}{interim}</p>}
    <div className="ai-composer-actions">
      <input ref={input} type="file" multiple accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp" hidden onChange={onAttach}/>
      <button type="button" className="ai-composer-icon" aria-label="Agregar archivos" title="Agregar archivos (PDF, Word, texto o imágenes)" disabled={busy || listening || attachments.length >= 3} onClick={() => input.current?.click()}><Plus size={21}/></button>
      <span className="ai-composer-spacer"/>
      <div className="ai-composer-provider"><select aria-label="Proveedor de IA" value={provider} disabled={busy || listening || providersLoading || !providers} onChange={event => onProviderChange(event.target.value)}>
        <option value="gemini" disabled={!providers?.providers.find(item => item.id === 'gemini')?.available}>Gemini{providers?.providers.find(item => item.id === 'gemini')?.available ? '' : ' (no configurado)'}</option>
        <option value="openai" disabled={!providers?.providers.find(item => item.id === 'openai')?.available}>OpenAI{providers?.providers.find(item => item.id === 'openai')?.available ? '' : ' (no configurado)'}</option>
      </select><ChevronDown size={12}/></div>
      <button type="button" className={'ai-composer-icon'+(listening ? ' is-listening' : '')} aria-label={listening ? 'Detener dictado' : 'Dictar mensaje'} title={listening ? 'Detener dictado' : 'Dictar mensaje'} aria-pressed={listening} disabled={busy} onClick={onMicrophone}><Mic size={19}/></button>
      <button type="submit" className="ai-composer-icon ai-composer-send" aria-label="Enviar al asistente" title="Enviar al asistente" disabled={busy || !canSend || listening} aria-busy={busy}>{busy ? <span className="spinner" aria-hidden="true"/> : <Send size={18}/>}</button>
    </div>
    {providersError ? <p className="ai-composer-error" role="alert">{providersError} <button type="button" onClick={onRetryProviders}>Reintentar</button></p>
      : providersLoading ? <p className="ai-composer-hint" role="status">Cargando proveedores…</p>
      : !providers?.providers.find(item => item.id === provider)?.available ? <p className="ai-composer-error" role="alert">El proveedor seleccionado no está configurado.</p>
      : <p className="ai-composer-hint">Hasta 3 archivos · 12 MB en total</p>}
  </form>;
}
