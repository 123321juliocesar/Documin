import React,{Component,Suspense,lazy} from 'react';
import {ErrorState,WorkspaceSkeleton} from './UI.jsx';

const AppShell=lazy(()=>import('./AppShell.jsx'));

export class WorkspaceBoundary extends Component{
 state={failed:false,recovering:false};
 static getDerivedStateFromError(){return {failed:true};}
 retry=async()=>{
  if(this.state.recovering)return;
  this.setState({recovering:true});
  try{
   if(window.__documentaAntesSalir&&!await window.__documentaAntesSalir())return;
   window.location.reload();
  }finally{this.setState({recovering:false});}
 };
 render(){
  if(!this.state.failed)return this.props.children;
  return <main className="workspace-recovery" id="contenido-principal">
   <ErrorState description="El área de trabajo no pudo iniciarse. Intenta cargarla de nuevo. Si continúa, revisa tu conexión."
    action={<button type="button" className="btn btn-primary" disabled={this.state.recovering} onClick={this.retry}>Intentar de nuevo</button>}/>
  </main>;
 }
}

export default function WorkspaceEntry(){
 return <WorkspaceBoundary><Suspense fallback={<WorkspaceSkeleton/>}><AppShell/></Suspense></WorkspaceBoundary>;
}
