/**
 * ============================================================================
 * SISTEMA DE GESTIÓN Y SEGUIMIENTO DE SINIESTROS VEHICULARES — FRONTEND SPA
 * ============================================================================
 * Publicable directamente en GitHub Pages (/docs) conectado vía fetch() a la
 * Web App desplegada en Google Apps Script.
 */

// Podés pegar aquí directamente la URL de tu Web App de Google Apps Script (.../exec)
// para dejarla fija en GitHub Pages, o configurarla desde el botón de ajustes en la interfaz.
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbwaFYaF8hzL6kBUlhAdZ6oGkmHwSLyrKzG6rq-CYAws4hbl9DPHXGxYfUvId7mKOTvr/exec';

const STORAGE_KEYS = {
  API_URL: 'siniestros_gas_api_url',
  ACCESS_KEY: 'siniestros_gas_access_key',
  DEMO_MODE: 'siniestros_demo_mode'
};

const state = {
  apiUrl: '',
  accessKey: '',
  isDemoMode: false,

  loading: false,
  syncing: false,

  siniestros: [],
  metrics: null,

  // Controles del Dashboard y Filtros
  resolvedPeriod: 'mes', // 'semana' | 'mes' | 'anio'
  searchQuery: '',
  statusFilter: 'todos', // 'todos' | 'Pendiente' | 'Resuelto'

  // Detalle del caso activo
  selectedCaseId: null,
  docsCacheByFolder: new Map(),
  fullFileCacheById: new Map(),

  // Visor Lightbox
  lightboxImages: [],
  lightboxIndex: 0
};

// ============================================================================
// 1. INICIALIZACIÓN Y REFERENCIAS DOM
// ============================================================================

const dom = {};

document.addEventListener('DOMContentLoaded', () => {
  cacheDomElements();
  bindEvents();
  hydrateConnectionSettings();

  if (state.apiUrl) {
    loadDashboardData();
  } else if (state.isDemoMode) {
    activateDemoMode(false);
  } else {
    showInitialSetupState();
  }
});

function cacheDomElements() {
  dom.syncStatusText = document.getElementById('syncStatusText');
  dom.demoBadgeBtn = document.getElementById('demoBadgeBtn');
  dom.btnOpenSettings = document.getElementById('btnOpenSettings');
  dom.btnRefreshList = document.getElementById('btnRefreshList');
  dom.btnSyncDrive = document.getElementById('btnSyncDrive');
  dom.btnSyncDriveLabel = document.getElementById('btnSyncDriveLabel');

  dom.setupBanner = document.getElementById('setupBanner');
  dom.quickSetupForm = document.getElementById('quickSetupForm');
  dom.quickApiUrlInput = document.getElementById('quickApiUrlInput');
  dom.btnLoadDemo = document.getElementById('btnLoadDemo');
  dom.folderWarningBanner = document.getElementById('folderWarningBanner');

  // KPIs
  dom.kpiResueltosPeriodo = document.getElementById('kpiResueltosPeriodo');
  dom.kpiResueltosPeriodoTag = document.getElementById('kpiResueltosPeriodoTag');
  dom.kpiDesgloseResueltos = document.getElementById('kpiDesgloseResueltos');
  dom.kpiActivosPendientes = document.getElementById('kpiActivosPendientes');
  dom.kpiTasaResolucion = document.getElementById('kpiTasaResolucion');
  dom.kpiTasaBar = document.getElementById('kpiTasaBar');
  dom.kpiTasaDetalle = document.getElementById('kpiTasaDetalle');
  dom.kpiTiempoPromedio = document.getElementById('kpiTiempoPromedio');
  dom.kpiTiempoDetalle = document.getElementById('kpiTiempoDetalle');
  dom.rankingPatentesList = document.getElementById('rankingPatentesList');
  dom.rankingConductoresList = document.getElementById('rankingConductoresList');

  // Buscador y Filtros
  dom.searchInput = document.getElementById('searchInput');
  dom.btnClearSearch = document.getElementById('btnClearSearch');
  dom.countTodos = document.getElementById('countTodos');
  dom.countPendientes = document.getElementById('countPendientes');
  dom.countResueltos = document.getElementById('countResueltos');
  dom.resultsCounter = document.getElementById('resultsCounter');
  dom.btnResetAllFilters = document.getElementById('btnResetAllFilters');

  // Listado
  dom.claimsListContainer = document.getElementById('claimsListContainer');

  // Drawer Detalle
  dom.drawerBackdrop = document.getElementById('drawerBackdrop');
  dom.caseDrawer = document.getElementById('caseDrawer');
  dom.btnCloseDrawer = document.getElementById('btnCloseDrawer');
  dom.drawerPatenteBadge = document.getElementById('drawerPatenteBadge');
  dom.drawerStatusBadge = document.getElementById('drawerStatusBadge');
  dom.drawerTitle = document.getElementById('drawerTitle');
  dom.drawerCaseId = document.getElementById('drawerCaseId');
  dom.drawerEstadoControl = document.getElementById('drawerEstadoControl');
  dom.denunciaForm = document.getElementById('denunciaForm');
  dom.inputNroDenuncia = document.getElementById('inputNroDenuncia');
  dom.btnSaveDenuncia = document.getElementById('btnSaveDenuncia');

  // Campos solo lectura del PDF
  dom.roFechaSiniestro = document.getElementById('roFechaSiniestro');
  dom.roFechaCarga = document.getElementById('roFechaCarga');
  dom.roPatentePropia = document.getElementById('roPatentePropia');
  dom.roPatenteTercero = document.getElementById('roPatenteTercero');
  dom.roConductor = document.getElementById('roConductor');
  dom.roTercero = document.getElementById('roTercero');
  dom.roSeguroTercero = document.getElementById('roSeguroTercero');
  dom.roResolucionCell = document.getElementById('roResolucionCell');
  dom.roFechaResolucion = document.getElementById('roFechaResolucion');
  dom.roBreveRelato = document.getElementById('roBreveRelato');

  // Documentación bajo demanda
  dom.drawerDriveFolderLink = document.getElementById('drawerDriveFolderLink');
  dom.docsOnDemandTriggerBox = document.getElementById('docsOnDemandTriggerBox');
  dom.btnLoadCaseDocs = document.getElementById('btnLoadCaseDocs');
  dom.docsLoadingBox = document.getElementById('docsLoadingBox');
  dom.docsGalleryBox = document.getElementById('docsGalleryBox');

  // Modal Ajustes
  dom.settingsModalBackdrop = document.getElementById('settingsModalBackdrop');
  dom.btnCloseSettings = document.getElementById('btnCloseSettings');
  dom.btnCancelSettings = document.getElementById('btnCancelSettings');
  dom.settingsForm = document.getElementById('settingsForm');
  dom.inputApiUrl = document.getElementById('inputApiUrl');
  dom.inputAccessKey = document.getElementById('inputAccessKey');
  dom.btnSwitchToDemo = document.getElementById('btnSwitchToDemo');

  // Lightbox
  dom.lightboxBackdrop = document.getElementById('lightboxBackdrop');
  dom.lightboxFileName = document.getElementById('lightboxFileName');
  dom.lightboxImage = document.getElementById('lightboxImage');
  dom.lightboxSpinner = document.getElementById('lightboxSpinner');
  dom.lightboxDownloadBtn = document.getElementById('lightboxDownloadBtn');
  dom.lightboxOpenDriveBtn = document.getElementById('lightboxOpenDriveBtn');
  dom.btnCloseLightbox = document.getElementById('btnCloseLightbox');
  dom.btnLightboxPrev = document.getElementById('btnLightboxPrev');
  dom.btnLightboxNext = document.getElementById('btnLightboxNext');

  dom.toastContainer = document.getElementById('toastContainer');
}

