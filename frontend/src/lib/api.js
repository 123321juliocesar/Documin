/** Cliente HTTP. Solo solicita rutas reales del backend Express. */
export const API_BASE_URL = (import.meta.env.DEV ? (import.meta.env.PUBLIC_API_URL || 'http://localhost:3000/api') : '/api').replace(/\/$/, '');
const BASE = API_BASE_URL;
const KEY = 'documenta_session';
const inFlightReads = new Map();
const aiRequestHeaders = () => ({
  'Idempotency-Key': globalThis.crypto?.randomUUID?.()
    || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
});
export const getSession = () => {
  if (typeof window === 'undefined') return null;
  try { return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || 'null'); }
  catch { return null; }
};
export function saveSession(data, recordar = false) {
  sessionStorage.removeItem(KEY); localStorage.removeItem(KEY);
  (recordar ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(data));
}
export function clearSession() {
  sessionStorage.removeItem(KEY); localStorage.removeItem(KEY);
}
export const isAdmin = (user) => user?.rol === 'Administrador' || user?.rol_nombre === 'Administrador';
export class ApiError extends Error { constructor(message, status, code, extras) {
  super(message); this.name='ApiError'; this.status=status; this.code=code; this.extras=extras;
  if(typeof window!=='undefined'&&(['NETWORK','REQUEST_TIMEOUT'].includes(code)||[502,504].includes(status))){
    // Keep the failure until the independent Astro island has hydrated.
    // Only store a public read endpoint; never retain tokens, request bodies or document URLs.
    window.__documentaConnectionFailure={probeUrl:BASE+'/tipos-documento'};
    window.dispatchEvent(new Event('documenta:connection-failed'));
  }
} }
export async function request(path, { method = 'GET', body, auth = true, signal, headers = {}, timeoutMs = 0, credentials = 'same-origin' } = {}) {
  const token = getSession()?.token;
  if (auth && !token) throw new ApiError('Debes iniciar sesión para continuar', 401, 'UNAUTHORIZED');
  const readKey=method==='GET'&&!signal?`${auth?token:'public'}:${path}`:null;
  if(readKey&&inFlightReads.has(readKey))return inFlightReads.get(readKey);
  const run=async()=>{
    const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
    const h = { ...headers };
    if (!multipart && body !== undefined) h['Content-Type']='application/json';
    if (auth && token) h['Authorization'] = `Bearer ${token}`;
    const controller = timeoutMs > 0 ? new AbortController() : null;
    let timedOut = false;
    const forwardAbort = () => controller?.abort(signal?.reason);
    if (controller && signal?.aborted) forwardAbort();
    else if (controller) signal?.addEventListener('abort', forwardAbort, { once: true });
    const deadline = controller ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs) : null;
    try {
      let response;
      try {
        response = await fetch(BASE + path, { method, body: multipart ? body : body === undefined ? undefined : JSON.stringify(body), headers:h, signal:controller?.signal || signal, cache:'no-store', credentials });
      } catch(e) { if(e.name==='AbortError') throw e; throw new ApiError('No se pudo contactar con el servidor. Verifica tu conexión e inténtalo de nuevo.', 0, 'NETWORK'); }
      if (!response.ok) {
        const raw = await response.json().catch(()=>null);
        if (response.status===401 && auth && typeof window !== 'undefined') window.dispatchEvent(new Event('documenta:unauthorized'));
        throw new ApiError(raw?.error || raw?.message || `Error HTTP ${response.status}`, response.status, raw?.code, raw?.detalles || raw?.details);
      }
      if (response.status===204) return null;
      return await response.json();
    } catch(error) {
      if (timedOut) throw new ApiError('El servidor tardó demasiado en responder. Inténtalo de nuevo.', 408, 'REQUEST_TIMEOUT');
      throw error;
    } finally {
      if (deadline) clearTimeout(deadline);
      if (controller) signal?.removeEventListener('abort', forwardAbort);
    }
  };
  if(!readKey)return run();
  const pending=run();
  inFlightReads.set(readKey,pending);
  try{return await pending;}
  finally{if(inFlightReads.get(readKey)===pending)inFlightReads.delete(readKey);}
}
export async function download(path, filename) {
  const token = getSession()?.token;
  if(!token) throw new ApiError('Inicia sesión para descargar',401,'UNAUTHORIZED');
  let response;
  try {response = await fetch(BASE + path, {headers:{Authorization:`Bearer ${token}`},cache:'no-store'});}
  catch(error){if(error.name==='AbortError')throw error;throw new ApiError('No se pudo contactar con el servidor. Verifica tu conexión e inténtalo de nuevo.',0,'NETWORK');}
  if(!response.ok) {const body=await response.json().catch(()=>({})); throw new ApiError(body.error||'No se pudo descargar', response.status,body.code);}
  const blob = await response.blob();
  const url=URL.createObjectURL(blob); const a=document.createElement('a');
  a.href=url; a.download=filename; document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}
