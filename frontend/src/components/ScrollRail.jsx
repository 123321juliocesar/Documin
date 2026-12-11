import React,{useCallback,useEffect,useState} from 'react';
import {ArrowUpIcon,ArrowDownIcon} from '@heroicons/react/24/outline';

/** Control lateral de desplazamiento. target: selector del contenedor que desplaza. */
export default function ScrollRail({target}){
  const [position,setPosition]=useState({top:true,bottom:false,show:false});
  const targetElement=useCallback(()=>target?document.querySelector(target):(document.scrollingElement||document.documentElement),[target]);
  useEffect(()=>{
    const el=targetElement();if(!el)return;
    let raf=0;
    const measure=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{const max=el.scrollHeight-el.clientHeight;setPosition({top:el.scrollTop<8,bottom:max-el.scrollTop<8,show:max>110});});};
    measure();el.addEventListener('scroll',measure,{passive:true});window.addEventListener('resize',measure);
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;ro?.observe(el);const main=el.querySelector?.('main');if(main)ro?.observe(main);
    return()=>{cancelAnimationFrame(raf);el.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);ro?.disconnect();};
  },[targetElement]);
  function go(edge){const el=targetElement();if(!el)return;const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;el.scrollTo({top:edge==='top'?0:el.scrollHeight,behavior:reduced?'instant':'smooth'});}
  if(!position.show)return null;
  return <nav className="scroll-rail" aria-label="Desplazamiento de la página">
    <button type="button" disabled={position.top} aria-label="Ir al inicio de la página" title="Subir al inicio" onClick={()=>go('top')}><ArrowUpIcon className="size-5"/></button>
    <span className="scroll-rail-line" aria-hidden="true"/>
    <button type="button" disabled={position.bottom} aria-label="Ir al final de la página" title="Bajar al final" onClick={()=>go('bottom')}><ArrowDownIcon className="size-5"/></button>
  </nav>;
}