function hydrateConnectionSettings() {
  const savedUrl = (localStorage.getItem(STORAGE_KEYS.API_URL) || '').trim();
  const savedKey = (localStorage.getItem(STORAGE_KEYS.ACCESS_KEY) || '').trim();
  const demoFlag = localStorage.getItem(STORAGE_KEYS.DEMO_MODE) === '1';

  state.apiUrl = savedUrl || DEFAULT_API_URL.trim();
  state.accessKey = savedKey;
  state.isDemoMode = !state.apiUrl && demoFlag;
}

// ============================================================================
// 2. EVENTOS E INTERACCIONES
// ============================================================================

function bindEvents() {
  // Acciones superiores
  dom.btnRefreshList.addEventListener('click', () => {
    if (state.isDemoMode) {
      renderAll();
      showToast('Datos de ejemplo actualizados');
      return;
    }
    if (!state.apiUrl) {
      openSettingsModal();
      return;
    }
    loadDashboardData(true);
  });

  dom.btnSyncDrive.addEventListener('click', handleManualDriveSync);
  dom.btnOpenSettings.addEventListener('click', openSettingsModal);
  dom.demoBadgeBtn.addEventListener('click', openSettingsModal);

  // Banner rápido inicial
  dom.quickSetupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = dom.quickApiUrlInput.value.trim();
    if (!url) return;
    saveConnectionConfig(url, state.accessKey);
    loadDashboardData(true);
  });

  dom.btnLoadDemo.addEventListener('click', () => activateDemoMode(true));

  // Selector de período en tarjeta de Siniestros Resueltos (Semana / Mes / Año)
  document.querySelectorAll('[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.resolvedPeriod = btn.dataset.period;
      document.querySelectorAll('[data-period]').forEach((b) => {
        const active = b.dataset.period === state.resolvedPeriod;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderMetrics();
    });
  });

  // Buscador instantáneo
  dom.searchInput.addEventListener('input', () => {
    state.searchQuery = dom.searchInput.value;
    dom.btnClearSearch.classList.toggle('hidden', !state.searchQuery);
    syncFilterControlsUI();
    renderClaimsList();
  });

  dom.btnClearSearch.addEventListener('click', () => {
    state.searchQuery = '';
    dom.searchInput.value = '';
    dom.btnClearSearch.classList.add('hidden');
    syncFilterControlsUI();
    renderClaimsList();
    dom.searchInput.focus();
  });

  // Atajo de teclado '/' o Ctrl+K / Cmd+K para enfocar buscador, Esc para cerrar modales
  document.addEventListener('keydown', (e) => {
    if (!dom.lightboxBackdrop.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') navigateLightbox(-1);
      if (e.key === 'ArrowRight') navigateLightbox(1);
      return;
    }

    if (!dom.settingsModalBackdrop.classList.contains('hidden')) {
      if (e.key === 'Escape') closeSettingsModal();
      return;
    }

    if (state.selectedCaseId && e.key === 'Escape') {
      closeCaseDrawer();
      return;
    }

    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

    if ((e.key === '/' && !isTyping) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      dom.searchInput.focus();
    }
  });

  // Filtro por estado (Todos / Pendientes / Resueltos)
  document.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.statusFilter = btn.dataset.status;
      syncFilterControlsUI();
      renderClaimsList();
    });
  });

  // Resetear todos los filtros
  dom.btnResetAllFilters.addEventListener('click', () => {
    state.searchQuery = '';
    state.statusFilter = 'todos';
    dom.searchInput.value = '';
    dom.btnClearSearch.classList.add('hidden');
    syncFilterControlsUI();
    renderClaimsList();
  });

  // Panel lateral de detalle (Drawer)
  dom.btnCloseDrawer.addEventListener('click', closeCaseDrawer);
  dom.drawerBackdrop.addEventListener('click', closeCaseDrawer);

  // Cambio de estado (Pendiente / Resuelto) dentro del Drawer
  dom.drawerEstadoControl.querySelectorAll('[data-set-estado]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetEstado = btn.dataset.setEstado;
      handleUpdateCaseEstado(targetEstado);
    });
  });

  // Edición de Número de Denuncia
  dom.inputNroDenuncia.addEventListener('input', () => {
    const currentCase = getSelectedCase();
    if (!currentCase) return;
    const changed = dom.inputNroDenuncia.value.trim() !== (currentCase.nroDenuncia || '');
    dom.btnSaveDenuncia.disabled = !changed;
  });

  dom.denunciaForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSaveNroDenuncia();
  });

  // Nivel 2: Cargar documentación del caso bajo demanda
  dom.btnLoadCaseDocs.addEventListener('click', handleLoadCaseDocumentation);

  // Modal de configuración
  dom.btnCloseSettings.addEventListener('click', closeSettingsModal);
  dom.btnCancelSettings.addEventListener('click', closeSettingsModal);
  dom.settingsModalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.settingsModalBackdrop) closeSettingsModal();
  });

  dom.settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = dom.inputApiUrl.value.trim();
    const key = dom.inputAccessKey.value.trim();
    if (!url) {
      showToast('Ingresá una URL válida de Google Apps Script', true);
      return;
    }
    saveConnectionConfig(url, key);
    closeSettingsModal();
    loadDashboardData(true);
  });

  dom.btnSwitchToDemo.addEventListener('click', () => {
    closeSettingsModal();
    activateDemoMode(true);
  });

  // Lightbox
  dom.btnCloseLightbox.addEventListener('click', closeLightbox);
  dom.lightboxBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.lightboxBackdrop || e.target.classList.contains('lightbox-stage')) {
      closeLightbox();
    }
  });
  dom.btnLightboxPrev.addEventListener('click', () => navigateLightbox(-1));
  dom.btnLightboxNext.addEventListener('click', () => navigateLightbox(1));
}

// ============================================================================
// 3. COMUNICACIÓN CON BACKEND GOOGLE APPS SCRIPT (FETCH CORS-SAFE)
// ============================================================================

async function apiGet(paramsObj) {
  const url = new URL(state.apiUrl);
  Object.entries(paramsObj || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  });
  if (state.accessKey) {
    url.searchParams.set('key', state.accessKey);
  }

  const response = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error('Error HTTP ' + response.status + ' al conectar con Apps Script.');
  }

  const data = await response.json();
  if (!data.ok) {
    throw new Error(data.error || 'Error desconocido devuelto por Apps Script.');
  }
  return data;
}

/**
 * Envía peticiones POST usando text/plain;charset=utf-8 para evitar bloqueos
 * de preflight OPTIONS en Google Apps Script desde GitHub Pages.
 */
async function apiPost(payloadObj) {
  const bodyToSend = Object.assign({}, payloadObj);
  if (state.accessKey) {
    bodyToSend.key = state.accessKey;
  }

  const response = await fetch(state.apiUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(bodyToSend)
  });

  if (!response.ok) {
    throw new Error('Error HTTP ' + response.status + ' al enviar cambios a Apps Script.');
  }

  const data = await response.json();
  if (!data.ok) {
    throw new Error(data.error || 'La operación no pudo completarse en Apps Script.');
  }
  return data;
}

