import {ModalPresence} from './Transitions.jsx';
import React, { useEffect, useRef, useState } from "react";
import {
  Plus,
  Library,
  Tags,
  Users,
  ShieldCheck,
  Upload,
  Trash2,
  Save,
  FileText,
  Edit3,
  CheckCircle2,
  Eye,
  EyeOff,
  ArrowRight,
  Download,
  Sparkles,
} from "../lib/icons.jsx";
import { api, getSession } from "../lib/api.js";
import { formatAiQuota, formatAiQuotaError } from "../lib/aiQuota.js";
import {
  AdminPanelSkeleton,
  Empty,
  FormSkeleton,
  RequestError,
  Modal,
  SearchInput,
  Skeleton,
} from "./UI.jsx";
import TemplateSetupModal from "./TemplateSetupModal.jsx";
import PaginatedList from "./PaginatedList.jsx";
const emptyField = () => ({
  clave: "",
  etiqueta: "",
  tipo: "texto",
  obligatorio: true,
  significado: "",
  longitud_maxima: 255,
  ubicacion: {
    tipo: "docx_anchor",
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
  },
});
const emptyTemplate = () => ({
  id_tipo_documento: "",
  nombre: "",
  estructura: {
    campos: [],
    elementos_fijos: [],
    metadatos: {},
    modo: "campos",
    analisis_confirmado: false,
    contenido_base: "",
    instrucciones_ia:
      "Completa únicamente los campos autorizados. No inventes datos que no estén proporcionados.",
  },
});
export default function AdminPanel({ notify, refresh }) {
  const [tab, setTab] = useState("plantillas"),
    [types, setTypes] = useState([]),
    [templates, setTemplates] = useState([]),
    [users, setUsers] = useState([]),
    [roles, setRoles] = useState([]);
  const [loaded, setLoaded] = useState({
      tipos: false,
      plantillas: false,
      usuarios: false,
      roles: false,
    }),
    [loadErrors, setLoadErrors] = useState({}),
    [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [templateToDeactivate, setTemplateToDeactivate] = useState(null);
  const [template, setTemplate] = useState(emptyTemplate()),
    [typeForm, setTypeForm] = useState({ nombre: "", descripcion: "" }),
    [templateFile, setTemplateFile] = useState(null),
    [refs, setRefs] = useState([]);
  const [analysisError, setAnalysisError] = useState(""),
    [analyzing, setAnalyzing] = useState(false);
  const [openingTemplate, setOpeningTemplate] = useState(null),
    [templateLoadError, setTemplateLoadError] = useState(""),
    [refsLoading, setRefsLoading] = useState(false),
    [refsError, setRefsError] = useState("");
  const loadController = useRef(null),
    templateController = useRef(null),
    refsController = useRef(null),
    analysisController = useRef(null);
  async function load() {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    setLoadErrors({});
    const resources = [
      ["tipos", () => api.types(controller.signal), setTypes],
      [
        "plantillas",
        () => api.templates("?inactivas=true", controller.signal),
        setTemplates,
      ],
      ["usuarios", () => api.users(controller.signal), setUsers],
      ["roles", () => api.roles(controller.signal), setRoles],
    ];
    await Promise.all(
      resources.map(async ([key, request, setValue]) => {
        try {
          const result = await request();
          if (controller.signal.aborted) return;
          setValue(result);
          setLoaded((current) => ({ ...current, [key]: true }));
        } catch (error) {
          if (controller.signal.aborted || error.name === "AbortError") return;
          setLoadErrors((current) => ({
            ...current,
            [key]: error.message || "No se pudo cargar esta información.",
          }));
        }
      }),
    );
    if (!controller.signal.aborted && loadController.current === controller)
      setLoading(false);
  }
  useEffect(() => {
    load();
    return () => {
      loadController.current?.abort();
      templateController.current?.abort();
      refsController.current?.abort();
      analysisController.current?.abort();
    };
  }, []);
  function updateTemplate(patch) {
    setTemplate((t) => ({ ...t, ...patch }));
  }
  function updateSchema(patch) {
    setTemplate((t) => ({
      ...t,
      estructura: {
        ...t.estructura,
        ...patch,
        ...(t.estructura.modo === "campos" &&
        Object.prototype.hasOwnProperty.call(patch, "campos")
          ? { analisis_confirmado: false }
          : {}),
      },
    }));
  }
  function updateField(index, patch) {
    setTemplate((t) => ({
      ...t,
      estructura: {
        ...t.estructura,
        analisis_confirmado: false,
        campos: t.estructura.campos.map((c, i) =>
          i === index ? { ...c, ...patch } : c,
        ),
      },
    }));
  }
  function addField() {
    const field = emptyField();
    const format =
      template.estructura.metadatos?.formato || templateFormat(templateFile);
    field.ubicacion.tipo =
      format === "docx"
        ? "docx_anchor"
        : format === "pdf"
          ? "pdf_position"
          : "image_position";
    field.ubicacion.pagina = format === "docx" ? 0 : 1;
    updateSchema({ campos: [...template.estructura.campos, field] });
  }
  function removeField(index) {
    updateSchema({
      campos: template.estructura.campos.filter((_, i) => i !== index),
    });
  }
  async function loadRefs(templateId) {
    refsController.current?.abort();
    const controller = new AbortController();
    refsController.current = controller;
    setRefsLoading(true);
    setRefsError("");
    try {
      const result = await api.files(
        { plantillaId: templateId },
        controller.signal,
      );
      if (controller.signal.aborted) return null;
      setRefs(result);
      return result;
    } catch (error) {
      if (controller.signal.aborted) return null;
      setRefsError(error.message || "No se pudieron cargar las referencias.");
      return false;
    } finally {
      if (!controller.signal.aborted && refsController.current === controller)
        setRefsLoading(false);
    }
  }
  function closeTemplateModal() {
    analysisController.current?.abort();
    analysisController.current = null;
    setAnalyzing(false);
    templateController.current?.abort();
    refsController.current?.abort();
    setBusy(false);
    setModal(null);
  }
  async function openEdit(item) {
    if (busy) return;
    templateController.current?.abort();
    refsController.current?.abort();
    const controller = new AbortController();
    templateController.current = controller;
    setOpeningTemplate(item);
    setTemplateLoadError("");
    setRefsError("");
    setRefs([]);
    setRefsLoading(false);
    setTemplateFile(null);
    setModal("template-loading");
    setBusy(true);
    const filesRequest = loadRefs(item.id_plantilla);
    try {
      const detail = await api.template(item.id_plantilla, controller.signal);
      if (controller.signal.aborted) return;
      setTemplate({ ...detail, estructura: detail.estructura });
      const files = await filesRequest;
      if (controller.signal.aborted) return;
      const original = Array.isArray(files)
        ? files.find(
            (file) => file.descripcion === "Archivo editable de la plantilla",
          ) || files.find(
            (file) => file.descripcion === "Archivo original de la plantilla",
          )
        : null;
      if (original) {
        try {
          const blob = await api.templateFile(
            original.id_archivo,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          setTemplateFile(
            new File([blob], original.nombre, {
              type: original.tipo_mime || blob.type,
            }),
          );
        } catch (error) {
          if (controller.signal.aborted) return;
          notify(
            `No se pudo cargar la vista previa del original: ${error.message}`,
            "error",
          );
        }
      }
      setModal("template-simple");
    } catch (error) {
      if (!controller.signal.aborted) {
        setTemplateLoadError(
          error.message || "No se pudo cargar la plantilla.",
        );
        setModal("template-error");
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function openNew() {
    closeTemplateModal();
    setTemplate({
      ...emptyTemplate(),
      id_tipo_documento: types[0]?.id_tipo_documento || "",
    });
    setTemplateFile(null);
    setRefs([]);
    setRefsError("");
    setRefsLoading(false);
    setAnalysisError("");
    setModal("template-simple");
  }
  function templateFormat(file) {
    if (!file) return "docx";
    const extension = file?.name?.split(".").pop()?.toLowerCase();
    return ["doc", "docx"].includes(extension)
      ? "docx"
      : extension === "pdf"
        ? "pdf"
        : "imagen";
  }
  function setOriginalFile(file) {
    setTemplateFile(file);
    setAnalysisError("");
    if (!file) return false;
    if (file.size > 8 * 1024 * 1024) {
      setTemplateFile(null);
      setAnalysisError("El archivo no debe superar los 8 MB.");
      return false;
    }
    const format = templateFormat(file);
    const locationType =
      format === "docx"
        ? "docx_anchor"
        : format === "pdf"
          ? "pdf_position"
          : "image_position";
    setTemplate((current) => ({
      ...current,
      estructura: {
        ...current.estructura,
        analisis_confirmado: false,
        elementos_fijos: [],
        metadatos: { ...current.estructura.metadatos, formato: format },
        campos: [],
      },
    }));
    return true;
  }
  async function analyzeTemplate(file = templateFile) {
    if (analysisController.current) return;
    if (!file || typeof file.arrayBuffer !== "function") file = templateFile;
    if (!file) {
      notify("Adjunta un archivo original antes de analizarlo.", "error");
      return;
    }
    const controller = new AbortController();
    analysisController.current = controller;
    const form = new FormData();
    form.append("archivo", file);
    setAnalyzing(true);
    setBusy(true);
    setAnalysisError("");
    try {
      const result = await api.analyzeTemplate(form, controller.signal);
      if (controller.signal.aborted || analysisController.current !== controller) return;
      setTemplate((current) => ({
        ...current,
        estructura: {
          ...current.estructura,
          ...result.estructura,
          modo: "campos",
          analisis_confirmado: false,
        },
      }));
      if (result.usageLogged === false)
        notify(
          "El análisis terminó, pero no se pudo registrar el consumo de tokens. Revisa la configuración de MySQL.",
          "error",
        );
      else
        notify(
          [
            "Análisis listo. Revisa cada campo y confirma antes de publicar.",
            formatAiQuota(result.quota),
          ]
            .filter(Boolean)
            .join(" "),
        );
    } catch (error) {
      if (controller.signal.aborted || analysisController.current !== controller) return;
      const message = error.code === "REQUEST_TIMEOUT"
        ? "El análisis tardó demasiado. El archivo sigue seleccionado; vuelve a intentarlo."
        : error.code === "NETWORK"
          ? "Se interrumpió la conexión con el servidor durante el análisis. El archivo sigue seleccionado; verifica que el backend esté encendido y vuelve a intentarlo."
          : formatAiQuotaError(error);
      setAnalysisError(message || "No se pudo analizar el archivo original.");
      notify(message, "error");
    } finally {
      if (analysisController.current === controller) {
        analysisController.current = null;
        setAnalyzing(false);
        setBusy(false);
      }
    }
  }
  function cancelAnalysis() {
    const controller = analysisController.current;
    if (!controller) return;
    analysisController.current = null;
    controller.abort();
    setAnalyzing(false);
    setBusy(false);
    setAnalysisError("Análisis cancelado. El archivo sigue seleccionado y puedes volver a analizarlo.");
  }
  async function saveTemplate(e) {
    e.preventDefault();
    if (!template.id_plantilla && !templateFile) {
      notify("Adjunta un archivo original para crear la plantilla.", "error");
      return;
    }
    if (
      template.estructura.modo === "campos" &&
      template.estructura.campos.length > 0 &&
      !template.estructura.analisis_confirmado
    ) {
      notify(
        "Revisa los campos y confirma la definición antes de publicar.",
        "error",
      );
      return;
    }
    if (
      template.estructura.modo === "campos" &&
      template.estructura.campos.some(
        (field) =>
          field.requiere_confirmacion_visual && !field.ubicacion_confirmada,
      )
    ) {
      notify(
        "Confirma visualmente la ubicación de cada campo señalado antes de publicar.",
        "error",
      );
      return;
    }
    if (templateFile && templateFile.size > 8 * 1024 * 1024) {
      notify("El archivo no debe superar los 8 MB.", "error");
      return;
    }
    const keys = template.estructura.campos.map((x) => x.clave);
    if (new Set(keys).size !== keys.length) {
      notify("Las claves de los campos no pueden repetirse.", "error");
      return;
    }
    setBusy(true);
    try {
      const data = {
        id_tipo_documento: Number(template.id_tipo_documento),
        nombre: template.nombre.trim(),
      };
      if (!template.id_plantilla || template.estructura.modo === "campos")
        data.estructura = {
          ...template.estructura,
          campos: template.estructura.campos.map((c) => ({
            ...c,
            opciones:
              c.tipo === "seleccion"
                ? Array.isArray(c.opciones)
                  ? c.opciones
                  : []
                : undefined,
          })),
          contenido_base: template.estructura.contenido_base || "",
          instrucciones_ia: template.estructura.instrucciones_ia || "",
        };
      let resultado;
      if (template.id_plantilla)
        await api.editTemplate(template.id_plantilla, data);
      else {
        const form = new FormData();
        form.append("datos", JSON.stringify(data));
        form.append("archivo", templateFile);
        resultado = await api.newTemplate(form);
      }
      const mensaje = template.id_plantilla
        ? "Plantilla actualizada."
        : "Plantilla guardada con su archivo original.";
      notify(mensaje);
      setTemplateFile(null);
      closeTemplateModal();
      await load();
      refresh();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function addRef(file) {
    if (!file || !template.id_plantilla) return;
    const fd = new FormData();
    fd.append("archivo", file);
    setBusy(true);
    setRefsLoading(true);
    setRefsError("");
    try {
      await api.uploadTemplateFile(template.id_plantilla, fd);
      const refreshed = await loadRefs(template.id_plantilla);
      if (refreshed === null) return;
      if (!refreshed) {
        notify(
          "La referencia se subió, pero no se pudo actualizar la lista.",
          "error",
        );
        return;
      }
      notify("Archivo de referencia guardado.");
    } catch (e) {
      setRefsError(e.message || "No se pudo guardar la referencia.");
      notify(e.message, "error");
    } finally {
      setBusy(false);
      setRefsLoading(false);
    }
  }
  async function createType(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.newType(typeForm);
      notify("Tipo de documento creado.");
      setTypeForm({ nombre: "", descripcion: "" });
      setModal(null);
      await load();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function toggleType(t) {
    try {
      await api.editType(t.id_tipo_documento, {
        estado: t.estado === "activo" ? "inactivo" : "activo",
      });
      notify("Tipo actualizado.");
      await load();
    } catch (e) {
      notify(e.message, "error");
    }
  }
  async function toggleTemplate(t) {
    try {
      if (t.estado === "activa") await api.deactivateTemplate(t.id_plantilla);
      else await api.editTemplate(t.id_plantilla, { estado: "activa" });
      notify("Estado de plantilla actualizado.");
      await load();
      refresh();
    } catch (e) {
      notify(e.message, "error");
    }
  }
  async function deactivateSelectedTemplate() {
    if (!templateToDeactivate) return;
    setBusy(true);
    try {
      await api.deactivateTemplate(templateToDeactivate.id_plantilla);
      notify(
        "Plantilla retirada de la biblioteca. Puedes reactivarla desde Administración.",
      );
      setTemplateToDeactivate(null);
      await load();
      refresh();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function changeRole(u, role) {
    if (String(u.id_usuario) === String(getSession()?.usuario?.id_usuario))
      return;
    try {
      await api.userRole(u.id_usuario, Number(role));
      notify("Rol de usuario actualizado.");
      await load();
    } catch (e) {
      notify(e.message, "error");
    }
  }
  async function toggleUser(u) {
    if (String(u.id_usuario) === String(getSession()?.usuario?.id_usuario))
      return;
    try {
      await api.userState(
        u.id_usuario,
        u.estado === "activo" ? "inactivo" : "activo",
      );
      notify("Estado de usuario actualizado.");
      await load();
    } catch (e) {
      notify(e.message, "error");
    }
  }
  const activeResource =
    tab === "plantillas"
      ? "plantillas"
      : tab === "tipos"
        ? "tipos"
        : "usuarios";
  if (loading && !loaded[activeResource]) return <AdminPanelSkeleton />;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1 className="page-title">Administración</h1>
          <p className="page-subtitle">
            Gestiona plantillas, categorías y usuarios desde un espacio
            protegido.
          </p>
        </div>
        <span className="tag">
          <ShieldCheck size={14} /> Solo administradores
        </span>
      </div>
      <div className="tabs">
        {[
          ["plantillas", "Plantillas", Library],
          ["tipos", "Tipos de documento", Tags],
          ["usuarios", "Usuarios", Users],
        ].map(([value, label, I]) => (
          <button
            key={value}
            className="tab row"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
          >
            <I size={15} />
            {label}
          </button>
        ))}
      </div>
      {loading && (
        <span className="inline-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Actualizando datos...
        </span>
      )}
      {loadErrors[activeResource] && (
        <RequestError message={loadErrors[activeResource]} onRetry={load} />
      )}
      {tab === "plantillas" && (
        <>
          <div className="toolbar">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar plantilla..."
            />
            <button className="btn btn-brand" onClick={openNew}>
              <Plus size={15} /> Nueva plantilla
            </button>
          </div>
          {loaded.plantillas && (
            <div className="card" aria-busy={loading}>
              <PaginatedList items={templates.filter(t => t.nombre.toLowerCase().includes(search.toLowerCase()))} label="plantillas de administración" resetKey={search} busy={loading}>
              {pageItems => <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Plantilla</th>
                    <th>Tipo</th>
                    <th>Revisión</th>
                    <th>Estado</th>
                    <th style={{ textAlign: "right" }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((t) => (
                      <tr key={t.id_plantilla}>
                        <td>
                          <strong>{t.nombre}</strong>
                          <div className="hint">
                            {t.descripcion || "Sin descripción"}
                          </div>
                        </td>
                        <td>{t.tipo_documento}</td>
                        <td>{t.revision}</td>
                        <td>
                          <span
                            className={
                              "tag " +
                              (t.estado === "activa"
                                ? "tag-success"
                                : "tag-neutral")
                            }
                          >
                            {t.estado}
                          </span>
                        </td>
                        <td>
                          <div
                            className="row"
                            style={{ justifyContent: "flex-end" }}
                          >
                            <button
                              className="btn btn-outline btn-sm"
                              disabled={busy}
                              onClick={() => openEdit(t)}
                            >
                              <Edit3 size={14} /> Editar
                            </button>
                            <button
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() => toggleTemplate(t)}
                            >
                              {t.estado === "activa" ? "Desactivar" : "Activar"}
                            </button>
                            {t.estado === "activa" && (
                              <button
                                className="btn btn-ghost btn-sm"
                                style={{ color: "var(--danger)" }}
                                onClick={() => setTemplateToDeactivate(t)}
                                title="Retirar de la biblioteca"
                              >
                                <Trash2 size={14} /> Borrar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              </div>}
              </PaginatedList>
              {!templates.length && (
                <Empty
                  title="Aún no tienes plantillas"
                  text="Carga un archivo original para agregar tu primera plantilla."
                  action={
                    <button className="btn btn-brand" onClick={openNew}>
                      Nueva plantilla
                    </button>
                  }
                />
              )}
            </div>
          )}
        </>
      )}
      {tab === "tipos" && (
        <>
          <div className="row-between" style={{ marginBottom: 18 }}>
            <span className="hint">Categorías de documentos en tu sistema</span>
            <button className="btn btn-brand" onClick={() => setModal("type")}>
              <Plus size={15} /> Nuevo tipo
            </button>
          </div>
          {loaded.tipos && (
            <div className="card" aria-busy={loading}>
              <PaginatedList items={types} label="tipos de documento" busy={loading}>
              {pageItems => <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Descripción</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((t) => (
                    <tr key={t.id_tipo_documento}>
                      <td>
                        <strong>{t.nombre}</strong>
                      </td>
                      <td>{t.descripcion || "—"}</td>
                      <td>
                        <span
                          className={
                            "tag " +
                            (t.estado === "activo"
                              ? "tag-success"
                              : "tag-neutral")
                          }
                        >
                          {t.estado}
                        </span>
                      </td>
                      <td>
                        <button
                          className="btn btn-outline btn-sm"
                          disabled={busy}
                          onClick={() => toggleType(t)}
                        >
                          {t.estado === "activo" ? "Desactivar" : "Activar"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>}
              </PaginatedList>
              {!types.length && (
                <Empty
                  icon={Tags}
                  title="Aún no hay tipos de documento"
                  text="Crea un tipo para clasificar las plantillas."
                  action={
                    <button
                      className="btn btn-brand"
                      onClick={() => setModal("type")}
                    >
                      Nuevo tipo
                    </button>
                  }
                />
              )}
            </div>
          )}
        </>
      )}
      {tab === "usuarios" && (
        <>
          {loadErrors.roles && (
            <RequestError message={loadErrors.roles} onRetry={load} />
          )}{" "}
          {loaded.usuarios && (
            <div className="card" aria-busy={loading}>
              <PaginatedList items={users} label="usuarios" busy={loading}>
              {pageItems => <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Correo</th>
                    <th>Rol</th>
                    <th>Estado</th>
                    <th>Gestión</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((u) => (
                    <tr key={u.id_usuario}>
                      <td>
                        <strong>
                          {u.nombres} {u.apellidos}
                        </strong>
                      </td>
                      <td>{u.correo}</td>
                      <td>
                        <select
                          className="select"
                          style={{ minWidth: 130 }}
                          title="Cambiar rol"
                          value={u.id_rol}
                          disabled={
                            !loaded.roles ||
                            String(u.id_usuario) ===
                              String(getSession()?.usuario?.id_usuario)
                          }
                          onChange={(e) => changeRole(u, e.target.value)}
                        >
                          {roles.map((r) => (
                            <option value={r.id_rol} key={r.id_rol}>
                              {r.nombre}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <span
                          className={
                            "tag " +
                            (u.estado === "activo"
                              ? "tag-success"
                              : "tag-neutral")
                          }
                        >
                          {u.estado}
                        </span>
                      </td>
                      <td>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => toggleUser(u)}
                          disabled={
                            busy ||
                            String(u.id_usuario) ===
                              String(getSession()?.usuario?.id_usuario)
                          }
                        >
                          {u.estado === "activo" ? "Desactivar" : "Activar"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>}
              </PaginatedList>
              {!users.length && (
                <Empty
                  icon={Users}
                  title="No hay usuarios"
                  text="Los usuarios registrados aparecerán aquí."
                />
              )}
            </div>
          )}
        </>
      )}
<ModalPresence>
      {modal === "type" && (
        <Modal key="dialog-1" title="Nuevo tipo de documento" onClose={() => setModal(null)}>
          <form onSubmit={createType} className="stack">
            <div className="form-field">
              <label>Nombre del tipo</label>
              <input
                className="input"
                required
                minLength={3}
                value={typeForm.nombre}
                onChange={(e) =>
                  setTypeForm((x) => ({ ...x, nombre: e.target.value }))
                }
                placeholder="Ej.: Contrato"
              />
            </div>
            <div className="form-field">
              <label>Descripción</label>
              <textarea
                className="textarea"
                value={typeForm.descripcion}
                onChange={(e) =>
                  setTypeForm((x) => ({ ...x, descripcion: e.target.value }))
                }
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="btn btn-outline"
              >
                Cancelar
              </button>
              <button disabled={busy} className="btn btn-brand">
                Crear tipo
              </button>
            </div>
          </form>
        </Modal>
      )}
      {templateToDeactivate && (
        <Modal key="dialog-2"
          title="Borrar plantilla"
          onClose={() => !busy && setTemplateToDeactivate(null)}
        >
          <p className="muted" style={{ fontSize: 13 }}>
            ¿Quieres retirar <strong>{templateToDeactivate.nombre}</strong> de
            la biblioteca? Se desactivará, pero los documentos existentes no se
            borrarán y podrás reactivarla desde Administración.
          </p>
          <div className="modal-actions">
            <button
              className="btn btn-outline"
              disabled={busy}
              onClick={() => setTemplateToDeactivate(null)}
            >
              Cancelar
            </button>
            <button
              className="btn btn-danger"
              disabled={busy}
              onClick={deactivateSelectedTemplate}
            >
              {busy ? "Retirando..." : "Sí, retirar plantilla"}
            </button>
          </div>
        </Modal>
      )}
      {modal === "template-loading" && (
        <Modal key="dialog-3" title="Cargando plantilla" onClose={closeTemplateModal}>
          <FormSkeleton rows={5} />
        </Modal>
      )}
      {modal === "template-error" && (
        <Modal key="dialog-4"
          title="No se pudo abrir la plantilla"
          onClose={closeTemplateModal}
        >
          <RequestError
            message={templateLoadError}
            onRetry={() => openingTemplate && openEdit(openingTemplate)}
          />
        </Modal>
      )}
      {modal === "template-simple" && (
        <TemplateSetupModal key="dialog-5"
          template={template}
          types={types}
          busy={busy}
          templateFile={templateFile}
          refs={refs}
          refsLoading={refsLoading}
          refsError={refsError}
          analysisError={analysisError}
          analyzing={analyzing}
          onChange={updateTemplate}
          onSchemaChange={updateSchema}
          onEditField={updateField}
          onRemoveField={removeField}
          onOriginalFile={setOriginalFile}
          onAnalyze={analyzeTemplate}
          onCancelAnalysis={cancelAnalysis}
          onSubmit={saveTemplate}
          onClose={closeTemplateModal}
          onAddRef={addRef}
          onRetryRefs={() => loadRefs(template.id_plantilla)}
          notify={notify}
        />
      )}
      {modal === "template-legacy-disabled" && (
        <Modal key="dialog-6"
          title={template.id_plantilla ? "Editar plantilla" : "Crear plantilla"}
          onClose={closeTemplateModal}
        >
          <form onSubmit={saveTemplate} className="stack" style={{ gap: 18 }}>
            <div className="profile-grid">
              <div className="form-field">
                <label>Nombre *</label>
                <input
                  className="input"
                  required
                  minLength={3}
                  maxLength={150}
                  value={template.nombre}
                  onChange={(e) => updateTemplate({ nombre: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Tipo *</label>
                <select
                  required
                  className="select"
                  value={template.id_tipo_documento}
                  onChange={(e) =>
                    updateTemplate({ id_tipo_documento: e.target.value })
                  }
                >
                  <option value="">Selecciona uno</option>
                  {types
                    .filter((t) => t.estado === "activo")
                    .map((t) => (
                      <option
                        key={t.id_tipo_documento}
                        value={t.id_tipo_documento}
                      >
                        {t.nombre}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            {loadErrors.tipos && !loaded.tipos && (
              <RequestError message={loadErrors.tipos} onRetry={load} />
            )}
            <div className="form-field">
              <label>Descripción</label>
              <textarea
                className="textarea"
                rows={2}
                value={template.descripcion || ""}
                onChange={(e) =>
                  updateTemplate({ descripcion: e.target.value })
                }
              />
            </div>
            {!template.id_plantilla && (
              <>
                <div className="form-field">
                  <label htmlFor="template-original-file">
                    Archivo original de plantilla (DOCX, PDF o imagen) *
                  </label>
                  <input
                    id="template-original-file"
                    className="input"
                    type="file"
                    accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp"
                    required
                    disabled={busy}
                    onChange={(e) =>
                      setOriginalFile(e.target.files?.[0] || null)
                    }
                  />
                  <small className="hint">
                    El original se guardará sin cambios en Cloudinary. Cada
                    documento se exportará como una copia independiente.
                  </small>
                </div>
                <div className="profile-grid">
                  <div className="form-field">
                    <label htmlFor="template-analysis-provider">
                      Proveedor para analizar
                    </label>
                    <select
                      id="template-analysis-provider"
                      className="select"
                      value={analysisProvider}
                      disabled={busy || !aiProviders}
                      onChange={(e) => setAnalysisProvider(e.target.value)}
                    >
                      {(aiProviders?.providers || []).map((provider) => (
                        <option
                          key={provider.id}
                          value={provider.id}
                          disabled={!provider.available}
                        >
                          {provider.name}
                          {provider.available ? "" : " (no configurado)"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field" style={{ alignSelf: "end" }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-full"
                      onClick={analyzeTemplate}
                      disabled={
                        busy ||
                        analyzing ||
                        !templateFile ||
                        !aiProviders?.providers.find(
                          (provider) => provider.id === analysisProvider,
                        )?.available
                      }
                      aria-busy={analyzing}
                    >
                      {analyzing
                        ? "Analizando archivo..."
                        : "Detectar campos con IA"}{" "}
                      <Sparkles size={15} />
                    </button>
                  </div>
                </div>
                {analysisError && (
                  <RequestError
                    message={analysisError}
                    onRetry={analyzeTemplate}
                  />
                )}
              </>
            )}
            <div className="row-between">
              <strong style={{ fontSize: 14 }}>
                Campos del formulario dinámico
              </strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={addField}
              >
                <Plus size={14} /> Agregar campo
              </button>
            </div>
            {template.estructura.campos.map((f, i) => {
              const location = { ...emptyField().ubicacion, ...f.ubicacion };
              const format =
                template.estructura.metadatos?.formato ||
                templateFormat(templateFile);
              return (
                <div
                  key={f.clave || i}
                  style={{
                    border: "1px solid var(--line)",
                    padding: 15,
                    borderRadius: 12,
                    background: "var(--surface-muted,var(--surface))",
                  }}
                >
                  <div className="row-between" style={{ marginBottom: 12 }}>
                    <strong style={{ fontSize: 12 }}>Campo {i + 1}</strong>
                    <button
                      type="button"
                      className="icon-button"
                      title="Eliminar campo"
                      aria-label={`Eliminar campo ${i + 1}`}
                      onClick={() => removeField(i)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="profile-grid" style={{ gap: 10 }}>
                    <div className="form-field">
                      <label htmlFor={`template-key-${i}`}>
                        Clave técnica *
                      </label>
                      <input
                        id={`template-key-${i}`}
                        className="input"
                        required
                        pattern="[a-z][a-z0-9_]{1,79}"
                        title="Mínimo dos caracteres, letras minúsculas, números y guiones bajos"
                        placeholder="ej: nombre_cliente"
                        value={f.clave}
                        onChange={(e) =>
                          updateField(i, { clave: e.target.value })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`template-label-${i}`}>Etiqueta *</label>
                      <input
                        id={`template-label-${i}`}
                        required
                        minLength={2}
                        maxLength={150}
                        className="input"
                        placeholder="Nombre completo"
                        value={f.etiqueta}
                        onChange={(e) =>
                          updateField(i, { etiqueta: e.target.value })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`template-type-${i}`}>Tipo de dato</label>
                      <select
                        id={`template-type-${i}`}
                        className="select"
                        value={f.tipo}
                        onChange={(e) =>
                          updateField(i, {
                            tipo: e.target.value,
                            opciones:
                              e.target.value === "seleccion"
                                ? f.opciones?.length
                                  ? f.opciones
                                  : ["Opción 1", "Opción 2"]
                                : undefined,
                          })
                        }
                      >
                        {tiposCampo.map(([key, label]) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor={`template-required-${i}`}>
                        Obligatoriedad
                      </label>
                      <select
                        id={`template-required-${i}`}
                        className="select"
                        value={f.obligatorio ? "si" : "no"}
                        onChange={(e) =>
                          updateField(i, {
                            obligatorio: e.target.value === "si",
                          })
                        }
                      >
                        <option value="si">Obligatorio</option>
                        <option value="no">Opcional</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor={`template-max-${i}`}>
                        Longitud máxima
                      </label>
                      <input
                        id={`template-max-${i}`}
                        className="input"
                        type="number"
                        min="1"
                        max="2000"
                        value={f.longitud_maxima ?? 255}
                        onChange={(e) =>
                          updateField(i, {
                            longitud_maxima: Number(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`template-meaning-${i}`}>
                        Significado del campo
                      </label>
                      <input
                        id={`template-meaning-${i}`}
                        className="input"
                        maxLength={500}
                        value={f.significado || ""}
                        onChange={(e) =>
                          updateField(i, { significado: e.target.value })
                        }
                      />
                    </div>
                  </div>
                  {f.tipo === "seleccion" && (
                    <div className="form-field" style={{ marginTop: 11 }}>
                      <label htmlFor={`template-options-${i}`}>
                        Opciones (separadas por coma)
                      </label>
                      <input
                        id={`template-options-${i}`}
                        className="input"
                        value={(f.opciones || []).join(", ")}
                        onChange={(e) =>
                          updateField(i, {
                            opciones: e.target.value
                              .split(",")
                              .map((x) => x.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                    </div>
                  )}
                  <fieldset
                    className="stack"
                    style={{
                      marginTop: 12,
                      padding: 12,
                      border: "1px solid var(--line)",
                      borderRadius: 10,
                    }}
                  >
                    <legend className="hint">
                      Ubicación editable (coordenadas normalizadas 0–1000)
                    </legend>
                    {format === "docx" ? (
                      <div className="form-field">
                        <label htmlFor={`template-anchor-${i}`}>
                          Texto ancla exacto o marcador DOCX
                        </label>
                        <input
                          id={`template-anchor-${i}`}
                          className="input"
                          maxLength={300}
                          value={location.texto_ancla || ""}
                          onChange={(e) =>
                            updateField(i, {
                              ubicacion: {
                                ...location,
                                texto_ancla: e.target.value,
                              },
                            })
                          }
                          placeholder="___________ o {nombre_cliente}"
                        />
                        <small className="hint">
                          El texto ancla debe aparecer exactamente una vez en el
                          archivo original.
                        </small>
                      </div>
                    ) : (
                      <>
                        <div className="profile-grid" style={{ gap: 10 }}>
                          {format === "pdf" && (
                            <div className="form-field">
                              <label htmlFor={`template-location-type-${i}`}>
                                Ubicación PDF
                              </label>
                              <select
                                id={`template-location-type-${i}`}
                                className="select"
                                value={location.tipo}
                                onChange={(e) =>
                                  updateField(i, {
                                    ubicacion: {
                                      ...location,
                                      tipo: e.target.value,
                                    },
                                  })
                                }
                              >
                                <option value="pdf_position">
                                  Coordenadas sobre la página
                                </option>
                                <option value="pdf_form">
                                  Campo de formulario PDF
                                </option>
                              </select>
                            </div>
                          )}
                          {location.tipo === "pdf_form" && (
                            <div className="form-field">
                              <label htmlFor={`template-pdf-field-${i}`}>
                                Nombre de campo PDF
                              </label>
                              <input
                                id={`template-pdf-field-${i}`}
                                className="input"
                                maxLength={150}
                                value={location.nombre_campo_pdf || ""}
                                onChange={(e) =>
                                  updateField(i, {
                                    ubicacion: {
                                      ...location,
                                      nombre_campo_pdf: e.target.value,
                                    },
                                  })
                                }
                              />
                            </div>
                          )}
                          {[
                            ["pagina", "Página", 0, 500],
                            ["x", "X", 0, 1000],
                            ["y", "Y", 0, 1000],
                            ["ancho", "Ancho", 1, 1000],
                            ["alto", "Alto", 1, 1000],
                          ].map(([key, label, min, max]) => (
                            <div className="form-field" key={key}>
                              <label htmlFor={`template-${key}-${i}`}>
                                {label}
                              </label>
                              <input
                                id={`template-${key}-${i}`}
                                className="input"
                                type="number"
                                min={min}
                                max={max}
                                value={
                                  location[key] ?? (key === "pagina" ? 1 : 0)
                                }
                                onChange={(e) =>
                                  updateField(i, {
                                    ubicacion: {
                                      ...location,
                                      [key]: Number(e.target.value),
                                    },
                                  })
                                }
                              />
                            </div>
                          ))}
                        </div>
                        <small className="hint">
                          Las coordenadas se miden desde arriba a la izquierda;
                          Página inicia en 1.
                        </small>
                      </>
                    )}
                  </fieldset>
                </div>
              );
            })}
            {template.estructura.modo === "campos" && (
              <>
                <div className="notice">
                  <strong>Elementos fijos detectados</strong>
                  <p className="hint">
                    Logotipos, encabezados, pies, tablas, sellos y contenido
                    constante permanecen en el archivo original y no se envían
                    como campos editables.
                  </p>
                  {template.estructura.elementos_fijos?.length ? (
                    <ul>
                      {template.estructura.elementos_fijos.map(
                        (item, index) => (
                          <li key={`${item.tipo}-${index}`}>
                            {item.tipo}: {item.descripcion}
                            {item.pagina ? ` (página ${item.pagina})` : ""}
                          </li>
                        ),
                      )}
                    </ul>
                  ) : (
                    <p className="hint">
                      No se identificaron elementos fijos. El diseño original se
                      conserva de todas formas.
                    </p>
                  )}
                </div>
                <label
                  className="row"
                  style={{ alignItems: "flex-start", gap: 10 }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(template.estructura.analisis_confirmado)}
                    onChange={(e) =>
                      updateSchema({ analisis_confirmado: e.target.checked })
                    }
                  />
                  <span>
                    Revisé y confirmé los campos y sus ubicaciones antes de
                    publicar.
                  </span>
                </label>
              </>
            )}
            <div className="form-field">
              <label htmlFor="template-base-content">
                Texto de referencia (opcional)
              </label>
              <textarea
                id="template-base-content"
                className="textarea"
                rows={4}
                maxLength={100000}
                value={template.estructura.contenido_base || ""}
                onChange={(e) =>
                  updateSchema({ contenido_base: e.target.value })
                }
                placeholder="Texto extraído del documento original"
              />
              <small className="hint">
                El texto sirve como referencia; la exportación estructurada
                siempre parte del archivo original.
              </small>
            </div>
            <div className="form-field">
              <label htmlFor="template-ai-instructions">
                Instrucciones de contexto para IA
              </label>
              <textarea
                id="template-ai-instructions"
                className="textarea"
                rows={3}
                maxLength={20000}
                value={template.estructura.instrucciones_ia || ""}
                onChange={(e) =>
                  updateSchema({ instrucciones_ia: e.target.value })
                }
              />
            </div>
            {template.id_plantilla && (
              <div
                className="card"
                style={{ padding: 15 }}
                aria-busy={refsLoading}
              >
                <div className="row-between">
                  <strong style={{ fontSize: 13 }}>
                    Referencias de la plantilla
                  </strong>
                  <label
                    className="btn btn-outline btn-sm"
                    style={{ cursor: "pointer" }}
                  >
                    <Upload size={15} /> Subir referencia
                    <input
                      type="file"
                      hidden
                      accept=".pdf,.doc,.docx,.txt"
                      disabled={busy || refsLoading}
                      onChange={(e) => {
                        addRef(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                {refsLoading && refs.length > 0 && (
                  <span className="inline-loading" role="status">
                    Actualizando referencias...
                  </span>
                )}
                {refsLoading && !refs.length && (
                  <div
                    className="reference-skeleton"
                    aria-busy="true"
                    role="status"
                  >
                    <span className="sr-only">
                      Cargando referencias de la plantilla...
                    </span>
                    <Skeleton style={{ width: "80%" }} />
                    <Skeleton style={{ width: "58%" }} />
                  </div>
                )}
                {refsError && (
                  <RequestError
                    message={refsError}
                    onRetry={() => loadRefs(template.id_plantilla)}
                  />
                )}
                {refs.length
                  ? <PaginatedList items={refs} label="referencias de la plantilla" resetKey={template.id_plantilla} busy={refsLoading}>{pageItems => pageItems.map((f) => (
                      <div className="recent-item" key={f.id_archivo}>
                        <FileText size={16} />
                        <div className="meta">
                          <strong>{f.nombre}</strong>
                        </div>
                        <button
                          type="button"
                          className="icon-button"
                          title="Descargar referencia"
                          onClick={() =>
                            api
                              .downloadFile(f.id_archivo, f.nombre)
                              .catch((e) => notify(e.message, "error"))
                          }
                        >
                          <Download size={15} />
                        </button>
                      </div>
                    ))}</PaginatedList>
                  : !refsLoading &&
                    !refsError && (
                      <p className="hint" style={{ margin: "12px 0 0" }}>
                        Todavía no se han subido archivos de referencia.
                      </p>
                    )}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={closeTemplateModal}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-brand"
                disabled={busy}
                aria-busy={busy}
              >
                {busy ? "Guardando..." : "Guardar plantilla"} <Save size={15} />
              </button>
            </div>
          </form>
        </Modal>
      )}
</ModalPresence>
    </>
  );
}
