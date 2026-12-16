import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimate, useIsPresent, useReducedMotion } from 'motion/react';
import { transitionFor } from '../lib/motion.js';

const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Keep the existing visual position even when the neighbouring form grows.
export function useStablePanel(ref) {
  useClientLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const original = { top: panel.style.marginTop, bottom: panel.style.marginBottom };
    const anchor = () => {
      Object.assign(panel.style, { marginTop: original.top, marginBottom: original.bottom });
      let top = parseFloat(getComputedStyle(panel).marginTop);
      if (!Number.isFinite(top)) {
        const sibling = panel.previousElementSibling;
        const precedingBottom = sibling ? sibling.getBoundingClientRect().bottom
          + (parseFloat(getComputedStyle(sibling).marginBottom) || 0)
          : panel.parentElement.getBoundingClientRect().top + (parseFloat(getComputedStyle(panel.parentElement).paddingTop) || 0);
        top = panel.getBoundingClientRect().top - precedingBottom;
      }
      Object.assign(panel.style, { marginTop: `${Math.max(0, top)}px`, marginBottom: 'auto' });
    };
    anchor();
    window.addEventListener('resize', anchor);
    return () => {
      window.removeEventListener('resize', anchor);
      Object.assign(panel.style, { marginTop: original.top, marginBottom: original.bottom });
    };
  }, [ref]);
}

// No key on the wrapper: child state and pending operations keep their existing lifetime.
export function ViewTransition({ transitionKey, children }) {
  const [scope, animate] = useAnimate();
  const reduced = useReducedMotion();
  const previous = useRef(transitionKey);
  useClientLayoutEffect(() => {
    const changed = previous.current !== transitionKey;
    previous.current = transitionKey;
    const reset = () => {
      if (scope.current) Object.assign(scope.current.style, { opacity: '1', transform: 'none' });
    };
    if (!changed || reduced) { reset(); return; }
    const animation = animate(scope.current, {
      opacity: [0, 1], transform: ['translateY(7px)', 'none'],
    }, transitionFor('view'));
    return () => { animation.stop(); reset(); };
  }, [transitionKey, reduced, animate]);
  return <div ref={scope} className="view-transition">{children}</div>;
}

const panelVariants = {
  enter: direction => ({ opacity: 0, x: direction * 8 }),
  visible: { opacity: 1, x: 0 },
  leave: direction => ({ opacity: 0, x: -direction * 8 }),
};

const ContentPanel = forwardRef(function ContentPanel({ children, direction, reduced, measure, label }, ref) {
  const present = useIsPresent();
  const contentRef = useRef(null);
  useClientLayoutEffect(() => {
    if (!present) return;
    const element = contentRef.current;
    const update = () => measure(element.getBoundingClientRect().height);
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [present, measure]);
  return <motion.div ref={ref} className="content-transition-panel" custom={direction}
    variants={reduced ? undefined : panelVariants}
    initial={reduced ? false : 'enter'} animate={reduced ? { opacity: 1, x: 0 } : 'visible'}
    exit={reduced ? { opacity: 1, x: 0 } : 'leave'} transition={transitionFor('auth', reduced)}
    inert={!present} aria-hidden={!present}>
    <div ref={contentRef} className="content-transition-inner" role="group" aria-label={label}>{children}</div>
  </motion.div>;
});

export function ContentTransition({ transitionKey, direction = 1, label, children }) {
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(null);
  return <motion.div className="content-transition" initial={false}
    animate={{ height: height ?? 'auto' }} transition={transitionFor('auth', reduced)}>
    <AnimatePresence initial={false} mode="popLayout" custom={direction}>
      <ContentPanel key={transitionKey} direction={direction} reduced={reduced}
        measure={setHeight} label={label}>{children}</ContentPanel>
    </AnimatePresence>
  </motion.div>;
}

export function ModalPresence({ children }) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>;
}

export function SidebarBackdrop({ visible, onClose }) {
  const reduced = useReducedMotion();
  return <AnimatePresence>{visible && <BackdropButton key="sidebar-backdrop" onClose={onClose} reduced={reduced}/>}</AnimatePresence>;
}

function BackdropButton({ onClose, reduced }) {
  const present = useIsPresent();
  return <motion.button className="sidebar-backdrop" aria-label="Cerrar menú de navegación" onClick={onClose}
    inert={!present} aria-hidden={!present}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    transition={transitionFor('overlay', reduced)} />;
}
