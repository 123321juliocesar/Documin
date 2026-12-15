const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const PizZip=require('pizzip');
const Conversion=require('../service/ConversionWordService');
const {validarDocumento}=require('../middleware/subidas');
function docFixture(){
 const bytes=Buffer.alloc(512);Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]).copy(bytes);
 Buffer.from('WordDocument','utf16le').copy(bytes,64);return bytes;
}
function docxFixture(){return new PizZip().file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Nombre: {nombre}</w:t></w:r></w:p></w:body></w:document>').generate({type:'nodebuffer'});}
test('recognizes Word binary documents without accepting renamed random files or other OLE types',()=>{
 assert.equal(validarDocumento({originalname:'contrato.doc',buffer:docFixture()}).tipoMime,'application/msword');
 assert.throws(()=>validarDocumento({originalname:'falso.doc',buffer:Buffer.from('not word')}));
 const otherOle=docFixture();otherOle.fill(0,64,100);
 assert.throws(()=>validarDocumento({originalname:'hoja.doc',buffer:otherOle}));
});
test('converts an isolated copy and retains the original bytes and cleans temporary files',async()=>{
 const original=docFixture(),saved=Buffer.from(original),expected=docxFixture();
 let directory;
 const result=await Conversion.convertir({originalname:'contrato.doc',buffer:original},{converterPath:'test-office',execute:async(command,args,options)=>{
  let output;
  if(options.env?.DOCUMENTA_WORD_OUTPUT)output=options.env.DOCUMENTA_WORD_OUTPUT;
  else output=path.join(args[args.indexOf('--outdir')+1],'original.docx');
  directory=path.dirname(output);
  await fs.writeFile(output,expected);
 }});
 assert.deepEqual(original,saved);
 assert.equal(result.originalname,'contrato.docx');
 assert.deepEqual(result.buffer,expected);
 assert.equal(await fs.access(directory).then(()=>true).catch(()=>false),false);
});
test('rejects failed conversions without treating arbitrary output as an editable document',async()=>{
 await assert.rejects(Conversion.convertir({originalname:'falso.doc',buffer:Buffer.from('not word')}),{code:'INVALID_DOC'});
 assert.throws(()=>Conversion.validarDocx(Buffer.from('not a zip')),{code:'WORD_CONVERSION_INVALID'});
});

test('round trips a real Word 97 document through the installed Word converter',{
 skip:process.env.RUN_WORD_CONVERSION_TEST!=='true'||process.platform!=='win32',
 timeout:180000,
},async()=>{
 const os=require('node:os');
 const {promisify}=require('node:util');
 const execute=promisify(require('node:child_process').execFile);
 const {Document,Paragraph,TextRun,Packer}=require('docx');
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'documenta-word-fixture-'));
 try{
  const input=path.join(folder,'fixture.docx'),output=path.join(folder,'fixture.doc');
  const docx=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph({children:[new TextRun({text:'PLANTILLA ORIGINAL',bold:true})]}),new Paragraph('Nombre: {nombre}'),new Paragraph('Este texto debe conservarse. Windows y Google Docs.')]}]}));
  await fs.writeFile(input,docx);
  // Reuse the isolated Office launcher, changing only the fixture output format.
  const source=await fs.readFile(path.join(__dirname,'../service/ConversionWordService.js'),'utf8');
  const script=source.match(/const WORD_SCRIPT=String.raw`([\s\S]*?)`;/)[1].replace('$outputFormat=12','$outputFormat=0');
  await execute('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
   windowsHide:true,timeout:60000,maxBuffer:65536,
   env:{...process.env,DOCUMENTA_WORD_INPUT:input,DOCUMENTA_WORD_OUTPUT:output,DOCUMENTA_WORD_PID:path.join(folder,'fixture.pid')},
  }).catch(error=>{const detail=[...String(error.stderr||error.message).matchAll(/<S S="Error">([^<]*)/g)].map(match=>match[1]).join(' ').slice(0,1800);throw new Error('Word fixture: '+(detail||error.code));});
  const binary=await fs.readFile(output),original=Buffer.from(binary);
  assert.equal(Conversion.esDoc(binary),true);
  const result=await Conversion.convertir({originalname:'fixture.doc',buffer:binary});
  assert.deepEqual(binary,original);
  const zip=new PizZip(result.buffer);
  const xml=zip.file('word/document.xml').asText();
  const text=(await require('mammoth').extractRawText({buffer:result.buffer})).value;
  assert.match(text,/PLANTILLA ORIGINAL/);
  assert.match(text,/Nombre: \{nombre\}/);
  assert.match(text,/Este texto debe conservarse/);
  assert.match(xml,/<w:b(?:\s[^>]*)?\s*\/?>/);
 }finally{
  const absolute=path.resolve(folder);
  if(path.dirname(absolute)===path.resolve(os.tmpdir())&&path.basename(absolute).startsWith('documenta-word-fixture-'))await fs.rm(absolute,{recursive:true,force:true,maxRetries:3,retryDelay:100});
 }
});