async function loadDashboardData(notifyToast = false) {
  if (!state.apiUrl) {
    showInitialSetupState();
    return;
  }

  state.loading = true;
  dom.setupBanner.classList.add('hidden');
  dom.demoBadgeBtn.classList.add('hidden');
  dom.syncStatusText.textContent = 'Actualizando desde Google Sheets...';

  try {
    const data = await apiGet({ action: 'list' });
    state.siniestros = Array.isArray(data.siniestros) ? data.siniestros : [];
    state.metrics = data.metrics || computeClientMetrics(state.siniestros);

    dom.folderWarningBanner.classList.toggle('hidden', data.configuredFolder !== false);
    dom.syncStatusText.textContent = 'Actualizado · ' + formatTimeOnly(new Date());

    renderAll();
    if (notifyToast) {
      showToast('Datos sincronizados con Google Sheets');
    }
  } catch (err) {
    dom.syncStatusText.textContent = 'Error de conexión';
    showToast(err.message || 'No se pudo conectar con Google Apps Script', true);
    if (state.siniestros.length === 0) {
      renderEmptyOrErrorState(err.message);
    }
  } finally {
    state.loading = false;
  }
}

async function handleManualDriveSync() {
  if (state.syncing) return;

  if (state.isDemoMode) {
    simulateDemoSync();
    return;
  }

  if (!state.apiUrl) {
    openSettingsModal();
    return;
  }

  state.syncing = true;
  dom.btnSyncDrive.classList.add('is-spinning');
  dom.btnSyncDrive.disabled = true;
  dom.btnSyncDriveLabel.textContent = 'Sincronizando...';
  dom.syncStatusText.textContent = 'Escaneando carpetas y PDFs en Drive...';

  try {
    const data = await apiPost({ action: 'sync' });
    state.siniestros = Array.isArray(data.siniestros) ? data.siniestros : [];
    state.metrics = data.metrics || computeClientMetrics(state.siniestros);
    dom.syncStatusText.textContent = 'Sincronizado · ' + formatTimeOnly(new Date());

    renderAll();

    const s = data.sync || {};
    if (s.imported > 0) {
      const label = s.imported === 1 ? '1 nuevo siniestro registrado' : `${s.imported} nuevos siniestros registrados`;
      showToast(`Sincronización completa: ${label}`);
    } else if (s.errors && s.errors.length > 0) {
      showToast(`Sincronizado con ${s.errors.length} observación(es): ${s.errors[0].reason}`, true);
    } else {
      showToast('Drive al día: no se detectaron carpetas nuevas');
    }
  } catch (err) {
    dom.syncStatusText.textContent = 'Error al sincronizar';
    showToast(err.message || 'Falló la sincronización con Google Drive', true);
  } finally {
    state.syncing = false;
    dom.btnSyncDrive.classList.remove('is-spinning');
    dom.btnSyncDrive.disabled = false;
    dom.btnSyncDriveLabel.textContent = 'Sincronizar Drive';
  }
}

// ============================================================================
// 4. RENDERIZADO DE MÉTRICAS, RANKINGS Y LISTADO CRONOLÓGICO
// ============================================================================

function renderAll() {
  state.metrics = computeClientMetrics(state.siniestros);
  renderMetrics();
  syncFilterControlsUI();
  renderClaimsList();

  if (state.selectedCaseId) {
    const updatedSelected = getSelectedCase();
    if (updatedSelected) {
      populateDrawerFields(updatedSelected, false);
    }
  }
}

function renderMetrics() {
  const m = state.metrics || computeClientMetrics(state.siniestros);

  const periodMap = {
    semana: { value: m.resueltos.semanaActual, label: 'semana actual' },
    mes: { value: m.resueltos.mesActual, label: 'mes actual' },
    anio: { value: m.resueltos.anioActual, label: 'año actual' }
  };

  const selected = periodMap[state.resolvedPeriod] || periodMap.mes;
  dom.kpiResueltosPeriodo.textContent = String(selected.value);
  dom.kpiResueltosPeriodoTag.textContent = selected.label;
  dom.kpiDesgloseResueltos.textContent =
    `Sem: ${m.resueltos.semanaActual} · Mes: ${m.resueltos.mesActual} · Año: ${m.resueltos.anioActual}`;
  renderWeeklyResolved();
  dom.kpiActivosPendientes.textContent =
    m.pendientes === 1 ? '1 pendiente' : `${m.pendientes} pendientes`;

  dom.kpiTasaResolucion.textContent = `${formatDecimal(m.tasaResolucion)}%`;
  dom.kpiTasaBar.style.width = `${Math.min(100, Math.max(0, m.tasaResolucion))}%`;
  dom.kpiTasaDetalle.textContent = `${m.resueltos.total} resueltos sobre ${m.total} totales`;

  if (m.promedioDiasResolucion === null) {
    dom.kpiTiempoPromedio.textContent = '—';
    dom.kpiTiempoDetalle.textContent = 'Sin casos cerrados con fecha medida';
  } else {
    const diasStr = formatDecimal(m.promedioDiasResolucion);
    dom.kpiTiempoPromedio.textContent = `${diasStr} d`;
    dom.kpiTiempoDetalle.textContent =
      `Promedio sobre ${m.casosConTiempoMedido} ${m.casosConTiempoMedido === 1 ? 'caso cerrado' : 'casos cerrados'}`;
  }

  renderRankingList(dom.rankingPatentesList, m.topPatentes, true);
  renderRankingList(dom.rankingConductoresList, m.topConductores, false);
}

function renderWeeklyResolved() {
  const box = document.getElementById('weeklyResolved');
  if (!box) return;
  const WEEKS = 8;
  const mondayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const thisMonday = mondayOf(new Date());
  const buckets = [];
  for (let i = WEEKS - 1; i >= 0; i--) {
    const start = new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - 7 * i);
    buckets.push({ start, count: 0 });
  }
  state.siniestros.forEach((s) => {
    if (s.estado !== 'Resuelto' || !s.fechaResolucion) return;
    const d = new Date(s.fechaResolucion);
    if (isNaN(d.getTime())) return;
    const diffDays = Math.round((mondayOf(d) - buckets[0].start) / 86400000);
    const idx = diffDays / 7;
    if (idx >= 0 && idx < WEEKS) buckets[idx].count++;
  });
  const max = Math.max(1, ...buckets.map((b) => b.count));
  box.innerHTML = buckets
    .map((b, i) => {
      const label = i === WEEKS - 1 ? 'Esta' : `${String(b.start.getDate()).padStart(2, '0')}/${String(b.start.getMonth() + 1).padStart(2, '0')}`;
      const h = Math.max(4, Math.round((b.count / max) * 44));
      return `<div class="week-col${i === WEEKS - 1 ? ' current' : ''}" title="Semana del ${label}: ${b.count} resueltos"><span class="week-count">${b.count}</span><span class="week-bar" style="height:${h}px"></span><span class="week-label">${label}</span></div>`;
    })
    .join('');
}

