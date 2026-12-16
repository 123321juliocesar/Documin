import {ModalPresence} from './Transitions.jsx';
import PaginatedList from './PaginatedList.jsx';
import AIComposer from './AIComposer.jsx';
import DocumentConversation from './DocumentConversation.jsx';
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Save,
  Cloud,
  CloudOff,
  CheckCircle2,
  Download,
  Paperclip,
  Upload,
  FileText,
  Clock3,
  RotateCcw,
  Eye,
  History,
} from "../lib/icons.jsx";
import { api } from "../lib/api.js";
import { formatAiQuotaError } from "../lib/aiQuota.js";
import { startProgressFeedback } from "../lib/multimodal/feedback.js";
import {
  EditorSkeleton,
  Empty,
  Modal,
  RequestError,
  Skeleton,
  dateLabel,
} from "./UI.jsx";
import RichEditor from "./RichEditor.jsx";
import TemplateDocumentEditor from "./TemplateDocumentEditor.jsx";
import { mergeManualEdit } from "../lib/templateEditing.js";
export default function EditorPage({ id, navigate, notify, refresh }) {
  const [doc, setDoc] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [title, setTitle] = useState(""),
    [desc, setDesc] = useState(""),
    [form, setForm] = useState({}),
    [html, setHtml] = useState("");
  const [manualEdits, setManualEdits] = useState([]);
  const [schema, setSchema] = useState([]),
    [status, setStatus] = useState("saved"),
    [tab, setTab] = useState("campos");
  const [aiProviders, setAIProviders] = useState(null),
    [aiProvider, setAIProvider] = useState("gemini"),
    [aiProvidersLoading, setAIProvidersLoading] = useState(true),
    [aiProvidersError, setAIProvidersError] = useState("");
  const [files, setFiles] = useState([]),
    [versions, setVersions] = useState([]),
    [fileDescription, setFileDescription] = useState("");
  const [uploadingFiles, setUploadingFiles] = useState([]);
  const fileMutation = useRef(false);
  const [outgoingMessage, setOutgoingMessage] = useState(""),
    [conversationError, setConversationError] = useState("");
  const [conversation, setConversation] = useState([]),
    [chatDraft, setChatDraft] = useState(""),
    [chatSending, setChatSending] = useState(false),
    [undoAvailable, setUndoAvailable] = useState(false);
  const [filesLoading, setFilesLoading] = useState(true),
    [filesError, setFilesError] = useState("");
  const [versionsLoading, setVersionsLoading] = useState(true),
    [versionsError, setVersionsError] = useState("");
  const [modal, setModal] = useState(null),
    [savedRev, setSavedRev] = useState(0),
    [previewState, setPreviewState] = useState({
      loading: false,
      error: "",
      blob: null,
      url: "",
      format: "",
    });
  const revision = useRef(0),
    dirty = useRef(false),
    saving = useRef(null),
    timer = useRef(null),
    payload = useRef({ formData: {}, contenido: "", contexto: "", manualEdits: [] }),
    present = useRef(true),
    loadedDocument = useRef(false),
    documentRequest = useRef(0),
    filesRequest = useRef(0),
    versionsRequest = useRef(0),
    previewRequest = useRef(0),
    previewHost = useRef(null),
    previewUrl = useRef(null);
  const recognition = useRef(null),
    voiceBaseContext = useRef(""),
    aiProvidersRequest = useRef(0),
    conversationRequest = useRef(null);
  const [listening, setListening] = useState(false),
    [voiceInterim, setVoiceInterim] = useState("");
  const voiceSupported =
    typeof window === "undefined"
      ? false
      : Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const loadAIProviders = useCallback(async (signal) => {
    const request = ++aiProvidersRequest.current;
    setAIProvidersLoading(true);
    setAIProvidersError("");
    try {
      const config = await api.aiProviders(signal);
      if (
        present.current &&
        request === aiProvidersRequest.current &&
        !signal?.aborted
      ) {
        setAIProviders(config);
        setAIProvider(config.defaultProvider);
      }
    } catch (error) {
      if (
        error.name !== "AbortError" &&
        present.current &&
        request === aiProvidersRequest.current
      )
        setAIProvidersError(
          error.message || "No se pudieron cargar los proveedores de IA.",
        );
    } finally {
      if (
        present.current &&
        request === aiProvidersRequest.current &&
        !signal?.aborted
      )
        setAIProvidersLoading(false);
    }
  }, []);
  const loadFiles = useCallback(
    async (signal) => {
      const request = ++filesRequest.current;
      setFilesLoading(true);
      setFilesError("");
      try {
        const result = await api.files({ documentoId: id }, signal);
        if (
          present.current &&
          request === filesRequest.current &&
          !signal?.aborted
        )
          setFiles(result);
      } catch (error) {
        if (
          error.name !== "AbortError" &&
          present.current &&
          request === filesRequest.current
        )
          setFilesError(error.message || "No se pudieron cargar los archivos.");
      } finally {
        if (
          present.current &&
          request === filesRequest.current &&
          !signal?.aborted
        )
          setFilesLoading(false);
      }
    },
    [id],
  );
  const loadVersions = useCallback(
    async (signal) => {
      const request = ++versionsRequest.current;
      setVersionsLoading(true);
      setVersionsError("");
      try {
        const result = await api.versions(id, signal);
        if (
          present.current &&
          request === versionsRequest.current &&
          !signal?.aborted
        )
          setVersions(result);
      } catch (error) {
        if (
          error.name !== "AbortError" &&
          present.current &&
          request === versionsRequest.current
        )
          setVersionsError(error.message || "No se pudo cargar el historial.");
      } finally {
        if (
          present.current &&
          request === versionsRequest.current &&
          !signal?.aborted
        )
          setVersionsLoading(false);
      }
    },
    [id],
  );
  const load = useCallback(
    async (signal) => {
      if (!id) return;
      const request = ++documentRequest.current;
      setLoadError("");
      if (!loadedDocument.current) setLoading(true);
      const documentTask = (async () => {
        try {
          const d = await api.doc(id, signal);
          if (
            !present.current ||
            request !== documentRequest.current ||
            signal?.aborted
          )
            return;
          setDoc(d);
          setTitle(d.nombre);
          setDesc(d.descripcion || "");
          const content = d.contenido || {};
          const contenidoBase =
            content.plantillaSnapshot?.estructura?.contenido_base;
          const restaurarContenidoBase =
            content.contenidoBaseAplicado !== true &&
            !String(content.contenido || "").trim() &&
            typeof contenidoBase === "string" &&
            Boolean(contenidoBase.trim());
          const contenido = restaurarContenidoBase
            ? contenidoBase
            : content.contenido || "";
          revision.current = content.revision || 0;
          setSavedRev(revision.current);
          payload.current = {
            formData: content.formData || {},
            contenido,
            contexto: content.contexto || "",
            manualEdits: content.manualEdits || [],
          };
          setForm(payload.current.formData);
          setHtml(contenido);
          setManualEdits(payload.current.manualEdits);
          setConversation(
            Array.isArray(content.conversacion) ? content.conversacion : [],
          );
          setUndoAvailable(Boolean(content.historialEdicion?.length));
          setSchema(content.plantillaSnapshot?.estructura?.campos || []);
          dirty.current = restaurarContenidoBase;
          setStatus(restaurarContenidoBase ? "dirty" : "saved");
          loadedDocument.current = true;
          if (restaurarContenidoBase)
            timer.current = setTimeout(() => persist().catch(() => {}), 1450);
        } catch (error) {
          if (
            error.name !== "AbortError" &&
            present.current &&
            request === documentRequest.current
          )
            setLoadError(error.message || "No se pudo cargar el documento.");
        } finally {
          if (
            present.current &&
            request === documentRequest.current &&
            !signal?.aborted
          )
            setLoading(false);
        }
      })();
      await Promise.all([
        documentTask,
        loadFiles(signal),
        loadVersions(signal),
      ]);
    },
    [id, loadFiles, loadVersions],
  );
  useEffect(() => {
    present.current = true;
    const controller = new AbortController();
    load(controller.signal);
    return () => {
      present.current = false;
      controller.abort();
      conversationRequest.current?.abort();
      const activeRecognition = recognition.current;
      if (activeRecognition) {
        activeRecognition.__sendAfterStop = false;
        activeRecognition.onstart = null;
        activeRecognition.onresult = null;
        activeRecognition.onerror = null;
        activeRecognition.onend = null;
        activeRecognition.abort();
        recognition.current = null;
      }
      previewRequest.current++;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      clearTimeout(timer.current);
    };
  }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    loadAIProviders(controller.signal);
    return () => controller.abort();
  }, [loadAIProviders]);
  useEffect(() => {
    if (
      !previewState.blob ||
      previewState.format !== "docx" ||
      !previewHost.current
    )
      return;
    let active = true;
    const host = previewHost.current;
    host.replaceChildren();
    import("docx-preview")
      .then(({ renderAsync }) =>
        renderAsync(previewState.blob, host, null, { inWrapper: true }),
      )
      .then(() => {
        if (active)
          setPreviewState((current) => ({ ...current, loading: false }));
      })
      .catch((error) => {
        if (active)
          setPreviewState((current) => ({
            ...current,
            loading: false,
            error: error.message || "No se pudo preparar la vista previa.",
          }));
      });
    return () => {
      active = false;
      host.replaceChildren();
    };
  }, [previewState.blob, previewState.format]);
  useEffect(() => {
    window.__documentaAntesSalir = async () => {
      try {
        if (dirty.current || saving.current) await persist();
        return true;
      } catch {
        return false;
      }
    };
    return () => {
      delete window.__documentaAntesSalir;
    };
  });
  useEffect(() => {
    const alertIfUnsaved = (e) => {
      if (dirty.current || saving.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", alertIfUnsaved);
    return () => window.removeEventListener("beforeunload", alertIfUnsaved);
  }, []);
  function change(kind, value) {
    payload.current = { ...payload.current, [kind]: value };
    if (kind === "formData") setForm(value);
    if (kind === "contenido") setHtml(value);
    if (kind === "manualEdits") setManualEdits(value);
    dirty.current = true;
    setUndoAvailable(false);
    setStatus("dirty");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => persist().catch(() => {}), 1450);
  }
  async function persist(
    force = false,
    { notifyError = true, reportProgress = true } = {},
  ) {
    clearTimeout(timer.current);
    while (saving.current) {
      await saving.current.catch(() => {});
    }
    if (!dirty.current && !force) return revision.current;
    const snap = {
      formData: { ...payload.current.formData },
      contenido: payload.current.contenido,
      contexto: payload.current.contexto,
      manualEdits: [...(payload.current.manualEdits || [])],
      revisionEsperada: revision.current,
    };
    dirty.current = false;
    setStatus("saving");
    const run = api.autosave(id, snap);
    saving.current = run;
    let stopProgress;
    const finishProgress = () => {
      if (stopProgress) {
        const stop = stopProgress;
        stopProgress = null;
        stop();
      }
    };
    const progressTimer = reportProgress
      ? setTimeout(() => {
          stopProgress = startProgressFeedback();
        }, 650)
      : null;
    try {
      const response = await run;
      revision.current = response.revision;
      setSavedRev(response.revision);
      setStatus(dirty.current ? "dirty" : "saved");
      if (dirty.current) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => persist().catch(() => {}), 200);
      }
      return response.revision;
    } catch (e) {
      finishProgress();
      dirty.current = true;
      setStatus("error");
      if (notifyError) {
        if (e.code === "REVISION_CONFLICT")
          notify(
            "El borrador cambió en otra pestaña. Copia tus cambios antes de recargar.",
            "error",
          );
        else notify("No se pudo autoguardar: " + e.message, "error");
      }
      throw e;
    } finally {
      if (progressTimer) clearTimeout(progressTimer);
      finishProgress();
      if (saving.current === run) saving.current = null;
    }
  }
  async function saveVersion() {
    setBusy(true);
    const stopProgress = startProgressFeedback();
    let result;
    try {
      await persist(!doc?.clave_blob_guardado, {
        notifyError: false,
        reportProgress: false,
      });
      const res = await api.save(id);
      result = {
        message: "Documento guardado: versión " + res.numero_version,
        type: "success",
      };
      refresh();
      await load();
    } catch (e) {
      result = {
        message:
          e.code === "NO_CHANGES"
            ? "Este documento ya está guardado y no tiene cambios nuevos."
            : e.message,
        type: e.code === "NO_CHANGES" ? "info" : "error",
      };
    } finally {
      stopProgress();
      setBusy(false);
    }
    if (result) notify(result.message, result.type);
  }
  async function undoConversation() {
    if (!undoAvailable || busy) return;
    setBusy(true);
    try {
      const result = await api.undoDocumentConversation(id);
      const nextPayload = {
        ...payload.current,
        formData: result.formData || {},
        contenido: result.contenido || "",
        manualEdits: result.manualEdits ?? payload.current.manualEdits,
      };
      payload.current = nextPayload;
      revision.current = result.revision;
      setSavedRev(result.revision);
      setForm(nextPayload.formData);
      setHtml(nextPayload.contenido);
      setManualEdits(nextPayload.manualEdits || []);
      setConversation(
        Array.isArray(result.conversacion) ? result.conversacion : [],
      );
      setUndoAvailable(Boolean(result.undoAvailable));
      setOutgoingMessage("");
      setConversationError("");
      dirty.current = false;
      setStatus("saved");
      notify("Se deshizo el último cambio conversacional.", "success");
    } catch (error) {
      notify(error.message || "No se pudo deshacer el cambio.", "error");
    } finally {
      setBusy(false);
    }
  }
  async function sendConversation(event, retryMessage) {
    event.preventDefault();
    const message = (retryMessage ?? chatDraft).trim();
    if (!message || chatSending || busy || conversationRequest.current) return;
    if (!selectedAIProvider?.available) {
      notify("El proveedor seleccionado no está configurado.", "error");
      return;
    }
    const controller = new AbortController();
    conversationRequest.current = controller;
    setOutgoingMessage(message);
    setConversationError("");
    setChatDraft("");
    setChatSending(true);
    setBusy(true);
    try {
      await persist(false, { notifyError: false, reportProgress: false });
      if (controller.signal.aborted) throw new DOMException("Cancelado", "AbortError");
      const result = await api.converseDocument(
        id,
        { mensaje: message, provider: aiProvider },
        controller.signal,
      );
      if (controller.signal.aborted) throw new DOMException("Cancelado", "AbortError");
      if (!present.current) return;
      const nextPayload = {
        ...payload.current,
        formData: result.formData || payload.current.formData,
        contenido: result.contenido ?? payload.current.contenido,
        manualEdits: result.manualEdits ?? payload.current.manualEdits,
      };
      payload.current = nextPayload;
      revision.current = result.revision;
      setSavedRev(result.revision);
      setForm(nextPayload.formData);
      setHtml(nextPayload.contenido);
      setManualEdits(nextPayload.manualEdits || []);
      setConversation(
        Array.isArray(result.conversacion) ? result.conversacion : [
          ...conversation,
          { role: "user", content: message },
          { role: "assistant", content: result.respuesta || "Se actualizó el documento." },
        ],
      );
      setOutgoingMessage("");
      setUndoAvailable(Boolean(result.undoAvailable));
      dirty.current = false;
      setStatus("saved");
      setChatDraft("");
      if (structuredTemplate && !schema.length) await load();
      if (result.usageLogged === false)
        notify(
          "El cambio se aplicó, pero no se pudo registrar el consumo de tokens.",
          "error",
        );
    } catch (error) {
      if (!present.current) return;
      setChatDraft(message);
      setConversationError(error.name === "AbortError"
        ? "Se detuvo la consulta. Puedes volver a enviarla cuando quieras."
        : formatAiQuotaError(error));
    } finally {
      if (conversationRequest.current === controller)
        conversationRequest.current = null;
      setChatSending(false);
      setBusy(false);
    }
  }
  function stopVoice() {
    if (!recognition.current) return;
    recognition.current.__sendAfterStop = false;
    recognition.current.stop();
  }
  function startVoice() {
    if (listening) {
      stopVoice();
      return;
    }
    if (!voiceSupported) {
      notify(
        "Tu navegador no admite reconocimiento de voz. Usa Chrome o Edge.",
        "error",
      );
      return;
    }
    const SpeechRecognitionApi =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    const instance = new SpeechRecognitionApi();
    voiceBaseContext.current = chatDraft;
    instance.lang = "es-ES";
    instance.continuous = true;
    instance.interimResults = true;
    instance.__sendAfterStop = false;
    instance.__hasSpeech = false;
    instance.onstart = () => {
      setListening(true);
      setVoiceInterim("");
      notify("Escuchando... habla ahora.", "info");
    };
    instance.onresult = (event) => {
      let finalText = "",
        interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript.trim();
        if (event.results[i].isFinal) finalText += `${text} `;
        else interimText += text;
      }
      setVoiceInterim(interimText);
      if (finalText) {
        instance.__hasSpeech = true;
        const next = [voiceBaseContext.current.trim(), finalText.trim()]
          .filter(Boolean)
          .join("\n");
        voiceBaseContext.current = next;
        setChatDraft(next);
      }
    };
    instance.onerror = (event) => {
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      )
        notify("Permite el acceso al micrófono para usar la voz.", "error");
      else if (event.error === "no-speech")
        notify("No se detectó ninguna voz. Inténtalo de nuevo.", "info");
      else if (event.error !== "aborted")
        notify("No se pudo reconocer la voz: " + event.error, "error");
    };
    instance.onend = () => {
      setListening(false);
      setVoiceInterim("");
      if (recognition.current === instance) recognition.current = null;
    };
    recognition.current = instance;
    try {
      instance.start();
    } catch (e) {
      recognition.current = null;
      notify(e.message || "No se pudo iniciar el micrófono.", "error");
    }
  }
  async function saveMeta() {
    setBusy(true);
    try {
      const updated = await api.editDoc(id, {
        nombre: title.trim(),
        descripcion: desc,
      });
      setDoc((d) => ({ ...d, ...updated }));
      notify("Nombre y descripción actualizados.");
      setModal(null);
      refresh();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function upload(event) {
    const input = event.target;
    const selected = Array.from(input.files || []);
    input.value = "";
    if (!selected.length || busy || fileMutation.current) return;
    if (filesLoading) { notify("Espera a que terminen de cargar los archivos adjuntos.", "info"); return; }
    if (listening) { notify("Detén el dictado antes de adjuntar archivos.", "info"); return; }
    if (files.length + selected.length > 3) { notify("Puedes adjuntar hasta 3 archivos. Quita uno antes de agregar otro.", "error"); return; }
    if (selected.some(file => file.size > 8 * 1024 * 1024)) { notify("Cada archivo debe pesar hasta 8 MB.", "error"); return; }
    if (selected.some(file => !/\.(pdf|docx|txt|png|jpe?g|webp)$/i.test(file.name))) { notify("Adjunta PDF, DOCX, TXT o imágenes PNG, JPEG y WEBP.", "error"); return; }
    if (files.reduce((sum, file) => sum + Number(file.tamano_bytes || 0), 0) + selected.reduce((sum, file) => sum + file.size, 0) > 12 * 1024 * 1024) { notify("Los archivos adjuntos no pueden superar 12 MB en total.", "error"); return; }
    fileMutation.current = true; setBusy(true); setUploadingFiles(selected);
    const attached = [...files];
    try {
      for (let index = 0; index < selected.length; index++) {
        const data = new FormData(); data.append("archivo", selected[index]);
        if (fileDescription) data.append("descripcion", fileDescription);
        const uploaded = await api.uploadDocFile(id, data);
        attached.push(uploaded); setFiles([...attached]); setUploadingFiles(selected.slice(index + 1));
      }
      await loadFiles(); setFileDescription(""); notify(selected.length === 1 ? "Archivo adjuntado al asistente." : "Archivos adjuntados al asistente.");
    } catch (error) { await loadFiles(); notify(error.message, "error"); }
    finally { fileMutation.current = false; setBusy(false); setUploadingFiles([]); }
  }
  async function removeAttachment(file) {
    if (busy || fileMutation.current) return;
    fileMutation.current = true; setBusy(true);
    try { await api.deleteFile(file.id_archivo); setFiles(current => current.filter(item => item.id_archivo !== file.id_archivo)); await loadFiles(); notify("Archivo quitado del asistente."); }
    catch (error) { await loadFiles(); notify(error.message, "error"); }
    finally { fileMutation.current = false; setBusy(false); }
  }
  async function restore(number) {
    setBusy(true);
    try {
      await persist();
      await api.restore(id, number);
      notify("Versión restaurada al borrador. Confirma con Guardar versión.");
      setModal(null);
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function exportFile(fmt) {
    setBusy(true);
    const stopProgress = startProgressFeedback();
    let result;
    try {
      await api.downloadDoc(
        id,
        fmt,
        undefined,
        title
          .replace(/[^\w\s-]/g, "")
          .trim()
          .replace(/\s+/g, "_"),
      );
      result = {
        message: fmt === "pdf" ? "PDF descargado." : "Word descargado.",
        type: "success",
      };
    } catch (e) {
      result = { message: e.message, type: "error" };
    } finally {
      stopProgress();
      setBusy(false);
    }
    if (result) notify(result.message, result.type);
  }
  async function openPreview() {
    if (requiredFields.length) {
      notify(
        "Hay campos obligatorios pendientes. Complétalos antes de previsualizar o exportar.",
        "error",
      );
      return;
    }
    const request = ++previewRequest.current;
    setModal("preview");
    setPreviewState({
      loading: true,
      error: "",
      blob: null,
      url: "",
      format: "",
    });
    try {
      await persist(false, { notifyError: false, reportProgress: false });
      const format =
        structuredTemplate &&
        originalMime ===
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          ? "docx"
          : "pdf";
      const blob = await api.previewDoc(id, format);
      if (!present.current || request !== previewRequest.current) return;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      const url = format === "pdf" ? URL.createObjectURL(blob) : "";
      previewUrl.current = url || null;
      setPreviewState({
        loading: format === "docx",
        error: "",
        blob,
        url,
        format,
      });
    } catch (error) {
      if (present.current && request === previewRequest.current)
        setPreviewState({
          loading: false,
          error: error.message || "No se pudo preparar la vista previa.",
          blob: null,
          url: "",
          format: "",
        });
    }
  }
  function closePreview() {
    previewRequest.current++;
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreviewState({
      loading: false,
      error: "",
      blob: null,
      url: "",
      format: "",
    });
    setModal(null);
  }
  if (!id)
    return (
      <div className="card">
        <Empty
          title="Elige un documento"
          text="Vuelve a Plantillas o Documentos para abrir el editor."
          action={
            <button
              className="btn btn-brand"
              onClick={() => navigate("plantillas")}
            >
              Explorar plantillas
            </button>
          }
        />
      </div>
    );
  if (loading) return <EditorSkeleton />;
  if (!doc)
    return (
      <div className="card">
        <RequestError
          message={loadError || "No se pudo abrir este documento."}
          onRetry={() => load()}
        />
      </div>
    );
  const structuredTemplate =
    doc.contenido?.plantillaSnapshot?.estructura?.modo === "campos";
  const originalMime = doc.contenido?.plantillaSnapshot?.mimeArchivoOriginal;
  const structuredOutputFormat =
    originalMime ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ? "docx"
      : "pdf";
  const manuallyEditedParagraphs = new Set(manualEdits.filter(edit => edit.antes !== edit.despues).map(edit => edit.parte + ":" + edit.parrafo));
  const fieldIsManual = (field) => { const location = field.ubicacion?.docx_locator; return location && manuallyEditedParagraphs.has(location.parte + ":" + location.parrafo); };
  const requiredFields = structuredTemplate
    ? schema.filter(
        (field) => field.obligatorio && !fieldIsManual(field) && !String(form[field.clave] ?? "").trim(),
      )
    : [];
  const selectedAIProvider = aiProviders?.providers.find(
    (provider) => provider.id === aiProvider,
  );
  return (
    <>
      <div className="page-heading" style={{ marginBottom: 15 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              if (dirty.current) {
                try {
                  await persist();
                } catch (e) {
                  return;
                }
              }
              navigate("documentos");
            }}
            style={{ marginBottom: 11, paddingLeft: 0 }}
          >
            <ArrowLeft size={15} /> Volver a documentos
          </button>
          <div className="row" style={{ alignItems: "center" }}>
            <input
              aria-label="Nombre del documento"
              className="editor-title-input"
              value={title}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (title.trim() && title !== doc.nombre)
                  api
                    .editDoc(id, { nombre: title.trim() })
                    .then((d) => setDoc((prev) => ({ ...prev, ...d })))
                    .catch((e) => notify(e.message, "error"));
              }}
            />
            <button
              className="icon-button"
              title="Editar descripción"
              onClick={() => setModal("metadata")}
            >
              <FileText size={15} />
            </button>
          </div>
          <div className="row" style={{ marginTop: 6, flexWrap: "wrap" }}>
            <span className="tag tag-neutral">{doc.estado}</span>
            <span
              className={"save-status " + (status === "saved" ? "saved" : "")}
              role="status"
              aria-live="polite"
            >
              {status === "saving" ? (
                <>
                  <span className="spinner" /> Guardando automáticamente...
                </>
              ) : status === "generating" ? (
                <>
                  <span className="spinner" /> Generando documento...
                </>
              ) : status === "saved" ? (
                <>
                  <CheckCircle2 size={14} /> Guardado automático
                </>
              ) : status === "dirty" ? (
                <>
                  <Cloud size={14} /> Cambios pendientes...
                </>
              ) : (
                <>
                  <CloudOff size={14} /> Error al guardar
                </>
              )}
            </span>
          </div>
        </div>
        <div className="editor-top-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setModal("document-tools")}><History size={15}/> Datos y versiones</button>
          {structuredTemplate && (
            <button
              className="btn btn-outline btn-sm"
              disabled={busy || requiredFields.length > 0}
              onClick={openPreview}
            >
              <Eye size={15} /> Vista previa
            </button>
          )}
          <button
            className="btn btn-outline btn-sm"
            disabled={
              busy ||
              (structuredTemplate &&
                (requiredFields.length > 0 ||
                  structuredOutputFormat !== "docx"))
            }
            onClick={() => exportFile("docx")}
          >
            <Download size={15} /> Word
          </button>
          <button
            className="btn btn-outline btn-sm"
            disabled={
              busy ||
              (structuredTemplate &&
                (requiredFields.length > 0 || structuredOutputFormat !== "pdf"))
            }
            onClick={() => exportFile("pdf")}
          >
            <Download size={15} /> PDF
          </button>
          <button
            className="btn btn-brand btn-sm"
            disabled={busy || status === "error"}
            onClick={saveVersion}
          >
            <Save size={15} /> {busy ? "Procesando..." : "Guardar versión"}
          </button>
        </div>
      </div>
      {loadError && <RequestError message={loadError} onRetry={() => load()} />}
      <div className="editor-shell">
        <div className="editor-canvas">
          {structuredTemplate ? (
            <TemplateDocumentEditor
              format={structuredOutputFormat}
              fields={schema}
              values={form}
              manualEdits={manualEdits}
              onManualEdit={(edit) => change("manualEdits", mergeManualEdit(payload.current.manualEdits || [], edit))}
              readOnly={busy}
              reloadKey={String(id) + ':' + savedRev}
              onFieldChange={(key, value) => change("formData", { ...payload.current.formData, [key]: value })}
              loadDocument={async (signal) => {
                await persist(false, { notifyError: false, reportProgress: false });
                if (signal.aborted) throw new DOMException("Cancelado", "AbortError");
                return structuredOutputFormat === "docx" ? api.documentEditor(id, signal) : api.previewDoc(id, structuredOutputFormat, signal);
              }}
            />
          ) : (
            <RichEditor value={html} onChange={(value) => change("contenido", value)} readOnly={busy} />
          )}
          {!structuredTemplate &&
            doc.contenido?.plantillaSnapshot &&
            (typeof doc.contenido.plantillaSnapshot.estructura
              ?.contenido_base !== "string" ||
              !doc.contenido.plantillaSnapshot.estructura.contenido_base.trim()) && (
              <div className="notice" style={{ margin: "16px 0" }}>
                Esta plantilla no tiene contenido base configurado. El PDF/DOCX
                original se guarda como referencia y no se inserta
                automáticamente en la hoja; un administrador debe completar
                “Contenido base de la plantilla”.
              </div>
            )}
        </div>
        <aside className="editor-side assistant-sidebar" aria-label="Chat del documento">
          <div className="card assistant-workspace document-chat-workspace">
            <DocumentConversation
              messages={outgoingMessage ? [...conversation, { role: "user", content: outgoingMessage }] : conversation}
              sending={chatSending} error={conversationError}
              onRetry={event => sendConversation(event, outgoingMessage)}
              undoAvailable={undoAvailable} onUndo={undoConversation} busy={busy}
            />
            {chatSending && <button type="button" className="document-chat-cancel" onClick={() => conversationRequest.current?.abort()}>Detener respuesta</button>}
            {filesError && <RequestError message={filesError} onRetry={() => loadFiles()}/>}
            <AIComposer
              value={chatDraft} onChange={setChatDraft} onSend={sendConversation}
              provider={aiProvider} onProviderChange={setAIProvider}
              providers={aiProviders} providersLoading={aiProvidersLoading} providersError={aiProvidersError}
              onRetryProviders={() => loadAIProviders()}
              attachments={files} uploading={uploadingFiles} onAttach={upload} onRemove={removeAttachment}
              busy={busy || filesLoading}
              canSend={!aiProvidersLoading && !aiProvidersError && selectedAIProvider?.available && status !== "error" && Boolean(chatDraft.trim())}
              listening={listening} interim={voiceInterim} onMicrophone={startVoice}
              maxLength={4000} placeholder="Escribe tu consulta o pide un cambio…"
            />
          </div>
        </aside>
      </div>
<ModalPresence>
      {modal === "document-tools" && (
        <Modal key="dialog-1" title="Datos y versiones del documento" onClose={() => setModal(null)}>
          <div className="tabs document-tools-tabs" role="tablist" aria-label="Herramientas del documento">
            {[["campos", "Datos"], ["archivos", "Archivos"], ["versiones", "Versiones"]].map(([value, label]) => <button key={value} type="button" role="tab" className="tab" aria-selected={tab === value} onClick={() => setTab(value)}>{label}</button>)}
          </div>
          <div className="document-tools-content" role="tabpanel">
            {tab === "campos" && (
              <>
                <h3>Datos del documento</h3>
                {structuredTemplate && requiredFields.length > 0 && (
                  <div
                    className="notice"
                    role="alert"
                    style={{ margin: "0 0 12px" }}
                  >
                    Hay campos obligatorios pendientes. Complétalos antes de
                    previsualizar o exportar.
                  </div>
                )}
                {!schema.length && (
                  <p className="hint">
                    {structuredTemplate
                      ? "La plantilla está guardada sin campos predefinidos. Indica abajo qué datos quieres rellenar; se identificarán sus ubicaciones al utilizarlos."
                      : "Este documento no tiene campos predefinidos. Puedes redactar libremente."}
                  </p>
                )}
                {schema.map((c) => {
                  const fieldId = "f-" + c.clave;
                  const value = form[c.clave] ?? "";
                  const requiredMissing =
                    structuredTemplate &&
                    c.obligatorio &&
                    !fieldIsManual(c) &&
                    !String(value).trim();
                  const textField = !["numero", "moneda", "seleccion"].includes(
                    c.tipo,
                  );
                  const maxLength =
                    textField && Number.isInteger(c.longitud_maxima)
                      ? c.longitud_maxima
                      : undefined;
                  const fieldProps = {
                    id: fieldId,
                    className: c.tipo === "texto_largo" ? "textarea" : "input",
                    value,
                    onChange: (e) =>
                      change("formData", {
                        ...payload.current.formData,
                        [c.clave]:
                          c.tipo === "numero" || c.tipo === "moneda"
                            ? e.target.value === ""
                              ? ""
                              : Number(e.target.value)
                            : e.target.value,
                      }),
                    maxLength,
                    required: Boolean(c.obligatorio && !fieldIsManual(c)),
                    disabled: busy || fieldIsManual(c),
                    "aria-invalid": requiredMissing || undefined,
                    "aria-describedby": requiredMissing
                      ? `${fieldId}-error`
                      : undefined,
                  };
                  return (
                    <div key={c.clave} className="form-field">
                      <label htmlFor={fieldId}>
                        {c.etiqueta}{" "}
                        {c.obligatorio && !fieldIsManual(c) && (
                          <span className="field-required">*</span>
                        )}
                      </label>
                      {fieldIsManual(c) && <p className="hint">Edita este párrafo directamente en la hoja para conservar tus cambios manuales.</p>}
                      {c.significado && (
                        <p className="hint" style={{ margin: "-5px 0 7px" }}>
                          <span>Significado:</span> {c.significado}
                        </p>
                      )}
                      {c.tipo === "texto_largo" ? (
                        <textarea {...fieldProps} rows={3} />
                      ) : c.tipo === "seleccion" ? (
                        <select {...fieldProps}>
                          <option value="">Seleccionar</option>
                          {(c.opciones || []).map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          {...fieldProps}
                          type={
                            c.tipo === "fecha"
                              ? "date"
                              : c.tipo === "numero" || c.tipo === "moneda"
                                ? "number"
                                : c.tipo === "correo"
                                  ? "email"
                                  : "text"
                          }
                          step={c.tipo === "moneda" ? "0.01" : undefined}
                          placeholder={"Ingresa " + c.etiqueta.toLowerCase()}
                        />
                      )}
                      {requiredMissing && (
                        <p
                          id={`${fieldId}-error`}
                          className="hint"
                          role="alert"
                          style={{ margin: "5px 0 0" }}
                        >
                          Completa este campo antes de generar el documento
                          final.
                        </p>
                      )}
                    </div>
                  );
                })}
              </>
            )}
            {tab === "archivos" && (
              <>
                <h3>Archivos de referencia</h3>
                <p className="hint">
                  Adjunta PDF, Word, texto o imágenes. Hasta 3 archivos y 12 MB en total.
                </p>
                <input
                  className="input"
                  placeholder="Descripción (opcional)"
                  value={fileDescription}
                  onChange={(e) => setFileDescription(e.target.value)}
                />
                <label
                  className="btn btn-outline btn-full"
                  style={{
                    marginTop: 10,
                    cursor: busy ? "not-allowed" : "pointer",
                  }}
                >
                  <Upload size={15} /> Adjuntar archivo
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                    multiple
                    hidden
                    disabled={busy}
                    onChange={upload}
                  />
                </label>
                {filesLoading && files.length > 0 && (
                  <span className="inline-loading" role="status">
                    Actualizando archivos...
                  </span>
                )}
                {filesLoading && !files.length && (
                  <div
                    className="reference-skeleton"
                    aria-busy="true"
                    role="status"
                  >
                    <span className="sr-only">
                      Cargando archivos de referencia...
                    </span>
                    {[1, 2].map((key) => (
                      <div className="skeleton-list-row" key={key}>
                        <Skeleton className="skeleton-icon" />
                        <div>
                          <Skeleton style={{ width: 145 }} />
                          <Skeleton style={{ width: 90, marginTop: 8 }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {filesError && (
                  <RequestError
                    message={filesError}
                    onRetry={() => loadFiles()}
                  />
                )}
                {!filesLoading && !filesError && !files.length && (
                  <Empty
                    icon={Paperclip}
                    title="Sin archivos de referencia"
                    text="Adjunta PDF, DOCX o TXT para dar contexto a la IA."
                  />
                )}
                <PaginatedList items={files} label="archivos de referencia" resetKey={id} busy={filesLoading}>{pageItems => pageItems.map((f) => (
                  <div className="recent-item" key={f.id_archivo}>
                    <FileText size={16} color="#171717" />
                    <div className="meta">
                      <strong>{f.nombre}</strong>
                      <small>{dateLabel(f.fecha_subida)}</small>
                    </div>
                    <button
                      className="icon-button"
                      onClick={() =>
                        api
                          .downloadFile(f.id_archivo, f.nombre)
                          .catch((e) => notify(e.message, "error"))
                      }
                    >
                      <Download size={16} />
                    </button>
                  </div>
                ))}</PaginatedList>
              </>
            )}
            {tab === "versiones" && (
              <>
                <h3>Historial de versiones</h3>
                <p className="hint">
                  Restaurar una versión la copia al borrador actual, sin
                  eliminar otras versiones.
                </p>
                {versionsLoading && versions.length > 0 && (
                  <span className="inline-loading" role="status">
                    Actualizando versiones...
                  </span>
                )}
                {versionsLoading && !versions.length && (
                  <div
                    className="reference-skeleton"
                    aria-busy="true"
                    role="status"
                  >
                    <span className="sr-only">
                      Cargando historial de versiones...
                    </span>
                    {[1, 2, 3].map((key) => (
                      <div className="skeleton-list-row" key={key}>
                        <Skeleton className="skeleton-icon" />
                        <div>
                          <Skeleton style={{ width: 125 }} />
                          <Skeleton style={{ width: 90, marginTop: 8 }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {versionsError && (
                  <RequestError
                    message={versionsError}
                    onRetry={() => loadVersions()}
                  />
                )}
                {!versionsLoading && !versionsError && !versions.length && (
                  <Empty
                    icon={History}
                    title="Todavía no hay versiones"
                    text="Guarda una versión para conservar el historial del documento."
                  />
                )}
                <PaginatedList items={versions} label="versiones" resetKey={id} busy={versionsLoading}>{pageItems => pageItems.map((v) => (
                  <div key={v.id_version} className="recent-item">
                    <Clock3 size={15} color="#171717" />
                    <div className="meta">
                      <strong>Versión {v.numero_version}</strong>
                      <small>{dateLabel(v.fecha_guardado)}</small>
                    </div>
                    <button
                      className="icon-button"
                      title="Restaurar versión"
                      onClick={() => setModal({ restore: v.numero_version })}
                    >
                      <RotateCcw size={15} />
                    </button>
                  </div>
                ))}</PaginatedList>
              </>
            )}

          </div>
          <p className="hint">Guarda una versión antes de descargar el documento.</p>
        </Modal>
      )}
      {modal === "metadata" && (
        <Modal key="dialog-2" title="Detalles del documento" onClose={() => setModal(null)}>
          <div className="stack">
            <div className="form-field">
              <label>Nombre</label>
              <input
                className="input"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label>Descripción</label>
              <textarea
                className="textarea"
                rows={4}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-outline"
                onClick={() => setModal(null)}
              >
                Cancelar
              </button>
              <button
                className="btn btn-brand"
                onClick={saveMeta}
                disabled={busy || title.trim().length < 3}
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal === "preview" && (
        <Modal key="dialog-3" title="Vista previa del documento" onClose={closePreview}>
          <div>
            {previewState.loading && (
              <div className="loading" role="status" aria-live="polite">
                <span className="spinner" /> Preparando la vista previa...
              </div>
            )}
            {previewState.error && (
              <RequestError
                message={previewState.error}
                onRetry={openPreview}
              />
            )}
            {previewState.format === "pdf" && previewState.url && (
              <iframe
                title="Vista previa del documento"
                src={previewState.url}
                style={{ width: "100%", height: "70vh", border: 0 }}
              />
            )}
            {previewState.format === "docx" && previewState.blob && (
              <div
                ref={previewHost}
                style={{
                  maxHeight: "70vh",
                  overflow: "auto",
                  background: "var(--canvas)",
                  padding: 12,
                }}
              />
            )}
          </div>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={closePreview}
            >
              Cerrar
            </button>
          </div>
        </Modal>
      )}
      {modal?.restore && (
        <Modal key="dialog-4"
          title={"Restaurar versión " + modal.restore}
          onClose={() => setModal(null)}
        >
          <div className="notice">
            Se copiará esta versión al borrador actual. Los cambios pendientes
            actuales pueden ser reemplazados; las versiones ya confirmadas
            permanecen intactas.
          </div>
          <div className="modal-actions">
            <button className="btn btn-outline" onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button
              className="btn btn-brand"
              disabled={busy}
              onClick={() => restore(modal.restore)}
            >
              Restaurar versión
            </button>
          </div>
        </Modal>
      )}
</ModalPresence>
    </>
  );
}
