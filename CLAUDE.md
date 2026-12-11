# Proyecto ACTHO 360 — contexto para retomar el trabajo

Reto Estudia de **ACTHO** (Asociación Colombiana de Talento Humano y Organizacional): construir un
**tablero integral de afiliados** que conecte afiliación (CRM Zoho), participación (asistencia a eventos)
y satisfacción (encuestas/NPS), con alerta de riesgo de no renovación.

Documentos del reto (raíz del proyecto):
- `Resultados esperados.pdf`: qué pide ACTHO (usuarios, preguntas, indicadores, segmentos, 6 entregables).
- `Gestion de la informacion y dificultades ACTHO.pdf`: las 9 dificultades de calidad de datos.
- `lo que debemos hacer.md`: resumen del equipo de lo que hay que mostrar (base para decidir qué construir).
- `Diagrama Proceso ACTHO.png`, `Procedimiento Comercial Zoho CRM.docx`: proceso comercial.

Entregables del reto: 1) tablero funcional, 2) modelo de datos integrado, 3) vista por ejecutiva,
4) alerta de riesgo, 5) diccionario y diagnóstico de calidad, 6) recomendaciones de captura.

## Estructura

```
Proyecto ACTHOS/
├── informacion y datos/      exportes originales (Excel/PDF) — NO modificar
├── etl/
│   ├── etl_actho.py          limpieza + unión + modelo predictivo (comentado función por función)
│   ├── requirements.txt      pandas, openpyxl
│   └── README.md
├── modelo_datos/             salida del ETL (CSV utf-8-sig)
│   ├── dim_empresa.csv       1 fila por empresa (CRM + no afiliados) con indicadores, seg_* y modelo
│   ├── dim_evento.csv, fact_membresia.csv, fact_asistencia.csv, fact_encuesta.csv,
│   │   fact_encuesta_aspecto.csv, fact_tema_interes.csv, fact_nps_actho.csv (vacía, lista para la encuesta de 90 días)
│   └── auxiliares/           calidad_datos.csv (35 reglas), dim_persona.csv, modelo_riesgo.json
└── app/                      aplicación web Node.js con acceso por área (ver abajo)
```

## 1. ETL (`etl/etl_actho.py`)

Correr desde la raíz: `py etl/etl_actho.py --fecha-corte 2026-11-21` (o `npm run etl` desde `app/`).
Sin `--fecha-corte` usa la fecha de hoy. Python 3.12, **pandas 3.0** (ojo: tipo string por defecto;
`.astype(str)` conserva NaN — usar `vacio()`/`map` como hace el script).

Qué resuelve (cada regla queda en `calidad_datos.csv`):
- Tildes dañadas de Zoho (`Bogotﾃ｡`): re-decodificación cp932→UTF-8.
- Tipo/categoría de membresía intercambiados y nombres de oferta antigua → `nivel_2027`
  (Estándar=Conectar, Premium=Crecer, Elite=Liderar, Persona Natural=oferta propia).
- Ciudades, rangos de empleados y sectores escritos de varias formas; fechas mezcladas (d/m, m/d, rangos);
  fechas de afiliación futuras (había una en 2066); 2 registros de prueba; empresas duplicadas en el CRM
  (se elige registro principal: vigente o expiración más reciente).
- Asistencia: 34 hojas con 13 formatos distintos → se lee cada columna por nombre. La hoja GENERAL
  subcuenta (1.285 vs 2.120 reales) y NO se usa. Se deduplica persona×evento.
- Encuestas sin evento: se infiere por fecha (≤7 días después) + modalidad + ciudad.
- Temas en texto libre: clasificación por palabras clave (`TEMAS` en el script).
- **Llave común**: `id_empresa` (EMP-xxxx, viene anonimizado en todas las fuentes) e `id_persona` (P-xxxxx).
- Afiliado vigente = estado Activo, Pronto a Expirar o Periodo de Gracia (474 al corte).

### Modelo predictivo de riesgo (sección "5." del script)
- Regresión logística L2 en numpy (IRLS), sin scikit-learn (no está instalado).
- Positivos: 42 empresas que dejaron de renovar en 2026 (expiración ≥60 días después del 1-ene);
  negativos: 474 vigentes. Variables medidas en los **60 días previos a la decisión**; a los vigentes se les
  asignan fechas emparejadas con las pérdidas (la agenda de eventos cambia por mes). Para calificar se usan
  los 60 días previos al corte.
