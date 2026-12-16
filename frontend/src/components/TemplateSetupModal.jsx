import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  FileText,
  Plus,
  Save,
  Trash2,
  Upload,
} from "../lib/icons.jsx";
import { api } from "../lib/api.js";
import { Modal, RequestError } from "./UI.jsx";
import PaginatedList from "./PaginatedList.jsx";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const ACCEPTED_TEMPLATE_TYPES =
  ".pdf,.doc,.docx,application/msword,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp";

function hasDocxLocator(locator) {
  if (!locator || typeof locator !== "object") return false;
  const hasStructuralPath =
    Boolean(locator.parte) &&
    Number.isInteger(locator.parrafo) &&
    locator.parrafo >= 0 &&
    Number.isInteger(locator.inicio) &&
    locator.inicio >= 0 &&
    Number.isInteger(locator.fin) &&
    locator.fin > locator.inicio;
  const hasVisualContext =
    Boolean(locator.contexto_parrafo);
  return hasStructuralPath || hasVisualContext;
}

function fieldKey(label, fields) {
  const base =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 70) || "campo";
  let key = /^[a-z]/.test(base) ? base : `campo_${base}`;
  let suffix = 2;
  while (fields.some((field) => field.clave === key)) {
    const tail = `_${suffix++}`;
    key = `${base.slice(0, 80 - tail.length)}${tail}`;
  }
  if (key.length < 2) key = `${key}_1`;
  return key;
}

