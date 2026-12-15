export const WORD_FONTS = ['Arial', 'Calibri', 'Aptos', 'Times New Roman', 'Georgia', 'Verdana', 'Tahoma', 'Courier New'];
export const WORD_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

export function paragraphFormat(paragraph) {
  try { return JSON.parse(paragraph.dataset.wordFormat || '{}'); } catch { return {}; }
}

export function selectionParagraphs(host, selection) {
  if (!host || !selection?.rangeCount) return [];
  const range = selection.getRangeAt(0);
  const node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  if (!host.contains(node)) return [];
  if (range.collapsed) {
    const paragraph = node.closest('p[data-word-paragraph]');
    return paragraph ? [paragraph] : [];
  }
  return [...host.querySelectorAll('p[data-word-paragraph]')].filter(paragraph => range.intersectsNode(paragraph));
}

export function formatParagraph(paragraph, patch) {
  const next = { ...paragraphFormat(paragraph), ...patch };
  paragraph.dataset.wordFormat = JSON.stringify(next);
  const css = {};
  if (patch.fuente !== undefined) css.fontFamily = patch.fuente;
  if (patch.tamano !== undefined) css.fontSize = `${patch.tamano}pt`;
  if (patch.negrita !== undefined) css.fontWeight = patch.negrita ? '700' : '400';
  if (patch.cursiva !== undefined) css.fontStyle = patch.cursiva ? 'italic' : 'normal';
  if (patch.subrayado !== undefined) css.textDecoration = patch.subrayado ? 'underline' : 'none';
  Object.assign(paragraph.style, css);
  for (const element of paragraph.querySelectorAll('*')) Object.assign(element.style, css);
  if (patch.alineacion !== undefined) paragraph.style.textAlign = patch.alineacion;
  return next;
}
