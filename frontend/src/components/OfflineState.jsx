import React from 'react';

export default function OfflineState({title='Sin conexión a internet',description='Revisa tu conexión e inténtalo de nuevo.',checking=false,message='',onRetry}){
 return <div className="offline-state" data-offline-state>
  <div className="offline-art" aria-hidden="true">
   <svg className="offline-wifi" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M3 10a22 22 0 0 1 23-2M7 15a15 15 0 0 1 15-2M11 20a8 8 0 0 1 6-2M16 25h.01M4 28 28 4"/></svg>
   <img src="/offline-bear.png" width="512" height="768" alt="" loading="eager" decoding="async"/>
  </div>
  <div role="alert"><h2>{title}</h2><p>{description}</p></div>
  <button type="button" className="btn btn-primary offline-retry" disabled={checking} aria-busy={checking} onClick={onRetry}>
   {checking?<span className="spinner" aria-hidden="true"/>:<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5 8a7 7 0 0 1 12-3l3 3M4 16l3 3a7 7 0 0 0 12-3"/></svg>}
   <span className="offline-retry-label">{checking?'Comprobando conexión...':'Intentar de nuevo'}</span>
  </button>
  {message&&<p className="offline-detail" role="status">{message}</p>}
 </div>;
}
