import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from 'motion/react';
import { translate } from '../lib/i18n.js';

const viewerLabels = {
  'interaction-prompt': 'Usa el ratón, la pantalla táctil o las teclas de dirección para girar al osito.',
  front: 'Vista frontal del osito', right: 'Vista derecha del osito',
  back: 'Vista posterior del osito', left: 'Vista izquierda del osito',
  'upper-front': 'Vista frontal superior del osito', 'upper-right': 'Vista derecha superior del osito',
  'upper-back': 'Vista posterior superior del osito', 'upper-left': 'Vista izquierda superior del osito',
  'lower-front': 'Vista frontal inferior del osito', 'lower-right': 'Vista derecha inferior del osito',
  'lower-back': 'Vista posterior inferior del osito', 'lower-left': 'Vista izquierda inferior del osito',
};

export default function Personaje3D() {
  const reducedMotion = useReducedMotion();
  const viewer = useRef(null);
  const [status, setStatus] = useState("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const element = viewer.current;
    const updateLanguage = () => {
      if (!active || !customElements.get('model-viewer')) return;
      const locale = document.documentElement.dataset.locale || 'es';
      element.a11y = Object.fromEntries(Object.entries(viewerLabels).map(([key, value]) => [key, translate(value, locale)]));
      element.shadowRoot?.querySelector('[role="region"][aria-label]')?.setAttribute('aria-label', translate('Avisos del modelo 3D', locale));
    };
    const loaded = () => { if (active) { updateLanguage(); setStatus("ready"); } };
    const failed = () => { if (active) setStatus("error"); };
    setStatus("loading");
    element.addEventListener("load", loaded);
    element.addEventListener("error", failed);
    document.addEventListener('documenta:locale-change', updateLanguage);
    import("@google/model-viewer").then(() => {
      updateLanguage();
      if (active && element.loaded) loaded();
    }).catch(failed);
    return () => {
      active = false;
      element.removeEventListener("load", loaded);
      element.removeEventListener("error", failed);
      document.removeEventListener('documenta:locale-change', updateLanguage);
    };
  }, [attempt]);
  return (
    <figure className="personaje3d" aria-label="El osito de Documenta IA">
      <div className="personaje3d-stage" aria-busy={status === "loading"}>
        <model-viewer
          key={attempt} ref={viewer} src="/model/osito.glb"
          alt="Osito 3D de Documenta IA. Puedes girarlo arrastrando o con las teclas de dirección."
          camera-controls="" disable-zoom="" disable-pan="" loading="eager"
          shadow-intensity="0.8" shadow-softness="1" exposure="1"
          environment-image="neutral" camera-orbit="0deg 78deg 105%"
          field-of-view="30deg" interaction-prompt="none" touch-action="pan-y"
          auto-rotate={reducedMotion ? undefined : ''} auto-rotate-delay="3500" rotation-per-second="10deg"
          className={status === "ready" ? "is-ready" : ""}
        ><span slot="progress-bar" hidden/></model-viewer>
        {status === "loading" && <div className="personaje3d-feedback" role="status"><span className="spinner" aria-hidden="true"/><span className="sr-only">Cargando al osito…</span></div>}
        {status === "error" && <div className="personaje3d-feedback" role="status"><span>No se pudo cargar el osito en este momento.</span><button type="button" className="btn btn-outline btn-sm" onClick={() => setAttempt(value => value + 1)}>Volver a intentar</button></div>}
      </div>
    </figure>
  );
}
