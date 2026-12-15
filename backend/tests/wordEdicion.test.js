const test=require('node:test');
const assert=require('node:assert/strict');
const {Document,Paragraph,Packer,TextRun,ImageRun}=require('docx');
const PizZip=require('pizzip');
const Word=require('../service/WordEdicionService');
const Modelo=require('../model/Documento');
async function source(paragraphs){return Packer.toBuffer(new Document({sections:[{children:paragraphs}]}));}
const edit=(parrafo,antes,despues)=>({parte:'word/document.xml',parrafo,antes,despues});

test('inserta texto y saltos sobre una copia y conserva runs, imágenes y partes ajenas',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=','base64');
 const original=await source([new Paragraph({children:[new TextRun({text:'Original ',bold:true}),new TextRun({text:'texto',italics:true}),new ImageRun({type:'png',data:png,transformation:{width:16,height:16}})]}),new Paragraph('Fijo')]);
 const before=Buffer.from(original);const output=Word.apply(original,[edit(0,'Original texto','Original texto nuevo\nSegunda línea & <dato> 😀')]);
 assert.equal(Word.manifest(output)[0].texto,'Original texto nuevo\nSegunda línea & <dato> 😀');
 assert.equal(Word.manifest(output)[1].texto,'Fijo');
 const oldZip=new PizZip(original),newZip=new PizZip(output);
 for(const name of Object.keys(oldZip.files).filter(name=>!oldZip.files[name].dir&&name!=='word/document.xml'))assert.deepEqual(newZip.file(name).asNodeBuffer(),oldZip.file(name).asNodeBuffer(),name);
 const oldXml=oldZip.file('word/document.xml').asText(),xml=newZip.file('word/document.xml').asText();
 assert.match(xml,/<w:b(?:\s|\/)/);assert.match(xml,/<w:i(?:\s|\/)/);assert.match(xml,/<w:br\/>/);
 assert.equal((xml.match(/<w:drawing>/g)||[]).length,(oldXml.match(/<w:drawing>/g)||[]).length);
 assert.deepEqual(original,before);
});

test('borrar un párrafo completo conserva sus propiedades y no toca otro párrafo idéntico',async()=>{
 const original=await source([new Paragraph({children:[new TextRun({text:'Repetido',bold:true})]}),new Paragraph('Repetido')]);
 const output=Word.apply(original,[edit(0,'Repetido','')]);
 assert.deepEqual(Word.manifest(output).map(p=>p.texto),['','Repetido']);
 assert.match(new PizZip(output).file('word/document.xml').asText(),/<w:b(?:\s|\/)/);
});

test('se puede escribir en un párrafo vacío o autocerrado sin cambiar sus índices',async()=>{
 const original=await source([new Paragraph('Inicio'),new Paragraph({}),new Paragraph('Final')]);
 assert.deepEqual(Word.manifest(original).map(p=>p.texto),['Inicio','','Final']);
 const output=Word.apply(original,[edit(1,'','Nuevo\ntexto')]);
 assert.deepEqual(Word.manifest(output).map(p=>p.texto),['Inicio','Nuevo\ntexto','Final']);
});

test('emoji, entidades y espacios iniciales o finales se editan sin cortar caracteres',async()=>{
 const original=await source([new Paragraph('😀 Ana & Juan')]);
 const output=Word.apply(original,[edit(0,'😀 Ana & Juan',' 😀 Ana & <María> ')]);
 assert.equal(Word.manifest(output)[0].texto,' 😀 Ana & <María> ');
 assert.match(new PizZip(output).file('word/document.xml').asText(),/xml:space="preserve"/);
});

test('antes identifica la base exacta; los cambios obsoletos y las partes no autorizadas se rechazan',async()=>{
 const original=await source([new Paragraph('Actual')]);
 assert.throws(()=>Word.apply(original,[edit(0,'Viejo','Nuevo')]),error=>error.code==='MANUAL_EDIT_TARGET_CHANGED');
 assert.throws(()=>Word.apply(original,[{...edit(0,'Actual','Nuevo'),parte:'../document.xml'}]),error=>error.code==='INVALID_MANUAL_EDITS');
 assert.throws(()=>Word.apply(original,[edit(0,'Actual','A'),edit(0,'Actual','B')]),error=>error.code==='INVALID_MANUAL_EDITS');
 assert.deepEqual(Word.apply(original,[]),original);
});

test('el modelo valida límites y mantiene manualEdits opcional sin borrarlas por defecto',()=>{
 assert.equal(Modelo.autoguardar.parse({revisionEsperada:0}).manualEdits,undefined);
 assert.deepEqual(Modelo.autoguardar.parse({revisionEsperada:0,manualEdits:[edit(0,'','Nuevo')]}).manualEdits,[edit(0,'','Nuevo')]);
 assert.throws(()=>Modelo.autoguardar.parse({revisionEsperada:0,manualEdits:[edit(0,'','x'.repeat(10001))]}));
 assert.throws(()=>Word.validate([edit(0,'','\u0000')]));
});

test('los índices de campos y del editor coinciden después de un párrafo vacío',async()=>{
 const original=await source([new Paragraph({}),new Paragraph('Nombre: {nombre}')]);
 const paragraphs=require('../service/DocxLocatorService').inspect(original).paragraphs.filter(p=>p.part==='word/document.xml');
 assert.deepEqual(paragraphs.map(p=>[p.paragraph,p.text]),[[0,''],[1,'Nombre: {nombre}']]);
 assert.deepEqual(Word.manifest(original).map(p=>[p.parrafo,p.texto]),[[0,''],[1,'Nombre: {nombre}']]);
});

test('volver al texto original deja de bloquear cambios posteriores de campos',async()=>{
 const sourceBuffer=await source([new Paragraph('Nombre: Beatriz')]);
 assert.deepEqual(Word.apply(sourceBuffer,[edit(0,'Nombre: Ana','Nombre: Ana')]),sourceBuffer);
});