function renderRankingList(container, items, isPlate) {
  if (!items || items.length === 0) {
    container.innerHTML = '<div class="ranking-empty">Sin registros suficientes todavía.</div>';
    return;
  }

  const maxCount = Math.max(...items.map((i) => i.count), 1);

  container.innerHTML = items
    .map((item, idx) => {
      const pct = Math.round((item.count / maxCount) * 100);
      const countLabel = item.count === 1 ? '1 caso' : `${item.count} casos`;
      const nameHtml = isPlate
        ? `<span class="plate-badge">${escapeHtml(item.label)}</span>`
        : `<span class="ranking-name">${escapeHtml(item.label)}</span>`;

      return `
        <div class="ranking-row" data-quick-search="${escapeAttr(item.label)}" title="Filtrar por ${escapeAttr(item.label)}">
          <span class="ranking-index">${idx + 1}</span>
          ${nameHtml}
          <div class="ranking-bar-wrap">
            <div class="ranking-bar-fill" style="width: ${pct}%"></div>
          </div>
          <span class="ranking-count">${countLabel}</span>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-quick-search]').forEach((row) => {
    row.addEventListener('click', () => {
      const term = row.getAttribute('data-quick-search') || '';
      state.searchQuery = term;
      dom.searchInput.value = term;
      dom.btnClearSearch.classList.toggle('hidden', !term);
      syncFilterControlsUI();
      renderClaimsList();
    });
  });
}

function syncFilterControlsUI() {
  const total = state.siniestros.length;
  let pendientes = 0;
  let resueltos = 0;

  state.siniestros.forEach((s) => {
    if (s.estado === 'Resuelto') resueltos++;
    else pendientes++;
  });

  dom.countTodos.textContent = String(total);
  dom.countPendientes.textContent = String(pendientes);
  dom.countResueltos.textContent = String(resueltos);

  document.querySelectorAll('[data-status]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === state.statusFilter);
  });


  const hasAnyFilter =
    Boolean(state.searchQuery.trim()) ||
    state.statusFilter !== 'todos';

  dom.btnResetAllFilters.classList.toggle('hidden', !hasAnyFilter);
}

function getFilteredSiniestros() {
  const rawQuery = state.searchQuery.trim();
  const normQuery = normalizeSearchText(rawQuery);
  const compactQuery = normQuery.replace(/\s+/g, '');

  const sorted = state.siniestros.slice().sort((x, y) => {
    const dx = String(x.fechaSiniestro || '').substring(0, 10);
    const dy = String(y.fechaSiniestro || '').substring(0, 10);
    if (dx !== dy) return dx < dy ? 1 : -1;
    return String(y.fechaCarga || '').localeCompare(String(x.fechaCarga || ''));
  });

  return sorted.filter((item) => {
    if (state.statusFilter !== 'todos' && item.estado !== state.statusFilter) {
      return false;
    }

    if (!normQuery) {
      return true;
    }

    // Coincidencia en fechas (formato DD/MM/YYYY, DD-MM-YYYY e ISO YYYY-MM-DD), apellidos y patentes
    const fechaSinDisplay = formatDateDisplay(item.fechaSiniestro);
    const fechaSinDash = fechaSinDisplay.replace(/\//g, '-');
    const fechaCargaDisplay = formatDateTimeDisplay(item.fechaCarga);
    const fechaCargaDash = fechaCargaDisplay.replace(/\//g, '-');

    const searchableFields = [
      item.patentePropia,
      item.patenteTercero,
      item.conductor,
      item.tercero,
      item.fechaSiniestro,
      fechaSinDisplay,
      fechaSinDash,
      item.fechaCarga,
      fechaCargaDisplay,
      fechaCargaDash,
      item.seguroTercero
    ];

    const joinedNorm = normalizeSearchText(searchableFields.join(' | '));
    if (joinedNorm.includes(normQuery)) {
      return true;
    }

    // Búsqueda tolerante sin espacios para patentes (ej. "ah980hn" encuentra "AH 980 HN")
    const platesCompact = normalizeSearchText(
      `${item.patentePropia || ''} ${item.patenteTercero || ''}`
    ).replace(/\s+/g, '');

    return compactQuery.length >= 2 && platesCompact.includes(compactQuery);
  });
}

function renderClaimsList() {
  const filtered = getFilteredSiniestros();
  const total = state.siniestros.length;

  if (filtered.length === total) {
    dom.resultsCounter.textContent = total === 1 ? '1 siniestro' : `${total} siniestros`;
  } else {
    dom.resultsCounter.textContent = `Mostrando ${filtered.length} de ${total}`;
  }

  if (total === 0) {
    dom.claimsListContainer.innerHTML = `
      <div class="empty-state">
        <h3>Aún no hay siniestros registrados</h3>
        <p>Subí una carpeta con formato <code>PATENTE, FECHA, APELLIDO</code> y su informe PDF a Google Drive, y presioná <strong>Sincronizar Drive</strong>.</p>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    dom.claimsListContainer.innerHTML = `
      <div class="empty-state">
        <h3>Sin coincidencias para la búsqueda actual</h3>
        <p>Probá con otra patente, apellido o fecha, o limpiá los filtros activos.</p>
      </div>
    `;
    return;
  }

  let lastMonthKey = '';
  dom.claimsListContainer.innerHTML = filtered
    .map((item) => {
      const monthKey = String(item.fechaSiniestro || '').substring(0, 7);
      let monthHeader = '';
      if (monthKey !== lastMonthKey) {
        lastMonthKey = monthKey;
        monthHeader = `<div class="month-divider" role="separator"><span>${escapeHtml(formatMonthLabel(monthKey))}</span></div>`;
      }
      const isResuelto = item.estado === 'Resuelto';
      const statusClass = isResuelto ? 'status-pill-resuelto' : 'status-pill-pendiente';
      const denunciaHtml = item.nroDenuncia
        ? `<span class="denuncia-tag" title="N° de denuncia asignado">#${escapeHtml(item.nroDenuncia)}</span>`
        : '';

      const terceroCaption =
        item.tercero && item.tercero !== 'Sin datos'
          ? `3°: ${item.tercero}`
          : (item.patenteTercero && item.patenteTercero !== 'Sin datos' ? `3°: ${item.patenteTercero}` : 'Sin datos de 3°');

      return `${monthHeader}
        <article class="claim-card" tabindex="0" role="button" data-case-id="${escapeAttr(item.id)}" aria-label="Abrir siniestro ${escapeAttr(item.patentePropia)} ${escapeAttr(item.conductor)}">
          <div class="claim-main-col">
            <span class="plate-badge">${escapeHtml(item.patentePropia || 'S/D')}</span>
            <div class="driver-block">
              <div class="driver-name">${escapeHtml(item.conductor || 'Sin conductor')}</div>
              <div class="third-party-sub">${escapeHtml(terceroCaption)}</div>
            </div>
          </div>

          <div class="dates-col">
            <span class="date-primary">Siniestro: ${escapeHtml(formatDateDisplay(item.fechaSiniestro))}</span>
            <span class="date-secondary">Cargado: ${escapeHtml(formatDateTimeShort(item.fechaCarga))}</span>
          </div>

          <div class="insurer-col">
            <div class="insurer-name" title="${escapeAttr(item.seguroTercero || 'Sin datos')}">${escapeHtml(item.seguroTercero || 'Sin datos')}</div>
          </div>

          <div class="denuncia-col">
            ${denunciaHtml}
          </div>

          <div class="status-col">
            <button type="button" class="quick-check ${isResuelto ? 'is-done' : ''}" data-quick-toggle="${escapeAttr(item.id)}" title="${isResuelto ? 'Marcar como pendiente' : 'Marcar como resuelto'}" aria-label="${isResuelto ? 'Marcar como pendiente' : 'Marcar como resuelto'}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </button>
            <span class="status-pill ${statusClass}">${escapeHtml(item.estado)}</span>
            <span class="chevron-hint" aria-hidden="true">›</span>
          </div>
        </article>
      `;
    })
    .join('');

  dom.claimsListContainer.querySelectorAll('[data-quick-toggle]').forEach((btn) => {
    const stop = (e) => e.stopPropagation();
    btn.addEventListener('keydown', stop);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-quick-toggle');
      const item = state.siniestros.find((s) => s.id === id);
      if (!item) return;
      state.selectedCaseId = id;
      handleUpdateCaseEstado(item.estado === 'Resuelto' ? 'Pendiente' : 'Resuelto');
    });
  });

  dom.claimsListContainer.querySelectorAll('[data-case-id]').forEach((card) => {
    const openHandler = () => openCaseDrawer(card.getAttribute('data-case-id'));
    card.addEventListener('click', openHandler);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openHandler();
      }
    });
  });
}

