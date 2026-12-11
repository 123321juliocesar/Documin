import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const read=(name)=>fs.readFileSync(path.join(root,name),'utf8');
const files=[];
function traverse(dir){for(const item of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){
 const relative=path.join(dir,item.name);if(item.isDirectory())traverse(relative);else if(/\.(jsx|js|mjs|astro|css)$/.test(item.name))files.push(relative);
}}
traverse('src');files.push('astro.config.mjs');
let errors=[];
for(const file of files){const code=read(file);
 if(/from\s+['"]lucide-react['"]/.test(code))errors.push(`Iconos antiguos detectados: ${file}`);
 for(const match of code.matchAll(/from\s+['"](\.\.?\/[^'"]+)['"]/g)){
   const base=path.resolve(root,path.dirname(file),match[1]);
   if(![base,base+'.js',base+'.jsx',base+'.mjs',base+'.astro'].some(fs.existsSync))errors.push(`Import no resuelto: ${file} → ${match[1]}`);
 }
}
for(const p of ['src/pages/index.astro','src/pages/ingresar.astro','src/pages/registro.astro','src/pages/app.astro','src/components/AuthPage.jsx','src/components/AppShell.jsx','src/components/ScrollRail.jsx'])if(!fs.existsSync(path.join(root,p)))errors.push('Falta '+p);
const pkg=JSON.parse(read('package.json'));
if(!pkg.dependencies.astro.startsWith('^6'))errors.push('Astro no es versión 6');
if(!pkg.dependencies.tailwindcss.startsWith('^4'))errors.push('Tailwind no es versión 4');
if(!pkg.engines.node.includes('24'))errors.push('Node 24 no está indicado');
if(!read('src/components/AuthPage.jsx').includes('api.register'))errors.push('Falta registro');
if(!read('src/components/EditorPage.jsx').includes('api.autosave'))errors.push('Falta autoguardado');
if(!read('src/styles/global.css').includes('@import "tailwindcss"'))errors.push('Falta Tailwind');
if(errors.length){console.error('FALLÓ VERIFICACIÓN ESTÁTICA:\n'+errors.join('\n'));process.exit(1);}
console.log(`✓ Verificación estática: ${files.length} archivos, rutas e imports locales correctos.`);
console.log('Nota: esta prueba no sustituye npm run build ni una auditoría real de accesibilidad/Lighthouse.');
