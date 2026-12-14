/**
 * ============================================================================
 * SISTEMA DE GESTIÓN Y SEGUIMIENTO DE SINIESTROS VEHICULARES — BACKEND API
 * ============================================================================
 * Plataforma: Google Apps Script (Web App REST JSON + Trigger Automático)
 * Fuentes:    Google Drive (Carpetas + OCR PDF nativo) <-> Google Sheets
 *
 * REQUISITO PREVIO EN APPS SCRIPT:
 *   En el editor de Apps Script -> panel izquierdo "Servicios (+)" ->
 *   seleccionar "Drive API" (funciona tanto con v3 como con v2) -> "Agregar".
 * ============================================================================
 */

const CONFIG = {
  // ID de la carpeta raíz de Google Drive donde se suben las subcarpetas de siniestros.
  // Ejemplo de URL: https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz
  // El ID es la cadena posterior a /folders/
  ROOT_FOLDER_ID: 'PEGAR_AQUI_ID_CARPETA_RAIZ_DRIVE',

  // Opcional: ID de la Google Sheet. Si este script se crea desde la propia planilla
  // (Extensiones -> Apps Script), podés dejarlo vacío ('') y tomará la hoja activa.
  SPREADSHEET_ID: '',

  // Opcional: Clave de acceso personal para proteger la API si se desea.
  // Si se deja vacía (''), no requiere clave. Si se define (ej. 'mi-clave-2026'),
  // deberá ingresarse la misma clave en el panel de conexión del Frontend.
  ACCESS_KEY: '',

  // Nombres de las pestañas en Google Sheets
  SHEET_SINIESTROS: 'SINIESTROS',
  SHEET_LOGS: 'LOGS',

  // Zona horaria operativa
  TIMEZONE: 'America/Argentina/Buenos_Aires',

  // Idioma preferido para el OCR nativo de Google Drive
  OCR_LANGUAGE: 'es',

  // Presupuesto máximo de ejecución por corrida de sincronización (4.5 min en ms)
  // para evitar cortes abruptos del límite de 6 minutos de Apps Script.
  MAX_SYNC_RUNTIME_MS: 270000,

  // Cantidad máxima de miniaturas inline enviadas de una sola vez en la galería
  MAX_INLINE_THUMBNAILS: 24,

  // Tamaño máximo de archivo para descarga/previsualización en base64 vía API (12 MB)
  MAX_BASE64_FILE_BYTES: 12 * 1024 * 1024
};

/**
 * Esquema exacto de columnas de la hoja SINIESTROS (14 columnas: A..N)
 */
const SINIESTROS_HEADERS = [
  'ID',
  'FECHA_SINIESTRO',
  'FECHA_CARGA',
  'PATENTE_PROPIA',
  'CONDUCTOR',
  'PATENTE_TERCERO',
  'TERCERO',
  'SEGURO_TERCERO',
  'BREVE_RELATO',
  'ESTADO',
  'NRO_DENUNCIA',
  'FOLDER_ID',
  'FOLDER_URL',
  'FECHA_RESOLUCION'
];

const LOGS_HEADERS = [
  'TIMESTAMP',
  'NIVEL',
  'ACCION',
  'REFERENCIA',
  'DETALLE'
];

// ============================================================================
// 1. ENDPOINTS HTTP (WEB APP REST API)
// ============================================================================

/**
 * Endpoint GET:
 *   ?action=init                             -> Verifica conexión e inicializa hojas
 *   ?action=list                             -> Devuelve todos los siniestros + métricas calculadas
 *   ?action=files&folderId=XXXX              -> Lista archivos (.png / imágenes / .pdf) bajo demanda
 *   ?action=fileContent&fileId=XXXX&thumb=0  -> Devuelve contenido base64 para lightbox / PDF privado
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    assertAuthorized_(params.key || '');

    const action = String(params.action || 'list').trim();

    switch (action) {
      case 'init': {
        ensureSheetsStructure_();
        return jsonResponse_({
          ok: true,
          message: 'Estructura verificada correctamente.',
          configuredFolder: isRootFolderConfigured_()
        });
      }

      case 'list': {
        const siniestros = getAllSiniestros_();
        const metrics = computeMetrics_(siniestros);
        return jsonResponse_({
          ok: true,
          configuredFolder: isRootFolderConfigured_(),
          serverTime: formatIsoNow_(),
          siniestros: siniestros,
          metrics: metrics
        });
      }

      case 'files': {
        const folderId = String(params.folderId || '').trim();
        if (!folderId) {
          throw new Error('Falta el parámetro obligatorio folderId.');
        }
        const documentation = getFolderDocumentation_(folderId);
        return jsonResponse_({
          ok: true,
          folderId: folderId,
          files: documentation.files,
          folderUrl: documentation.folderUrl,
          folderName: documentation.folderName
        });
      }

      case 'fileContent': {
        const fileId = String(params.fileId || '').trim();
        const onlyThumb = String(params.thumb || '0') === '1';
        if (!fileId) {
          throw new Error('Falta el parámetro obligatorio fileId.');
        }
        const payload = getFileBase64Payload_(fileId, onlyThumb);
        return jsonResponse_({
          ok: true,
          file: payload
        });
      }

      default:
        throw new Error('Acción GET no reconocida: ' + action);
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

/**
 * Endpoint POST:
 * Nota CORS para GitHub Pages: Enviar con Content-Type: text/plain;charset=utf-8
 * para evitar preflight OPTIONS en Google Apps Script.
 *
 * Acciones soportadas en el body JSON:
 *   { "action": "sync" }
 *   { "action": "updateCase", "id": "SIN-...", "nroDenuncia": "...", "estado": "Pendiente"|"Resuelto" }
 */