function formatMonthLabel(monthKey) {
  const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey || '');
  if (!m) return 'Sin fecha';
  return `${names[Number(m[2]) - 1] || ''} ${m[1]}`;
}

function renderEmptyOrErrorState(errorMessage) {
  dom.claimsListContainer.innerHTML = `
    <div class="empty-state">
      <h3>No se pudo cargar la hoja SINIESTROS</h3>
      <p>${escapeHtml(errorMessage || 'Verificá la URL de la Web App de Google Apps Script en Ajustes.')}</p>
    </div>
  `;
}

// ============================================================================
// 5. DETALLE DEL CASO (SOLO LECTURA PDF + EDICIÓN DENUNCIA/ESTADO + DOCS ON-DEMAND)
// ============================================================================

function getSelectedCase() {
  if (!state.selectedCaseId) return null;
  return state.siniestros.find((s) => s.id === state.selectedCaseId) || null;
}

function openCaseDrawer(caseId) {
  const item = state.siniestros.find((s) => s.id === caseId);
  if (!item) return;

  state.selectedCaseId = caseId;
  populateDrawerFields(item, true);

  dom.drawerBackdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    dom.drawerBackdrop.classList.add('visible');
    dom.caseDrawer.classList.add('open');
  });
  dom.caseDrawer.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeCaseDrawer() {
  state.selectedCaseId = null;
  dom.drawerBackdrop.classList.remove('visible');
  dom.caseDrawer.classList.remove('open');
  dom.caseDrawer.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';

  setTimeout(() => {
    if (!state.selectedCaseId) {
      dom.drawerBackdrop.classList.add('hidden');
    }
  }, 240);
}

function populateDrawerFields(item, resetDocsPanel) {
  const isResuelto = item.estado === 'Resuelto';

  dom.drawerPatenteBadge.textContent = item.patentePropia || 'S/D';
  dom.drawerStatusBadge.textContent = item.estado;
  dom.drawerStatusBadge.className = `status-pill ${isResuelto ? 'status-pill-resuelto' : 'status-pill-pendiente'}`;
  dom.drawerTitle.textContent = `${item.conductor || 'Conductor'} · ${formatDateDisplay(item.fechaSiniestro)}`;
  dom.drawerCaseId.textContent = `ID ${item.id}`;

  // Segmented estado
  dom.drawerEstadoControl.querySelectorAll('[data-set-estado]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.setEstado === item.estado);
  });

  // Input editable único: Número de denuncia
  dom.inputNroDenuncia.value = item.nroDenuncia || '';
  dom.btnSaveDenuncia.disabled = true;

  // Campos estrictamente de solo lectura extraídos del PDF
  dom.roFechaSiniestro.textContent = formatDateDisplay(item.fechaSiniestro);
  dom.roFechaCarga.textContent = formatDateTimeDisplay(item.fechaCarga);
  dom.roPatentePropia.textContent = item.patentePropia || 'Sin datos';
  dom.roPatenteTercero.textContent = item.patenteTercero || 'Sin datos';
  dom.roConductor.textContent = item.conductor || 'Sin datos';
  dom.roTercero.textContent = item.tercero || 'Sin datos';
  dom.roSeguroTercero.textContent = item.seguroTercero || 'Sin datos';
  dom.roBreveRelato.textContent = item.breveRelato || 'Sin relato extraído del PDF.';

  if (isResuelto && item.fechaResolucion) {
    dom.roResolucionCell.classList.remove('hidden');
    dom.roFechaResolucion.textContent = formatDateTimeDisplay(item.fechaResolucion);
  } else {
    dom.roResolucionCell.classList.add('hidden');
  }

  // Enlace a carpeta Drive
  if (item.folderUrl) {
    dom.drawerDriveFolderLink.href = item.folderUrl;
    dom.drawerDriveFolderLink.classList.remove('hidden');
  } else {
    dom.drawerDriveFolderLink.classList.add('hidden');
  }

  // Nivel 2: Siempre se inicia colapsado bajo demanda al abrir un siniestro
  if (resetDocsPanel) {
    dom.docsOnDemandTriggerBox.classList.remove('hidden');
    dom.docsLoadingBox.classList.add('hidden');
    dom.docsGalleryBox.classList.add('hidden');
    dom.docsGalleryBox.innerHTML = '';
  }
}

async function handleUpdateCaseEstado(nextEstado) {
  const current = getSelectedCase();
  if (!current || current.estado === nextEstado) return;

  const prevEstado = current.estado;
  const prevFechaRes = current.fechaResolucion;

  // Actualización optimista inmediata
  current.estado = nextEstado;
  current.fechaResolucion = nextEstado === 'Resuelto' ? new Date().toISOString() : '';
  renderAll();

  if (state.isDemoMode) {
    showToast(`Estado actualizado a ${nextEstado}`);
    return;
  }

  try {
    const data = await apiPost({
      action: 'updateCase',
      id: current.id,
      estado: nextEstado
    });
    state.siniestros = Array.isArray(data.siniestros) ? data.siniestros : state.siniestros;
    renderAll();
    showToast(`Caso marcado como ${nextEstado}`);
  } catch (err) {
    current.estado = prevEstado;
    current.fechaResolucion = prevFechaRes;
    renderAll();
    showToast(err.message || 'No se pudo actualizar el estado', true);
  }
}

async function handleSaveNroDenuncia() {
  const current = getSelectedCase();
  if (!current) return;

  const newVal = dom.inputNroDenuncia.value.trim();
  const oldVal = current.nroDenuncia || '';
  if (newVal === oldVal) return;

  dom.btnSaveDenuncia.disabled = true;
  dom.btnSaveDenuncia.textContent = 'Guardando...';

  if (state.isDemoMode) {
    current.nroDenuncia = newVal;
    dom.btnSaveDenuncia.textContent = 'Guardar';
    renderAll();
    showToast(newVal ? 'Número de denuncia guardado' : 'Número de denuncia eliminado');
    return;
  }

  try {
    const data = await apiPost({
      action: 'updateCase',
      id: current.id,
      nroDenuncia: newVal
    });
    state.siniestros = Array.isArray(data.siniestros) ? data.siniestros : state.siniestros;
    renderAll();
    showToast(newVal ? 'Número de denuncia guardado' : 'Número de denuncia actualizado');
  } catch (err) {
    dom.btnSaveDenuncia.disabled = false;
    showToast(err.message || 'No se pudo guardar el número de denuncia', true);
  } finally {
    dom.btnSaveDenuncia.textContent = 'Guardar';
  }
}

/**
 * Segundo nivel del detalle: consulta a Apps Script los archivos de la carpeta
 * de Google Drive ÚNICAMENTE cuando el usuario presiona "Ver documentación del caso".
 */
