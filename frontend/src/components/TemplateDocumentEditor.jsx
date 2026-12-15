import React, { useEffect, useRef, useState } from 'react';
import { findUniqueTextMatch, normalizedTextOffsets, annotateWordParagraphs, enableParagraphWriting, manualChangeFromParagraph } from '../lib/templateEditing.js';
import { RequestError } from './UI.jsx';
import { WORD_FONTS, WORD_SIZES, paragraphFormat, selectionParagraphs, formatParagraph } from '../lib/wordFormatting.js';

function fieldBoxes(element, fields, values, surface) {
  const paragraphs = [...element.querySelectorAll('p')];
  const texts = paragraphs.map(paragraph => paragraph.textContent || '');
  const origin = surface.getBoundingClientRect();
  const boxes = [];
  for (const field of fields) {
    if (field.ubicacion?.tipo !== 'docx_anchor') continue;
    const value = String(values[field.clave] ?? '');
    const target = value.trim() ? value : field.ubicacion.texto_ancla;
    const match = findUniqueTextMatch(texts, target, field.ubicacion.docx_locator?.contexto_parrafo);
    if (!match) continue;
    const paragraph = paragraphs[match.paragraphIndex];
    const map = normalizedTextOffsets(paragraph.textContent || '');
    const start = map.offsets[match.start];
    const end = map.offsets[match.start + match.length - 1] + 1;
    const walker = document.createTreeWalker(paragraph, 4);
    const range = document.createRange();
    let offset = 0, node, started = false, completed = false;
    while ((node = walker.nextNode())) {
      const next = offset + node.textContent.length;
      if (!started && start < next) { range.setStart(node, start - offset); started = true; }
      if (started && end <= next) { range.setEnd(node, end - offset); completed = true; break; }
      offset = next;
    }
    if (!completed) continue;
    for (const rect of range.getClientRects()) {
      if (rect.width && rect.height) boxes.push({ key: field.clave, label: field.etiqueta, x: rect.left - origin.left, y: rect.top - origin.top, width: rect.width, height: rect.height });
    }
  }
  return boxes;
}