function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);
    const queryKey = (e && e.parameter && e.parameter.key) ? e.parameter.key : '';
    assertAuthorized_(body.key || queryKey || '');

    const action = String(body.action || '').trim();

    switch (action) {
      case 'sync': {
        const syncResult = syncDriveFolders_('SYNC_MANUAL');
        const siniestros = getAllSiniestros_();
        const metrics = computeMetrics_(siniestros);
        return jsonResponse_({
          ok: true,
          sync: syncResult,
          siniestros: siniestros,
          metrics: metrics,
          serverTime: formatIsoNow_()
        });
      }

      case 'updateCase': {
        const id = String(body.id || '').trim();
        if (!id) {
          throw new Error('Falta el ID del siniestro a actualizar.');
        }
        const updated = updateCaseFields_(id, {
          nroDenuncia: body.nroDenuncia,
          estado: body.estado
        });
        const siniestros = getAllSiniestros_();
        const metrics = computeMetrics_(siniestros);
        return jsonResponse_({
          ok: true,
          updated: updated,
          siniestros: siniestros,
          metrics: metrics,
          serverTime: formatIsoNow_()
        });
      }

      default:
        throw new Error('Acción POST no reconocida: ' + action);
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

// ============================================================================
// 2. TRIGGER AUTOMÁTICO Y CONFIGURACIÓN INICIAL
// ============================================================================

/**
 * Función para ejecutar manualmente una vez desde el editor de Apps Script
 * para crear las hojas SINIESTROS y LOGS con su formato e instalar el Trigger
 * automático cada 5 minutos.
 */
function configurarSistemaCompleto() {
  ensureSheetsStructure_();
  instalarTriggerAutomatico();
  writeLog_('INFO', 'INIT', 'SISTEMA', 'Estructura de hojas e instalación de trigger completadas.');
}

/**
 * Instala (sin duplicar) un Trigger basado en tiempo que ejecuta
 * ejecutarSincronizacionProgramada cada 5 minutos.
 */
function instalarTriggerAutomatico() {
  const handlerName = 'ejecutarSincronizacionProgramada';
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === handlerName) {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger(handlerName)
    .timeBased()
    .everyMinutes(5)
    .create();
}

/**
 * Punto de entrada para el Trigger automático cada 5-10 minutos.
 */
function ejecutarSincronizacionProgramada() {
  try {
    if (!isRootFolderConfigured_()) {
      return;
    }
    syncDriveFolders_('SYNC_TRIGGER');
  } catch (err) {
    writeLog_('ERROR', 'SYNC_TRIGGER', 'GLOBAL', err && err.message ? err.message : String(err));
  }
}

// ============================================================================
// 3. SINCRONIZACIÓN DRIVE -> OCR PDF -> GOOGLE SHEETS
// ============================================================================

/**
 * Escanea la carpeta raíz de Google Drive buscando subcarpetas de siniestros
 * cuyo FOLDER_ID aún no esté registrado en la hoja SINIESTROS.
 */
function syncDriveFolders_(originTag) {
  const startTime = Date.now();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) {
    throw new Error('Ya hay una sincronización en curso. Intentá nuevamente en unos segundos.');
  }

  try {
    if (!isRootFolderConfigured_()) {
      throw new Error(
        'Falta configurar CONFIG.ROOT_FOLDER_ID en Code.gs con el ID de la carpeta raíz de Siniestros en Google Drive.'
      );
    }

    assertDriveAdvancedServiceEnabled_();

    const ss = getSpreadsheet_();
    const sheet = ensureSheetsStructure_(ss).siniestrosSheet;

    const existingFolderIds = getRegisteredFolderIds_(sheet);
    let rootFolder;
    try {
      rootFolder = DriveApp.getFolderById(getRootFolderId_());
    } catch (e) {
      throw new Error('No se pudo acceder a la carpeta raíz de Drive. Verificá ROOT_FOLDER_ID y permisos.');
    }

    const subFoldersIterator = rootFolder.getFolders();
    const pendingFolders = [];

    while (subFoldersIterator.hasNext()) {
      const subFolder = subFoldersIterator.next();
      if (subFolder.isTrashed()) continue;
      const fId = subFolder.getId();
      if (!existingFolderIds.has(fId)) {
        pendingFolders.push(subFolder);
      }
    }

    // Ordenar por fecha de creación ascendente para registrar en orden natural
    pendingFolders.sort(function(a, b) {
      return a.getDateCreated().getTime() - b.getDateCreated().getTime();
    });

    const summary = {
      scannedNew: pendingFolders.length,
      imported: 0,
      skipped: 0,
      errors: [],
      partialDueToTimeLimit: false
    };

    for (let i = 0; i < pendingFolders.length; i++) {
      if (Date.now() - startTime > CONFIG.MAX_SYNC_RUNTIME_MS) {
        summary.partialDueToTimeLimit = true;
        writeLog_(
          'WARN',
          originTag || 'SYNC',
          'LIMITE_TIEMPO',
          'Corte preventivo por límite de tiempo de Apps Script. Las carpetas restantes se procesarán en la siguiente corrida.'
        );
        break;
      }

      const folder = pendingFolders[i];
      const folderName = folder.getName().trim();
      const folderId = folder.getId();
      const folderUrl = folder.getUrl();

      try {
        const folderMeta = parseFolderName_(folderName);
        if (!folderMeta.valid) {
          summary.skipped++;
          const msg = 'Nomenclatura de carpeta inválida (esperado "PATENTE, FECHA, APELLIDO"): ' + folderName;
          summary.errors.push({ folder: folderName, reason: msg });
          writeLog_('WARN', originTag || 'SYNC', folderName, msg);
          continue;
        }

        const pdfFile = findMainPdfInFolder_(folder, folderName, folderMeta);
        if (!pdfFile) {
          summary.skipped++;
          const msg = 'No se encontró el archivo PDF del informe dentro de la carpeta: ' + folderName;
          summary.errors.push({ folder: folderName, reason: msg });
          writeLog_('WARN', originTag || 'SYNC', folderName, msg);
          continue;
        }

        const extractedText = extractTextFromPdfOcr_(pdfFile.getId());
        const parsedPdf = parsePdfSiniestroText_(extractedText, folderMeta);

        const nowIso = formatIsoNow_();
        const uniqueId = generateSiniestroId_(folderMeta.fechaIso);

        const newRow = [
          uniqueId,                          // 1. ID
          folderMeta.fechaIso,               // 2. FECHA_SINIESTRO (YYYY-MM-DD)
          nowIso,                            // 3. FECHA_CARGA (ISO timestamp)
          parsedPdf.patentePropia,           // 4. PATENTE_PROPIA
          parsedPdf.conductor,               // 5. CONDUCTOR
          parsedPdf.patenteTercero,          // 6. PATENTE_TERCERO
          parsedPdf.tercero,                 // 7. TERCERO
          parsedPdf.seguroTercero,           // 8. SEGURO_TERCERO
          parsedPdf.breveRelato,             // 9. BREVE_RELATO
          'Pendiente',                       // 10. ESTADO
          '',                                // 11. NRO_DENUNCIA (vacío por defecto)
          folderId,                          // 12. FOLDER_ID
          folderUrl,                         // 13. FOLDER_URL
          ''                                 // 14. FECHA_RESOLUCION
        ];

        sheet.appendRow(newRow);
        existingFolderIds.add(folderId);
        summary.imported++;

        writeLog_(
          'INFO',
          originTag || 'SYNC',
          uniqueId,
          'Registrado desde "' + folderName + '" (PDF: ' + pdfFile.getName() + ').'
        );
      } catch (folderErr) {
        const reason = folderErr && folderErr.message ? folderErr.message : String(folderErr);
        summary.errors.push({ folder: folderName, reason: reason });
        writeLog_('ERROR', originTag || 'SYNC', folderName, reason);
      }
    }

    SpreadsheetApp.flush();
    return summary;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Parsea el nombre de la subcarpeta respetando el formato:
 *   "PATENTE, FECHA, APELLIDO DEL CONDUCTOR"
 * Ejemplo:
 *   "AH 980 HN, 10-12-2026, PEREZ"
 */
function parseFolderName_(folderName) {
  const cleanName = String(folderName || '').trim();
  if (!cleanName) {
    return { valid: false };
  }

  // Separación principal por coma (con tolerancia a ';' si ocurriera un error de tipeo)
  let parts = cleanName.split(',').map(function(p) { return p.trim(); }).filter(Boolean);
  if (parts.length < 3 && cleanName.indexOf(';') !== -1) {
    parts = cleanName.split(';').map(function(p) { return p.trim(); }).filter(Boolean);
  }

  if (parts.length < 3) {
    return { valid: false };
  }

  const rawPatente = parts[0];
  const rawFecha = parts[1];
  const rawConductor = parts.slice(2).join(' ').trim();

  const fechaIso = parseFlexibleDateToIso_(rawFecha);
  if (!fechaIso) {
    return { valid: false };
  }

  const patenteNormalized = normalizePatente_(rawPatente);
  const conductorNormalized = cleanPersonName_(rawConductor).toUpperCase();

  if (!patenteNormalized || !conductorNormalized) {
    return { valid: false };
  }

  return {
    valid: true,
    patente: patenteNormalized,
    fechaRaw: rawFecha,
    fechaIso: fechaIso,
    conductor: conductorNormalized
  };
}

/**
 * Busca el PDF principal del siniestro dentro de la subcarpeta.
 * Prioriza coincidencia exacta con "PATENTE, FECHA, APELLIDO.pdf".
 */
function findMainPdfInFolder_(folder, folderName, folderMeta) {
  const files = folder.getFiles();
  const pdfCandidates = [];

  const targetBaseNorm = normalizeComparisonKey_(folderName);
  const targetPlateCompact = folderMeta.patente.replace(/\s+/g, '').toLowerCase();
  const targetDriverNorm = normalizeComparisonKey_(folderMeta.conductor);

  while (files.hasNext()) {
    const file = files.next();
    if (file.isTrashed()) continue;

    const name = file.getName();
    const mime = String(file.getMimeType() || '').toLowerCase();
    const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
    if (!isPdf) continue;

    const baseName = name.replace(/\.pdf$/i, '').trim();
    const baseNorm = normalizeComparisonKey_(baseName);
    const baseCompact = baseNorm.replace(/\s+/g, '');

    let score = 10;
    if (baseNorm === targetBaseNorm) {
      score = 100;
    } else if (baseCompact.indexOf(targetPlateCompact) !== -1 && baseNorm.indexOf(targetDriverNorm) !== -1) {
      score = 80;
    } else if (baseCompact.indexOf(targetPlateCompact) !== -1) {
      score = 60;
    }

    pdfCandidates.push({
      file: file,
      score: score,
      size: file.getSize()
    });
  }

  if (pdfCandidates.length === 0) {
    return null;
  }

  pdfCandidates.sort(function(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return b.size - a.size;
  });

  return pdfCandidates[0].file;
}

/**
 * Convierte temporalmente el PDF a un Google Doc utilizando el OCR nativo
 * de Google Drive API (compatible automáticamente con Drive API v3 y v2),
 * extrae el texto plano y elimina el documento temporal.
 */
function extractTextFromPdfOcr_(pdfFileId) {
  assertDriveAdvancedServiceEnabled_();

  const tempTitle = '_TEMP_OCR_SINIESTRO_' + pdfFileId + '_' + Date.now();
  let tempDocId = null;

  try {
    let copiedFile = null;

    // Detección dinámica entre Drive Advanced Service v3 y v2
    const isDriveV3 = (typeof Drive.Files.create === 'function' && typeof Drive.Files.insert !== 'function');

    if (isDriveV3) {
      copiedFile = Drive.Files.copy(
        {
          name: tempTitle,
          mimeType: 'application/vnd.google-apps.document'
        },
        pdfFileId,
        {
          ocrLanguage: CONFIG.OCR_LANGUAGE,
          supportsAllDrives: true
        }
      );
    } else {
      copiedFile = Drive.Files.copy(
        {
          title: tempTitle,
          mimeType: 'application/vnd.google-apps.document'
        },
        pdfFileId,
        {
          convert: true,
          ocr: true,
          ocrLanguage: CONFIG.OCR_LANGUAGE,
          supportsAllDrives: true
        }
      );
    }

    if (!copiedFile || !copiedFile.id) {
      throw new Error('La conversión OCR de Google Drive no devolvió un documento válido.');
    }

    tempDocId = copiedFile.id;
    const doc = DocumentApp.openById(tempDocId);
    const plainText = doc.getBody().getText();
    return String(plainText || '');
  } finally {
    if (tempDocId) {
      try {
        Drive.Files.remove(tempDocId, { supportsAllDrives: true });
      } catch (removeErr1) {
        try {
          Drive.Files.remove(tempDocId);
        } catch (removeErr2) {
          try {
            DriveApp.getFileById(tempDocId).setTrashed(true);
          } catch (trashErr) {
            // Silencioso si ya fue eliminado
          }
        }
      }
    }
  }
}

// ============================================================================
// 4. MOTOR DE PARSEO TOLERANTE DE INFORMES PDF DE SINIESTROS
// ============================================================================

/**
 * Extrae únicamente los campos clave requeridos del informe PDF:
 *   - Patente propia
 *   - Patente/s del tercero
 *   - Apellido del conductor propio
 *   - Apellido/nombre del tercero
 *   - Compañía de seguro del tercero
 *   - Breve relato del siniestro
 */
function parsePdfSiniestroText_(rawText, folderMeta) {
  const fallbackMeta = folderMeta || { patente: '', conductor: '' };
  const normalizedText = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!normalizedText) {
    return {
      patentePropia: fallbackMeta.patente || 'Sin datos',
      conductor: fallbackMeta.conductor || 'Sin datos',
      patenteTercero: 'Sin datos',
      tercero: 'Sin datos',
      seguroTercero: 'Sin datos',
      breveRelato: 'No se pudo extraer texto legible del PDF.'
    };
  }

  const sections = splitReportSections_(normalizedText);

  // 1. PATENTE PROPIA
  let rawPatentePropia = extractFirstMatch_(normalizedText, [
    /(?:patente|dominio)\s+(?:propia|propio|del\s+cami[oó]n|cami[oó]n|unidad|veh[ií]culo\s+propio|asegurado)\s*[:\-–]\s*([^\n]+)/i,
    /(?:unidad\s+propia|veh[ií]culo\s+propio|cami[oó]n)\s*[-–—]?\s*(?:patente|dominio)\s*[:\-–]\s*([^\n]+)/i
  ]);
  if (!rawPatentePropia && sections.propio) {
    rawPatentePropia = extractLabelValueFromBlock_(sections.propio, [
      /(?:^|\n)\s*(?:patente|dominio)(?:\s+veh[ií]culo|\s+unidad)?\s*[:\-–]\s*([^\n]+)/i
    ]);
  }
  const platesInOwnCandidate = extractArgentinePlates_(rawPatentePropia || '');
  const patentePropia = platesInOwnCandidate.length > 0
    ? platesInOwnCandidate[0]
    : (fallbackMeta.patente || normalizePatente_(rawPatentePropia) || 'Sin datos');

  // 2. APELLIDO DEL CONDUCTOR PROPIO
  let rawConductor = extractFirstMatch_(normalizedText, [
    /(?:apellido(?:\s+y\s+nombre)?\s+(?:del\s+)?(?:conductor|chofer)(?:\s+propio)?|conductor\s+propio|chofer(?:\s+propio)?)\s*[:\-–]\s*([^\n]+)/i
  ]);
  if (!rawConductor && sections.propio) {
    rawConductor = extractLabelValueFromBlock_(sections.propio, [
      /(?:^|\n)\s*(?:conductor|chofer|apellido\s+y\s+nombre|nombre\s+y\s+apellido|apellido\s+del\s+conductor)\s*[:\-–]\s*([^\n]+)/i
    ]);
  }
  const cleanedConductor = cleanExtractedField_(rawConductor, [
    /\b(?:dni|cuil|licencia|registro|tel[eé]fono|celular|edad|domicilio)\b.*$/i
  ]);
  // Si la carpeta ya define el apellido del conductor y el PDF no aporta uno más claro, priorizamos consistencia
  const conductor = fallbackMeta.conductor
    ? fallbackMeta.conductor
    : (cleanedConductor ? cleanedConductor.toUpperCase() : 'Sin datos');

  // 3. PATENTE/S DEL TERCERO
  let rawPatenteTercero = extractFirstMatch_(normalizedText, [
    /(?:patente(?:s)?|dominio(?:s)?)\s+(?:del\s+|de\s+los\s+)?(?:veh[ií]culo(?:s)?\s+)?tercero(?:s)?\s*[:\-–]\s*([^\n]+)/i,
    /veh[ií]culo\s+tercero[^\n]{0,40}?(?:patente|dominio)\s*[:\-–]\s*([^\n]+)/i
  ]);
  if (!rawPatenteTercero && sections.tercero) {
    rawPatenteTercero = extractLabelValueFromBlock_(sections.tercero, [
      /(?:^|\n)\s*(?:patente(?:s)?|dominio(?:s)?)(?:\s+del\s+veh[ií]culo|\s+tercero)?\s*[:\-–]\s*([^\n]+)/i
    ]);
  }

  let thirdPartyPlates = extractArgentinePlates_(rawPatenteTercero || '');
  if (thirdPartyPlates.length === 0 && sections.tercero) {
    thirdPartyPlates = extractArgentinePlates_(sections.tercero);
  }
  if (thirdPartyPlates.length === 0) {
    // Último recurso: buscar todas las patentes del texto que sean distintas de la propia
    thirdPartyPlates = extractArgentinePlates_(normalizedText);
  }

  const ownPlateKey = patentePropia.replace(/\s+/g, '').toUpperCase();
  thirdPartyPlates = thirdPartyPlates.filter(function(plate) {
    return plate.replace(/\s+/g, '').toUpperCase() !== ownPlateKey;
  });

  let patenteTercero = 'Sin datos';
  if (thirdPartyPlates.length > 0) {
    patenteTercero = thirdPartyPlates.join(' / ');
  } else if (rawPatenteTercero) {
    const cleanedRawThirdPlate = cleanExtractedField_(rawPatenteTercero, [
      /\b(?:marca|modelo|color|aseguradora|seguro|compa[ñn][ií]a|conductor)\b.*$/i
    ]);
    if (cleanedRawThirdPlate && !isNegativePlaceholder_(cleanedRawThirdPlate)) {
      patenteTercero = cleanedRawThirdPlate.toUpperCase();
    }
  }

  // 4. APELLIDO / NOMBRE DEL TERCERO
  let rawTercero = extractFirstMatch_(normalizedText, [
    /(?:apellido\s+y\s+nombre|nombre\s+y\s+apellido|conductor|titular|propietario)\s+(?:del\s+)?tercero\s*[:\-–]\s*([^\n]+)/i,
    /(?:^|\n)\s*tercero(?:\s+involucrado|\s+conductor)?\s*[:\-–]\s*([^\n]+)/i
  ]);

  if ((!rawTercero || isSectionHeaderNoise_(rawTercero)) && sections.tercero) {
    const apellidoOnly = extractLabelValueFromBlock_(sections.tercero, [
      /(?:^|\n)\s*apellido(?:s)?\s*[:\-–]\s*([^\n]+)/i
    ]);
    const nombreOnly = extractLabelValueFromBlock_(sections.tercero, [
      /(?:^|\n)\s*nombre(?:s)?\s*[:\-–]\s*([^\n]+)/i
    ]);

    if (apellidoOnly && nombreOnly && !/apellido/i.test(nombreOnly)) {
      rawTercero = cleanPersonName_(apellidoOnly) + ', ' + cleanPersonName_(nombreOnly);
    } else {
      rawTercero = extractLabelValueFromBlock_(sections.tercero, [
        /(?:^|\n)\s*(?:apellido\s+y\s+nombre|nombre\s+y\s+apellido|conductor|titular|nombre\s+completo|apellido(?:s)?|nombre(?:s)?)\s*[:\-–]\s*([^\n]+)/i
      ]);
    }
  }

  let tercero = cleanExtractedField_(rawTercero, [
    /\b(?:dni|documento|cuil|licencia|tel[eé]fono|celular|domicilio|patente|dominio|seguro|aseguradora)\b.*$/i
  ]);
  if (!tercero || isNegativePlaceholder_(tercero) || isSectionHeaderNoise_(tercero)) {
    tercero = 'Sin datos';
  }

  // 5. COMPAÑÍA DE SEGURO DEL TERCERO
  let rawSeguro = extractFirstMatch_(normalizedText, [
    /(?:compa[ñn][ií]a\s+(?:de\s+)?seguro(?:s)?|aseguradora|c[ií]a\.?\s*(?:de\s+)?seguro(?:s)?|seguro(?:s)?)\s+(?:del\s+)?tercero\s*[:\-–]\s*([^\n]+)/i
  ]);

  if (!rawSeguro && sections.tercero) {
    rawSeguro = extractLabelValueFromBlock_(sections.tercero, [
      /(?:^|\n)\s*(?:compa[ñn][ií]a(?:\s+de\s+seguros?)?|aseguradora|c[ií]a\.?\s*(?:de\s+)?seguros?|seguro(?:s)?)\s*[:\-–]\s*([^\n]+)/i
    ]);
  }

  let seguroTercero = cleanExtractedField_(rawSeguro, [
    /\s*[\(\-–—\/,;]\s*(?:p[oó]liza|nro\.?\s*de\s*p[oó]liza|n[°º]\s*p[oó]liza|siniestro|denuncia)\b.*$/i,
    /\b(?:p[oó]liza\s*(?:n[°º]|nro\.?)?\s*[:#]?\s*[a-z0-9\-\/]+).*$/i
  ]);

  if (!seguroTercero && sections.tercero) {
    seguroTercero = detectKnownArgentineInsurer_(sections.tercero);
  }

  if (!seguroTercero || isNegativePlaceholder_(seguroTercero)) {
    seguroTercero = 'Sin datos';
  }

  // 6. BREVE RELATO DEL SINIESTRO
  const breveRelato = extractBreveRelato_(normalizedText, sections.relato);

  return {
    patentePropia: patentePropia,
    conductor: conductor,
    patenteTercero: patenteTercero,
    tercero: tercero,
    seguroTercero: seguroTercero,
    breveRelato: breveRelato
  };
}

/**
 * Divide el texto OCR en bloques lógicos (propio, tercero, relato) cuando el
 * informe contiene encabezados de sección.
 */
function splitReportSections_(text) {
  const lines = text.split('\n');
  let current = 'general';
  const buckets = {
    general: [],
    propio: [],
    tercero: [],
    relato: [],
    otros: []
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      buckets[current].push('');
      continue;
    }

    const isShortHeading = line.length <= 75 && !/[:]\s*\S+/.test(line);

    if (
      isShortHeading &&
      /(?:datos\s+del\s+tercero|veh[ií]culo\s+tercero|tercero(?:s)?\s+involucrado(?:s)?|informaci[oó]n\s+del\s+tercero|^tercero\s*$)/i.test(line)
    ) {
      current = 'tercero';
      continue;
    }

    if (
      isShortHeading &&
      /(?:datos\s+(?:propios|del\s+asegurado|del\s+veh[ií]culo\s+propio|de\s+la\s+unidad|del\s+cami[oó]n)|veh[ií]culo\s+(?:propio|asegurado)|unidad\s+propia)/i.test(line)
    ) {
      current = 'propio';
      continue;
    }

    if (
      isShortHeading &&
      /(?:breve\s+relato|relato\s+del\s+(?:siniestro|hecho|accidente)|relato\s+de\s+los\s+hechos|descripci[oó]n\s+del\s+(?:siniestro|hecho|accidente)|mec[aá]nica\s+del\s+(?:siniestro|accidente)|^relato\s*$)/i.test(line)
    ) {
      current = 'relato';
      continue;
    }

    if (
      isShortHeading &&
      /(?:da[ñn]os\s+materiales|lesionados|testigos|documentaci[oó]n\s+adjunta|anexo\s+fotogr[aá]fico|fotograf[ií]as|croquis|firma\s+del)/i.test(line)
    ) {
      current = 'otros';
      continue;
    }

    buckets[current].push(line);
  }

  return {
    propio: buckets.propio.join('\n').trim(),
    tercero: buckets.tercero.join('\n').trim(),
    relato: buckets.relato.join('\n').trim()
  };
}

/**
 * Extrae el párrafo o bloque correspondiente al Breve Relato del Siniestro.
 */
function extractBreveRelato_(fullText, relatoSection) {
  let candidate = '';

  if (relatoSection && relatoSection.length >= 15) {
    candidate = relatoSection;
  } else {
    const relatoRegex = /(?:breve\s+relato(?:\s+del\s+siniestro|\s+de\s+los\s+hechos)?|relato\s+del\s+(?:siniestro|hecho|accidente|conductor)|relato\s+de\s+los\s+hechos|descripci[oó]n\s+del\s+(?:siniestro|hecho|accidente)|mec[aá]nica\s+del\s+(?:siniestro|accidente|hecho)|circunstancias\s+del\s+(?:siniestro|hecho)|\brelato)\s*[:\-–]?\s*\n?([\s\S]+?)(?=\n\s*(?:datos\s+del\s+tercero|veh[ií]culo\s+tercero|da[ñn]os|lesionados|testigos|documentaci[oó]n|fotograf[ií]as|anexo|croquis|firma|observaciones\s+legales|\d+\.\s+[A-ZÁÉÍÓÚÑ]{4,})|$)/i;
    const match = fullText.match(relatoRegex);
    if (match && match[1]) {
      candidate = match[1];
    }
  }

  if (!candidate) {
    return 'Sin relato extraído del PDF.';
  }

  // Limpiar saltos de línea artificiales propios del OCR manteniendo párrafos reales
  const cleaned = candidate
    .split(/\n{2,}/)
    .map(function(paragraph) {
      return paragraph
        .replace(/\n+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
    })
    .filter(function(p) {
      return p.length > 0 && !/^(?:p[aá]gina\s+\d+|\d+\s+de\s+\d+)$/i.test(p);
    })
    .join('\n\n')
    .trim();

  if (!cleaned) {
    return 'Sin relato extraído del PDF.';
  }

  return cleaned.length > 2500 ? cleaned.substring(0, 2497) + '...' : cleaned;
}

/**
 * Extrae todas las patentes argentinas válidas (Mercosur AA 123 BB y formato previo ABC 123)
 * presentes en un fragmento de texto, normalizadas y sin duplicados.
 */
function extractArgentinePlates_(text) {
  if (!text) return [];
  const source = String(text).toUpperCase();
  const found = [];
  const seen = new Set();

  // Formato Mercosur: AA 123 BB / AA123BB / AA-123-BB
  const mercosurRegex = /\b([A-Z]{2})[\s\-·]*(\d{3})[\s\-·]*([A-Z]{2})\b/g;
  let m;
  while ((m = mercosurRegex.exec(source)) !== null) {
    const formatted = m[1] + ' ' + m[2] + ' ' + m[3];
    const key = m[1] + m[2] + m[3];
    if (!seen.has(key)) {
      seen.add(key);
      found.push(formatted);
    }
  }

  // Formato tradicional: ABC 123 / ABC-123 / ABC123 (evitando falsos positivos como DNI/ISO/NRO)
  const excludedPrefixes = new Set(['DNI', 'NRO', 'NUM', 'TEL', 'CEL', 'LEY', 'ART', 'KMH', 'MES', 'DIA', 'DOC', 'PDF', 'PNG']);
  const legacyRegex = /\b([A-Z]{3})[\s\-·]?(\d{3})\b/g;
  while ((m = legacyRegex.exec(source)) !== null) {
    if (excludedPrefixes.has(m[1])) continue;
    const formatted = m[1] + ' ' + m[2];
    const key = m[1] + m[2];
    if (!seen.has(key)) {
      seen.add(key);
      found.push(formatted);
    }
  }

  return found;
}

/**
 * Reconocimiento auxiliar de aseguradoras argentinas habituales dentro del bloque del tercero.
 */
function detectKnownArgentineInsurer_(blockText) {
  if (!blockText) return '';
  const insurers = [
    'Federación Patronal',
    'La Segunda',
    'Sancor Seguros',
    'Seguros Rivadavia',
    'Bernardino Rivadavia',
    'San Cristóbal',
    'La Caja',
    'Caja de Seguros',
    'Mercantil Andina',
    'Allianz',
    'Zurich',
    'Mapfre',
    'Río Uruguay Seguros',
    'RUS',
    'Triunfo Seguros',
    'Provincia Seguros',
    'Orbis Seguros',
    'Paraná Seguros',
    'Meridional Seguros',
    'Swiss Medical Seguros',
    'SMG Seguros',
    'HDI Seguros',
    'Integrity Seguros',
    'Libra Seguros',
    'Cooperación Seguros',
    'El Norte Seguros',
    'Victoria Seguros',
    'Experta Seguros',
    'Galeno Seguros',
    'Nación Seguros',
    'Berkley',
    'Chubb'
  ];

  const normBlock = removeAccents_(blockText).toLowerCase();
  for (let i = 0; i < insurers.length; i++) {
    const candidateNorm = removeAccents_(insurers[i]).toLowerCase();
    const regex = new RegExp('\\b' + escapeRegExp_(candidateNorm) + '\\b', 'i');
    if (regex.test(normBlock)) {
      return insurers[i];
    }
  }
  return '';
}

/**
 * Función de utilidad para probar el parser desde el editor de Apps Script sin tocar Drive.
 */
function probarParseoTexto() {
  const sampleFolder = parseFolderName_('AH 980 HN, 10-12-2026, PEREZ');
  const samplePdfText = [
    'INFORME DE SINIESTRO VEHICULAR',
    'Fecha del hecho: 10/12/2026',
    'DATOS DE LA UNIDAD PROPIA',
    'Dominio: AH 980 HN',
    'Conductor: PEREZ, MARCELO',
    '',
    'DATOS DEL TERCERO',
    'Apellido y Nombre: Gómez, Martín Alejandro',
    'Dominio: AF 412 LK',
    'Compañía de Seguros: Federación Patronal - Póliza 9948122',
    '',
    'BREVE RELATO DEL SINIESTRO:',
    'Circulando por Av. Circunvalación a velocidad reglamentaria, al detener la marcha',
    'por congestión vehicular, el vehículo tercero impacta desde atrás el paragolpes trasero',
    'de la unidad propia sin registrarse lesionados.'
  ].join('\n');

  const parsed = parsePdfSiniestroText_(samplePdfText, sampleFolder);
  Logger.log(JSON.stringify({ folder: sampleFolder, parsed: parsed }, null, 2));
}

// ============================================================================
// 5. LECTURA, ACTUALIZACIÓN Y MÉTRICAS DESDE GOOGLE SHEETS
// ============================================================================

/**
 * Lee todos los registros de la hoja SINIESTROS y los devuelve ordenados
 * cronológicamente del más reciente al más antiguo.
 */
function getAllSiniestros_() {
  const ss = getSpreadsheet_();
  const sheet = ensureSheetsStructure_(ss).siniestrosSheet;
  const lastRow = sheet.getLastRow();

  if (lastRow <= 1) {
    return [];
  }

  const values = sheet.getRange(2, 1, lastRow - 1, SINIESTROS_HEADERS.length).getValues();
  const records = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = String(row[0] || '').trim();
    if (!id) continue;

    const fechaSiniestroIso = normalizeSheetDateToIso_(row[1]);
    const fechaCargaIso = normalizeSheetTimestampToIso_(row[2]);
    const estadoRaw = String(row[9] || 'Pendiente').trim();
    const estado = /^resuelto$/i.test(estadoRaw) ? 'Resuelto' : 'Pendiente';
    const fechaResolucionIso = normalizeSheetTimestampToIso_(row[13]);

    records.push({
      id: id,
      fechaSiniestro: fechaSiniestroIso,
      fechaCarga: fechaCargaIso,
      patentePropia: String(row[3] || '').trim(),
      conductor: String(row[4] || '').trim(),
      patenteTercero: String(row[5] || 'Sin datos').trim(),
      tercero: String(row[6] || 'Sin datos').trim(),
      seguroTercero: String(row[7] || 'Sin datos').trim(),
      breveRelato: String(row[8] || '').trim(),
      estado: estado,
      nroDenuncia: String(row[10] || '').trim(),
      folderId: String(row[11] || '').trim(),
      folderUrl: String(row[12] || '').trim(),
      fechaResolucion: fechaResolucionIso
    });
  }

  // Orden cronológico: más reciente a más antiguo (por Fecha del Siniestro, desempatando por Fecha de Carga)
  records.sort(function(a, b) {
    const cmpSiniestro = String(b.fechaSiniestro || '').localeCompare(String(a.fechaSiniestro || ''));
    if (cmpSiniestro !== 0) return cmpSiniestro;
    return String(b.fechaCarga || '').localeCompare(String(a.fechaCarga || ''));
  });

  return records;
}

/**
 * Actualiza exclusivamente los campos operativos permitidos:
 *   - NRO_DENUNCIA (columna 11)
 *   - ESTADO (columna 10) + FECHA_RESOLUCION automática (columna 14)
 * Los datos extraídos del PDF permanecen estrictamente inmutables.
 */
function updateCaseFields_(id, changes) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) {
    throw new Error('La planilla está ocupada procesando otra operación. Reintentá en unos segundos.');
  }

  try {
    const ss = getSpreadsheet_();
    const sheet = ensureSheetsStructure_(ss).siniestrosSheet;
    const lastRow = sheet.getLastRow();

    if (lastRow <= 1) {
      throw new Error('No existen siniestros registrados.');
    }

    const idsRange = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    let targetRowIndex = -1;

    for (let i = 0; i < idsRange.length; i++) {
      if (String(idsRange[i][0] || '').trim() === id) {
        targetRowIndex = i + 2;
        break;
      }
    }

    if (targetRowIndex === -1) {
      throw new Error('No se encontró el siniestro con ID: ' + id);
    }

    const currentEstado = String(sheet.getRange(targetRowIndex, 10).getValue() || 'Pendiente').trim();
    const currentNroDenuncia = String(sheet.getRange(targetRowIndex, 11).getValue() || '').trim();
    const currentFechaResolucion = normalizeSheetTimestampToIso_(sheet.getRange(targetRowIndex, 14).getValue());

    let nextNroDenuncia = currentNroDenuncia;
    if (typeof changes.nroDenuncia !== 'undefined' && changes.nroDenuncia !== null) {
      nextNroDenuncia = String(changes.nroDenuncia).trim();
      // Forzar formato texto en Sheets para preservar ceros a la izquierda o guiones
      sheet.getRange(targetRowIndex, 11).setNumberFormat('@').setValue(nextNroDenuncia);
    }

    let nextEstado = /^resuelto$/i.test(currentEstado) ? 'Resuelto' : 'Pendiente';
    let nextFechaResolucion = currentFechaResolucion;

    if (typeof changes.estado !== 'undefined' && changes.estado !== null) {
      nextEstado = /^resuelto$/i.test(String(changes.estado).trim()) ? 'Resuelto' : 'Pendiente';
      sheet.getRange(targetRowIndex, 10).setValue(nextEstado);

      if (nextEstado === 'Resuelto') {
        if (!currentFechaResolucion || !/^resuelto$/i.test(currentEstado)) {
          nextFechaResolucion = formatIsoNow_();
          sheet.getRange(targetRowIndex, 14).setValue(nextFechaResolucion);
        }
      } else {
        nextFechaResolucion = '';
        sheet.getRange(targetRowIndex, 14).setValue('');
      }
    }

    SpreadsheetApp.flush();

    writeLog_(
      'INFO',
      'UPDATE_CASO',
      id,
      'Estado=' + nextEstado + ' | NroDenuncia=' + (nextNroDenuncia || '(vacío)')
    );

    return {
      id: id,
      estado: nextEstado,
      nroDenuncia: nextNroDenuncia,
      fechaResolucion: nextFechaResolucion
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Calcula en servidor las métricas operativas y rankings Top 5 para el Dashboard.
 */
function computeMetrics_(siniestros) {
  const list = siniestros || [];
  const now = new Date();
  const currentYear = Number(Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy'));
  const currentMonth = Number(Utilities.formatDate(now, CONFIG.TIMEZONE, 'MM')); // 1..12
  const weekBounds = getCurrentWeekBounds_(now);

  let total = list.length;
  let resueltosTotal = 0;
  let pendientesTotal = 0;
  let sinNroDenuncia = 0;

  let resueltosAnioActual = 0;
  let resueltosMesActual = 0;
  let resueltosSemanaActual = 0;

  let sumResolutionDays = 0;
  let countResolutionDays = 0;

  const patentesCount = {};
  const conductoresCount = {};

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const isResuelto = item.estado === 'Resuelto';

    if (!item.nroDenuncia) {
      sinNroDenuncia++;
    }

    if (item.patentePropia && item.patentePropia !== 'Sin datos') {
      patentesCount[item.patentePropia] = (patentesCount[item.patentePropia] || 0) + 1;
    }

    if (item.conductor && item.conductor !== 'Sin datos') {
      conductoresCount[item.conductor] = (conductoresCount[item.conductor] || 0) + 1;
    }

    if (isResuelto) {
      resueltosTotal++;

      // Fecha de referencia del cierre (fechaResolucion, o fallback a fechaSiniestro/fechaCarga)
      const refIso = item.fechaResolucion || item.fechaCarga || item.fechaSiniestro;
      const refDate = parseIsoToDate_(refIso);

      if (refDate) {
        const refYear = Number(Utilities.formatDate(refDate, CONFIG.TIMEZONE, 'yyyy'));
        const refMonth = Number(Utilities.formatDate(refDate, CONFIG.TIMEZONE, 'MM'));

        if (refYear === currentYear) {
          resueltosAnioActual++;
          if (refMonth === currentMonth) {
            resueltosMesActual++;
          }
        }
        if (refDate.getTime() >= weekBounds.startMs && refDate.getTime() <= weekBounds.endMs) {
          resueltosSemanaActual++;
        }
      }

      // Tiempo de resolución en días (entre fecha del siniestro/carga y cierre)
      const startDate = parseIsoToDate_(item.fechaSiniestro) || parseIsoToDate_(item.fechaCarga);
      const endDate = parseIsoToDate_(item.fechaResolucion);
      if (startDate && endDate) {
        const diffDays = Math.max(0, (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
        sumResolutionDays += diffDays;
        countResolutionDays++;
      }
    } else {
      pendientesTotal++;
    }
  }

  const tasaResolucion = total > 0 ? Math.round((resueltosTotal / total) * 1000) / 10 : 0;
  const promedioDiasResolucion = countResolutionDays > 0
    ? Math.round((sumResolutionDays / countResolutionDays) * 10) / 10
    : null;

  return {
    total: total,
    pendientes: pendientesTotal,
    resueltos: {
      total: resueltosTotal,
      anioActual: resueltosAnioActual,
      mesActual: resueltosMesActual,
      semanaActual: resueltosSemanaActual
    },
    tasaResolucion: tasaResolucion,
    promedioDiasResolucion: promedioDiasResolucion,
    casosConTiempoMedido: countResolutionDays,
    sinNroDenuncia: sinNroDenuncia,
    topPatentes: buildTopRanking_(patentesCount, 5),
    topConductores: buildTopRanking_(conductoresCount, 5)
  };
}

function buildTopRanking_(counterMap, limit) {
  return Object.keys(counterMap)
    .map(function(key) {
      return { label: key, count: counterMap[key] };
    })
    .sort(function(a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    })
    .slice(0, limit);
}

// ============================================================================
// 6. DOCUMENTACIÓN DEL CASO BAJO DEMANDA (GALERÍA PNG + PDF)
// ============================================================================

/**
 * Consulta bajo demanda los archivos internos de una carpeta de siniestro en Drive.
 * Genera miniaturas seguras en base64 para que los .png se visualicen incluso si
 * la carpeta de Drive es privada y no pública en internet.
 */
function getFolderDocumentation_(folderId) {
  let folder;
  try {
    folder = DriveApp.getFolderById(folderId);
  } catch (e) {
    throw new Error('No se pudo abrir la carpeta del siniestro en Google Drive.');
  }

  const iterator = folder.getFiles();
  const rawItems = [];

  while (iterator.hasNext()) {
    const file = iterator.next();
    if (file.isTrashed()) continue;

    // Ignorar eventuales Google Docs temporales si hubiese alguno en ejecución
    const mimeType = String(file.getMimeType() || '');
    if (mimeType === 'application/vnd.google-apps.document' && /^_TEMP_OCR_SINIESTRO_/i.test(file.getName())) {
      continue;
    }

    const name = file.getName();
    const isPdf = mimeType === 'application/pdf' || /\.pdf$/i.test(name);
    const isImage = /^image\//i.test(mimeType) || /\.(png|jpe?g|webp|gif)$/i.test(name);

    rawItems.push({
      fileObj: file,
      id: file.getId(),
      name: name,
      mimeType: mimeType,
      kind: isPdf ? 'pdf' : (isImage ? 'image' : 'other'),
      sizeBytes: file.getSize(),
      updatedAt: Utilities.formatDate(file.getLastUpdated(), CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      viewUrl: 'https://drive.google.com/file/d/' + file.getId() + '/view',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId()
    });
  }

  // Ordenar: PDF principal primero, luego imágenes alfabéticamente, luego otros
  rawItems.sort(function(a, b) {
    const order = { pdf: 0, image: 1, other: 2 };
    if (order[a.kind] !== order[b.kind]) {
      return order[a.kind] - order[b.kind];
    }
    return a.name.localeCompare(b.name, 'es', { numeric: true });
  });

  let inlineThumbCount = 0;
  const filesPayload = rawItems.map(function(item) {
    let thumbnailDataUrl = null;
    if (item.kind === 'image' && inlineThumbCount < CONFIG.MAX_INLINE_THUMBNAILS) {
      try {
        const thumbBlob = item.fileObj.getThumbnail();
        if (thumbBlob) {
          const thumbMime = thumbBlob.getContentType() || 'image/png';
          thumbnailDataUrl = 'data:' + thumbMime + ';base64,' + Utilities.base64Encode(thumbBlob.getBytes());
          inlineThumbCount++;
        }
      } catch (thumbErr) {
        thumbnailDataUrl = null;
      }
    }

    return {
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      kind: item.kind,
      sizeBytes: item.sizeBytes,
      updatedAt: item.updatedAt,
      viewUrl: item.viewUrl,
      downloadUrl: item.downloadUrl,
      thumbnailDataUrl: thumbnailDataUrl
    };
  });

  return {
    folderName: folder.getName(),
    folderUrl: folder.getUrl(),
    files: filesPayload
  };
}

/**
 * Devuelve un archivo individual en base64 bajo demanda para previsualizar en alta
 * resolución en el visor (lightbox) o descargar directamente sin exponer la carpeta públicamente.
 */
function getFileBase64Payload_(fileId, onlyThumb) {
  let file;
  try {
    file = DriveApp.getFileById(fileId);
  } catch (e) {
    throw new Error('No se encontró el archivo solicitado en Drive.');
  }

  if (onlyThumb) {
    const thumb = file.getThumbnail();
    if (!thumb) {
      throw new Error('No hay miniatura disponible para este archivo.');
    }
    const thumbMime = thumb.getContentType() || 'image/png';
    return {
      id: file.getId(),
      name: file.getName(),
      mimeType: thumbMime,
      dataUrl: 'data:' + thumbMime + ';base64,' + Utilities.base64Encode(thumb.getBytes())
    };
  }

  const size = file.getSize();
  if (size > CONFIG.MAX_BASE64_FILE_BYTES) {
    throw new Error('El archivo supera los 12 MB. Abrilo directamente en Google Drive.');
  }

  const blob = file.getBlob();
  const mime = blob.getContentType() || file.getMimeType() || 'application/octet-stream';

  return {
    id: file.getId(),
    name: file.getName(),
    mimeType: mime,
    sizeBytes: size,
    dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes())
  };
}

// ============================================================================
// 7. ESTRUCTURA DE HOJAS, HELPERS Y UTILIDADES
// ============================================================================

function getSpreadsheet_() {
  const configuredId = String(CONFIG.SPREADSHEET_ID || '').trim();
  if (configuredId) {
    return SpreadsheetApp.openById(configuredId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error(
      'No se detectó una Google Sheet vinculada. Configurá CONFIG.SPREADSHEET_ID en Code.gs o creá el script desde Extensiones -> Apps Script dentro de la planilla.'
    );
  }
  return active;
}

/**
 * Garantiza que existan las hojas SINIESTROS y LOGS con sus encabezados exactos.
 */
function ensureSheetsStructure_(optionalSpreadsheet) {
  const ss = optionalSpreadsheet || getSpreadsheet_();

  let siniestrosSheet = ss.getSheetByName(CONFIG.SHEET_SINIESTROS);
  if (!siniestrosSheet) {
    siniestrosSheet = ss.insertSheet(CONFIG.SHEET_SINIESTROS);
  }

  if (siniestrosSheet.getLastRow() === 0) {
    siniestrosSheet.getRange(1, 1, 1, SINIESTROS_HEADERS.length).setValues([SINIESTROS_HEADERS]);
    siniestrosSheet.setFrozenRows(1);
    siniestrosSheet
      .getRange(1, 1, 1, SINIESTROS_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#F5F5F7')
      .setFontColor('#1D1D1F');
  } else {
    // Asegurar columna 14 (FECHA_RESOLUCION) si la hoja tenía 13 columnas previas
    const lastCol = siniestrosSheet.getLastColumn();
    if (lastCol < SINIESTROS_HEADERS.length) {
      siniestrosSheet.getRange(1, 1, 1, SINIESTROS_HEADERS.length).setValues([SINIESTROS_HEADERS]);
    }
  }

  let logsSheet = ss.getSheetByName(CONFIG.SHEET_LOGS);
  if (!logsSheet) {
    logsSheet = ss.insertSheet(CONFIG.SHEET_LOGS);
  }
  if (logsSheet.getLastRow() === 0) {
    logsSheet.getRange(1, 1, 1, LOGS_HEADERS.length).setValues([LOGS_HEADERS]);
    logsSheet.setFrozenRows(1);
    logsSheet
      .getRange(1, 1, 1, LOGS_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#F5F5F7')
      .setFontColor('#1D1D1F');
  }

  return {
    siniestrosSheet: siniestrosSheet,
    logsSheet: logsSheet
  };
}

function getRegisteredFolderIds_(siniestrosSheet) {
  const set = new Set();
  const lastRow = siniestrosSheet.getLastRow();
  if (lastRow <= 1) return set;

  const folderIdValues = siniestrosSheet.getRange(2, 12, lastRow - 1, 1).getValues();
  for (let i = 0; i < folderIdValues.length; i++) {
    const id = String(folderIdValues[i][0] || '').trim();
    if (id) set.add(id);
  }
  return set;
}

function writeLog_(nivel, accion, referencia, detalle) {
  try {
    const ss = getSpreadsheet_();
    const logsSheet = ensureSheetsStructure_(ss).logsSheet;
    logsSheet.appendRow([
      formatIsoNow_(),
      nivel,
      accion,
      String(referencia || ''),
      String(detalle || '')
    ]);
  } catch (e) {
    Logger.log('[' + nivel + '] ' + accion + ' - ' + referencia + ': ' + detalle);
  }
}

function assertAuthorized_(providedKey) {
  const expected = String(CONFIG.ACCESS_KEY || '').trim();
  if (!expected) return;
  if (String(providedKey || '').trim() !== expected) {
    throw new Error('Clave de acceso inválida o ausente (UNAUTHORIZED).');
  }
}

function getRootFolderId_() {
  const propId = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
  if (propId && propId.trim()) return propId.trim();
  return String(CONFIG.ROOT_FOLDER_ID || '').trim();
}

function isRootFolderConfigured_() {
  const id = getRootFolderId_();
  return Boolean(id && id !== 'PEGAR_AQUI_ID_CARPETA_RAIZ_DRIVE' && id.length > 10);
}

function assertDriveAdvancedServiceEnabled_() {
  if (typeof Drive === 'undefined' || !Drive.Files) {
    throw new Error(
      'Falta habilitar el Servicio Avanzado "Drive API" en Google Apps Script. En el editor de Apps Script, hacé clic en "Servicios (+)" -> elegí "Drive API" -> "Agregar" y volvé a implementar.'
    );
  }
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatIsoNow_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function generateSiniestroId_(fechaIso) {
  const compactDate = String(fechaIso || '').replace(/[^0-9]/g, '') || Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyyMMdd');
  const randomSuffix = Utilities.getUuid().replace(/-/g, '').substring(0, 5).toUpperCase();
  return 'SIN-' + compactDate + '-' + randomSuffix;
}

/**
 * Convierte fechas como "10-12-2026", "10/12/2026", "10.12.26" o "2026-12-10" a "YYYY-MM-DD".
 */
function parseFlexibleDateToIso_(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;

  // YYYY-MM-DD o YYYY/MM/DD
  let m = str.match(/^(\d{4})[\-\/\.](\d{1,2})[\-\/\.](\d{1,2})$/);
  if (m) {
    return buildValidIsoDate_(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // DD-MM-YYYY o DD/MM/YYYY o DD-MM-YY
  m = str.match(/^(\d{1,2})[\-\/\.](\d{1,2})[\-\/\.](\d{2,4})$/);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    return buildValidIsoDate_(year, Number(m[2]), Number(m[1]));
  }

  return null;
}

function buildValidIsoDate_(year, month, day) {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = month < 10 ? '0' + month : String(month);
  const dd = day < 10 ? '0' + day : String(day);
  return year + '-' + mm + '-' + dd;
}

function normalizeSheetDateToIso_(cellValue) {
  if (!cellValue) return '';
  if (Object.prototype.toString.call(cellValue) === '[object Date]' && !isNaN(cellValue.getTime())) {
    return Utilities.formatDate(cellValue, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  const str = String(cellValue).trim();
  return parseFlexibleDateToIso_(str.substring(0, 10)) || str;
}

function normalizeSheetTimestampToIso_(cellValue) {
  if (!cellValue) return '';
  if (Object.prototype.toString.call(cellValue) === '[object Date]' && !isNaN(cellValue.getTime())) {
    return Utilities.formatDate(cellValue, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  const str = String(cellValue).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str;
  }
  const maybeIso = parseFlexibleDateToIso_(str);
  return maybeIso || str;
}

function parseIsoToDate_(isoStr) {
  if (!isoStr) return null;
  const str = String(isoStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parts = str.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Límites de la semana actual (Lunes 00:00:00 a Domingo 23:59:59 en hora local).
 */
function getCurrentWeekBounds_(referenceDate) {
  const localStr = Utilities.formatDate(referenceDate, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const parts = localStr.split('-').map(Number);
  const localNoon = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  const dayOfWeek = localNoon.getDay(); // 0=Dom, 1=Lun..6=Sáb
  const diffToMonday = dayOfWeek === 0 ? -6 : (1 - dayOfWeek);

  const monday = new Date(parts[0], parts[1] - 1, parts[2] + diffToMonday, 0, 0, 0, 0);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 23, 59, 59, 999);

  return {
    startMs: monday.getTime(),
    endMs: sunday.getTime()
  };
}

function normalizePatente_(raw) {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return '';

  // Mercosur: AA123BB -> AA 123 BB
  const mMercosur = clean.match(/^([A-Z]{2})(\d{3})([A-Z]{2})$/);
  if (mMercosur) {
    return mMercosur[1] + ' ' + mMercosur[2] + ' ' + mMercosur[3];
  }

  // Tradicional: ABC123 -> ABC 123
  const mLegacy = clean.match(/^([A-Z]{3})(\d{3})$/);
  if (mLegacy) {
    return mLegacy[1] + ' ' + mLegacy[2];
  }

  return String(raw || '').toUpperCase().replace(/\s+/g, ' ').trim();
}

function cleanPersonName_(raw) {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[:\-–,\s]+|[:\-–,\s]+$/g, '')
    .trim();
}

function extractFirstMatch_(text, regexList) {
  for (let i = 0; i < regexList.length; i++) {
    const m = text.match(regexList[i]);
    if (m && m[1] && m[1].trim()) {
      return m[1].trim();
    }
  }
  return '';
}

function extractLabelValueFromBlock_(block, regexList) {
  const direct = extractFirstMatch_(block, regexList);
  if (direct) return direct;

  // Soporte cuando el OCR coloca el valor en el renglón inmediatamente inferior a la etiqueta
  const lines = block.split('\n').map(function(l) { return l.trim(); }).filter(Boolean);
  for (let i = 0; i < lines.length - 1; i++) {
    const probe = lines[i] + ' ' + lines[i + 1];
    const combined = extractFirstMatch_(probe, regexList);
    if (combined) return combined;
  }
  return '';
}

function cleanExtractedField_(raw, cutPatterns) {
  if (!raw) return '';
  let val = String(raw).trim();
  if (cutPatterns && cutPatterns.length) {
    for (let i = 0; i < cutPatterns.length; i++) {
      val = val.replace(cutPatterns[i], '');
    }
  }
  return val
    .replace(/^[:\-–—\s]+|[:\-–—\s,;]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isNegativePlaceholder_(val) {
  const norm = removeAccents_(String(val || '')).toLowerCase().trim();
  return (
    !norm ||
    norm === '-' ||
    norm === '--' ||
    norm === 's/d' ||
    norm === 'n/a' ||
    norm === 'no posee' ||
    norm === 'no informa' ||
    norm === 'sin datos' ||
    norm === 'desconocido'
  );
}

function isSectionHeaderNoise_(val) {
  const norm = removeAccents_(String(val || '')).toLowerCase().trim();
  return /^(?:datos|vehiculo|conductor|informacion|detalle|compania|seguro|patente|dominio)\b/.test(norm) && norm.indexOf(',') === -1 && norm.split(' ').length <= 3;
}

function normalizeComparisonKey_(str) {
  return removeAccents_(String(str || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function removeAccents_(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function escapeRegExp_(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