async function handleLoadCaseDocumentation() {
  const current = getSelectedCase();
  if (!current) return;

  dom.docsOnDemandTriggerBox.classList.add('hidden');
  dom.docsLoadingBox.classList.remove('hidden');
  dom.docsGalleryBox.classList.add('hidden');

  try {
    let docPayload;

    if (state.isDemoMode) {
      await delay(380);
      docPayload = buildDemoDocumentation(current);
    } else {
      if (!current.folderId) {
        throw new Error('Este registro no tiene un ID de carpeta de Drive asociado.');
      }

      if (state.docsCacheByFolder.has(current.folderId)) {
        docPayload = state.docsCacheByFolder.get(current.folderId);
      } else {
        docPayload = await apiGet({
          action: 'files',
          folderId: current.folderId
        });
        state.docsCacheByFolder.set(current.folderId, docPayload);
      }
    }

    // Verificar que el usuario siga viendo el mismo caso
    if (!getSelectedCase() || getSelectedCase().id !== current.id) return;

    renderCaseDocumentationGallery(docPayload.files || []);
  } catch (err) {
    dom.docsLoadingBox.classList.add('hidden');
    dom.docsOnDemandTriggerBox.classList.remove('hidden');
    showToast(err.message || 'No se pudo obtener la documentación desde Drive', true);
  }
}

function renderCaseDocumentationGallery(files) {
  dom.docsLoadingBox.classList.add('hidden');
  dom.docsGalleryBox.classList.remove('hidden');

  if (!files || files.length === 0) {
    dom.docsGalleryBox.innerHTML = `
      <div class="ranking-empty">No se encontraron imágenes .png ni archivos PDF en esta carpeta.</div>
    `;
    return;
  }

  const pdfFiles = files.filter((f) => f.kind === 'pdf');
  const imageFiles = files.filter((f) => f.kind === 'image');
  const otherFiles = files.filter((f) => f.kind === 'other');

  let html = '';

  // 1. Informe PDF original
  pdfFiles.forEach((pdf) => {
    html += `
      <div class="pdf-doc-card">
        <div class="pdf-doc-info">
          <div class="pdf-icon-badge">PDF</div>
          <div class="pdf-doc-meta">
            <div class="pdf-doc-name" title="${escapeAttr(pdf.name)}">${escapeHtml(pdf.name)}</div>
            <div class="pdf-doc-size">${formatBytes(pdf.sizeBytes)}</div>
          </div>
        </div>
        <div class="pdf-doc-actions">
          <a href="${escapeAttr(pdf.viewUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Ver PDF</a>
          <button type="button" class="btn btn-ghost btn-sm" data-download-file-id="${escapeAttr(pdf.id)}" data-download-fallback="${escapeAttr(pdf.downloadUrl)}" data-download-name="${escapeAttr(pdf.name)}">Descargar</button>
        </div>
      </div>
    `;
  });

  // 2. Galería minimalista de imágenes (.png, etc.)
  if (imageFiles.length > 0) {
    html += '<div class="docs-thumb-grid">';
    imageFiles.forEach((img, idx) => {
      const thumbSrc = img.thumbnailDataUrl || createPlaceholderSvgDataUrl(img.name);
      html += `
        <button type="button" class="thumb-card" data-lightbox-idx="${idx}" title="${escapeAttr(img.name)}">
          <img src="${escapeAttr(thumbSrc)}" alt="${escapeAttr(img.name)}" loading="lazy" data-lazy-file-id="${img.thumbnailDataUrl ? '' : escapeAttr(img.id)}" />
          <span class="thumb-caption">${escapeHtml(img.name)}</span>
        </button>
      `;
    });
    html += '</div>';
  }

  // 3. Otros adjuntos eventuales
  otherFiles.forEach((other) => {
    html += `
      <div class="pdf-doc-card">
        <div class="pdf-doc-info">
          <div class="pdf-icon-badge">DOC</div>
          <div class="pdf-doc-meta">
            <div class="pdf-doc-name">${escapeHtml(other.name)}</div>
            <div class="pdf-doc-size">${formatBytes(other.sizeBytes)}</div>
          </div>
        </div>
        <div class="pdf-doc-actions">
          <a href="${escapeAttr(other.viewUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Abrir</a>
        </div>
      </div>
    `;
  });

  dom.docsGalleryBox.innerHTML = html;

  // Eventos Lightbox para imágenes
  state.lightboxImages = imageFiles;
  dom.docsGalleryBox.querySelectorAll('[data-lightbox-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-lightbox-idx') || '0');
      openLightbox(idx);
    });
  });

  // Cargar miniaturas diferidas si una carpeta tuviera más de 24 fotos
  dom.docsGalleryBox.querySelectorAll('img[data-lazy-file-id]').forEach(async (imgEl) => {
    const lazyId = imgEl.getAttribute('data-lazy-file-id');
    if (!lazyId || state.isDemoMode) return;
    try {
      const res = await apiGet({ action: 'fileContent', fileId: lazyId, thumb: '1' });
      if (res.file && res.file.dataUrl) {
        imgEl.src = res.file.dataUrl;
      }
    } catch (_) {
      // Mantiene placeholder limpio si falla
    }
  });

  // Descarga directa asistida para PDFs (compatible con carpetas privadas de Drive)
  dom.docsGalleryBox.querySelectorAll('[data-download-file-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fileId = btn.getAttribute('data-download-file-id');
      const fallbackUrl = btn.getAttribute('data-download-fallback');
      const fileName = btn.getAttribute('data-download-name') || 'informe.pdf';

      if (state.isDemoMode) {
        triggerDataUrlDownload(fallbackUrl, fileName);
        return;
      }

      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Preparando...';
      try {
        const payload = await fetchFullFileDataUrl(fileId);
        triggerDataUrlDownload(payload, fileName);
      } catch (_) {
        window.open(fallbackUrl, '_blank', 'noopener');
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    });
  });
}

// ============================================================================
// 6. VISOR LIGHTBOX DE ALTA RESOLUCIÓN PARA .PNG
// ============================================================================

async function openLightbox(index) {
  if (!state.lightboxImages.length) return;
  state.lightboxIndex = (index + state.lightboxImages.length) % state.lightboxImages.length;

  dom.lightboxBackdrop.classList.remove('hidden');
  dom.btnLightboxPrev.classList.toggle('hidden', state.lightboxImages.length <= 1);
  dom.btnLightboxNext.classList.toggle('hidden', state.lightboxImages.length <= 1);

  await renderActiveLightboxSlide();
}

function closeLightbox() {
  dom.lightboxBackdrop.classList.add('hidden');
  dom.lightboxImage.src = '';
}

async function navigateLightbox(step) {
  if (state.lightboxImages.length <= 1) return;
  state.lightboxIndex = (state.lightboxIndex + step + state.lightboxImages.length) % state.lightboxImages.length;
  await renderActiveLightboxSlide();
}

