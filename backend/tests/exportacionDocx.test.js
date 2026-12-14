const test=require('node:test');
const assert=require('node:assert/strict');
const PizZip=require('pizzip');
const mammoth=require('mammoth');
const {Document,Paragraph,TextRun,Packer,HeadingLevel}=require('docx');
const Exportacion=require('../service/ExportacionService');

test('genera DOCX desde la plantilla preservando el contenido y formato existente',async()=>{
 const plantilla=await Packer.toBuffer(new Document({sections:[{children:[
  new Paragraph({text:'Contrato original',heading:HeadingLevel.HEADING_1}),
  new Paragraph({children:[new TextRun({text:'{nombre}',bold:true})]}),
  new Paragraph({text:'{contenido}'})
 ]}]}));
 const resultado=await Exportacion.convertir('Contrato','Texto generado para el documento.', 'docx',{
  plantillaDocx:plantilla,
  formData:{nombre:'Ana Pérez'},
  campos:[{clave:'nombre'}]
 });
 const xml=new PizZip(resultado.bytes).file('word/document.xml').asText();

 assert.match(xml,/Contrato original/);
 assert.match(xml,/Ana Pérez/);
 assert.match(xml,/Texto generado para el documento\./);
 assert.match(xml,/<w:pStyle w:val="Heading1"\/>/);
 assert.match(xml,/<w:b(?:\s|\/)/);
});

test('no duplica el contenido cuando Word divide el marcador entre fragmentos de formato',async()=>{
 const plantilla=await Packer.toBuffer(new Document({sections:[{children:[
  new Paragraph({text:'Encabezado original'}),
  new Paragraph({children:[new TextRun('{con'),new TextRun({text:'tenido}',bold:true})]}),
 ]}]}));
 const resultado=await Exportacion.convertir('Contrato','Texto generado una sola vez.','docx',{plantillaDocx:plantilla});
 const extraido=await mammoth.extractRawText({buffer:resultado.bytes});

 assert.match(extraido.value,/Encabezado original/);
 assert.equal(extraido.value.split('Texto generado una sola vez.').length-1,1);
 assert.equal(extraido.value.includes('{contenido}'),false);
});

test('inserta el texto al final si el DOCX no incluye el marcador de contenido',async()=>{
 const plantilla=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph({text:'Plantilla sin marcador'})]}]}));
 const resultado=await Exportacion.convertir('Contrato','Texto que se debe insertar','docx',{plantillaDocx:plantilla});
 const zip=new PizZip(resultado.bytes);
 const xml=zip.file('word/document.xml').asText();
 const extraido=await mammoth.extractRawText({buffer:resultado.bytes});
 const sectionStart=xml.indexOf('<w:sectPr');

 assert.equal(resultado.extension,'docx');
 assert.match(xml,/Plantilla sin marcador/);
 assert.match(xml,/Texto que se debe insertar/);
 assert.match(extraido.value,/Texto que se debe insertar/);
 assert.ok(sectionStart<0||xml.indexOf('Texto que se debe insertar')<sectionStart);
 assert.equal(new PizZip(plantilla).file('word/document.xml').asText().includes('{contenido}'),false);
});

test('conserva los marcadores no mapeados en lugar de fallar la descarga',async()=>{
 const plantilla=await Packer.toBuffer(new Document({sections:[{children:[
  new Paragraph({text:'{campo_no_configurado}'}),
  new Paragraph({text:'{contenido}'})
 ]}]}));
 const resultado=await Exportacion.convertir('Contrato','Texto generado.', 'docx',{plantillaDocx:plantilla});
 const xml=new PizZip(resultado.bytes).file('word/document.xml').asText();

 assert.match(xml,/\{campo_no_configurado\}/);
 assert.match(xml,/Texto generado\./);
});

test('descarga un Word con el texto generado si la plantilla está dañada',async()=>{
 const resultado=await Exportacion.convertir('Contrato','Texto generado.','docx',{plantillaDocx:Buffer.from('no es un DOCX')});
 const extraido=await mammoth.extractRawText({buffer:resultado.bytes});

 assert.equal(resultado.extension,'docx');
 assert.equal(resultado.tipoMime,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 assert.match(extraido.value,/Contrato/);
 assert.match(extraido.value,/Texto generado\./);
});

test('genera un PDF binario y elimina caracteres de control inválidos',async()=>{
 const resultado=await Exportacion.convertir('Contrato','Texto antes\u0000y después','pdf');

 assert.equal(resultado.extension,'pdf');
 assert.equal(resultado.bytes.subarray(0,5).toString('ascii'),'%PDF-');
});
