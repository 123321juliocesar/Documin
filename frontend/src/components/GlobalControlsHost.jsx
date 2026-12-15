import React, { useEffect, useRef } from 'react';

export default function GlobalControlsHost() {
  const host = useRef(null);
  useEffect(() => {
    const controls = document.getElementById('accessibility-controls');
    if (!controls || !host.current) return;
    const parent = controls.parentNode, next = controls.nextSibling;
    host.current.appendChild(controls);
    return () => {
      parent.insertBefore(controls, next?.parentNode === parent ? next : null);
    };
  }, []);
  return <div ref={host} className="app-accessibility-host"/>;
}