async function renderActiveLightboxSlide() {
  const item = state.lightboxImages[state.lightboxIndex];
  if (!item) return;

  dom.lightboxFileName.textContent = `${item.name} (${state.lightboxIndex + 1} de ${state.lightboxImages.length})`;
  dom.lightboxOpenDriveBtn.href = item.viewUrl || '#';
  dom.lightboxOpenDriveBtn.classList.toggle('hidden', state.isDemoMode);

  // Mostrar miniatura inmediata mientras carga la versión completa en alta resolución
  const previewSrc = item.fullDataUrl || item.thumbnailDataUrl || createPlaceholderSvgDataUrl(item.name);
  dom.lightboxImage.src = previewSrc;
  dom.lightboxDownloadBtn.href = previewSrc;
  dom.lightboxDownloadBtn.setAttribute('download', item.name);

  if (state.isDemoMode || item.fullDataUrl) {
    dom.lightboxSpinner.classList.add('hidden');
    return;
  }

  dom.lightboxSpinner.classList.remove('hidden');
  try {
    const fullDataUrl = await fetchFullFileDataUrl(item.id);
    item.fullDataUrl = fullDataUrl;
    if (state.lightboxImages[state.lightboxIndex] && state.lightboxImages[state.lightboxIndex].id === item.id) {
      dom.lightboxImage.src = fullDataUrl;
      dom.lightboxDownloadBtn.href = fullDataUrl;
    }
  } catch (_) {
    // Si supera 12 MB o falla, conserva la previsualización y el botón "Abrir en Drive"
  } finally {
    dom.lightboxSpinner.classList.add('hidden');
  }
}

async function fetchFullFileDataUrl(fileId) {
  if (state.fullFileCacheById.has(fileId)) {
    return state.fullFileCacheById.get(fileId);
  }
  const res = await apiGet({ action: 'fileContent', fileId: fileId });
  if (!res.file || !res.file.dataUrl) {
    throw new Error('No se pudo descargar el contenido del archivo.');
  }
  state.fullFileCacheById.set(fileId, res.file.dataUrl);
  return res.file.dataUrl;
}

// ============================================================================
// 7. CÁLCULO LOCAL DE MÉTRICAS (SINCRONIZADO CON EL CRITERIO DEL BACKEND)
// ============================================================================

function computeClientMetrics(list) {
  const items = Array.isArray(list) ? list : [];
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const weekBounds = getLocalWeekBounds(now);

  let total = items.length;
  let resueltosTotal = 0;
  let pendientesTotal = 0;
  let sinNroDenuncia = 0;

  let resueltosAnioActual = 0;
  let resueltosMesActual = 0;
  let resueltosSemanaActual = 0;

  let sumDays = 0;
  let countDays = 0;

  const patentesMap = {};
  const conductoresMap = {};

  items.forEach((item) => {
    if (!item.nroDenuncia) {
      sinNroDenuncia++;
    }

    if (item.patentePropia && item.patentePropia !== 'Sin datos') {
      patentesMap[item.patentePropia] = (patentesMap[item.patentePropia] || 0) + 1;
    }

    if (item.conductor && item.conductor !== 'Sin datos') {
      conductoresMap[item.conductor] = (conductoresMap[item.conductor] || 0) + 1;
    }

    if (item.estado === 'Resuelto') {
      resueltosTotal++;

      const refDate = parseFlexibleDate(item.fechaResolucion || item.fechaCarga || item.fechaSiniestro);
      if (refDate) {
        if (refDate.getFullYear() === currentYear) {
          resueltosAnioActual++;
          if (refDate.getMonth() === currentMonth) {
            resueltosMesActual++;
          }
        }
        if (refDate.getTime() >= weekBounds.start && refDate.getTime() <= weekBounds.end) {
          resueltosSemanaActual++;
        }
      }

      const start = parseFlexibleDate(item.fechaSiniestro) || parseFlexibleDate(item.fechaCarga);
      const end = parseFlexibleDate(item.fechaResolucion);
      if (start && end) {
        const diffDays = Math.max(0, (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        sumDays += diffDays;
        countDays++;
      }
    } else {
      pendientesTotal++;
    }
  });

  const toTop5 = (obj) =>
    Object.entries(obj)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.label.localeCompare(b.label)))
      .slice(0, 5);

  return {
    total,
    pendientes: pendientesTotal,
    resueltos: {
      total: resueltosTotal,
      anioActual: resueltosAnioActual,
      mesActual: resueltosMesActual,
      semanaActual: resueltosSemanaActual
    },
    tasaResolucion: total > 0 ? Math.round((resueltosTotal / total) * 1000) / 10 : 0,
    promedioDiasResolucion: countDays > 0 ? Math.round((sumDays / countDays) * 10) / 10 : null,
    casosConTiempoMedido: countDays,
    sinNroDenuncia,
    topPatentes: toTop5(patentesMap),
    topConductores: toTop5(conductoresMap)
  };
}

// ============================================================================
// 8. CONFIGURACIÓN DE CONEXIÓN Y MODO DE EJEMPLO INTERACTIVO
// ============================================================================

function showInitialSetupState() {
  dom.setupBanner.classList.remove('hidden');
  dom.syncStatusText.textContent = 'Pendiente de conexión con Apps Script';
  state.siniestros = [];
  renderAll();
}

function saveConnectionConfig(url, key) {
  state.apiUrl = url;
  state.accessKey = key || '';
  state.isDemoMode = false;
  state.docsCacheByFolder.clear();
  state.fullFileCacheById.clear();

  localStorage.setItem(STORAGE_KEYS.API_URL, state.apiUrl);
  localStorage.setItem(STORAGE_KEYS.ACCESS_KEY, state.accessKey);
  localStorage.removeItem(STORAGE_KEYS.DEMO_MODE);
}

function openSettingsModal() {
  dom.inputApiUrl.value = state.apiUrl;
  dom.inputAccessKey.value = state.accessKey;
  dom.settingsModalBackdrop.classList.remove('hidden');
  setTimeout(() => dom.inputApiUrl.focus(), 40);
}

function closeSettingsModal() {
  dom.settingsModalBackdrop.classList.add('hidden');
}

function activateDemoMode(notify = true) {
  state.isDemoMode = true;
  localStorage.setItem(STORAGE_KEYS.DEMO_MODE, '1');
  dom.setupBanner.classList.add('hidden');
  dom.folderWarningBanner.classList.add('hidden');
  dom.demoBadgeBtn.classList.remove('hidden');
  dom.syncStatusText.textContent = 'Vista previa local con datos de ejemplo';

  state.siniestros = buildDemoSiniestros();
  renderAll();
  if (notify) {
    showToast('Datos de ejemplo cargados para explorar la interfaz');
  }
}

