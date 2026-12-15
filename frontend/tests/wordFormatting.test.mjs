import test from 'node:test';
import assert from 'node:assert/strict';
import { formatParagraph, paragraphFormat } from '../src/lib/wordFormatting.js';
import { manualChangeFromParagraph, mergeManualEdit } from '../src/lib/templateEditing.js';

test('aplicar formato actualiza el párrafo y se conserva al escribir o volver al texto original', () => {
  const span = { style: {} };
  const paragraph = { dataset: { wordPart: 'word/document.xml', wordParagraph: '0', wordBefore: 'Título', wordRenderedBefore: 'Título' }, style: {}, querySelectorAll: () => [span], innerText: 'Título', textContent: 'Título' };
  formatParagraph(paragraph, { alineacion: 'center', cursiva: true, fuente: 'Georgia', tamano: 18 });
  assert.equal(paragraph.style.textAlign, 'center');
  assert.equal(span.style.fontStyle, 'italic');
  assert.equal(span.style.fontSize, '18pt');
  let edits = mergeManualEdit([], manualChangeFromParagraph(paragraph));
  assert.equal(edits.length, 1, 'un cambio exclusivo de formato también se guarda');
  paragraph.innerText = paragraph.textContent = 'Título cambiado';
  edits = mergeManualEdit(edits, manualChangeFromParagraph(paragraph));
  assert.deepEqual(edits[0].formato, paragraphFormat(paragraph));
  edits = mergeManualEdit(edits, { parte: 'word/document.xml', parrafo: 0, antes: 'Título cambiado', despues: 'Título' });
  assert.equal(edits.length, 1);
  assert.equal(edits[0].antes, 'Título');
  assert.equal(edits[0].formato.cursiva, true);
});

test('un cambio exclusivo de formato permite usar como base un valor de campo actualizado', () => {
  const previous = [{ parte: 'word/document.xml', parrafo: 0, antes: 'Nombre: Ana', despues: 'Nombre: Ana', formato: { cursiva: true } }];
  const edits = mergeManualEdit(previous, { parte: 'word/document.xml', parrafo: 0, antes: 'Nombre: Beatriz', despues: 'Nombre: Beatriz López' });
  assert.equal(edits[0].antes, 'Nombre: Beatriz');
  assert.equal(edits[0].formato.cursiva, true);
});