function OriginalPreview({
  file,
  fields,
  placementMode,
  onPlacementSelected,
  onAnchorSelected,
}) {
  const [url, setUrl] = useState(""),
    [previewError, setPreviewError] = useState(""),
    [pdfPageCount, setPdfPageCount] = useState(0),
    [pdfPage, setPdfPage] = useState(1),
    [pdfPageSize, setPdfPageSize] = useState({ width: 0, height: 0 }),
    [previewWidth, setPreviewWidth] = useState(0),
    [docxReady, setDocxReady] = useState(false),
    [dragSelection, setDragSelection] = useState(null);
  const host = useRef(null),
    previewFrame = useRef(null),
    pdfDocument = useRef(null),
    canvas = useRef(null),
    pdfRenderTask = useRef(null),
    dragStart = useRef(null);
  const extension = file?.name?.split(".").pop()?.toLowerCase();
  useEffect(() => {
    const frame = previewFrame.current;
    if (!frame) return undefined;
    const measure = () => setPreviewWidth(Math.max(1, frame.clientWidth - 24));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [file, extension, pdfPageCount]);
  function readAnchorSelection() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const startNode =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? range.startContainer
        : range.startContainer.parentElement;
    const endNode =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? range.endContainer
        : range.endContainer.parentElement;
    const paragraph = startNode?.closest("p");
    const sameParagraph = paragraph && paragraph === endNode?.closest("p");
    const text = selection.toString().trim();
    if (!text) return null;
    if (!sameParagraph) return { texto: text, docx_locator: {} };
    const before = range.cloneRange();
    before.selectNodeContents(paragraph);
    before.setEnd(range.startContainer, range.startOffset);
    const after = range.cloneRange();
    after.selectNodeContents(paragraph);
    after.setStart(range.endContainer, range.endOffset);
    const normalize = (value) => value.replace(/\s+/g, " ").trim();
    const previewParagraphs = Array.from(host.current?.querySelectorAll("p") || []);
    const paragraphIndex = previewParagraphs.indexOf(paragraph);
    return {
      texto: text,
      docx_locator: {
        contexto_parrafo: normalize(paragraph.textContent || "").slice(0, 5000),
        contexto_previo:
          paragraphIndex > 0
            ? normalize(previewParagraphs[paragraphIndex - 1].textContent || "").slice(0, 5000)
            : "",
        contexto_siguiente:
          paragraphIndex >= 0
            ? normalize(previewParagraphs[paragraphIndex + 1]?.textContent || "").slice(0, 5000)
            : "",
        contexto_antes: normalize(before.toString()).slice(-80),
        contexto_despues: normalize(after.toString()).slice(0, 80),
      },
    };
  }
  useEffect(() => {
    if (!file) return undefined;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setPreviewError("");
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  useEffect(() => {
    if (!file || extension !== "pdf") return undefined;
    let active = true;
    pdfDocument.current = null;
    setPdfPage(1);
    setPdfPageCount(0);
    import("pdfjs-dist")
      .then(async (pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const document = await pdfjs
          .getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
          .promise;
        if (!active) {
          await document.destroy();
          return;
        }
        pdfDocument.current = document;
        setPdfPageCount(document.numPages);
      })
      .catch((error) => {
        if (active)
          setPreviewError(error.message || "No se pudo mostrar la vista previa.");
      });
    return () => {
      active = false;
      pdfRenderTask.current?.cancel();
      const document = pdfDocument.current;
      pdfDocument.current = null;
      if (document)
        document.destroy().catch((error) =>
          console.error("No se pudo liberar la vista previa PDF.", error),
        );
    };
  }, [file, extension]);
  useEffect(() => {
    if (
      extension !== "pdf" ||
      !pdfDocument.current ||
      !canvas.current ||
      !pdfPageCount
    )
      return undefined;
    let active = true;
    pdfRenderTask.current?.cancel();
    pdfDocument.current
      .getPage(pdfPage)
      .then((page) => {
        if (!active || !canvas.current) return;
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(1, (previewWidth || 320) / natural.width, 320 / natural.height),
        });
        const element = canvas.current;
        const ratio = window.devicePixelRatio || 1;
        element.width = Math.floor(viewport.width * ratio);
        element.height = Math.floor(viewport.height * ratio);
        element.style.width = `${viewport.width}px`;
        element.style.height = `${viewport.height}px`;
        setPdfPageSize({ width: viewport.width, height: viewport.height });
        const context = element.getContext("2d");
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        pdfRenderTask.current = page.render({ canvasContext: context, viewport });
        return pdfRenderTask.current.promise;
      })
      .catch((error) => {
        if (active && error.name !== "RenderingCancelledException")
          setPreviewError(error.message || "No se pudo mostrar la vista previa.");
      });
    return () => {
      active = false;
      pdfRenderTask.current?.cancel();
    };
  }, [extension, pdfPage, pdfPageCount, previewWidth]);
  useEffect(() => {
    if (!file || extension !== "docx" || !host.current) return undefined;
    let active = true;
    const element = host.current;
    const rendered = document.createElement("div");
    setDocxReady(false);
    element.replaceChildren();
    import("docx-preview")
      .then(({ renderAsync }) => {
        if (!active) return;
        return renderAsync(file, rendered, null, {
          inWrapper: false,
          renderAltChunks: false,
        });
      })
      .then(() => {
        if (!active) return;
        element.replaceChildren(...rendered.childNodes);
        setDocxReady(true);
      })
      .catch((error) => {
        if (active)
          setPreviewError(error.message || "No se pudo mostrar la vista previa.");
      });
    return () => {
      active = false;
      element.replaceChildren();
    };
  }, [file, extension]);
  useEffect(() => {
    if (extension !== "docx" || !docxReady || !host.current || !previewWidth)
      return undefined;
    const element = host.current;
    let active = true;
    const fitPages = () => {
      if (!active) return;
      for (const page of element.querySelectorAll("section.docx")) {
        page.style.zoom = "1";
        const width = page.offsetWidth;
        const height = page.offsetHeight;
        if (width && height)
          page.style.zoom = String(Math.min(1, previewWidth / width, 320 / height));
      }
    };
    fitPages();
    element.addEventListener("load", fitPages, true);
    document.fonts?.ready.then(fitPages);
    return () => {
      active = false;
      element.removeEventListener("load", fitPages, true);
    };
  }, [extension, docxReady, previewWidth]);
  function normalizedPoint(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1000, ((event.clientX - bounds.left) / bounds.width) * 1000)),
      y: Math.max(0, Math.min(1000, ((event.clientY - bounds.top) / bounds.height) * 1000)),
    };
  }
  function startPlacement(event) {
    if (!placementMode || !["pdf", "png", "jpg", "jpeg", "webp"].includes(extension))
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = normalizedPoint(event);
    const page = Number(event.currentTarget.dataset.page || 1);
    dragStart.current = { ...point, page };
    setDragSelection({ ...point, page, endX: point.x, endY: point.y });
  }
  function movePlacement(event) {
    if (!dragStart.current) return;
    const point = normalizedPoint(event);
    setDragSelection((current) =>
      current ? { ...current, endX: point.x, endY: point.y } : current,
    );
  }
  function finishPlacement(event) {
    if (!dragStart.current) return;
    const point = normalizedPoint(event);
    const start = dragStart.current;
    dragStart.current = null;
    setDragSelection(null);
    const x = Math.min(start.x, point.x);
    const y = Math.min(start.y, point.y);
    const ancho = Math.abs(point.x - start.x);
    const alto = Math.abs(point.y - start.y);
    if (ancho < 10 || alto < 10) return;
    onPlacementSelected({
      tipo: extension === "pdf" ? "pdf_position" : "image_position",
      pagina: start.page,
      x,
      y,
      ancho,
      alto,
      tamano_fuente: 11,
      lineas_maximas: Math.max(1, Math.floor(alto / 20)),
      alineacion: "left",
    });
  }
  function fieldBoxes(page) {
    return fields.map((field, index) => {
      const box = field.ubicacion;
      const expectedType = extension === "pdf" ? "pdf_position" : "image_position";
      if (
        !box ||
        box.tipo !== expectedType ||
        (expectedType === "pdf_position" && box.pagina !== page)
      )
        return null;
      return (
        <span
          key={field.clave}
          className="template-field-marker"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: `${box.x / 10}%`,
            top: `${box.y / 10}%`,
            width: `${box.ancho / 10}%`,
            height: `${box.alto / 10}%`,
            border: "2px dashed #7c3aed",
            background: "#7c3aed18",
            pointerEvents: "none",
            display: "grid",
            placeItems: "start",
            color: "#7c3aed",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          {index + 1}
        </span>
      );
    });
  }
  function placementOverlay(page) {
    const isCurrentSelection = dragSelection?.page === page;
    const x = isCurrentSelection
      ? Math.min(dragSelection.x, dragSelection.endX)
      : 0;
    const y = isCurrentSelection
      ? Math.min(dragSelection.y, dragSelection.endY)
      : 0;
    const width = isCurrentSelection
      ? Math.abs(dragSelection.endX - dragSelection.x)
      : 0;
    const height = isCurrentSelection
      ? Math.abs(dragSelection.endY - dragSelection.y)
      : 0;
    return (
      <>
        {fieldBoxes(page)}
        {isCurrentSelection && (
          <span
            aria-hidden="true"
            className="template-field-selection"
            style={{
              position: "absolute",
              left: `${x / 10}%`,
              top: `${y / 10}%`,
              width: `${width / 10}%`,
              height: `${height / 10}%`,
              border: "2px solid #2563eb",
              background: "#2563eb20",
              pointerEvents: "none",
            }}
          />
        )}
      </>
    );
  }
  if (!file) return null;
  if (extension === "pdf" && pdfPageCount)
    return (
      <div className="stack template-original-preview" style={{ gap: 8 }}>
        <div className="row-between template-original-preview-toolbar">
          <span className="hint">
            <span>Página</span> {pdfPage} / {pdfPageCount}
          </span>
          <div className="row">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={pdfPage <= 1}
              onClick={() => setPdfPage((page) => Math.max(1, page - 1))}
            >
              Anterior
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={pdfPage >= pdfPageCount}
              onClick={() =>
                setPdfPage((page) => Math.min(pdfPageCount, page + 1))
              }
            >
              Siguiente
            </button>
          </div>
        </div>
        <div
          ref={previewFrame}
          className="template-original-preview-frame"
        >
          <div
            data-page={pdfPage}
            onPointerDown={startPlacement}
            onPointerMove={movePlacement}
            onPointerUp={finishPlacement}
            style={{
              position: "relative",
              width: pdfPageSize.width || "fit-content",
              height: pdfPageSize.height || "auto",
              margin: "0 auto",
              touchAction: placementMode ? "none" : "auto",
              cursor: placementMode ? "crosshair" : "default",
            }}
          >
            <canvas
              ref={canvas}
              aria-label="Vista previa del documento original"
              style={{ display: "block", maxWidth: "100%" }}
            />
            {placementOverlay(pdfPage)}
          </div>
        </div>
        {previewError && (
          <p role="alert" className="hint">
            {previewError}
          </p>
        )}
      </div>
    );
  if (extension === "pdf")
    return previewError ? (
      <p role="alert" className="hint">{previewError}</p>
    ) : (
      <p className="hint" role="status">Preparando la vista previa...</p>
    );
  if (extension === "doc") return <p className="hint">El archivo Word se cargará en el editor al guardar la plantilla.</p>;
  if (extension === "docx")
    return (
      <div className="template-original-preview">
        {placementMode && (
          <p className="hint" role="status">
            Selecciona en el documento el texto exacto que quieres reemplazar.
          </p>
        )}
        <div ref={previewFrame} className="template-original-preview-frame">
          <div
        ref={host}
        className="template-original-docx"
        onMouseUp={() => {
          const selected = readAnchorSelection();
          if (placementMode && selected) onAnchorSelected(selected);
        }}
        onKeyUp={() => {
          const selected = readAnchorSelection();
          if (placementMode && selected) onAnchorSelected(selected);
        }}
          />
        </div>
        {previewError && (
          <p role="alert" className="hint">
            {previewError}
          </p>
        )}
      </div>
    );
  return (
    <div
      ref={previewFrame}
      className="template-original-preview-frame"
    >
      <div
        data-page="1"
        onPointerDown={startPlacement}
        onPointerMove={movePlacement}
        onPointerUp={finishPlacement}
        style={{
          position: "relative",
          width: "fit-content",
          maxWidth: "100%",
          margin: "0 auto",
          touchAction: placementMode ? "none" : "auto",
          cursor: placementMode ? "crosshair" : "default",
        }}
      >
        <img
          src={url}
          alt="Vista previa del documento original"
          style={{ display: "block", width: "auto", height: "auto", maxWidth: "100%", maxHeight: 320 }}
        />
        {placementOverlay(1)}
      </div>
    </div>
  );
}

