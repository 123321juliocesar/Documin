const test=require('node:test');
const assert=require('node:assert/strict');
const {contentDisposition}=require('../utils/helpers');

test('genera Content-Disposition válido con nombre Unicode',()=>{
 const header=contentDisposition('Contrato – revisión.docx');

 assert.equal(header,'attachment; filename="Contrato _ revision.docx"; filename*=UTF-8\'\'Contrato%20%E2%80%93%20revisi%C3%B3n.docx');
 assert.doesNotMatch(header,/[\u0000-\u001F\u007F-\u00FF]/);
});

test('elimina controles y separadores del nombre antes de formar el header',()=>{
 const header=contentDisposition('reporte\r\nX-Injected: sí/otro.pdf');
 const fallback=header.match(/filename="([^"]*)"/)?.[1];

 assert.doesNotMatch(header,/[\u0000-\u001F\u007F]/);
 assert.ok(fallback);
 assert.equal(fallback.includes('/'),false);
 assert.equal(fallback.includes('\\'),false);
});
