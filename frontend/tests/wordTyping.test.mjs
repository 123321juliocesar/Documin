import test from 'node:test';
import assert from 'node:assert/strict';
import {manualChangeFromParagraph,readEditingText} from '../src/lib/templateEditing.js';

function paragraph(before,rendered,current){
 return {dataset:{wordPart:'word/document.xml',wordParagraph:'3',wordBefore:before,wordRenderedBefore:rendered},innerText:current,textContent:current};
}
test('typing preserves Word tabs outside the changed text',()=>{
 const edit=manualChangeFromParagraph(paragraph('Nombre:\tAna','Nombre:\u2003Ana','Nombre:\u2003Ana López'),'insertText');
 assert.equal(edit.antes,'Nombre:\tAna');
 assert.equal(edit.despues,'Nombre:\tAna López');
 assert.equal(edit.parrafo,3);
});
test('typing keeps hard line breaks and Unicode without splitting a surrogate pair',()=>{
 assert.equal(manualChangeFromParagraph(paragraph('Uno\nDos','Uno\nDos','Uno\nDos 🙂'),'insertText').despues,'Uno\nDos 🙂');
 assert.equal(manualChangeFromParagraph(paragraph('🙂 Uno','🙂 Uno','🙃 Uno'),'insertText').despues,'🙃 Uno');
});
test('Enter persists a single new line while Chrome cursor placeholders are ignored after deletion',()=>{
 const element=paragraph('','', '\n\n');
 element.textContent='';element.lastElementChild={tagName:'DIV',childNodes:[{}],firstChild:{nodeName:'BR'}};
 assert.equal(readEditingText(element,'insertParagraph'),'\n');
 assert.equal(readEditingText(element,'deleteContentBackward'),'');
 assert.equal(manualChangeFromParagraph(paragraph('Texto','Texto',''),'deleteContentBackward').despues,'');
});