- No usa campos vacíos del CRM (están más vacíos en canceladas por cómo se capturaron → fuga).
- Validación 5 particiones, semilla fija: **AUC 0,812**; el 20 % con más riesgo concentra el 57 % de pérdidas.
- Semáforo: Alto ≥ 2× tasa base (16,3 %), Medio ≥ tasa base (8,1 %). Hoy: 44 alto, 66 medio, 364 bajo.
- Columnas en `dim_empresa`: `prob_no_renovar`, `riesgo_modelo`, `factores_modelo`.
- Historia: la 1.ª versión daba AUC 0,89 pero con signo invertido en asistencia (sesgo por ventanas de
  distinto largo); se corrigió con ventanas iguales. También se corrigió una no reproducibilidad (orden de
  sets) ordenando los ids.

## 2. Tablero en claude.ai (artifact tipo "Data") — DESCONTINUADO

El 28-nov-2026 el usuario decidió dejar todo en la app (sección 3); el artifact ya no se actualiza.
No se ha borrado (borrarlo solo si el usuario lo pide).

URL: https://claude.ai/artifact/WA3fKeTQ1mLqTeBDYCibSU — título "ACTHO 360". Privado salvo que se comparta.
- Se edita por la base de datos del artifact (herramienta ArtifactData), NO publicando archivos:
  `files/index.html` (doc `{text}`, versión 3), `datasets/<id>`, `dash/meta`, `dash/params`.
  Antes de editar: leer `files/index.html` y usar su `version` como `if_version`.
- Datasets (archivos subidos como assets, `fixed: true`): empresas, asistencia, eventos, encuestas,
  aspectos, temas, membresia, calidad (CSV) y modelo_variables, modelo_metricas (JSON `{rows, meta}`).
  Los CSV del tablero son versiones reducidas, sin BOM, booleanos como `true/false`.
- Todo número sale de un dataset o de un `dash.calc` (riesgo, kpis, sim, retencion, riesgo_nivel,
  linea_nivel, linea_sector, altas_retiros, vencimientos, eventos_resumen, segmentos, ficha, etc.).
- Pestañas: Resumen, Cartera y riesgo, Eventos y satisfacción, Comunicaciones, Calidad de datos.
- La copia local de trabajo estaba en el scratchpad (temporal, puede no existir): si hace falta,
  leer la página con ArtifactData `get` y trabajar sobre esa versión.
- Para probar cálculos sin navegador se usó Node con d3 simulando `dash` (no es parte del proyecto).

## 3. Aplicación web Node.js (`app/`)

`cd app && npm run dev` → http://localhost:3000 (Node 24; `npm install` ya hecho; d3 servido localmente).
Usuarios demo, contraseña **`Actho360-Demo`** (cambiar con `npm run usuario -- <usuario> <clave>`):

| Usuario | Rol | Ve |
|---|---|---|
| `junta` | junta | Resumen, cartera, eventos, comunicaciones, calidad — **solo agregado**, no exporta |
| `direccion` | direccion | Lo mismo con fichas y listas; exporta |
| `comercial` | comercial | Resumen, todas las carteras, eventos, comunicaciones |
| `kam.a`…`kam.f` | ejecutiva | Resumen, cartera y segmentos **solo de su cartera** (KAM A…F) |
| `experiencias` | experiencias | Solo eventos (incluye línea × nivel y línea × sector) |
| `comunicaciones` | comunicaciones | Segmentos (solo empresas con contactos autorizados; sin probabilidad de riesgo) y eventos |
| `datos` | datos | Todo + Gobierno de datos (matriz, usuarios, auditoría, recargar datos) |

- Permisos en el servidor: `src/permisos.js` (ROLES, `alcance()` fuerza la cartera de la ejecutiva).
  Rutas en `server.js`; `requiereVista`, `requiereDetalle`. Probado: 403/404 al intentar saltarse permisos.
- `src/auth.js`: scrypt, cookie HMAC HttpOnly/SameSite=Strict 8 h, bloqueo tras 5 intentos.
  Sin `SESSION_SECRET` las sesiones se cierran al reiniciar. `DEMO=false` oculta usuarios demo.
- `src/actualizador.js`: actualización automática (vigila `informacion y datos/`, cambio de día, arranque;
  corre el ETL a `.modelo_datos_nuevo/` y copia solo si termina bien). Endpoints `/api/estado-datos`, `/api/actualizar`.
- Filtros: `permisos.FILTROS` + `alcance()`; en `metricas.js` `enAtributos`/`enEstado`/`filtrarEventos`. En la URL (`#vista?k=v`).
- Diseño con la marca ACTHO (Presentación Comercial 2027): morado #5100BB, naranja #FF5602, azul #3736FD,
  cian #00F9FF, amarillo #FCF500; Poppins local (`/fuentes/`); logos en `public/img/`.
