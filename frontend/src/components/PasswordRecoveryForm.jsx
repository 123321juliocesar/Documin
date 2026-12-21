import React, { useEffect, useId, useRef, useState } from 'react';
import { api, clearSession } from '../lib/api.js';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LoaderCircle } from '../lib/icons.jsx';

const remaining = (deadline, now) => Math.max(0, Math.ceil((deadline - now) / 1000));
const clock = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
export default function PasswordRecoveryForm() {
  const id = useId(), inputs = useRef([]), request = useRef(null), mounted = useRef(true);
  const [phase, setPhase] = useState('email'), [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState(null), [digits, setDigits] = useState(Array(6).fill(''));
  const [authorization, setAuthorization] = useState(null), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false), [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [errorCode,setErrorCode]=useState('');
  const [resendAt, setResendAt] = useState(0), [now, setNow] = useState(Date.now());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); }; }, []);
  useEffect(() => {
    if (phase === 'success' || (phase === 'email' && !resendAt)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase, resendAt]);
  useEffect(() => { if (phase === 'code' && !busy) inputs.current[0]?.focus(); }, [phase, busy]);
  useEffect(() => {
    if (phase !== 'success') return;
    const timer = window.setTimeout(() => location.replace('/ingresar?recuperada=1'), 4000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const resendSeconds = remaining(resendAt, now), codeSeconds = remaining(challenge?.expiresAt || 0, now), tokenSeconds = remaining(authorization?.expiresAt || 0, now);
  async function run(action) {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError('');
    try { await action(controller.signal); }
    catch (failure) {
      if (!mounted.current || controller.signal.aborted) return;
      setError(failure.message || 'No se pudo completar la operación.');setErrorCode(failure.code||'');
      const retry = Number(failure.extras?.retryAfter);
      if (retry > 0) { setResendAt(Date.now() + retry * 1000); setNow(Date.now()); }
      if (failure.code === 'INVALID_RECOVERY_CODE') { setDigits(Array(6).fill('')); inputs.current[0]?.focus(); }
      if (failure.code === 'INVALID_RESET_TOKEN') { setAuthorization(null); setPassword(''); setConfirmation(''); }
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  async function sendCode(event) {
    event?.preventDefault();
    if (resendSeconds || busy) return;
    await run(async signal => {
      const result = await api.forgot(email.trim().toLowerCase(), signal);
      if (!mounted.current || signal.aborted) return;
      const at = Date.now();
      setChallenge({ value: result.solicitud, expiresAt: at + result.expiraEn * 1000 });
      setResendAt(at + result.reenviarEn * 1000); setNow(at); setDigits(Array(6).fill(''));
      setNotice(result.mensaje); setPhase('code'); inputs.current[0]?.focus();
    });
  }
  async function verifyCode(event) {
    event.preventDefault();
    if (!codeSeconds || digits.some(digit => !digit)) return;
    await run(async signal => {
      const result = await api.verifyRecoveryCode(challenge.value, digits.join(''), signal);
      if (!mounted.current || signal.aborted) return;
      const at = Date.now(); setNow(at); setAuthorization({ value: result.token, expiresAt: at + result.expiraEn * 1000 });
      setDigits(Array(6).fill('')); setNotice('Código verificado. Ahora puedes elegir tu nueva contraseña.'); setPhase('password');
    });
  }
  async function resetPassword(event) {
    event.preventDefault();
    if (!authorization || !tokenSeconds) return;
    await run(async signal => {
      if (password !== confirmation) throw Object.assign(new Error('Las contraseñas no coinciden.'),{code:'PASSWORD_MISMATCH'});
      if (password.length < 10 || new TextEncoder().encode(password).length > 72) throw Object.assign(new Error('Usa al menos 10 caracteres y un máximo de 72 bytes. Reduce los emojis si la contraseña es muy larga.'),{code:'PASSWORD_LENGTH'});
      const result = await api.reset(authorization.value, password, confirmation, signal);
      if (!mounted.current || signal.aborted) return;
      clearSession(); setAuthorization(null); setChallenge(null); setPassword(''); setConfirmation(''); setDigits(Array(6).fill(''));
      setNotice(result.mensaje); setPhase('success');
    });
  }
  function fillDigits(raw, index) {
    const text = raw.replace(/\D/g, '').slice(0, 6);
    const start = text.length === 6 ? 0 : index;
    setDigits(previous => {
      const next = [...previous];
      if (!text) next[index] = '';
      for (let offset = 0; offset < text.length && start + offset < 6; offset++) next[start + offset] = text[offset];
      return next;
    });
    setError('');
    if (text) inputs.current[Math.min(start + text.length, 5)]?.focus();
  }
  function restart() {
    setPhase('email'); setError(''); setNotice(''); setChallenge(null); setAuthorization(null); setDigits(Array(6).fill('')); setPassword(''); setConfirmation('');
  }
  const labels = {
    email: ['RECUPERA TU ACCESO', '¿Olvidaste tu contraseña?', 'Ingresa tu correo de respaldo previamente verificado para recibir un código de seis dígitos.'],
    code: ['VERIFICA TU IDENTIDAD', 'Ingresa el código', 'Revisa la bandeja de entrada y la carpeta de spam de tu correo de respaldo.'],
    password: ['PROTEGE TU CUENTA', 'Crea una nueva contraseña', 'Elige una contraseña única de al menos 10 caracteres.'],
    success: ['ACCESO RECUPERADO', 'Contraseña actualizada', 'Ya puedes iniciar sesión con tu nueva contraseña.'],
  }[phase];
  return <section className="password-recovery" aria-label="Recuperación de contraseña">
    <div className="auth-v2-heading"><div className="overline">{labels[0]}</div><h2>{labels[1]}</h2><p>{labels[2]}</p></div>
    {error && <div id={`${id}-error`} className="notice error auth-error-summary" role="alert">{error}</div>}
    {notice && <div className="notice success" role="status">{notice}</div>}
    {phase === 'email' && <form onSubmit={sendCode} className="auth-v2-form">
      <div className="form-field"><label htmlFor={`${id}-email`}>Correo de respaldo</label><input id={`${id}-email`} className="input" type="email" autoComplete="email" inputMode="email" required maxLength={150} value={email} disabled={busy} placeholder="respaldo@correo.com" onChange={event => { setEmail(event.target.value); setError(''); }}/></div>
      <button type="submit" className="btn btn-primary btn-full" disabled={busy || resendSeconds > 0} aria-busy={busy}>{busy ? <><LoaderCircle size={18} className="rotate-loading"/> Enviando…</> : resendSeconds ? `Puedes solicitar otro código en ${clock(resendSeconds)}` : <>Enviar código <ArrowRight size={18}/></>}</button>
    </form>}
    {phase === 'code' && <form onSubmit={verifyCode} className="auth-v2-form">
      <fieldset className="recovery-code" disabled={busy}><legend>Código de seis dígitos</legend><div className="recovery-code-boxes">{digits.map((digit, index) => <input key={index} ref={element => { inputs.current[index] = element; }} aria-label={`Dígito ${index + 1} del código`} aria-invalid={Boolean(error&&errorCode==='INVALID_RECOVERY_CODE')||undefined} aria-describedby={error&&errorCode==='INVALID_RECOVERY_CODE'?`${id}-error`:undefined} type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} pattern="[0-9]" maxLength={6} required value={digit} onFocus={event => event.target.select()} onChange={event => fillDigits(event.target.value, index)} onPaste={event => { event.preventDefault(); fillDigits(event.clipboardData.getData('text'), index); }} onKeyDown={event => {
        if (event.key === 'Backspace' && !digit && index > 0) { event.preventDefault(); setDigits(previous => previous.map((value, i) => i === index - 1 ? '' : value)); inputs.current[index - 1]?.focus(); }
        if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); inputs.current[index - 1]?.focus(); }
        if (event.key === 'ArrowRight' && index < 5) { event.preventDefault(); inputs.current[index + 1]?.focus(); }
      }}/>)}</div></fieldset>
      <p className="hint recovery-countdown" role="timer" aria-live="off">{codeSeconds ? `El código vence en ${clock(codeSeconds)}. Máximo 3 intentos.` : 'El código ha expirado. Solicita uno nuevo.'}</p>
      <button type="submit" className="btn btn-primary btn-full" disabled={busy || !codeSeconds || digits.some(digit => !digit)} aria-busy={busy}>{busy ? <><LoaderCircle size={18} className="rotate-loading"/> Verificando…</> : 'Verificar código'}</button>
      <button type="button" className="btn btn-outline btn-full" disabled={busy || resendSeconds > 0} onClick={sendCode}>{resendSeconds ? `Reenviar código en ${clock(resendSeconds)}` : 'Reenviar código'}</button>
      <button type="button" className="btn btn-ghost btn-full" disabled={busy} onClick={restart}>Usar otro correo de respaldo</button>
    </form>}
    {phase === 'password' && <form onSubmit={resetPassword} className="auth-v2-form">
      {[[password, setPassword, showPassword, setShowPassword, 'Nueva contraseña', 'new'], [confirmation, setConfirmation, showConfirmation, setShowConfirmation, 'Confirma la nueva contraseña', 'confirm']].map(([value, update, visible, setVisible, label, key]) => <div className="form-field" key={key}><label htmlFor={`${id}-${key}`}>{label}</label><div className="field-icon-wrap has-trailing"><input id={`${id}-${key}`} aria-invalid={Boolean(error&&['PASSWORD_MISMATCH','PASSWORD_LENGTH'].includes(errorCode))||undefined} aria-describedby={error&&['PASSWORD_MISMATCH','PASSWORD_LENGTH'].includes(errorCode)?`${id}-error`:undefined} className="input" style={{ paddingLeft: 14 }} type={visible ? 'text' : 'password'} required minLength={10} maxLength={72} autoComplete="new-password" value={value} disabled={busy || !tokenSeconds} onChange={event => { update(event.target.value); setError(''); }}/><button type="button" aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button></div></div>)}
      <p className="hint" role="timer" aria-live="off">{tokenSeconds ? `Autorización válida por ${clock(tokenSeconds)}.` : 'La autorización expiró. Solicita un nuevo código.'}</p>
      <button type="submit" className="btn btn-primary btn-full" disabled={busy || !tokenSeconds} aria-busy={busy}>{busy ? <><LoaderCircle size={18} className="rotate-loading"/> Actualizando…</> : 'Guardar nueva contraseña'}</button>
      <button type="button" className="btn btn-ghost btn-full" disabled={busy} onClick={restart}>Solicitar un nuevo código</button>
    </form>}
    {phase === 'success' ? <div className="recovery-success"><CheckCircle2 size={42} aria-hidden="true"/><p>Se cerraron las sesiones anteriores. Te llevaremos al inicio de sesión en unos segundos.</p><a href="/ingresar?recuperada=1" className="btn btn-primary btn-full">Ir al inicio de sesión <ArrowRight size={18}/></a></div> : <a href="/ingresar" className="auth-v2-switch auth-v2-back"><ArrowLeft size={16}/> Volver a iniciar sesión</a>}
  </section>;
}