export default function TemplateSetupModal({
  template,
  types,
  busy,
  templateFile,
  refs,
  refsLoading,
  refsError,
  analysisError,
  analyzing,
  onChange,
  onSchemaChange,
  onEditField,
  onRemoveField,
  onOriginalFile,
  onAnalyze,
  onCancelAnalysis,
  onSubmit,
  onClose,
  onAddRef,
  onRetryRefs,
  notify,
}) {
  const fields = template.estructura?.campos || [];
  const extension = templateFile?.name?.split(".").pop()?.toLowerCase();
  const [placementMode, setPlacementMode] = useState(false),
    [selectedPlacement, setSelectedPlacement] = useState(null),
    [selectedAnchor, setSelectedAnchor] = useState(null),
    [selectedFieldIndex, setSelectedFieldIndex] = useState(null),
    [newFieldLabel, setNewFieldLabel] = useState(""),
    [newFieldMeaning, setNewFieldMeaning] = useState("");
  useEffect(() => {
    setPlacementMode(false);
    setSelectedPlacement(null);
    setSelectedAnchor(null);
    setSelectedFieldIndex(null);
    setNewFieldLabel("");
    setNewFieldMeaning("");
  }, [templateFile]);
  const fieldsNeedConfirmation = fields.some(
    (field) =>
      field.requiere_confirmacion_visual && !field.ubicacion_confirmada,
  );
  const fieldsWithoutUsableLocation = fields.filter((field) => {
    if (!field.requiere_confirmacion_visual) return false;
    const location = field.ubicacion;
    if (location?.tipo === "docx_anchor")
      return (
        !location.texto_ancla?.trim() ||
        !hasDocxLocator(location.docx_locator)
      );
    if (location?.tipo === "pdf_form")
      return !location.nombre_campo_pdf?.trim();
    if (location?.tipo === "pdf_position")
      return (
        location.pagina < 1 ||
        location.ancho <= 0 ||
        location.alto <= 0
      );
    if (location?.tipo === "image_position")
      return location.ancho <= 0 || location.alto <= 0;
    return true;
  });
  const fieldsReady =
    template.estructura?.modo !== "campos" ||
    !fields.length ||
    Boolean(
      template.estructura?.analisis_confirmado &&
      !fieldsNeedConfirmation &&
      !fieldsWithoutUsableLocation.length,
    );
  const canPublish = Boolean((template.id_plantilla || templateFile) && fieldsReady);
  function setFieldConfirmed(index, confirmed) {
    const next = fields.map((field, i) =>
      i === index ? { ...field, ubicacion_confirmada: confirmed } : field,
    );
    onSchemaChange({ campos: next });
  }
  function handleAnchorSelected(selection) {
    if (!selection?.texto) return;
    if (selectedFieldIndex !== null) {
      const field = fields[selectedFieldIndex];
      if (field) {
        onEditField(selectedFieldIndex, {
          ubicacion: {
            ...field.ubicacion,
            texto_ancla: selection.texto,
            docx_locator: selection.docx_locator,
          },
          ubicacion_confirmada: true,
        });
      }
      setSelectedFieldIndex(null);
      setPlacementMode(false);
      setSelectedAnchor(null);
      return;
    }
    setSelectedAnchor(selection);
  }
  function selectFieldLocation(index) {
    setSelectedFieldIndex(index);
    setSelectedAnchor(null);
    setPlacementMode(true);
  }
  function addField() {
    const etiqueta = newFieldLabel.trim();
    const location =
      extension === "docx"
        ? selectedAnchor
          ? {
              tipo: "docx_anchor",
              texto_ancla: selectedAnchor.texto,
              docx_locator: selectedAnchor.docx_locator,
              pagina: 0,
            }
          : null
        : selectedPlacement;
    if (etiqueta.length < 2 || !location) {
      notify(
        "Indica el nombre del campo y selecciona su ubicación en el original.",
        "error",
      );
      return;
    }
    const field = {
      clave: fieldKey(etiqueta, fields),
      etiqueta,
      tipo: "texto",
      obligatorio: true,
      significado: newFieldMeaning.trim(),
      longitud_maxima: 255,
      requiere_confirmacion_visual: true,
      ubicacion_confirmada: true,
      ubicacion: {
        texto_ancla: "",
        nombre_campo_pdf: "",
        pagina: 0,
        x: 0,
        y: 0,
        ancho: 0,
        alto: 0,
        tamano_fuente: 11,
        lineas_maximas: 1,
        alineacion: "left",
        ...location,
      },
    };
    onSchemaChange({
      campos: [...fields, field],
      modo: "campos",
      analisis_confirmado: false,
    });
    setNewFieldLabel("");
    setNewFieldMeaning("");
    setSelectedPlacement(null);
    setSelectedAnchor(null);
    setSelectedFieldIndex(null);
    setPlacementMode(false);
  }
  function togglePlacementMode() {
    const next = !placementMode;
    setPlacementMode(next);
    if (next) {
      setSelectedPlacement(null);
      setSelectedAnchor(null);
      setSelectedFieldIndex(null);
    }
  }
  return (
    <Modal
      title={template.id_plantilla ? "Editar plantilla" : "Crear plantilla"}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="stack" style={{ gap: 18 }}>
        <div className="profile-grid">
          <div className="form-field">
            <label htmlFor="template-name">
              Nombre <span aria-hidden="true">*</span>
            </label>
            <input
              id="template-name"
              className="input"
              required
              minLength={3}
              maxLength={150}
              value={template.nombre || ""}
              onChange={(event) => onChange({ nombre: event.target.value })}
            />
          </div>
          <div className="form-field">
            <label htmlFor="template-type">
              Tipo de documento <span aria-hidden="true">*</span>
            </label>
            <select
              id="template-type"
              required
              className="select"
              value={template.id_tipo_documento || ""}
              onChange={(event) =>
                onChange({ id_tipo_documento: event.target.value })
              }
            >
              <option value="">Selecciona uno</option>
              {types
                .filter((type) => type.estado === "activo")
                .map((type) => (
                  <option
                    key={type.id_tipo_documento}
                    value={type.id_tipo_documento}
                  >
                    {type.nombre}
                  </option>
                ))}
            </select>
          </div>
        </div>
        {!template.id_plantilla && (
          <div className="form-field">
            <label htmlFor="template-original-file">
              Archivo original de plantilla (DOC, DOCX, PDF o imagen){" "}
              <span aria-hidden="true">*</span>
            </label>
            <input
              id="template-original-file"
              className="input"
              type="file"
              accept={ACCEPTED_TEMPLATE_TYPES}
              required
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                onOriginalFile(file);
              }}
            />
            <small className="hint">
              Puedes guardar el original ahora. Los campos se identificarán cuando
              rellenes el documento; analizar aquí es opcional.
              Desde Google Docs, descarga el documento como Microsoft Word (.docx) para cargarlo aquí.
            </small>
          </div>
        )}
        {templateFile && (
          <section
            aria-label="Vista previa del archivo original"
            className="stack"
          >
            <strong>Vista previa del archivo original</strong>
            <OriginalPreview
              file={templateFile}
              fields={fields}
              placementMode={placementMode}
              onPlacementSelected={setSelectedPlacement}
              onAnchorSelected={handleAnchorSelected}
            />
          </section>
        )}
        {templateFile && !analyzing && (
          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="hint">El análisis no es necesario para guardar la plantilla.</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={busy}
              onClick={() => onAnalyze(templateFile)}
            >
              Analizar campos (opcional)
            </button>
          </div>
        )}
        {analysisError && (
          <RequestError
            message={analysisError}
            onRetry={() => onAnalyze(templateFile)}
          />
        )}
        {analyzing && (
          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <p className="inline-loading" role="status" style={{ margin: 0 }}>
              <span className="spinner" aria-hidden="true" />
              Analizando archivo...
            </p>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={onCancelAnalysis}
            >
              Cancelar análisis
            </button>
          </div>
        )}
        {fields.length > 0 && (
          <section className="stack" aria-labelledby="template-fields-title">
            <div className="row-between">
              <strong id="template-fields-title">Campos a rellenar</strong>
              <span className="hint">{fields.length} en total</span>
            </div>
            {fields.map((field, index) => (
              <article
                key={field.clave}
                className="card stack"
                style={{ padding: 14, gap: 8 }}
              >
                <div className="row-between">
                  <div className="form-field">
                    <label htmlFor={`template-field-label-${index}`}>
                      <span>Nombre del campo</span> {index + 1}
                    </label>
                    <input
                      id={`template-field-label-${index}`}
                      className="input"
                      maxLength={150}
                      value={field.etiqueta}
                      onChange={(event) =>
                        onEditField(index, { etiqueta: event.target.value })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    title="Quitar campo"
                    aria-label="Quitar campo"
                    onClick={() => onRemoveField(index)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="form-field">
                  <label htmlFor={`template-field-meaning-${index}`}>
                    Qué información debe contener
                  </label>
                  <input
                    id={`template-field-meaning-${index}`}
                    className="input"
                    maxLength={500}
                    value={field.significado || ""}
                    onChange={(event) =>
                      onEditField(index, { significado: event.target.value })
                    }
                  />
                </div>
                {field.requiere_confirmacion_visual && (
                  <span
                    className="tag tag-neutral"
                    style={{ width: "fit-content" }}
                  >
                    Requiere confirmación visual
                  </span>
                )}
                {field.requiere_confirmacion_visual && (
                  <label
                    className="row"
                    style={{ alignItems: "flex-start", gap: 9 }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(field.ubicacion_confirmada)}
                      disabled={fieldsWithoutUsableLocation.some(
                        (item) => item.clave === field.clave,
                      )}
                      onChange={(event) =>
                        setFieldConfirmed(index, event.target.checked)
                      }
                    />
                    <span>
                      Confirmo que la ubicación del campo corresponde al
                      original.
                    </span>
                  </label>
                )}
                {extension === "docx" &&
                  field.requiere_confirmacion_visual &&
                  !hasDocxLocator(field.ubicacion?.docx_locator) && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => selectFieldLocation(index)}
                      aria-pressed={selectedFieldIndex === index}
                      aria-label="Seleccionar ubicación en el original"
                    >
                      Seleccionar ubicación en el original
                    </button>
                  )}
                {field.ubicacion?.pagina > 0 && (
                  <span className="hint">Página {field.ubicacion.pagina}</span>
                )}
              </article>
            ))}
            {template.estructura?.elementos_fijos?.length > 0 && (
              <p className="hint">
                El original conserva sus logotipos, encabezados, pies, tablas e
                imágenes.
              </p>
            )}
            {fieldsNeedConfirmation && (
              <p className="hint" role="status">
                Revisa el original y confirma que cada campo corresponde a la
                ubicación prevista antes de publicar.
              </p>
            )}
            {fieldsWithoutUsableLocation.length > 0 && (
              <p className="notice" role="alert">
                No se pudo identificar una ubicación segura para todos los
                campos. Aclara el espacio editable en el archivo original y
                vuelve a analizarlo antes de publicar.
              </p>
            )}
            <label className="row" style={{ alignItems: "flex-start", gap: 9 }}>
              <input
                type="checkbox"
                checked={Boolean(template.estructura.analisis_confirmado)}
                onChange={(event) =>
                  onSchemaChange({ analisis_confirmado: event.target.checked })
                }
              />
              <span>
                Revisé los campos y sus ubicaciones; puedo guardar esta
                plantilla.
              </span>
            </label>
          </section>
        )}
        {templateFile && !analyzing && (
          <section className="card stack" aria-labelledby="template-add-field">
            <h3 id="template-add-field" style={{ margin: 0 }}>
              Agregar campo (opcional)
            </h3>
            <div className="profile-grid">
              <div className="form-field">
                <label htmlFor="template-new-field-name">
                  Nombre del campo
                </label>
                <input
                  id="template-new-field-name"
                  className="input"
                  maxLength={150}
                  value={newFieldLabel}
                  onChange={(event) => setNewFieldLabel(event.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="template-new-field-meaning">
                  Qué información debe contener
                </label>
                <input
                  id="template-new-field-meaning"
                  className="input"
                  maxLength={500}
                  value={newFieldMeaning}
                  onChange={(event) => setNewFieldMeaning(event.target.value)}
                />
              </div>
            </div>
            {extension === "docx" ? (
              <>
                <p className="hint" style={{ margin: 0 }}>
                  Selecciona en la vista previa el texto exacto que quieres
                  reemplazar.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={togglePlacementMode}
                  aria-pressed={placementMode}
                >
                  {placementMode
                    ? "Selecciona el texto en el documento"
                    : "Seleccionar texto en el documento"}
                </button>
                {selectedAnchor && (
                  <p className="hint" role="status">
                    <span>Texto seleccionado:</span> “{selectedAnchor.texto}”
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="hint" style={{ margin: 0 }}>
                  Activa la selección y arrastra sobre el espacio editable en la
                  vista previa.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={togglePlacementMode}
                  aria-pressed={placementMode}
                >
                  {placementMode
                    ? "Arrastra sobre el área editable"
                    : "Marcar ubicación en la vista previa"}
                </button>
                {selectedPlacement && (
                  <p className="hint" role="status">
                    <span>Ubicación seleccionada en la página</span>{" "}
                    {selectedPlacement.pagina}.
                  </p>
                )}
              </>
            )}
            <button
              type="button"
              className="btn btn-outline"
              disabled={
                busy ||
                newFieldLabel.trim().length < 2 ||
                (extension === "docx" ? !selectedAnchor?.texto : !selectedPlacement)
              }
              onClick={addField}
            >
              <Plus size={15} /> Agregar a la plantilla
            </button>
          </section>
        )}
        {template.id_plantilla && (
          <div className="card" style={{ padding: 15 }} aria-busy={refsLoading}>
            <div className="row-between">
              <strong style={{ fontSize: 13 }}>Archivos de referencia</strong>
              <label
                className="btn btn-outline btn-sm"
                style={{ cursor: "pointer" }}
              >
                <Upload size={15} /> Subir referencia
                <input
                  type="file"
                  hidden
                  accept=".pdf,.docx,.txt"
                  disabled={busy || refsLoading}
                  onChange={(event) => {
                    onAddRef(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
            {refsLoading && (
              <span className="inline-loading" role="status">
                Actualizando referencias...
              </span>
            )}
            {refsError && (
              <RequestError message={refsError} onRetry={onRetryRefs} />
            )}
            <PaginatedList items={refs} label="referencias de la plantilla" busy={refsLoading}>{pageItems => pageItems.map((file) => (
              <div className="recent-item" key={file.id_archivo}>
                <FileText size={16} />
                <div className="meta">
                  <strong>{file.nombre}</strong>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  title="Descargar referencia"
                  onClick={() =>
                    api
                      .downloadFile(file.id_archivo, file.nombre)
                      .catch((error) => notify(error.message, "error"))
                  }
                >
                  <Download size={15} />
                </button>
              </div>
            ))}
            </PaginatedList>
            {!refsLoading && !refsError && !refs.length && (
              <p className="hint" style={{ margin: "12px 0 0" }}>
                Todavía no se han subido archivos de referencia.
              </p>
            )}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn-brand"
            disabled={
              busy || analyzing || !canPublish || fieldsNeedConfirmation
            }
            aria-busy={busy}
          >
            <Save size={15} />
            {busy ? "Guardando..." : "Guardar plantilla"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