- Renovación del ciclo (28-nov-2026): `src/renovacion.js` (cohorte congelada + gestiones en `app/datos_app/renovacion/`,
  append-only), `metricas.renovacion/renovacionEmpresa`, rutas `/api/renovacion[/:id]` (POST requiere `gestiona`).
  Vista "Renovación" en `app.js`.
  La cartera muestra la gestión: columna "Renovación" en la lista y `bloqueRenovacion()` en la ficha
  (`/api/ficha` agrega `renovacion` y ajusta `accion` si renovó, confirmó o no renueva). No hay datos de prueba en `datos_app/` (las pruebas se hicieron con `DATOS_APP` temporal).
- Diccionario de datos (entregable 5, 28-nov-2026): `etl/diccionario.py` (descripciones a mano + tipo, % con dato y valores
  calculados). El ETL lo genera en `auxiliares/diccionario_datos.csv` y `diccionario_tablas.csv` y avisa si una columna
  no tiene descripción. App: Calidad de datos → Diccionario; `/api/diccionario.xlsx` arma el Excel (Léame, Tablas,
  Diccionario, Calidad, Recomendaciones de captura). Copia en `entregables/Diccionario_y_calidad_ACTHO360.xlsx`.
- ETL: `seg_detractor` ahora = vigente y (detractor o satisfacción mínima < 4,5), igual que la app; se agregaron errores
  de digitación de ciudades (Bigotá, Medellib…) a `CIUDADES` y `NO_ES_CIUDAD`.
- Informe para la Junta: vista `informe` (`/api/informe`, solo agregados), 6 hojas A4 con `@media print`;
  PDF en `entregables/Informe_Junta_ACTHO_2026-11-28.pdf` (generado con Edge headless `Page.printToPDF`).
- Segmento "Calificaron bajo" = satisfacción mínima < 4,5 o detractor (antes "detractores", salía vacío).
- `src/auditoria.js` → `app/logs/auditoria.jsonl` (tiene registros de pruebas; borrarlo antes de presentar).
- `src/datos.js` lee `../modelo_datos` (quita BOM). `src/metricas.js`: indicadores, semáforo (usa el
  modelo), guion de renovación, segmentos, retención 2026, cruces. `public/`: index.html, app.css, app.js.
- CSP estricta (`script-src 'self'`, `style-src 'self'`): nada de scripts ni atributos `style` inline;
  los estilos dinámicos se ponen con `element.style`.

## Cifras clave (corte 21-nov-2026)

474 afiliados vigentes (370 Conectar, 83 Crecer, 5 Liderar, 16 Persona Natural) · 28 % usó un servicio en
90 días (342 pagan y no participan) · 273 vencen en 90 días (la mayoría el 31-dic) · NPS eventos +85
(41 respuestas, sin detractores) · satisfacción 4,8/5 · retención 2026 aprox. 85 % (398 siguen, 69 se fueron)
· 3.318 asistencias, 2.573 personas, 1.196 empresas; 60 % de asistencias son de afiliados ·
720 empresas no afiliadas asistieron (166 dos veces o más), 105 ex afiliados siguen asistiendo ·
79 % de activos asistió en 2026 vs 17 % de cancelados · Crecer 17 % en riesgo alto vs Conectar 5 %;
Persona Natural 10 de 16 en riesgo alto · nivel Crecer/Liderar sube el riesgo en el modelo (¿cuota?).

## Decisiones tomadas con el usuario

- Modelo de 8 tablas para Power BI; se mantienen aparte aspectos y temas (granularidad distinta).
- Semáforo = modelo predictivo (no reglas fijas). Supuestos del simulador (95/70/35 %, meta 85 %) son
  del equipo, no de ACTHO: ajustarlos a la meta oficial.
- Junta y Dirección Ejecutiva separadas (Junta solo agregado). Ejecutivas ven segmentos de su cartera.
- El usuario se comunica en español; prefiere que Claude ejecute las cosas por él.

## Pendientes / ideas no hechas

- Confirmar con ACTHO qué significa la columna sin título con códigos 1 y 2 en asistencia.
- 159 respuestas de temas quedan "Otro / sin clasificar" (afinar `TEMAS`).
- Tendencia mensual de retención (hoy solo tasa 2026); NPS de ACTHO espera la encuesta de 90 días.
- Si el reto exige Power BI: conectar `modelo_datos/` y replicar las vistas.

## Problemas conocidos del entorno

- **Excel abierto bloquea los archivos**: Python da `PermissionError` (el script ahora muestra un mensaje claro).
- En el entorno de Claude, Python a veces no pudo leer directo de OneDrive; se trabajó con copias en el
  scratchpad y luego `cp` de resultados a `modelo_datos/`.
- Para revisar la app visualmente se usó Edge headless por CDP (script temporal en el scratchpad).