export default function TemplateDocumentEditor({ format = 'docx', fields = [], values = {}, manualEdits = [], readOnly = false, loadDocument, reloadKey, onFieldChange, onManualEdit }) {
  const [state, setState] = useState({ loading: true, error: '', url: '' });
  const [selected, setSelected] = useState('');
  const [zoom, setZoom] = useState('fit');
  const [retry, setRetry] = useState(0);
  const [painted, setPainted] = useState(0);
  const [boxes, setBoxes] = useState([]);
  const [writing, setWriting] = useState(false);
  const [writingMode, setWritingMode] = useState(true);
  const [formatState, setFormatState] = useState({});
  const [hasFormatTarget, setHasFormatTarget] = useState(false);
  const selectedParagraphs = useRef([]), savedSelection = useRef(null), editorSection = useRef(null), currentEdits = useRef(manualEdits);
  currentEdits.current = manualEdits;
  const activeParagraph = useRef(null), lastLoaded = useRef(''), paragraphsRef = useRef([]), manualEditHandler = useRef(onManualEdit);
  manualEditHandler.current = onManualEdit;
  const frame = useRef(null), host = useRef(null), surface = useRef(null), input = useRef(null);
  const loader = useRef(loadDocument), currentFields = useRef(fields), currentValues = useRef(values), renderedValues = useRef({}), renderedFields = useRef([]);
  loader.current = loadDocument;
  currentFields.current = fields;
  currentValues.current = values;
  useEffect(() => {
    if (!fields.some(field => field.clave === selected)) setSelected(fields[0]?.clave || '');
  }, [fields, selected]);
  useEffect(() => {
    const signature = `${format}:${reloadKey}:${retry}`;
    if (writing || lastLoaded.current === signature) return undefined;
    const controller = new AbortController();
    let objectUrl = '', active = true;
    setState(previous => ({ ...previous, loading: true, error: '' }));
    (async () => {
      try {
        const capturedValues = { ...currentValues.current };
        const capturedFields = currentFields.current;
        const loaded = await loader.current(controller.signal);
        const blob = loaded.blob || loaded;
        const paragraphs = loaded.paragraphs || [];
        paragraphsRef.current = paragraphs;
        if (!active) return;
        if (format === 'docx') {
          const { parseAsync, renderDocument } = await import('docx-preview');
          if (!active) return;
          const options = { inWrapper: false, renderAltChunks: false, ignoreLastRenderedPageBreak: false };
          const wordDocument = await parseAsync(blob, options);
          annotateWordParagraphs(wordDocument);
          const nodes = await renderDocument(wordDocument, options);
          if (!active || !host.current || activeParagraph.current) return;
          const detached = document.createElement('div');
          detached.append(...nodes);
          host.current.replaceChildren(...detached.childNodes);
          enableParagraphWriting(host.current, paragraphs, readOnly || !writingMode);
          for (const paragraph of host.current.querySelectorAll('p[data-word-paragraph]')) {
            const edit = currentEdits.current.find(item => item.parte === paragraph.dataset.wordPart && item.parrafo === Number(paragraph.dataset.wordParagraph));
            if (edit?.formato) paragraph.dataset.wordFormat = JSON.stringify(edit.formato);
          }
          selectedParagraphs.current = []; savedSelection.current = null; setHasFormatTarget(false);
          renderedValues.current = capturedValues;
          renderedFields.current = capturedFields;
          setPainted(value => value + 1);
        } else {
          objectUrl = URL.createObjectURL(blob);
        }
        lastLoaded.current = signature;
        setState({ loading: false, error: '', url: objectUrl });
      } catch (error) {
        if (active && !controller.signal.aborted) setState(previous => ({ ...previous, loading: false, error: error.message || 'No se pudo cargar el documento en el editor.' }));
      }
    })();
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [format, reloadKey, retry, writing]);
  useEffect(() => {
    if (format !== 'docx' || !frame.current || !host.current || !surface.current) return undefined;
    let active = true;
    const resize = () => {
      if (!active) return;
      const width = Math.max(1, frame.current.clientWidth - 40);
      for (const page of host.current.querySelectorAll('section.docx')) {
        page.style.zoom = '1';
        const naturalWidth = page.offsetWidth;
        if (naturalWidth) page.style.zoom = String(zoom === 'fit' ? Math.min(1, width / naturalWidth) : Number(zoom) / 100);
      }
      setBoxes(fieldBoxes(host.current, renderedFields.current, renderedValues.current, surface.current));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame.current);
    host.current.addEventListener('load', resize, true);
    document.fonts?.ready.then(resize);
    const element = host.current;
    return () => { active = false; observer.disconnect(); element.removeEventListener('load', resize, true); };
  }, [format, painted, zoom]);
  useEffect(() => {
    if (!host.current) return;
    for (const paragraph of host.current.querySelectorAll('p[data-word-paragraph]')) paragraph.contentEditable = !readOnly && writingMode ? 'plaintext-only' : 'false';
  }, [readOnly, writingMode, painted]);
  useEffect(() => {
    if (format !== 'docx') return undefined;
    const remember = () => {
      const selection = window.getSelection();
      const paragraphs = selectionParagraphs(host.current, selection);
      if (!paragraphs.length) return;
      selectedParagraphs.current = paragraphs;
      savedSelection.current = selection.getRangeAt(0).cloneRange();
      setHasFormatTarget(true);
      const paragraph = paragraphs[0], css = window.getComputedStyle(paragraph.querySelector('span') || paragraph);
      setFormatState({
        fuente: WORD_FONTS.find(font => css.fontFamily.replace(/["']/g, '').split(',')[0].trim() === font) || '',
        tamano: Math.round(parseFloat(css.fontSize) * 0.75 * 2) / 2 || '',
        negrita: parseInt(css.fontWeight, 10) >= 600,
        cursiva: css.fontStyle === 'italic',
        subrayado: css.textDecorationLine.includes('underline') || window.getComputedStyle(paragraph).textDecorationLine.includes('underline'),
        alineacion: window.getComputedStyle(paragraph).textAlign,
        ...paragraphFormat(paragraph),
      });
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, [format, painted]);
  function applyFormat(patch) {
    if (readOnly || !writingMode) return;
    const targets = selectedParagraphs.current.filter(paragraph => host.current?.contains(paragraph));
    if (!targets.length) return;
    for (const paragraph of targets) {
      formatParagraph(paragraph, patch);
      manualEditHandler.current?.(manualChangeFromParagraph(paragraph));
    }
    setFormatState(current => ({ ...current, ...patch }));
    targets[0].focus({ preventScroll: true });
    if (savedSelection.current) {
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(savedSelection.current);
    }
    activeParagraph.current = targets[0]; setWriting(true);
  }
  function manualInput(event) {
    if (readOnly || !writingMode) return;
    const paragraph = event.target.closest?.('p[data-word-paragraph]');
    if (!paragraph || !host.current?.contains(paragraph)) return;
    manualEditHandler.current?.(manualChangeFromParagraph(paragraph, event.nativeEvent?.inputType || ''));
  }
  function writingFocus(event) {
    const paragraph = event.target.closest?.('p[data-word-paragraph]');
    if (paragraph && writingMode && !readOnly) { activeParagraph.current = paragraph; setWriting(true); }
  }
  function writingBlur(event) {
    if (editorSection.current?.contains(event.relatedTarget)) return;
    activeParagraph.current = null;
    setWriting(false);
  }
  const field = fields.find(item => item.clave === selected);
  const value = field ? values[field.clave] ?? '' : '';
  const location = field?.ubicacion?.docx_locator;
  const fieldIsManual = Boolean(location && manualEdits.some(edit => edit.antes !== edit.despues && edit.parte === location.parte && edit.parrafo === location.parrafo));
  const fieldReadOnly = readOnly || fieldIsManual;
  const edit = next => { if (field && !fieldReadOnly) onFieldChange(field.clave, next); };
  const formattingDisabled = readOnly || !writingMode || state.loading || !hasFormatTarget;
  return <section ref={editorSection} className="template-document-editor" aria-label="Editor de la plantilla" onBlurCapture={writingBlur}>
    <div className="template-document-toolbar" role="toolbar" aria-label="Herramientas del documento">
      <strong>Documento</strong>
      {format === 'docx' && <button type="button" className="btn btn-outline btn-sm" aria-pressed={writingMode} disabled={readOnly} onClick={() => setWritingMode(value => !value)}>{writingMode ? 'Escritura activada' : 'Activar escritura'}</button>}
      {format === 'docx' && <label className="row">Zoom <select aria-label="Zoom del documento" value={zoom} onChange={event => setZoom(event.target.value)}><option value="fit">Ajustar al ancho</option><option value="75">75 %</option><option value="100">100 %</option><option value="125">125 %</option></select></label>}
      <span className="hint" role="status">{state.loading ? 'Cargando documento…' : readOnly ? 'Procesando cambios…' : 'Los datos se guardan automáticamente'}</span>
    </div>
    {format === 'docx' && <div className="word-format-toolbar" role="toolbar" aria-label="Formato del párrafo">
      <label className="word-format-font">Fuente<select aria-label="Tipo de letra" value={formatState.fuente || ''} disabled={formattingDisabled} onChange={event => applyFormat({ fuente: event.target.value })}><option value="" disabled>Letra original</option>{WORD_FONTS.map(font => <option key={font} value={font}>{font}</option>)}</select></label>
      <label className="word-format-size">Tamaño<select aria-label="Tamaño de letra" value={formatState.tamano || ''} disabled={formattingDisabled} onChange={event => applyFormat({ tamano: Number(event.target.value) })}><option value="" disabled>Original</option>{[...new Set([...WORD_SIZES, ...(formatState.tamano ? [formatState.tamano] : [])])].sort((a,b) => a-b).map(size => <option key={size} value={size}>{size}</option>)}</select></label>
      <div className="word-format-group" role="group" aria-label="Estilo de letra">
        {[['negrita','N','Negrita'],['cursiva','C','Cursiva'],['subrayado','S','Subrayado']].map(([key, label, title]) => <button key={key} type="button" className={`word-format-button word-format-${key}`} title={title} aria-label={title} aria-pressed={Boolean(formatState[key])} disabled={formattingDisabled} onMouseDown={event => event.preventDefault()} onClick={() => applyFormat({ [key]: !formatState[key] })}>{label}</button>)}
      </div>
      <div className="word-format-group" role="group" aria-label="Alineación del párrafo">
        {[['left','Alinear a la izquierda'],['center','Centrar'],['right','Alinear a la derecha'],['justify','Justificar']].map(([alignment, title]) => <button key={alignment} type="button" className="word-format-button" title={title} aria-label={title} aria-pressed={formatState.alineacion === alignment} disabled={formattingDisabled} onMouseDown={event => event.preventDefault()} onClick={() => applyFormat({ alineacion: alignment })}><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{[4,8,12,16].map((y,index) => <path key={y} d={`M${alignment === 'right' && index%2 ? 7 : alignment === 'center' && index%2 ? 5 : 2} ${y}h${alignment === 'justify' || !(index%2) ? 16 : alignment === 'center' ? 10 : 11}`} />)}</svg></button>)}
      </div>
    </div>}
    {format === 'docx' && <p className="template-document-help">Haz clic en un párrafo para escribir y cambiar su formato, o selecciona varios párrafos. Los cambios se guardan automáticamente.</p>}
    {fields.length > 0 ? <div className="template-document-fieldbar">
      <label htmlFor="document-active-field">Campo <select id="document-active-field" className="select" value={selected} disabled={readOnly} onChange={event => setSelected(event.target.value)}>{fields.map(item => <option key={item.clave} value={item.clave}>{item.etiqueta}</option>)}</select></label>
      {field && <label htmlFor="document-active-value">{field.etiqueta}{field.tipo === 'seleccion' ? <select ref={input} id="document-active-value" className="select" disabled={fieldReadOnly} value={value} onChange={event => edit(event.target.value)}><option value="">Sin completar</option>{field.opciones?.map(option => <option key={option} value={option}>{option}</option>)}</select> : field.tipo === 'texto_largo' ? <textarea ref={input} id="document-active-value" className="textarea" disabled={fieldReadOnly} value={value} maxLength={field.longitud_maxima} rows={2} onChange={event => edit(event.target.value)} /> : <input ref={input} id="document-active-value" className="input" disabled={fieldReadOnly} value={value} maxLength={field.longitud_maxima} type={field.tipo === 'fecha' ? 'date' : field.tipo === 'correo' ? 'email' : 'text'} onChange={event => edit(event.target.value)} />}</label>}
      {fieldIsManual && <p className="hint">Este párrafo tiene cambios manuales. Continúa editándolo directamente en la hoja.</p>}
    </div> : null}
    {state.error && <RequestError message={state.error} onRetry={() => setRetry(value => value + 1)} />}
    {format === 'docx' ? <div className="template-document-frame" ref={frame} aria-busy={state.loading}>
      <div className="template-document-surface" ref={surface}>
        <div className="template-document-pages" ref={host} onInput={manualInput} onFocusCapture={writingFocus} onClick={event => { if (event.target.closest('a')) event.preventDefault(); }} />
        {!writingMode && boxes.map((box, index) => <button key={`${box.key}-${index}`} type="button" className={'template-document-target' + (selected === box.key ? ' is-selected' : '')} style={{ left: box.x, top: box.y, width: Math.max(12, box.width), height: Math.max(16, box.height) }} aria-label={`Editar ${box.label}`} title={`Editar ${box.label}`} disabled={readOnly} onClick={() => { setSelected(box.key); input.current?.focus(); }} />)}
      </div>
    </div> : state.url ? <iframe title="Documento de plantilla" src={state.url} className="template-document-pdf" /> : <div className="template-document-frame" aria-busy={state.loading} />}
  </section>;
}
