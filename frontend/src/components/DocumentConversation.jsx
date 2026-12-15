import React, { useEffect, useRef } from 'react';
import { Sparkles, RotateCcw } from '../lib/icons.jsx';

export default function DocumentConversation({ messages, sending, error, onRetry, undoAvailable, onUndo, busy }) {
  const log = useRef(null), latest = useRef(null);
  const turns = [];
  for (const message of messages) {
    if (message.role === 'user' || !turns.length) turns.push([]);
    turns.at(-1).push(message);
  }
  const lastQuestion = turns.at(-1)?.find(message => message.role === 'user')?.content;
  useEffect(() => {
    if (!log.current || !latest.current) return;
    // Scroll only this conversation; the document and the composer stay in place.
    log.current.scrollTop = latest.current.offsetTop;
  }, [turns.length, lastQuestion]);

  return <>
    <div ref={log} className="document-chat-log" role="log" aria-label="Historial de conversación" aria-live="polite" aria-relevant="additions text" aria-busy={sending}>
      {!turns.length && <div className="document-chat-empty"><Sparkles size={25}/><p>¿Cómo puedo ayudarte?</p></div>}
      {turns.map((turn, index) => <section key={index} ref={index === turns.length - 1 ? latest : undefined} className="document-chat-turn" aria-label={`Consulta ${index + 1}`}>
        {turn.map((message, messageIndex) => <article key={messageIndex} className={`document-chat-message is-${message.role === 'user' ? 'user' : 'assistant'}`}>
          <span className="sr-only">{message.role === 'user' ? 'Tú' : 'Asistente'}</span>
          <p>{message.content}</p>
        </article>)}
        {index === turns.length - 1 && sending && <div className="document-chat-pending" role="status"><span className="spinner" aria-hidden="true"/> Preparando respuesta…</div>}
        {index === turns.length - 1 && error && <div className="document-chat-error" role="alert"><p>{error}</p><button type="button" className="btn btn-outline btn-sm" onClick={onRetry} disabled={busy}>Reintentar consulta</button></div>}
      </section>)}
    </div>
    {undoAvailable && <button type="button" className="document-chat-undo" onClick={onUndo} disabled={busy}><RotateCcw size={13}/> Deshacer último cambio</button>}
  </>;
}