export async function fetchBlob(path, signal) {
  const token=getSession()?.token;
  if(!token) throw new ApiError('Inicia sesión para continuar',401,'UNAUTHORIZED');
  let response;
  try { response=await fetch(BASE+path,{headers:{Authorization:`Bearer ${token}`},signal,cache:'no-store'}); }
  catch(error) { if(error.name==='AbortError') throw error; throw new ApiError('No se pudo contactar con el servidor. Verifica tu conexión e inténtalo de nuevo.',0,'NETWORK'); }
  if(!response.ok) {
    const body=await response.json().catch(()=>({}));
    throw new ApiError(body.error||'No se pudo generar la vista previa',response.status,body.code,body.detalles||body.details);
  }
  return response.blob();
}
export const api = {
  googleStartUrl: (modo='login',recordar=false) => `${BASE}/auth/google?${new URLSearchParams({modo,recordar:recordar?'1':'0'})}`,
  googleSession: () => request('/auth/google/sesion',{method:'POST',auth:false,credentials:'include',body:{},timeoutMs:20000}),
  register: (v) => request('/auth/registro',{method:'POST',body:v,auth:false}),
  login: (v) => request('/auth/login',{method:'POST',body:v,auth:false}),
  forgot: (correo,signal) => request('/auth/olvide-password',{method:'POST',body:{correo},auth:false,signal,timeoutMs:20000}),
  verifyRecoveryCode: (solicitud,codigo,signal) => request('/auth/verificar-codigo-recuperacion',{method:'POST',body:{solicitud,codigo},auth:false,signal,timeoutMs:15000}),
  reset: (token,passwordNueva,passwordConfirmacion,signal) => request('/auth/restablecer-password',{method:'POST',body:{token,passwordNueva,passwordConfirmacion},auth:false,signal,timeoutMs:20000}),
  verifyAlt: (token,signal) => request('/auth/verificar-correo-alternativo',{method:'POST',body:{token},auth:false,signal}),
  setAlt: (correo,passwordActual) => request('/auth/correo-alternativo',{method:'POST',body:{correo,passwordActual},timeoutMs:30000}),
  me: (signal) => request('/usuarios/me',{signal,timeoutMs:12000}),
  profile: (body) => request('/usuarios/me',{method:'PATCH',body}),
  password: (body) => request('/usuarios/me/password',{method:'PATCH',body}),
  photo: (form) => request('/usuarios/me/foto',{method:'POST',body:form}),
  users: (signal) => request('/usuarios',{signal}), roles: (signal) => request('/usuarios/roles',{signal}),
  userRole: (id,id_rol) => request(`/usuarios/${id}/rol`,{method:'PATCH',body:{id_rol}}),
  userState: (id,estado) => request(`/usuarios/${id}/estado`,{method:'PATCH',body:{estado}}),
  types: (signal) => request('/tipos-documento',{auth:!!getSession()?.token,signal}),
  newType: (body) => request('/tipos-documento',{method:'POST',body}),
  editType: (id,body) => request(`/tipos-documento/${id}`,{method:'PATCH',body}),
  templates: (qs='',signal) => request(`/plantillas${qs}`,{auth:!!getSession()?.token,signal}),
  template: (id,signal) => request(`/plantillas/${id}`,{auth:!!getSession()?.token,signal}),
  newTemplate: (body) => request('/plantillas',{method:'POST',body}),
  analyzeTemplate: (body,signal) => request('/plantillas/analizar',{method:'POST',body,signal,timeoutMs:65000,headers:aiRequestHeaders()}),
  editTemplate: (id,body) => request(`/plantillas/${id}`,{method:'PATCH',body}),
  deactivateTemplate: (id) => request(`/plantillas/${id}`,{method:'DELETE'}),
  docs: (estado,signal) => request(`/documentos${estado?`?estado=${encodeURIComponent(estado)}`:''}`,{signal}),
  doc: (id,signal) => request(`/documentos/${id}`,{signal}),
  aiProviders: (signal) => request('/ai/providers',{signal}),
  newDoc: (body) => request('/documentos',{method:'POST',body}),
  editDoc: (id,body) => request(`/documentos/${id}`,{method:'PATCH',body}),
  autosave: (id,body) => request(`/documentos/${id}/autoguardado`,{method:'PUT',body}),
  save: (id) => request(`/documentos/${id}/guardar`,{method:'POST'}),
  generate: (id, body, signal) => request(`/documentos/${id}/generar-ia`,{method:'POST',body,signal,timeoutMs:90000,headers:aiRequestHeaders()}),
  converseDocument: (id, body, signal) => request(`/documentos/${id}/conversacion`,{method:'POST',body,signal,timeoutMs:90000,headers:aiRequestHeaders()}),
  undoDocumentConversation: (id) => request(`/documentos/${id}/deshacer`,{method:'POST',body:{}}),
  chat: (body) => request('/chat',{method:'POST',body,timeoutMs:90000,headers:aiRequestHeaders()}),
  archive: (id) => request(`/documentos/${id}`,{method:'DELETE'}),
  unarchive: (id) => request(`/documentos/${id}/desarchivar`,{method:'POST'}),
  deleteArchivedDoc: (id) => request(`/documentos/${id}/permanente`,{method:'DELETE'}),
  versions: (id,signal) => request(`/documentos/${id}/versiones`,{signal}),
  getVersion: (id,n) => request(`/documentos/${id}/versiones/${n}`),
  restore: (id,n) => request(`/documentos/${id}/versiones/${n}/restaurar`,{method:'POST'}),
  files: (params,signal) => request('/archivos?'+new URLSearchParams(params),{signal}),
  templateFile: (id,signal) => fetchBlob(`/archivos/${id}/descargar`,signal),
  uploadDocFile: (id,form) => request(`/archivos/documento/${id}`,{method:'POST',body:form}),
  uploadTemplateFile: (id,form) => request(`/archivos/plantilla/${id}`,{method:'POST',body:form}),
  deleteFile: (id) => request(`/archivos/${id}`,{method:'DELETE'}),
  downloadDoc: (id,fmt,version,name) => download(`/documentos/${id}/exportar?formato=${fmt}${version?'&version='+version:''}`,`${name || 'documento'}.${fmt}`),
  documentEditor: async (id,signal) => {
    const result = await request(`/documentos/${id}/editor`,{signal});
    const bytes = Uint8Array.from(atob(result.base64),character=>character.charCodeAt(0));
    return { blob: new Blob([bytes],{type:result.mimeType}), paragraphs: result.paragraphs };
  },
  previewDoc: (id,fmt,signal) => fetchBlob(`/documentos/${id}/preview?formato=${encodeURIComponent(fmt)}`,signal),
  downloadFile: (id,name) => download(`/archivos/${id}/descargar`,name || 'referencia'),
};
