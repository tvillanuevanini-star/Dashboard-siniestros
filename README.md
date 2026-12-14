# Sistema de Gestión y Seguimiento de Siniestros Vehiculares

Aplicación web minimalista de uso operativo para sincronizar automáticamente carpetas e informes PDF de siniestros alojados en **Google Drive** hacia una base de datos en **Google Sheets**, exponiendo una interfaz estática en **GitHub Pages** conectada a un backend serverless en **Google Apps Script**.

---

## 1. Estructura del Repositorio

```text
/
├── README.md                 # Esquema de Google Sheets y guía paso a paso de despliegue
├── .gitignore                # Exclusión de archivos temporales locales
├── backend/
│   ├── Code.gs               # API REST (doGet/doPost), sincronizador Drive -> OCR PDF -> Sheets y Triggers
│   └── appsscript.json       # Manifiesto de Google Apps Script (V8 + Drive API v3 + Timezone AR)
└── docs/                     # Carpeta raíz lista para publicar directamente en GitHub Pages
    ├── .nojekyll             # Desactiva Jekyll para servir archivos estáticos de forma directa
    ├── index.html            # Estructura de la interfaz web estilo Apple minimalista
    ├── styles.css            # Sistema visual blanco/gris suave (#FFFFFF, #F5F5F7, #0071E3), drawer y lightbox
    └── app.js                # Cliente SPA: métricas dinámicas, buscador instantáneo y galería bajo demanda
```

---

## 2. Esquema Exacto de Google Sheets

> **Nota práctica:** No necesitás crear las columnas a mano. Al ejecutar una vez la función `configurarSistemaCompleto()` en Apps Script, el sistema crea y formatea automáticamente las hojas `SINIESTROS` y `LOGS` con la fila 1 inmovilizada.

### Hoja 1: `SINIESTROS` (Columnas `A` a `N`)

| Col | Encabezado Exacto | Origen | Editable en Web | Descripción y Formato |
| :-: | :--- | :--- | :-: | :--- |
| **A** | `ID` | Automático | No | Identificador único del caso (`SIN-YYYYMMDD-XXXXX`). |
| **B** | `FECHA_SINIESTRO` | Carpeta / PDF | No | Fecha del hecho normalizada en formato `YYYY-MM-DD`. |
| **C** | `FECHA_CARGA` | Automático | No | Timestamp ISO automático del momento en que se detecta/registra la carpeta. |
| **D** | `PATENTE_PROPIA` | Carpeta / PDF | No | Dominio del camión/vehículo propio normalizado (ej. `AH 980 HN`). |
| **E** | `CONDUCTOR` | Carpeta / PDF | No | Apellido del conductor propio (ej. `PEREZ`). |
| **F** | `PATENTE_TERCERO` | OCR PDF | No | Dominio/s del vehículo/s tercero/s (ej. `AF 412 LK`). |
| **G** | `TERCERO` | OCR PDF | No | Apellido y nombre del tercero involucrado. |
| **H** | `SEGURO_TERCERO` | OCR PDF | No | Compañía aseguradora del tercero (ej. `Federación Patronal`). |
| **I** | `BREVE_RELATO` | OCR PDF | No | Texto extraído del relato del siniestro enviado a los abogados. |
| **J** | `ESTADO` | Sistema / Usuario | **Sí** | `Pendiente` (por defecto al crearse) o `Resuelto`. |
| **K** | `NRO_DENUNCIA` | Usuario | **Sí** | Vacío por defecto. Único campo editable cuando se gestiona ante la aseguradora. |
| **L** | `FOLDER_ID` | Google Drive | No | ID único de la subcarpeta en Drive (clave de deduplicación y galería bajo demanda). |
| **M** | `FOLDER_URL` | Google Drive | No | URL directa a la subcarpeta del caso en Google Drive. |
| **N** | `FECHA_RESOLUCION` | Automático | No | Timestamp ISO automático al pasar a `Resuelto` (usado para calcular días promedio de resolución y resueltos por semana/mes/año). |

### Hoja 2: `LOGS` (Columnas `A` a `E`)

| Col | Encabezado Exacto | Descripción |
| :-: | :--- | :--- |
| **A** | `TIMESTAMP` | Fecha y hora exacta del evento. |
| **B** | `NIVEL` | `INFO`, `WARN` o `ERROR`. |
| **C** | `ACCION` | `INIT`, `SYNC_TRIGGER`, `SYNC_MANUAL`, `UPDATE_CASO`. |
| **D** | `REFERENCIA` | Nombre de carpeta escaneada o `ID` del siniestro. |
| **E** | `DETALLE` | Resultado de la importación OCR o motivo de advertencia/error. |

---

## 3. Estructura Esperada en Google Drive y Formato del PDF

Dentro de la **Carpeta Raíz de Siniestros** en Google Drive, cada siniestro se sube en una subcarpeta individual respetando la nomenclatura:

```text
📁 Siniestros (Carpeta Raíz)
 └── 📁 AH 980 HN, 10-12-2026, PEREZ
      ├── 📄 AH 980 HN, 10-12-2026, PEREZ.pdf    <-- Informe principal (compartido con abogados)
      ├── 🖼️ foto_lugar_01.png                   <-- Documentación gráfica del caso
      ├── 🖼️ danos_paragolpes.png
      └── 🖼️ licencia_y_seguro_tercero.png
```

### Etiquetas reconocidas automáticamente por el parser OCR del PDF
El motor de `Code.gs` convierte temporalmente el PDF a Google Docs con OCR en español (funciona tanto en PDFs digitales como escaneados) y soporta informes por secciones (`DATOS PROPIOS`, `DATOS DEL TERCERO`, `BREVE RELATO`) o por etiquetas directas:

- **Patente propia:** `Patente propia:`, `Dominio propio:`, `Dominio:` (en sección propia) — respaldado además por el nombre de la carpeta.
- **Conductor propio:** `Conductor:`, `Chofer:`, `Apellido del conductor:` — respaldado por el nombre de la carpeta.
- **Patente/s del tercero:** `Patente del tercero:`, `Dominio tercero:`, o cualquier dominio argentino (`AA 123 BB` / `ABC 123`) detectado dentro de la sección `DATOS DEL TERCERO`.
- **Nombre/Apellido del tercero:** `Apellido y Nombre:` (dentro de `DATOS DEL TERCERO`), `Tercero:`, `Conductor del tercero:`.
- **Seguro del tercero:** `Seguro del tercero:`, `Compañía de Seguros:`, `Aseguradora:` (dentro de `DATOS DEL TERCERO`).
- **Relato:** `Breve relato del siniestro:`, `Relato del siniestro:`, `Descripción del hecho:`, `Mecánica del accidente:`.

---

## 4. Guía Rápida de Despliegue (Paso a Paso)

### Paso 1: Obtener el ID de la carpeta raíz en Google Drive
1. Abrí en Google Drive la carpeta raíz donde alojás todas las subcarpetas de siniestros.
2. Copiá el ID que aparece al final de la URL del navegador:
   `https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz` → el ID es `1AbCdEfGhIjKlMnOpQrStUvWxYz`.

### Paso 2: Crear la Google Sheet y cargar `Code.gs`
1. Creá una nueva planilla de **Google Sheets** (por ejemplo: `Base de Datos - Siniestros`).
2. En el menú superior entrá en **Extensiones → Apps Script**.
3. Borrá el contenido inicial de `Código.gs` y pegá íntegramente el código de [`backend/Code.gs`](./backend/Code.gs).
4. En las primeras líneas de `Code.gs`, reemplazá `ROOT_FOLDER_ID` con el ID copiado en el Paso 1:
   ```javascript
   ROOT_FOLDER_ID: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
   ```
   *(Al haber abierto Apps Script desde la propia Google Sheet, `SPREADSHEET_ID` puede quedar vacío `''` y tomará automáticamente esa planilla).*

### Paso 3: Habilitar el Servicio Avanzado `Drive API` (Requerido para OCR de PDFs)
1. En la barra lateral izquierda del editor de Apps Script, hacé clic en el botón **`+` junto a "Servicios"**.
2. Buscá y seleccioná **Drive API** *(el código es compatible automáticamente tanto con `v3` como con `v2`)*.
3. Dejá el identificador como `Drive` y presioná **Agregar**.

### Paso 4: Inicializar hojas e instalar el Trigger automático (cada 5 minutos)
1. En la barra superior del editor de Apps Script, desplegá el selector de funciones (junto a *Ejecutar*), elegí **`configurarSistemaCompleto`** y presioná **Ejecutar**.
2. Aceptá los permisos de Google Drive, Google Docs y Google Sheets con tu cuenta.
3. Esto realiza dos tareas automáticamente:
   - Crea y da formato a las pestañas `SINIESTROS` y `LOGS` en tu Google Sheet.
   - Instala el **Activador (Trigger) periódico cada 5 minutos** sobre `ejecutarSincronizacionProgramada` (podés verificarlo en el ícono de reloj *Activadores* del menú izquierdo).

### Paso 5: Publicar el Backend como Web App API
1. Arriba a la derecha en Apps Script, hacé clic en **Implementar → Nueva implementación**.
2. Hacé clic en el engranaje junto a *Seleccionar tipo* y elegí **Aplicación web**.
3. Completá los campos:
   - **Descripción:** `API Siniestros v1`
   - **Ejecutar como:** `Yo (tu@email.com)`
   - **Quién tiene acceso:** `Cualquier persona` *(necesario para que `fetch()` desde GitHub Pages funcione sin bloqueo CORS)*.
4. Presioná **Implementar** y copiá la **URL de la aplicación web** (termina en `/exec`).

> **Importante al editar `Code.gs` en el futuro:** Cada vez que modifiques código en Apps Script, andá a **Implementar → Administrar implementaciones → Editar (lápiz) → Versión: Nueva versión → Implementar** para que los cambios impacten en la misma URL `/exec`.

### Paso 6: Publicar el Frontend en GitHub Pages
1. *(Opcional recomendado)* Si querés dejar la URL de tu API preconfigurada en el código, abrí [`docs/app.js`](./docs/app.js) y pegala en la línea 11:
   ```javascript
   const DEFAULT_API_URL = 'https://script.google.com/macros/s/TU_ID_IMPLEMENTACION/exec';
   ```
   *(Si preferís no escribirla en el código, podés pegarla directamente desde el cuadro de conexión al abrir la web y quedará guardada en tu navegador).*
2. Subí este repositorio a GitHub:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Sistema de gestion de siniestros"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/TU_REPOSITORIO.git
   git push -u origin main
   ```
3. En tu repositorio de GitHub entrá en **Settings → Pages**.
4. En **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` y carpeta **`/docs`** → presioná **Save**.
5. En ~1 minuto tu aplicación estará online en `https://TU_USUARIO.github.io/TU_REPOSITORIO/`.

## Actualización: lectura del formulario de denuncia

- El backend lee directamente los **campos del formulario PDF** (patente del tercero, tercero, seguro en 'Asegurado en', detalle del hecho). Si el PDF no tiene campos, usa OCR como respaldo.
- Para completar siniestros ya cargados: en Apps Script ejecutar la función **reprocesarSiniestros**.
- El N° de denuncia es solo informativo: el caso se marca Resuelto/Pendiente sin necesidad de cargarlo.

