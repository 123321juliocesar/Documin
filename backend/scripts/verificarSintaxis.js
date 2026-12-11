const fs=require('node:fs');const path=require('node:path');const cp=require('node:child_process');
const root=path.resolve(__dirname,'..');let total=0;
function scan(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){
 if(['node_modules','data'].includes(item.name))continue;
 const file=path.join(dir,item.name);
 if(item.isDirectory())scan(file);
 else if(item.name.endsWith('.js')){const r=cp.spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(r.status!==0){console.error(r.stderr);process.exitCode=1;}total++;}
}}
scan(root);console.log(`${total} archivos JS comprobados`);
