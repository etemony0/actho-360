# ETL ACTHO: limpieza y unión de datos

Convierte los exportes de `informacion y datos/` en un modelo en estrella (CSV) en `modelo_datos/`,
listo para conectar a Power BI o Looker Studio.

## Cómo correrlo

```
py -m pip install -r etl/requirements.txt
py etl/etl_actho.py                          # fecha de corte = hoy
py etl/etl_actho.py --fecha-corte 2026-11-21 # fecha fija (vencimientos y "últimos 90 días")
```

Para actualizar: reemplace los Excel en `informacion y datos/` por los nuevos exportes (mismos nombres) y vuelva a correr el script.

## Tablas generadas

**Modelo para Power BI (`modelo_datos/`, 8 tablas + Calendario creado en Power BI):**

| Tabla | Grano | Uso |
|---|---|---|
| `dim_empresa` | 1 fila por empresa (CRM + asistentes/encuestados no afiliados) | Ficha, filtros (nivel 2027, tipo, sector, ciudad, ejecutiva), vencimiento, indicadores a la fecha de corte y banderas `seg_*` para comunicaciones |
| `dim_evento` | 1 fila por evento 2026 (34) | Línea 2027, experiencia, modalidad, formato, fechas |
| `fact_membresia` | 1 fila por registro del CRM (historial) | Altas (`mes_alta`) y retiros (`mes_retiro_estimado`) mes a mes |
| `fact_asistencia` | persona × evento | Participación, personas distintas por empresa y cargo |
| `fact_encuesta` | 1 fila por respuesta (post-evento, presencial, virtual) | Satisfacción (`satisfaccion_indice` 1-5), NPS, evento inferido |
| `fact_encuesta_aspecto` | respuesta × aspecto calificado | Promedio 1-5 por aspecto |
| `fact_tema_interes` | respuesta × tema | Temas pedidos (selección o texto libre clasificado) |
| `fact_nps_actho` | respuesta de la encuesta de 90 días | Vacía hoy; lista para recibir respuestas |

**Auxiliares (`modelo_datos/auxiliares/`, no se cargan al modelo):**

| Tabla | Uso |
|---|---|
| `calidad_datos` | 1 fila por regla de limpieza: diagnóstico de calidad (entregable 5) |
| `dim_persona` | Ficha por persona, para consultas puntuales |

Llaves: `id_empresa` (EMP-xxxx), `id_persona` (P-xxxxx), `id_evento` (1-34), `id_respuesta`.

## Modelo predictivo de riesgo de no renovación

El script entrena una regresión logística (numpy, sin dependencias extra) y agrega a `dim_empresa`
las columnas `prob_no_renovar`, `riesgo_modelo` (Alto / Medio / Bajo) y `factores_modelo`.
El reporte completo (métricas, coeficientes, límites) queda en `auxiliares/modelo_riesgo.json`.

- **Aprende de:** empresas que dejaron de renovar en 2026 frente a afiliados vigentes.
- **Variables:** asistencias, personas y líneas en los 60 días previos a la decisión; participación previa en 2026; encuestas; comunidades; nivel, tipo y antigüedad.
- **Evita sesgos:** todas las empresas se miden con una ventana de 60 días, y a los vigentes se les asignan fechas emparejadas con las pérdidas (la agenda cambia por mes). No usa campos vacíos del CRM.
- **Validación:** 5 particiones estratificadas con semilla fija (resultados reproducibles). Corte 21-nov-2026: AUC 0,81; el 20 % con más riesgo concentra el 57 % de las pérdidas.
- **Semáforo:** Alto si la probabilidad es al menos el doble de la tasa base; Medio si la supera.
- **Reentrenar:** basta con volver a correr el script con los nuevos exportes.

## Decisiones principales

- **Afiliado vigente** = Estado de la Membresía en *Activo*, *Pronto a Expirar* o *Periodo de Gracia*.
- **Nivel 2027**: Estándar → Conectar, Premium → Crecer, Elite → Liderar, Persona Natural → oferta propia.
- **Empresa duplicada en CRM**: se toma como principal el registro vigente o, si no hay, el de expiración más reciente.
- **Asistencia**: se cuenta directamente en las hojas de evento (no en GENERAL, cuyas fórmulas subcuentan). Una persona cuenta una vez por evento.
- **Evento de cada encuesta**: se infiere por fecha (hasta 7 días después del evento) y modalidad; si hay dos eventos el mismo día se usa la ciudad. El método queda en `metodo_evento`.
- **Temas en texto libre**: clasificación por palabras clave (`TEMAS` en el script); lo que no encaja queda como "Otro / sin clasificar".
