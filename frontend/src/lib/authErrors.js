// Classify failures without guessing which half of a credential pair is wrong.
export function describeAuthError(error, mode) {
  if (mode === 'login' && error?.code === 'INVALID_CREDENTIALS') {
    const message = 'El correo o la contraseña son incorrectos. Revisa ambos datos e inténtalo de nuevo.';
    return { message, fields: { correo: 'Revisa tu correo y contraseña.', password: 'Revisa tu correo y contraseña.' }, kind: 'credentials' };
  }
  if (['NETWORK', 'REQUEST_TIMEOUT'].includes(error?.code)) return {
    message: 'No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo. Tus datos siguen en el formulario.', fields: {}, kind: 'connection',
  };
  if (error?.status === 429) return { message: 'Has realizado demasiados intentos. Espera unos minutos antes de volver a intentarlo.', fields: {}, kind: 'rate' };
  if (mode === 'register' && error?.code === 'EMAIL_EXISTS') return {
    message: 'No se pudo crear la cuenta con este correo. Puedes iniciar sesión o recuperar tu contraseña.',
    fields: { correo: 'Este correo ya está registrado.' }, kind: 'validation',
  };
  if (error?.status >= 500) return { message: 'El servicio no está disponible en este momento. Inténtalo más tarde. Tus datos siguen en el formulario.', fields: {}, kind: 'service' };
  if(error?.code==='VALIDATION') {
    const fields={};
    for(const key of ['nombres','apellidos','correo','password']) {
      if(error.extras?.fieldErrors?.[key]?.length) fields[key]='Revisa los datos de este campo.';
    }
    return {message:'Revisa los campos señalados antes de continuar.',fields,kind:'validation'};
  }
  return { message: error?.message || 'No se pudo completar la operación.', fields: {}, kind: 'general' };
}

export function authFieldMessage(validity) {
  if (!validity || validity.valid) return '';
  if (validity.valueMissing) return 'Completa este campo.';
  if (validity.typeMismatch) return 'Escribe un correo válido, por ejemplo nombre@correo.com.';
  if (validity.tooShort) return 'El texto es demasiado corto. Revisa la longitud indicada.';
  if (validity.tooLong) return 'El texto es demasiado largo.';
  return 'Revisa el formato de este campo.';
}
