// Shared timings in seconds for Motion. CSS counterparts live in global.css.
export const motionTiming = { view: 0.22, auth: 0.3, overlay: 0.18 };
export const motionEase = [0.22, 1, 0.36, 1];
export const transitionFor = (kind, reduced = false) => ({
  duration: reduced ? 0 : motionTiming[kind], ease: motionEase,
});
export const accountDirection = (from, to) => from === to ? 0 : to === 'register' ? 1 : -1;
export function accountModeForPath(path) {
  return ({ '/ingresar': 'login', '/registro': 'register' })[path.replace(/\/$/, '')] || null;
}
export function shouldHandleAccountLink(event) {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey
    && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
