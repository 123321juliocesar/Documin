import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from 'motion/react';

export default function Personaje3D() {
  const reducedMotion = useReducedMotion();
  const viewer = useRef(null);
  const [status, setStatus] = useState("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const element = viewer.current;
    const loaded = () => { if (active) setStatus("ready"); };
    const failed = () => { if (active) setStatus("error"); };
    setStatus("loading");
    element.addEventListener("load", loaded);
    element.addEventListener("error", failed);
    import("@google/model-viewer").then(() => {
      if (active && element.loaded) loaded();
    }).catch(failed);
    return () => {
      active = false;
      element.removeEventListener("load", loaded);
      element.removeEventListener("error", failed);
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
