import React,{useState} from 'react';
import {AlertCircle,Bell,CheckCircle2,Info,RotateCcw,Settings} from '../lib/icons.jsx';
import {emitFeedback} from '../lib/multimodal/feedback.js';

const signatures=[
  {status:'exito',label:'Éxito',description:'Confirma que una operación terminó correctamente.',icon:CheckCircle2},
  {status:'error',label:'Error',description:'Indica que una operación falló o requiere atención.',icon:AlertCircle},
  {status:'cancelacion',label:'Cancelación',description:'Confirma una cancelación solicitada por el usuario.',icon:Info},
  {status:'progreso',label:'Progreso',description:'Señala que una operación continúa procesándose.',icon:RotateCcw},
];

export default function SoundSettings({navigate}){
  const [announcement,setAnnouncement]=useState('');
  function preview(signature){
    emitFeedback(signature.status);
    setAnnouncement(`Señal de ${signature.label.toLowerCase()} activada.`);
  }

  return <>
    <div className="page-heading"><div><h1 className="page-title">Sonidos de estado</h1><p className="page-subtitle">Escucha las señales que acompañan las acciones de Documenta IA.</p></div><button type="button" className="btn btn-outline" onClick={()=>navigate('configuracion')}><Settings size={15}/> Preferencias de sonido</button></div>
    <div className="notice" style={{marginBottom:18}}>Selecciona cada botón para escuchar su firma. El sonido respeta el volumen y el silencio configurados; no se reproduce automáticamente al abrir esta pestaña.</div>
    <div className="template-grid">{signatures.map(signature=><section className="card template-card" key={signature.status}><div className="icon-chip"><signature.icon size={19}/></div><h2 style={{fontSize:17,marginTop:16}}>{signature.label}</h2><p>{signature.description}</p><button type="button" className="btn btn-outline" onClick={()=>preview(signature)}>Escuchar {signature.label.toLowerCase()}</button></section>)}</div>
    <p role="status" aria-live="polite" className="hint" style={{marginTop:16}}>{announcement}</p>
  </>;
}