function buildDemoSiniestros() {
  const now = new Date();
  const isoDayOffset = (daysAgo) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 10, 20, 0);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return {
      dateOnly: `${yyyy}-${mm}-${dd}`,
      isoFull: d.toISOString()
    };
  };

  return [
    {
      id: 'SIN-20261212-A8F12',
      fechaSiniestro: isoDayOffset(2).dateOnly,
      fechaCarga: isoDayOffset(1).isoFull,
      patentePropia: 'AH 980 HN',
      conductor: 'PEREZ',
      patenteTercero: 'AF 412 LK',
      tercero: 'Gómez, Martín Alejandro',
      seguroTercero: 'Federación Patronal',
      breveRelato:
        'Circulando por Av. Circunvalación a velocidad reglamentaria, al reducir la marcha por congestión en el carril derecho, el vehículo tercero (AF 412 LK) impacta desde atrás contra el paragolpes trasero de la unidad propia. Sin lesionados. Se intercambiaron datos y fotografías en el lugar.',
      estado: 'Pendiente',
      nroDenuncia: '',
      folderId: 'demo-folder-1',
      folderUrl: '',
      fechaResolucion: ''
    },
    {
      id: 'SIN-20261209-C3D91',
      fechaSiniestro: isoDayOffset(5).dateOnly,
      fechaCarga: isoDayOffset(4).isoFull,
      patentePropia: 'AF 210 RT',
      conductor: 'FERNANDEZ',
      patenteTercero: 'AD 889 QP',
      tercero: 'Sánchez, Valeria Soledad',
      seguroTercero: 'La Segunda',
      breveRelato:
        'Durante maniobra de giro habilitado en intersección de Ruta 9 y acceso industrial, el automóvil tercero intentó sobrepaso por la derecha rozando el guardabarros delantero derecho del camión.',
      estado: 'Resuelto',
      nroDenuncia: '2026-884190',
      folderId: 'demo-folder-2',
      folderUrl: '',
      fechaResolucion: isoDayOffset(1).isoFull
    },
    {
      id: 'SIN-20261128-B7E04',
      fechaSiniestro: isoDayOffset(16).dateOnly,
      fechaCarga: isoDayOffset(15).isoFull,
      patentePropia: 'AH 980 HN',
      conductor: 'PEREZ',
      patenteTercero: 'AB 731 MN',
      tercero: 'Quiroga, Esteban Raúl',
      seguroTercero: 'Sancor Seguros',
      breveRelato:
        'Con la unidad detenida en playa de descarga aguardando turno, una camioneta tercera retrocedió sin advertir la posición del camión golpeando la óptica delantera izquierda.',
      estado: 'Resuelto',
      nroDenuncia: '2026-871004',
      folderId: 'demo-folder-3',
      folderUrl: '',
      fechaResolucion: isoDayOffset(9).isoFull
    },
    {
      id: 'SIN-20261119-E9A22',
      fechaSiniestro: isoDayOffset(25).dateOnly,
      fechaCarga: isoDayOffset(24).isoFull,
      patentePropia: 'AE 540 ZZ',
      conductor: 'RODRIGUEZ',
      patenteTercero: 'AC 102 VB',
      tercero: 'Ledesma, Carlos Alberto',
      seguroTercero: 'Seguros Rivadavia',
      breveRelato:
        'En rotonda de acceso norte, el vehículo tercero ingresó sin ceder prioridad de paso produciéndose roce lateral menor sobre el lateral izquierdo del semirremolque.',
      estado: 'Pendiente',
      nroDenuncia: '',
      folderId: 'demo-folder-4',
      folderUrl: '',
      fechaResolucion: ''
    },
    {
      id: 'SIN-20261014-F1B55',
      fechaSiniestro: isoDayOffset(55).dateOnly,
      fechaCarga: isoDayOffset(54).isoFull,
      patentePropia: 'AF 210 RT',
      conductor: 'MORALES',
      patenteTercero: 'AC 442 TR / AA 910 KL',
      tercero: 'Benítez, Laura',
      seguroTercero: 'San Cristóbal',
      breveRelato:
        'Frenada brusca en cadena sobre autopista bajo lluvia intensa. El vehículo tercero colisionó con otro rodado previo y alcanzó levemente el paragolpes posterior del camión.',
      estado: 'Resuelto',
      nroDenuncia: '2026-812340',
      folderId: 'demo-folder-5',
      folderUrl: '',
      fechaResolucion: isoDayOffset(43).isoFull
    }
  ];
}

function simulateDemoSync() {
  state.syncing = true;
  dom.btnSyncDrive.classList.add('is-spinning');
  dom.btnSyncDrive.disabled = true;
  dom.btnSyncDriveLabel.textContent = 'Sincronizando...';

  setTimeout(() => {
    state.syncing = false;
    dom.btnSyncDrive.classList.remove('is-spinning');
    dom.btnSyncDrive.disabled = false;
    dom.btnSyncDriveLabel.textContent = 'Sincronizar Drive';
    showToast('Modo ejemplo: conectá tu URL de Apps Script para escanear tu Google Drive real');
  }, 650);
}

function buildDemoDocumentation(caseItem) {
  const folderLabel = `${caseItem.patentePropia}, ${formatDateDisplay(caseItem.fechaSiniestro).replace(/\//g, '-')}, ${caseItem.conductor}`;
  const sampleTitles = [
    '01_vista_general_lugar.png',
    '02_detalle_paragolpes.png',
    '03_licencia_y_cedula_tercero.png'
  ];

  const images = sampleTitles.map((name, i) => {
    const svgUrl = createDemoPhotoSvg(name, caseItem.patentePropia, i);
    return {
      id: `demo-img-${i}`,
      name,
      mimeType: 'image/png',
      kind: 'image',
      sizeBytes: 420000 + i * 115000,
      viewUrl: '#',
      downloadUrl: svgUrl,
      thumbnailDataUrl: svgUrl,
      fullDataUrl: svgUrl
    };
  });

  return {
    folderName: folderLabel,
    files: [
      {
        id: 'demo-pdf-1',
        name: `${folderLabel}.pdf`,
        mimeType: 'application/pdf',
        kind: 'pdf',
        sizeBytes: 318400,
        viewUrl: '#',
        downloadUrl: createPlaceholderSvgDataUrl(`${folderLabel}.pdf`)
      },
      ...images
    ]
  };
}

// ============================================================================
// 9. UTILIDADES DE FORMATO, FECHAS Y SEGURIDAD HTML
// ============================================================================

function parseFlexibleDate(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function formatDateDisplay(val) {
  if (!val) return '—';
  const s = String(val).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const d = parseFlexibleDate(s);
  if (!d) return s;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function formatDateTimeDisplay(val) {
  const d = parseFlexibleDate(val);
  if (!d) return val || '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatDateTimeShort(val) {
  const d = parseFlexibleDate(val);
  if (!d) return formatDateDisplay(val);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTimeOnly(dateObj) {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDecimal(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(1).replace('.', ',');
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!b) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function getLocalWeekBounds(now) {
  const day = now.getDay(); // 0=Dom..6=Sáb
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday, 0, 0, 0, 0);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 23, 59, 59, 999);
  return { start: monday.getTime(), end: sunday.getTime() };
}

function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function showToast(message, isError = false) {
  const toast = document.createElement('div');
  toast.className = `toast ${isError ? 'toast-error' : ''}`;
  toast.textContent = message;
  dom.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'opacity 200ms ease, transform 200ms ease';
    setTimeout(() => toast.remove(), 220);
  }, 3600);
}

function triggerDataUrlDownload(url, fileName) {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function createPlaceholderSvgDataUrl(label) {
  const safe = escapeHtml(label || 'Imagen');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
    <rect width="480" height="360" fill="#F5F5F7"/>
    <text x="240" y="180" text-anchor="middle" font-family="Inter, sans-serif" font-size="15" fill="#86868B">${safe}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function createDemoPhotoSvg(title, plate, variantIndex) {
  const palettes = [
    ['#F5F5F7', '#E5E5EA', '#1D1D1F'],
    ['#F2F4F8', '#DCE3EE', '#1D1D1F'],
    ['#F6F5F2', '#E6E2D8', '#1D1D1F']
  ];
  const [bg, stroke, ink] = palettes[variantIndex % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
    <rect width="800" height="600" fill="${bg}"/>
    <rect x="48" y="48" width="704" height="504" rx="20" fill="#FFFFFF" stroke="${stroke}" stroke-width="2"/>
    <text x="400" y="270" text-anchor="middle" font-family="Inter, -apple-system, sans-serif" font-size="24" font-weight="600" fill="${ink}">${escapeHtml(plate)}</text>
    <text x="400" y="312" text-anchor="middle" font-family="Inter, -apple-system, sans-serif" font-size="16" fill="#86868B">${escapeHtml(title)}</text>
    <text x="400" y="346" text-anchor="middle" font-family="Inter, -apple-system, sans-serif" font-size="13" fill="#A1A1A6">Vista previa de documentación (.png)</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}
