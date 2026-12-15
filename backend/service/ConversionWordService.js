const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const PizZip=require('pizzip');
const HttpError=require('../utils/HttpError');
const run=promisify(execFile);
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const OLE=Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]);
function esDoc(buffer){
 return Buffer.isBuffer(buffer)&&buffer.length>=512&&buffer.subarray(0,8).equals(OLE)&&buffer.includes(Buffer.from('WordDocument','utf16le'));
}
function validarDocx(buffer){
 try{if(!new PizZip(buffer).file('word/document.xml'))throw new Error();}
 catch{throw new HttpError(422,'No se pudo convertir el documento Word a un archivo editable.','WORD_CONVERSION_INVALID');}
 return buffer;
}
const WORD_SCRIPT=String.raw`
$ErrorActionPreference='Stop'
$word=$null
$document=$null
$failure=$null
$linksAtOpen=$null
$ownsWord=$false
$previousWordPids=@(Get-Process WINWORD -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
try {
 $word=New-Object -ComObject Word.Application
 $createdWordProcesses=@(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $previousWordPids -notcontains $_.Id })
 if ($createdWordProcesses.Count -ne 1) { throw "No se pudo crear una instancia aislada de Word" }
 $ownsWord=$true
 $wordProcess=$createdWordProcesses[0]
 $wordProcessId=$wordProcess.Id
 [IO.File]::WriteAllText($env:DOCUMENTA_WORD_PID,([string]$wordProcessId+"|"+[string]$wordProcess.StartTime.ToUniversalTime().Ticks))
 $word.Visible=$false
 $word.DisplayAlerts=0
 $word.AutomationSecurity=3
 $linksAtOpen=$word.Options.UpdateLinksAtOpen
 $word.Options.UpdateLinksAtOpen=$false
 $inputPath=$env:DOCUMENTA_WORD_INPUT
 $outputPath=$env:DOCUMENTA_WORD_OUTPUT
 $outputFormat=12
 $confirmConversions=$false
 $readOnly=$true
 $addToRecent=$false
 $document=$word.Documents.Open([ref]$inputPath,[ref]$confirmConversions,[ref]$readOnly,[ref]$addToRecent)
 $document.SaveAs2([ref]$outputPath,[ref]$outputFormat)
} catch { $failure=$_ } finally {
 $noSave=0
 if ($null -ne $document) { try { $document.Close([ref]$noSave) } catch {}; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($document) }
 if ($null -ne $word) { if ($ownsWord) { if ($null -ne $linksAtOpen) { try { $word.Options.UpdateLinksAtOpen=$linksAtOpen } catch {} }; try { $word.Quit([ref]$noSave) } catch {} }; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($word) }
}
if ($null -ne $failure) { throw $failure }

`;
async function convertir(file,{signal,execute=run,converterPath}={}){
 if(!esDoc(file?.buffer))throw new HttpError(400,'El archivo .doc no contiene un documento Word válido.','INVALID_DOC');
 if(file.buffer.length>8*1024*1024)throw new HttpError(413,'El archivo no debe superar los 8 MB.','FILE_TOO_LARGE');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'documenta-word-'));
 const input=path.join(directory,'original.doc'),output=path.join(directory,'original.docx'),pidFile=path.join(directory,'word.pid');
 const options={timeout:60000,windowsHide:true,maxBuffer:65536,signal};
 try{
  await fs.writeFile(input,file.buffer);
  const candidates=[process.env.LIBREOFFICE_PATH,...(process.platform==='win32'?['C:/Program Files/LibreOffice/program/soffice.com','C:/Program Files/LibreOffice/program/soffice.exe']:['/usr/bin/soffice','/usr/bin/libreoffice'])].filter(Boolean);
  let office=converterPath;
  for(const candidate of candidates){if(!office&&await fs.access(candidate).then(()=>true).catch(()=>false)){office=candidate;break;}}
  if(office){
   await execute(office,['--headless','--nologo','--nodefault','--nofirststartwizard','-env:UserInstallation='+pathToFileURL(path.join(directory,'profile')).href,'--convert-to','docx:Office Open XML Text','--outdir',directory,input],options);
  }else if(process.platform==='win32'){
   await execute('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(WORD_SCRIPT,'utf16le').toString('base64')],{...options,env:{...process.env,DOCUMENTA_WORD_INPUT:input,DOCUMENTA_WORD_OUTPUT:output,DOCUMENTA_WORD_PID:pidFile}});
  }else{
   throw new HttpError(503,'Para abrir archivos .doc instala LibreOffice en el servidor o carga el documento como .docx.','WORD_CONVERTER_UNAVAILABLE');
  }
  const bytes=validarDocx(await fs.readFile(output));
  if(bytes.length>16*1024*1024)throw new HttpError(413,'El Word convertido supera el tamaño permitido.','WORD_CONVERSION_TOO_LARGE');
  return {...file,originalname:String(file.originalname||'documento.doc').replace(/\.doc$/i,'.docx'),buffer:bytes,size:bytes.length,mimetype:DOCX};
 }catch(error){
  if(error instanceof HttpError)throw error;
  if(signal?.aborted)throw error;
  if(error.killed||error.code==='ETIMEDOUT')throw new HttpError(504,'La conversión de Word tardó demasiado. Guarda el archivo como .docx e inténtalo de nuevo.','WORD_CONVERSION_TIMEOUT');
  throw new HttpError(422,'No se pudo abrir el archivo .doc. Comprueba que no esté protegido y que Word o LibreOffice esté instalado en el servidor.','WORD_CONVERSION_FAILED');
 }finally{
  if(process.platform==='win32'){
   const record=await fs.readFile(pidFile,'utf8').catch(()=>'');
   const match=/^(\d+)\|(\d+)$/.exec(record);
   if(match){
    const cleanup=`$p=Get-Process -Id ${match[1]} -ErrorAction SilentlyContinue; if ($null -ne $p -and $p.ProcessName -eq 'WINWORD' -and $p.StartTime.ToUniversalTime().Ticks -eq ${match[2]}) { Stop-Process -Id $p.Id -Force }`;
    await run('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cleanup,'utf16le').toString('base64')],{windowsHide:true,timeout:5000,maxBuffer:4096}).catch(()=>{});
   }
  }
  // Only remove the isolated directory created by this conversion.
  const resolved=path.resolve(directory);
  if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('documenta-word-'))await fs.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(error=>console.error('No se pudo limpiar una conversión Word temporal.',{code:error.code}));
 }
}
module.exports={convertir,esDoc,validarDocx,DOCX};
