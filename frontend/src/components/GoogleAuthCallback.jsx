import React,{useEffect,useRef,useState} from 'react';
import {api,saveSession} from '../lib/api.js';
import BrandMark from './BrandMark.jsx';

export default function GoogleAuthCallback() {
  const pending=useRef(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    // StrictMode puede repetir efectos; el canje de un uso se envía una sola vez.
    pending.current ||= api.googleSession();
    pending.current.then(({recordar,...session})=>{
      if(!active)return;
      if(!session.token||!session.usuario)throw new Error('No se pudo establecer tu sesión. Vuelve a iniciar sesión.');
      saveSession(session,recordar);
      window.location.replace('/app');
    }).catch(cause=>{if(active)setError(cause.message||'No se pudo completar el acceso con Google. Vuelve a intentarlo.');});
    return()=>{active=false;};
  },[]);
  return <main id="contenido-principal" className="google-callback"><section className="card google-callback-card">
    <a href="/" className="brand-mark"><BrandMark/>Documenta IA</a>
    <h1>{error?'No pudimos completar el acceso':'Completando tu acceso con Google'}</h1>
    {error?<><p role="alert">{error}</p><a className="btn btn-primary btn-full" href="/ingresar">Volver a iniciar sesión</a><a className="btn btn-outline btn-full" href="/registro">Crear cuenta</a></>:<div role="status" aria-live="polite"><span className="spinner" aria-hidden="true"/> Estableciendo tu sesión segura…</div>}
  </section></main>;
}
