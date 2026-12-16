const { OAuth2Client, CodeChallengeMethod } = require('google-auth-library');
const { timingSafeEqual } = require('node:crypto');
const Repo = require('../repository/GoogleAuthRepository');
const Usuarios = require('../repository/UsuarioRepository');
const Auth = require('./AuthService');
const { transaction } = require('../config/db');
const { env } = require('../config/env');
const { tokenSeguro, hashToken } = require('../utils/helpers');
const { email } = require('../model/Usuario');
const HttpError = require('../utils/HttpError');

const invalido = () => new HttpError(400, 'La solicitud de Google es inválida o ha expirado. Vuelve a intentarlo.', 'GOOGLE_INVALID_FLOW');
const conflicto = () => new HttpError(409, 'Ese correo ya pertenece a una cuenta de Documenta IA. Ingresa con su contraseña; por seguridad no se vinculan cuentas automáticamente.', 'GOOGLE_EMAIL_EXISTS');
const esToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sameHash = (one,two) => typeof one === 'string' && typeof two === 'string' && one.length === two.length && timingSafeEqual(Buffer.from(one),Buffer.from(two));

function crearServicioGoogle({ config = env, repo = Repo, users = Usuarios, transact = transaction, emitirSesion = Auth.crearSesion, clientFactory } = {}) {
  function configuracion() {
    try {
      const g = config.google;
      if (!g?.clientId || !g.clientSecret || !g.callbackUrl) throw new Error();
      const callback = new URL(g.callbackUrl), frontend = new URL(config.frontendUrl);
      for (const url of [callback,frontend]) {
        const local = config.nodeEnv !== 'production' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) throw new Error();
      }
      if (callback.pathname !== '/api/auth/google/callback') throw new Error();
      // Se valida el callback PUBLICO, no el hostname interno del backend.
      // En producción /api se sirve por el proxy del mismo origen del frontend.
      if (frontend.hostname !== callback.hostname ||
        (config.nodeEnv === 'production' && frontend.origin !== callback.origin)) throw new Error();
      if (!config.corsOrigins.includes(frontend.origin)) throw new Error();
      return { ...g, secure: callback.protocol === 'https:', frontendOrigin: frontend.origin };
    } catch {
      throw new HttpError(503, 'El acceso con Google no está configurado correctamente. Puedes usar tu correo y contraseña.', 'GOOGLE_NOT_CONFIGURED');
    }
  }
  function cliente(g) {
    return clientFactory ? clientFactory(g) : new OAuth2Client({
      clientId:g.clientId,clientSecret:g.clientSecret,redirectUri:g.callbackUrl,
      transporterOptions:{ timeout:15000,retry:false },
    });
  }
  async function iniciar({ recordar = false } = {}) {
    const g = configuracion(), client = cliente(g);
    const state = tokenSeguro(), nonce = tokenSeguro(), navegador = tokenSeguro();
    const { codeVerifier,codeChallenge } = await client.generateCodeVerifierAsync();
    if (!codeChallenge || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) throw invalido();
    await repo.limpiarExpirados();
    await repo.crearFlujo({state_hash:state.hash,navegador_hash:navegador.hash,nonce_hash:nonce.hash,pkce_verifier:codeVerifier,recordar});
    const url = client.generateAuthUrl({
      response_type:'code',scope:['openid','email','profile'],access_type:'online',prompt:'select_account',
      state:state.token,nonce:nonce.token,code_challenge:codeChallenge,code_challenge_method:CodeChallengeMethod.S256,
    });
    return {url,navegador:navegador.token};
  }
  function validarIdentidad(payload,flow,g) {
    const now = Math.floor(Date.now()/1000);
    if (!payload || !['accounts.google.com','https://accounts.google.com'].includes(payload.iss) ||
      payload.aud !== g.clientId || (payload.azp && payload.azp !== g.clientId) ||
      !Number.isInteger(payload.exp) || payload.exp <= now || !Number.isInteger(payload.iat) || payload.iat > now+60 ||
      typeof payload.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(payload.sub) ||
      !esToken(payload.nonce) || !sameHash(hashToken(payload.nonce),flow.nonce_hash)) throw invalido();
    if (payload.email_verified !== true) throw new HttpError(401, 'Google debe confirmar que tu correo está verificado.', 'GOOGLE_EMAIL_UNVERIFIED');
    const correo = email.safeParse(payload.email);
    if (!correo.success) throw invalido();
    const texto = (value,fallback) => typeof value === 'string' && value.trim() ? value.trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,100) : fallback;
    return {sub:payload.sub,correo:correo.data,nombres:texto(payload.given_name,texto(payload.name,'Usuario')),apellidos:texto(payload.family_name,'')};
  }
  async function resolverUsuario(identity) {
    const resolver = () => transact(async db => {
      const vinculado = await repo.buscarIdentidad(identity.sub,db);
      if (vinculado) {
        const current = await users.bloquear(vinculado.id_usuario,db);
        if (!current || current.estado !== 'activo') throw new HttpError(403,'Tu cuenta no está activa. Contacta con la administración.','GOOGLE_ACCOUNT_DISABLED');
        return current;
      }
      if (await users.buscarCorreoVinculado(identity.correo,db)) throw conflicto();
      const rol = await users.rolNombre('Usuario',db);
      if (!rol) throw new HttpError(503,'No se pudo preparar tu cuenta. Contacta con la administración.','MISSING_ROLE');
      const user = await users.crear({...identity,id_rol:rol.id_rol,password_hash:null},db);
      await repo.crearIdentidad(identity.sub,identity.correo,user.id_usuario,db);
      return user;
    });
    try { return await resolver(); }
    catch (error) {
      // Dos callbacks concurrentes pueden competir por la misma identidad o correo.
      // La transacción revierte cualquier alta incompleta y se vuelve a leer el sub.
      if (!['ER_DUP_ENTRY','ER_LOCK_DEADLOCK'].includes(error.code)) throw error;
      try { return await resolver(); }
      catch (retry) { if (retry.code === 'ER_DUP_ENTRY') throw conflicto(); throw retry; }
    }
  }
  async function callback(query,navegador) {
    const g = configuracion();
    if (!esToken(query.state) || !esToken(navegador)) throw invalido();
    const flow = await transact(db => repo.consumirFlujo(hashToken(query.state),hashToken(navegador),db));
    if (!flow) throw invalido();
    if (query.error) throw new HttpError(400,'Se canceló el acceso con Google. Puedes volver a intentarlo.','GOOGLE_CANCELLED');
    if (typeof query.code !== 'string' || !query.code.length || query.code.length > 4096 || /[\x00-\x20\x7f]/.test(query.code)) throw invalido();
    const client = cliente(g);
    let payload;
    try {
      const { tokens } = await client.getToken({ code:query.code,codeVerifier:flow.pkce_verifier,redirect_uri:g.callbackUrl });
      if (!tokens?.id_token) throw invalido();
      // La librería verifica la firma con las claves públicas de Google, audiencia,
      // emisor y vigencia; se comprueban también nonce y correo en validarIdentidad.
      const ticket = await client.verifyIdToken({idToken:tokens.id_token,audience:g.clientId});
      payload = ticket.getPayload();
    } catch {
      // No propagar errores de Gaxios: pueden contener códigos, secretos o tokens.
      throw new HttpError(401,'No se pudo verificar la respuesta de Google. Vuelve a intentarlo.','GOOGLE_TOKEN_INVALID');
    }
    const identity = validarIdentidad(payload,flow,g);
    const user = await resolverUsuario(identity);
    const entrega = tokenSeguro();
    await transact(db => repo.crearEntrega({ticket_hash:entrega.hash,navegador_hash:hashToken(navegador),id_usuario:user.id_usuario,version_sesion:Number(user.version_sesion||0),recordar:Boolean(flow.recordar)},db));
    return entrega.token;
  }
  async function completar(ticket,navegador) {
    if (!esToken(ticket) || !esToken(navegador)) throw invalido();
    const result = await transact(async db => {
      const grant = await repo.consumirEntrega(hashToken(ticket),hashToken(navegador),db);
      if (!grant) return null;
      const user = await users.bloquear(grant.id_usuario,db);
      if (!user || user.estado !== 'activo' || Number(user.version_sesion||0) !== Number(grant.version_sesion)) return null;
      return {...emitirSesion(user),recordar:Boolean(grant.recordar)};
    });
    if (!result) throw invalido();
    return result;
  }
  return {iniciar,callback,completar,configuracion};
}
module.exports = {...crearServicioGoogle(),crearServicioGoogle};
