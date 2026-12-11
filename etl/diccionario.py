#!/usr/bin/env python3
"""
Diccionario de datos del modelo ACTHO 360 (entregable 5).

- Describe cada tabla (contenido, granularidad, llave, relaciones) y cada columna
  (qué significa, de dónde sale, qué reglas de calidad la afectan).
- Lo que se puede medir se calcula de los datos: tipo, % de filas con dato y
  valores de ejemplo. Así el diccionario siempre corresponde a la última carga.
- El script de limpieza (etl_actho.py) lo genera en cada corrida como
  modelo_datos/auxiliares/diccionario_datos.csv y diccionario_tablas.csv.
  Si aparece una columna nueva sin descripción, lo avisa.
- Para el documento de entrega en Excel:
      py etl/diccionario.py --xlsx "entregables/Diccionario_y_calidad_ACTHO360.xlsx"
"""
from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent

# ----------------------------------------------------------------------------
# Tablas del modelo
# ----------------------------------------------------------------------------
TABLAS = {
    "dim_empresa": {
        "contenido": "Una fila por empresa: las del CRM (registro principal) y las que solo aparecen en eventos o encuestas (prospectos). Incluye los indicadores de participación, satisfacción, vencimiento, segmentos y el riesgo de no renovar calculados a la fecha de corte.",
        "granularidad": "Empresa", "llave": "id_empresa",
        "relaciones": "1 a muchos con fact_asistencia, fact_encuesta, fact_membresia y fact_tema_interes por id_empresa",
        "fuente": "CRM Zoho + asistencia + encuestas + modelo de riesgo",
    },
    "dim_evento": {
        "contenido": "Una fila por evento de 2026 (cada hoja del Excel de asistencia), clasificado en las líneas de la oferta 2027.",
        "granularidad": "Evento", "llave": "id_evento",
        "relaciones": "1 a muchos con fact_asistencia y fact_encuesta por id_evento",
        "fuente": "Excel de asistencia (hoja de homologación y una hoja por evento)",
    },
    "fact_asistencia": {
        "contenido": "Una fila por persona inscrita en un evento (sin duplicados persona × evento).",
        "granularidad": "Persona × evento", "llave": "id_asistencia",
        "relaciones": "Muchos a 1 con dim_evento (id_evento), dim_empresa (id_empresa) y dim_persona (id_persona)",
        "fuente": "Excel de asistencia 2026 (34 hojas, 13 formatos)",
    },
    "fact_encuesta": {
        "contenido": "Una fila por respuesta de encuesta post-evento (2025 y 2026), con su satisfacción, NPS y el evento al que se asignó.",
        "granularidad": "Respuesta", "llave": "id_respuesta",
        "relaciones": "Muchos a 1 con dim_empresa (id_empresa) y dim_evento (id_evento); 1 a muchos con fact_encuesta_aspecto y fact_tema_interes (id_respuesta)",
        "fuente": "Encuestas post-evento, presenciales y virtuales",
    },
    "fact_encuesta_aspecto": {
        "contenido": "Una fila por aspecto calificado de 1 a 5 en cada respuesta (expositor, contenido, logística...).",
        "granularidad": "Respuesta × aspecto", "llave": "id_respuesta + aspecto",
        "relaciones": "Muchos a 1 con fact_encuesta por id_respuesta",
        "fuente": "Encuestas presenciales y virtuales",
    },
    "fact_membresia": {
        "contenido": "Historial de membresías: todos los registros del CRM, incluidos cancelados y duplicados, para ver altas y retiros mes a mes.",
        "granularidad": "Registro del CRM", "llave": "id_registro_crm",
        "relaciones": "Muchos a 1 con dim_empresa por id_empresa",
        "fuente": "CRM Zoho",
    },
    "fact_tema_interes": {
        "contenido": "Una fila por tema que pidió una persona en una encuesta, marcado o detectado en texto libre.",
        "granularidad": "Respuesta × tema", "llave": "id_respuesta + tema",
        "relaciones": "Muchos a 1 con fact_encuesta (id_respuesta) y dim_empresa (id_empresa)",
        "fuente": "Encuestas (pregunta de temas y comentarios)",
    },
    "fact_nps_actho": {
        "contenido": "Respuestas de la encuesta de relación a 90 días (NPS de ACTHO). Hoy está vacía; se llena sola cuando el Excel tenga respuestas.",
        "granularidad": "Respuesta", "llave": "id_respuesta",
        "relaciones": "Muchos a 1 con dim_empresa por id_empresa (cuando la encuesta pida el código de empresa)",
        "fuente": "Encuesta 90 días (instrumento sin respuestas)",
    },
    "dim_persona": {
        "contenido": "Tabla auxiliar: una fila por persona que asistió o respondió encuestas, con su empresa principal y nivel de cargo.",
        "granularidad": "Persona", "llave": "id_persona",
        "relaciones": "1 a muchos con fact_asistencia y fact_encuesta por id_persona",
        "fuente": "Asistencia + encuestas",
    },
    "calidad_datos": {
        "contenido": "Tabla auxiliar: cada problema de calidad encontrado, la regla con que se resolvió y cuántos registros afectó.",
        "granularidad": "Regla de limpieza", "llave": "id",
        "relaciones": "Se referencia desde la columna 'reglas_calidad' de este diccionario",
        "fuente": "Generada por el script de limpieza",
    },
}
UBICACION = {"dim_persona": "auxiliares/", "calidad_datos": "auxiliares/"}

# ----------------------------------------------------------------------------
# Columnas: (descripción, origen, reglas de calidad relacionadas)
# ----------------------------------------------------------------------------
CRM = "CRM Zoho"
CAL = "Calculado"
SEG = "Calculado (segmento de comunicaciones)"
COLUMNAS: dict[str, dict[str, tuple[str, str, str]]] = {
    "dim_empresa": {
        "id_empresa": ("Código único de la empresa (EMP-xxxx). Es la llave que une CRM, asistencia y encuestas.", f"{CRM}: Nombre de Empresa [anonimizado]", "32"),
        "fecha_corte": ("Fecha a la que se calcularon los indicadores (vencimientos, últimos 90 días, riesgo).", "Parámetro del script", ""),
        "id_registro_crm": ("Registro del CRM elegido como principal cuando la empresa tiene varios.", f"{CRM}: ID de registro", "18"),
        "registros_en_crm": ("Cuántos registros tiene la empresa en el CRM (más de 1 = duplicada).", CAL, "18"),
        "ejecutiva_kam": ("Ejecutiva de cuenta (KAM) dueña de la empresa en el CRM.", f"{CRM}: Propietario de Empresa", "3, 4"),
        "estado_membresia": ("Estado de la membresía: Activo, Pronto a Expirar, Periodo de Gracia, Cancelado, Expirado, Inactivo, Sin dato o No afiliado.", f"{CRM}: Estado de la Membresía", "15"),
        "es_vigente": ("Verdadero si la empresa es afiliada vigente: estado Activo, Pronto a Expirar o Periodo de Gracia.", CAL, "15"),
        "alerta_estado": ("Aviso cuando el CRM la tiene vigente pero su fecha de expiración pasó hace más de 60 días (revisar en el CRM).", CAL, "16"),
        "tipo_membresia": ("Quién se afilia: Empresa, Consultoras, Persona Natural o Universidades.", f"{CRM}: Tipo de Membresía (corregido)", "5"),
        "categoria_membresia": ("Categoría de la oferta anterior: Estándar, Premium, Elite, Personal o Plus.", f"{CRM}: Categoría de Membresía (corregida)", "5, 6"),
        "nivel_2027": ("Nivel en la oferta 2027: Conectar (Estándar), Crecer (Premium), Liderar (Elite) o Persona Natural (oferta propia).", "Calculado con la tabla de equivalencias de ACTHO", "5"),
        "fecha_afiliacion": ("Fecha de afiliación de la membresía actual.", f"{CRM}: Fecha de Afiliación", "14, 34"),
        "miembro_desde": ("Fecha desde la que la empresa es miembro de ACTHO (primera afiliación).", f"{CRM}: Miembro Desde el", ""),
        "fecha_expiracion": ("Fecha en que vence la membresía.", f"{CRM}: Fecha de Expiración Afiliación", ""),
        "tipo_compania": ("Relación de la compañía con ACTHO en el CRM (Asociado, Cliente, Aliado, Otro).", f"{CRM}: Tipo de Compañía", "13"),
        "tipo_empresa": ("Origen del capital: Nacional Privada, Multinacional Colombiana, Multinacional Extranjera, Pública, Multilatina.", f"{CRM}: Tipo de Empresa", ""),
        "sector": ("Sector económico.", f"{CRM}: Sector Económico", "10"),
        "subsector": ("Subsector económico.", f"{CRM}: Subsector Económico [anonimizado]", "11"),
        "cantidad_empleados": ("Rango de empleados tal como está en el CRM (1-50, 51-200, 201-1.000...).", f"{CRM}: Cantidad de Empleados", "9"),
        "tamano_empresa": ("Tamaño de la empresa: Micro, Pequeña, Mediana o Grande.", f"{CRM}: Tamaño de la Empresa", ""),
        "ciudad": ("Ciudad de la empresa (si falta, la de facturación).", f"{CRM}: Ciudad / Ciudad de facturación", "1, 7, 8"),
        "departamento": ("Departamento de la empresa.", f"{CRM}: Departamento", ""),
        "region": ("Región de la empresa.", f"{CRM}: Región", "12"),
        "vinculado_comunidades": ("Verdadero si el CRM marca la empresa como vinculada a comunidades.", f"{CRM}: Vinculado a Comunidades", ""),
        "n_comunidades": ("En cuántas de las 7 comunidades de ACTHO tiene personas la empresa.", CAL, "17"),
        "com_hr_estrategico": ("Personas de la empresa en la comunidad HR Estratégico.", f"{CRM}: HR Estratégico", ""),
        "com_mas_que_un_salario": ("Personas de la empresa en la comunidad Más que un Salario.", f"{CRM}: Mas que un Salario", ""),
        "com_gente_que_crece": ("Personas de la empresa en la comunidad Gente que Crece.", f"{CRM}: Gente que Crece", ""),
        "com_talento_aumentado": ("Personas de la empresa en la comunidad Talento Aumentado (columna vacía en el exporte).", f"{CRM}: Talento Aumentado", "17"),
        "com_talento_que_elige": ("Personas de la empresa en la comunidad Talento que Elige.", f"{CRM}: Talento que Elige", ""),
        "com_mujeres_hr": ("Personas de la empresa en la comunidad Mujeres HR.", f"{CRM}: Mujeres HR", ""),
        "com_conexion_juridico_legal": ("Personas de la empresa en la comunidad Conexión Jurídico y Legal (columna vacía en el exporte).", f"{CRM}: Conexión Jurídico y Legal", "17"),
        "influenciador": ("Marca de empresa influenciadora en el CRM.", f"{CRM}: Influenciador", ""),
        "ultima_actividad_crm": ("Fecha de la última actividad registrada en el CRM.", f"{CRM}: Hora de la última actividad", ""),
        "en_crm": ("Verdadero si la empresa existe en el CRM; falso si solo aparece en eventos o encuestas.", CAL, ""),
        "segmento_relacion": ("Relación con ACTHO: Afiliado vigente, Ex afiliado / sin membresía vigente o No afiliado (prospecto).", CAL, ""),
        "asistencias_total": ("Asistencias de personas de la empresa a eventos de 2026.", "Calculado de fact_asistencia", "25, 26"),
        "eventos_distintos": ("Eventos distintos a los que asistió alguien de la empresa en 2026.", "Calculado de fact_asistencia", ""),
        "personas_distintas": ("Personas distintas de la empresa que asistieron en 2026.", "Calculado de fact_asistencia", ""),
        "ultima_asistencia": ("Fecha del último evento al que asistió alguien de la empresa.", "Calculado de fact_asistencia", ""),
        "lineas_usadas": ("Líneas de la oferta 2027 que usó la empresa (separadas por coma).", "Calculado de fact_asistencia + dim_evento", ""),
        "niveles_cargo": ("Niveles de cargo de quienes asistieron (separados por coma).", "Calculado de fact_asistencia", ""),
        "asistencias_ult_90d": ("Asistencias en los 90 días anteriores a la fecha de corte.", "Calculado de fact_asistencia", ""),
        "personas_ult_90d": ("Personas distintas que asistieron en los 90 días anteriores a la fecha de corte.", "Calculado de fact_asistencia", ""),
        "encuestas_respondidas": ("Encuestas respondidas por personas de la empresa (2025 y 2026).", "Calculado de fact_encuesta", "27, 28"),
        "satisfaccion_promedio": ("Promedio del índice de satisfacción (1 a 5) de las encuestas de la empresa.", "Calculado de fact_encuesta", ""),
        "satisfaccion_minima": ("Calificación de satisfacción más baja (1 a 5) que dio alguien de la empresa.", "Calculado de fact_encuesta", ""),
        "nps_respuestas": ("Respuestas de la empresa que incluyen la pregunta de recomendación (0 a 10).", "Calculado de fact_encuesta", ""),
        "nps_empresa": ("NPS de la empresa: % de promotores (9-10) menos % de detractores (0-6).", "Calculado de fact_encuesta", ""),
        "promotores": ("Respuestas con recomendación 9 o 10.", "Calculado de fact_encuesta", ""),
        "detractores": ("Respuestas con recomendación de 0 a 6.", "Calculado de fact_encuesta", ""),
        "ultima_encuesta": ("Fecha de la última encuesta respondida por la empresa.", "Calculado de fact_encuesta", ""),
        "dias_sin_asistir": ("Días entre la última asistencia y la fecha de corte.", CAL, ""),
        "dias_para_vencer": ("Días entre la fecha de corte y la fecha de expiración (negativo = ya venció).", CAL, ""),
        "tramo_vencimiento": ("Vencida, 0-30 días, 31-60 días, 61-90 días, Más de 90 días o Sin fecha.", CAL, ""),
        "antiguedad_dias": ("Días como afiliada a la fecha de corte (desde la afiliación o, si falta, desde 'miembro desde').", CAL, "34"),
        "seg_paga_no_participa": ("Segmento: afiliado vigente sin ninguna asistencia en los últimos 90 días.", SEG, ""),
        "seg_vence_90d": ("Segmento: afiliado vigente cuya membresía vence en los próximos 90 días.", SEG, ""),
        "seg_un_solo_contacto": ("Segmento: afiliado vigente donde siempre asiste la misma persona.", SEG, ""),
        "seg_nuevo_afiliado": ("Segmento: afiliado vigente con 90 días o menos de antigüedad.", SEG, ""),
        "seg_detractor": ("Segmento 'Calificaron bajo': afiliado vigente con alguna satisfacción por debajo de 4,5 de 5 o un NPS de 0 a 6.", SEG, ""),
        "seg_promotor": ("Segmento: empresa con al menos una recomendación de 9 o 10.", SEG, ""),
        "seg_asistente_no_afiliado": ("Segmento: empresa no afiliada (prospecto o ex afiliada) que asistió a eventos.", SEG, ""),
        "prob_no_renovar": ("Probabilidad (0 a 1) de no renovar según el modelo predictivo. Solo afiliados vigentes.", "Modelo de riesgo (regresión logística)", "35"),
        "riesgo_modelo": ("Semáforo: Alto (≥ 2 veces la tasa base de pérdida), Medio (≥ tasa base) o Bajo.", "Modelo de riesgo", "35"),
        "factores_modelo": ("Razones principales del riesgo de la empresa, en lenguaje simple.", "Modelo de riesgo", "35"),
    },
    "dim_evento": {
        "id_evento": ("Número del evento (orden de las hojas del Excel de asistencia).", CAL, ""),
        "hoja_origen": ("Nombre de la hoja del Excel de donde salió el evento.", "Excel de asistencia", "21"),
        "fecha_inicio": ("Fecha del evento (o primer día, si dura varios).", "Hoja de homologación", "19"),
        "nombre_evento": ("Nombre del evento.", "Hoja de homologación", ""),
        "linea_2027": ("Línea de la oferta 2027: Anticipar, Foro, Pares o Evento grande.", "Hoja de homologación", ""),
        "experiencia": ("Experiencia de la oferta 2027 a la que corresponde (Actho Legislativo, Actho de Valentía...).", "Hoja de homologación", ""),
        "modalidad": ("Presencial, Virtual o Híbrido.", "Hoja de homologación", ""),
        "fecha_fin": ("Último día del evento (igual a fecha_inicio si dura un día).", "Hoja de homologación", "19"),
        "formato": ("Webinar, Foro, Taller, Experiencia, Evento grande o Conferencia (deducido del nombre).", CAL, ""),
        "ciudad_evento": ("Ciudad del evento presencial, cuando se puede saber.", "Hoja de homologación", ""),
        "mes": ("Mes del evento (AAAA-MM).", CAL, ""),
    },
    "fact_asistencia": {
        "id_asistencia": ("Número único de la asistencia.", CAL, ""),
        "id_evento": ("Evento al que asistió (llave a dim_evento).", CAL, "21"),
        "id_empresa": ("Empresa del asistente (llave a dim_empresa). SIN-EMPRESA si no se registró.", "Excel de asistencia", "23, 24"),
        "id_persona": ("Código único de la persona (P-xxxxx).", "Excel de asistencia [anonimizado]", "25"),
        "nivel_cargo": ("Nivel de cargo homologado: Alta dirección, Dirección / Gerencia, Jefatura / Coordinación, Profesional / Analista / Consultor, Estudiante, Otro o Sin dato.", "Excel de asistencia (homologado)", ""),
        "costo": ("Si la persona pagó la inscripción: Con costo o Sin costo.", "Excel de asistencia", ""),
        "autoriza_datos": ("Si la persona autorizó el uso de sus datos (Sí / No). Comunicaciones solo usa contactos con Sí.", "Excel de asistencia", ""),
        "ciudad_asistente": ("Ciudad del asistente, cuando la hoja la trae.", "Excel de asistencia", "7"),
        "codigo_sin_titulo": ("Columna sin título con valores 1 y 2. Se conserva sin interpretar hasta que ACTHO confirme su significado.", "Excel de asistencia (primera columna)", "22"),
        "fecha_evento": ("Fecha del evento (copiada de dim_evento para facilitar filtros).", CAL, "19"),
        "empresa_afiliada_vigente": ("Verdadero si la empresa del asistente es afiliada vigente a la fecha de corte.", CAL, ""),
    },
    "fact_encuesta": {
        "id_respuesta": ("Código único de la respuesta (PE-, PR-, VI- según la encuesta).", CAL, ""),
        "fuente": ("Encuesta de origen: Post-evento (con NPS), Eventos presenciales o Eventos virtuales.", "Archivo de encuesta", ""),
        "fecha_respuesta": ("Fecha en que se respondió.", "Encuesta", ""),
        "id_persona": ("Persona que respondió (llave a dim_persona).", "Encuesta [anonimizado]", ""),
        "id_empresa": ("Empresa de quien respondió. SIN-EMPRESA si no se pudo identificar.", "Encuesta (código, correo o nombre)", "27, 28"),
        "nivel_cargo": ("Nivel de cargo homologado de quien respondió.", "Encuesta (homologado)", ""),
        "ciudad": ("Ciudad de quien respondió.", "Encuesta", "7"),
        "afiliado_declarado": ("Si la persona dice ser afiliada (pregunta de la encuesta post-evento).", "Encuesta post-evento", ""),
        "interes_afiliarse": ("Interés en afiliarse de quien no es afiliado: Sí, Tal vez más adelante o No.", "Encuesta post-evento", ""),
        "modalidad": ("Modalidad del evento evaluado: Presencial o Virtual.", "Encuesta", ""),
        "satisfaccion_general": ("Satisfacción general de 1 a 5, cuando la encuesta la pregunta.", "Encuesta post-evento", ""),
        "nps_puntaje": ("Probabilidad de recomendar de 0 a 10, cuando la encuesta la pregunta.", "Encuesta post-evento", ""),
        "promedio_aspectos": ("Promedio de las calificaciones de 1 a 5 de los aspectos evaluados.", "Calculado de fact_encuesta_aspecto", ""),
        "comentario_positivo": ("Lo que más le gustó (texto libre).", "Encuesta", ""),
        "comentario_mejora": ("Lo que se puede mejorar (texto libre).", "Encuesta", ""),
        "temas_texto": ("Temas que pide para próximos espacios, tal como los escribió o marcó.", "Encuesta", ""),
        "acepta_novedades": ("Si acepta recibir novedades de ACTHO.", "Encuesta", ""),
        "empresa_en_crm_encuesta": ("Si la empresa del encuestado está en el CRM según la encuesta (Sí, No o Sin dato).", "Encuesta", ""),
        "metodo_asignacion_empresa": ("Cómo se identificó la empresa: Correo exacto, Nombre de empresa, Dominio del correo, Sin coincidencia o Sin datos.", CAL, "28"),
        "anio": ("Año de la respuesta (separa los formularios 2025 reutilizados en 2026).", CAL, "29"),
        "satisfaccion_indice": ("Satisfacción de 1 a 5 usada en el tablero: la satisfacción general o, si no existe, el promedio de aspectos.", CAL, ""),
        "nps_categoria": ("Promotor (9-10), Pasivo (7-8) o Detractor (0-6).", CAL, ""),
        "id_evento": ("Evento 2026 al que se asignó la respuesta (llave a dim_evento). Vacío si no se pudo inferir.", CAL, "30"),
        "metodo_evento": ("Cómo se asignó el evento: Fecha, Fecha + ciudad, ambiguo o Sin evento en la ventana de fechas.", CAL, "30"),
        "dias_desde_evento": ("Días entre el evento asignado y la respuesta (máximo 7).", CAL, "30"),
        "empresa_afiliada_vigente": ("Verdadero si la empresa de quien respondió es afiliada vigente a la fecha de corte.", CAL, ""),
    },
    "fact_encuesta_aspecto": {
        "id_respuesta": ("Respuesta a la que pertenece la calificación (llave a fact_encuesta).", CAL, ""),
        "aspecto": ("Aspecto calificado: Expositor(es), Contenido, Recepción, Espacio, Alimentación, Manejo del tiempo...", "Encuesta (nombre de la pregunta)", ""),
        "calificacion": ("Calificación de 1 a 5.", "Encuesta", ""),
        "modalidad_aspecto": ("Presencial o Virtual, según la encuesta.", "Encuesta", ""),
    },
    "fact_membresia": {
        "id_registro_crm": ("Registro del CRM.", f"{CRM}: ID de registro", ""),
        "id_empresa": ("Empresa (llave a dim_empresa).", f"{CRM}: Nombre de Empresa [anonimizado]", ""),
        "es_registro_principal": ("Verdadero si es el registro que se usa en dim_empresa (el vigente o el de expiración más reciente).", CAL, "18"),
        "ejecutiva_kam": ("Ejecutiva de cuenta dueña del registro.", f"{CRM}: Propietario de Empresa", "3"),
        "estado_membresia": ("Estado de la membresía del registro.", f"{CRM}: Estado de la Membresía", "15"),
        "es_vigente": ("Verdadero si el registro está vigente.", CAL, ""),
        "tipo_membresia": ("Tipo de membresía corregido.", f"{CRM}: Tipo de Membresía", "5"),
        "categoria_membresia": ("Categoría corregida.", f"{CRM}: Categoría de Membresía", "5, 6"),
        "nivel_2027": ("Nivel en la oferta 2027.", CAL, "5"),
        "fecha_afiliacion": ("Fecha de afiliación del registro.", f"{CRM}: Fecha de Afiliación", "14, 34"),
        "fecha_expiracion": ("Fecha de expiración del registro.", f"{CRM}: Fecha de Expiración Afiliación", ""),
        "mes_alta": ("Mes de la afiliación (AAAA-MM), para contar altas por mes.", CAL, "34"),
        "es_retiro": ("Verdadero si el registro está Cancelado, Expirado o Inactivo.", CAL, ""),
        "fecha_retiro_estimada": ("Fecha aproximada del retiro: la de expiración, porque el CRM no guarda la de cancelación.", CAL, "33"),
        "mes_retiro_estimado": ("Mes aproximado del retiro (AAAA-MM).", CAL, "33"),
    },
    "fact_tema_interes": {
        "id_respuesta": ("Respuesta donde se pidió el tema (llave a fact_encuesta).", CAL, ""),
        "tema": ("Tema homologado (Legislación laboral, Inteligencia artificial aplicada a talento humano...). 'Otro / sin clasificar' si no coincide con ninguno.", "Clasificación por palabras clave", ""),
        "origen": ("Selección en encuesta (marcado en la lista) o Texto libre (palabras clave).", CAL, ""),
        "texto": ("Texto original de donde salió el tema.", "Encuesta", ""),
        "id_empresa": ("Empresa de quien pidió el tema.", "fact_encuesta", ""),
        "id_persona": ("Persona que pidió el tema.", "fact_encuesta", ""),
        "fuente": ("Encuesta de origen.", "fact_encuesta", ""),
    },
    "fact_nps_actho": {
        "id_respuesta": ("Código de la respuesta.", "Encuesta 90 días", "31"),
        "fecha_respuesta": ("Fecha de la respuesta.", "Encuesta 90 días", ""),
        "nombre_empresa_texto": ("Nombre de la empresa escrito por quien responde (la encuesta no pide el código).", "Encuesta 90 días", "31"),
        "id_empresa": ("Empresa (queda vacía hasta que la encuesta pida el código de empresa).", "Encuesta 90 días", "31"),
        "cargo": ("Cargo de quien responde.", "Encuesta 90 días", ""),
        "nps_puntaje": ("Probabilidad de recomendar ACTHO de 0 a 10 (pregunta 1.1).", "Encuesta 90 días", ""),
        "nps_categoria": ("Promotor, Pasivo o Detractor.", CAL, ""),
        "razon_calificacion": ("Razón de la calificación (pregunta 1.2).", "Encuesta 90 días", ""),
        "expectativas_cumplidas": ("Si se cumplieron sus expectativas (pregunta 2.2).", "Encuesta 90 días", ""),
        "calif_bienvenida": ("Calificación de la bienvenida (pregunta 5.1).", "Encuesta 90 días", ""),
        "calif_acompanamiento": ("Calificación del acompañamiento (pregunta 5.2).", "Encuesta 90 días", ""),
        "intencion_renovar": ("Intención de renovar (pregunta 6.1).", "Encuesta 90 días", ""),
        "quiere_contacto": ("Si quiere que lo contacten (pregunta 6.2).", "Encuesta 90 días", ""),
    },
    "dim_persona": {
        "id_persona": ("Código único de la persona (P-xxxxx).", "Asistencia y encuestas [anonimizado]", ""),
        "asistencias": ("Eventos distintos a los que asistió en 2026.", "Calculado de fact_asistencia", ""),
        "primera_asistencia": ("Fecha de su primer evento en 2026.", "Calculado de fact_asistencia", ""),
        "ultima_asistencia": ("Fecha de su último evento en 2026.", "Calculado de fact_asistencia", ""),
        "id_empresa": ("Empresa principal: la que más se repite en sus asistencias (o encuestas).", CAL, ""),
        "nivel_cargo": ("Nivel de cargo más reciente conocido.", CAL, ""),
        "encuestas_respondidas": ("Encuestas que respondió.", "Calculado de fact_encuesta", ""),
    },
    "calidad_datos": {
        "id": ("Número de la regla.", CAL, ""),
        "fuente": ("Fuente donde se encontró el problema.", CAL, ""),
        "problema": ("Problema de calidad encontrado.", CAL, ""),
        "regla_aplicada": ("Cómo se resolvió.", CAL, ""),
        "registros_afectados": ("Registros afectados en la última carga.", CAL, ""),
        "detalle": ("Detalle o ejemplo.", CAL, ""),
    },
}

RECOMENDACIONES = [
    ("Fecha y motivo de cancelación", "CRM Zoho", "No se sabe cuándo ni por qué se va un afiliado: 357 de 523 retiros no tienen ninguna fecha.",
     "Agregar los campos obligatorios 'Fecha de cancelación' y 'Motivo de cancelación' (lista cerrada) al pasar a Cancelado.", "Ejecutivas / administrador de Zoho", "Retención real por mes y aprendizaje del modelo de riesgo"),
    ("Fecha de renovación", "CRM Zoho", "La renovación solo se nota porque cambia la fecha de expiración.",
     "Registrar la fecha de cada renovación (o una oportunidad ganada por renovación) en vez de sobrescribir la expiración.", "Ejecutivas", "Tasa de renovación por ciclo"),
    ("Código de empresa en todas las encuestas", "Encuestas", "291 respuestas se asignaron por nombre o dominio del correo y 142 quedaron sin empresa; la encuesta de 90 días ni siquiera lo pide.",
     "Pedir el código de empresa (o NIT sin dígito de verificación) como pregunta obligatoria o enviarlo precargado en el enlace.", "Experiencias / Comunicaciones", "Satisfacción y NPS por afiliado, por ejecutiva y en el modelo de riesgo"),
    ("Código de evento en cada encuesta", "Encuestas", "Las encuestas no dicen a qué evento corresponden: se infiere por fecha y modalidad, y 14 respuestas de 2026 quedaron sin evento.",
     "Usar un enlace de encuesta por evento o una pregunta oculta con el código del evento.", "Experiencias", "Satisfacción y NPS exactos por evento y línea"),
    ("Una sola plantilla de asistencia", "Asistencia", "34 hojas con 13 formatos distintos; la hoja GENERAL deja por fuera el 40 % de las asistencias.",
     "Plantilla única con columnas fijas (código de empresa, código de persona, cargo, autorización) y listas desplegables; eliminar las fórmulas de la hoja GENERAL.", "Experiencias", "Carga automática sin reglas especiales"),
    ("Listas cerradas en Zoho", "CRM Zoho", "Ciudades, sectores, categorías y rangos de empleados escritos de varias formas; tipo y categoría intercambiados en 119 registros.",
     "Convertir ciudad, sector, tamaño, tipo y categoría de membresía en campos de selección; separar tipo (quién se afilia) de nivel 2027.", "Administrador de Zoho", "Filtros confiables sin limpieza"),
    ("Validaciones de fechas", "CRM Zoho", "Una fecha de afiliación en 2066; 350 registros sin fecha de afiliación.",
     "Hacer obligatoria la fecha de afiliación y no permitir fechas futuras.", "Administrador de Zoho", "Altas por mes y antigüedad correctas"),
    ("Un solo registro por empresa", "CRM Zoho", "20 empresas con varios registros en el CRM.",
     "Usar el NIT como campo único y fusionar duplicados antes de crear un registro nuevo.", "Administrador de Zoho", "Conteo exacto de afiliados"),
    ("Estado sincronizado con la fecha", "CRM Zoho", "6 empresas siguen como vigentes aunque su membresía venció hace más de 60 días.",
     "Regla automática que pase a Expirado al terminar el periodo de gracia, o revisión mensual de la lista que marca el tablero.", "Administrador de Zoho", "Base vigente real"),
    ("Significado de la columna sin título", "Asistencia", "Una columna sin título con valores 1 y 2 en 2.053 asistencias.",
     "Ponerle nombre a la columna o eliminarla de la plantilla.", "Experiencias", "Evitar interpretaciones erróneas"),
]


# Columnas de texto libre: no se listan valores de ejemplo (son respuestas abiertas).
TEXTO_LIBRE = {"comentario_positivo", "comentario_mejora", "temas_texto", "texto", "razon_calificacion", "nombre_evento",
               "factores_modelo", "problema", "regla_aplicada", "detalle", "nombre_empresa_texto"}


def _tipo(s: pd.Series, col: str) -> str:
    v = s.dropna()
    if pd.api.types.is_bool_dtype(s) or (len(v) and not pd.api.types.is_numeric_dtype(s) and set(v.astype(str)) <= {"True", "False"}):
        return "Sí / No"
    if col.startswith(("fecha", "ultima_", "primera_", "miembro_desde")):
        return "Fecha (AAAA-MM-DD)"
    if col in ("mes", "mes_alta", "mes_retiro_estimado"):
        return "Mes (AAAA-MM)"
    if pd.api.types.is_numeric_dtype(s):
        return "Número entero" if s.dropna().apply(lambda x: float(x).is_integer()).all() else "Número decimal"
    return "Texto"


def _ejemplos(s: pd.Series, tipo: str, col: str = "") -> str:
    v = s.dropna()
    if not pd.api.types.is_numeric_dtype(v):
        v = v[v.astype(str).str.strip().str.len() > 1]   # sin vacíos ni respuestas de un carácter
    if v.empty:
        return "Sin datos todavía" if s.empty else ""
    if col in TEXTO_LIBRE:
        return "Texto libre"
    if tipo == "Sí / No":
        return "Verdadero / Falso"
    distintos = v.astype(str).value_counts()
    if tipo == "Texto" and len(distintos) <= 8:
        return " · ".join(distintos.index[:8])
    if tipo.startswith("Número"):
        return f"de {v.min():g} a {v.max():g}"
    if tipo.startswith(("Fecha", "Mes")):
        t = v.astype(str).str[:10] if tipo.startswith("Fecha") else v.astype(str)
        return f"de {t.min()} a {t.max()}"
    return " · ".join(distintos.index[:3])


def generar(tablas: dict[str, pd.DataFrame]) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Devuelve (diccionario de columnas, resumen de tablas, columnas sin documentar)."""
    filas, resumen, faltan = [], [], []
    for nombre, meta in TABLAS.items():
        df = tablas.get(nombre)
        if df is None:
            continue
        resumen.append({"tabla": nombre, "archivo": f"modelo_datos/{UBICACION.get(nombre, '')}{nombre}.csv",
                        "filas": len(df), "columnas": len(df.columns), **meta})
        desc = COLUMNAS.get(nombre, {})
        for col in df.columns:
            s = df[col]
            tipo = _tipo(s, col)
            d, origen, reglas = desc.get(col, ("(sin descripción)", "", ""))
            if col not in desc:
                faltan.append(f"{nombre}.{col}")
            filas.append({
                "tabla": nombre, "columna": col, "descripcion": d, "tipo": tipo, "origen": origen,
                "pct_con_dato": round(100 * s.notna().mean()) if len(df) else None,
                "valores": _ejemplos(s, tipo, col), "reglas_calidad": reglas,
                "es_llave": "Sí" if col == meta["llave"] or col in ("id_empresa", "id_evento", "id_persona", "id_respuesta") else "",
            })
    return pd.DataFrame(filas), pd.DataFrame(resumen), faltan


def leer_modelo(carpeta: Path) -> dict[str, pd.DataFrame]:
    tablas = {}
    for nombre in TABLAS:
        ruta = carpeta / f"{UBICACION.get(nombre, '')}{nombre}.csv"
        if ruta.exists():
            tablas[nombre] = pd.read_csv(ruta, low_memory=False)
    return tablas


def exportar_excel(dic: pd.DataFrame, tablas: pd.DataFrame, calidad: pd.DataFrame, ruta: Path, fecha_corte: str):
    """Documento de entrega: léame, tablas, diccionario, diagnóstico de calidad y recomendaciones."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    morado = PatternFill("solid", fgColor="5100BB")
    blanco = Font(bold=True, color="FFFFFF", name="Calibri")
    wb = Workbook()

    def hoja(titulo, df, anchos):
        ws = wb.create_sheet(titulo)
        ws.append(list(df.columns))
        for fila in df.itertuples(index=False):
            ws.append([None if (isinstance(x, float) and pd.isna(x)) else x for x in fila])
        for c in ws[1]:
            c.fill, c.font = morado, blanco
            c.alignment = Alignment(vertical="center", wrap_text=True)
        for i, ancho in enumerate(anchos, start=1):
            ws.column_dimensions[get_column_letter(i)].width = ancho
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.alignment = Alignment(vertical="top", wrap_text=True)
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        return ws

    ws = wb.active
    ws.title = "Léame"
    texto = [
        ("ACTHO 360 · Diccionario de datos y diagnóstico de calidad", True),
        (f"Datos al {fecha_corte}. Entregable 5 del Reto Estudia.", False),
        ("", False),
        ("Qué contiene", True),
        ("Tablas: las 8 tablas del modelo y 2 auxiliares, con su granularidad, llave y relaciones.", False),
        ("Diccionario: qué significa cada columna, de dónde sale, % de filas con dato, valores y reglas de calidad que la afectan.", False),
        ("Calidad de datos: cada problema encontrado en las fuentes, cómo se resolvió y cuántos registros afectó.", False),
        ("Recomendaciones de captura: qué cambiar en la forma de registrar la información (entregable 6).", False),
        ("", False),
        ("Cómo se une la información", True),
        ("Todas las tablas comparten el código de empresa (id_empresa, EMP-xxxx) y el de persona (id_persona, P-xxxxx).", False),
        ("Modelo en estrella: dim_empresa y dim_evento en el centro; asistencia, encuestas, membresías y temas como tablas de hechos.", False),
        ("", False),
        ("Cómo se mantiene al día", True),
        ("El script etl/etl_actho.py regenera las tablas, el diagnóstico y el diccionario cada vez que llegan exportes nuevos.", False),
        ("La columna 'reglas_calidad' del diccionario remite al número de regla de la hoja 'Calidad de datos'.", False),
    ]
    for t, negrita in texto:
        ws.append([t])
        if negrita:
            ws.cell(row=ws.max_row, column=1).font = Font(bold=True, size=14 if ws.max_row == 1 else 12, color="5100BB")
    ws.column_dimensions["A"].width = 120

    hoja("Tablas", tablas[["tabla", "archivo", "filas", "columnas", "contenido", "granularidad", "llave", "relaciones", "fuente"]],
         [22, 36, 8, 10, 70, 18, 20, 55, 40])
    d = dic.rename(columns={"pct_con_dato": "% con dato", "reglas_calidad": "reglas de calidad", "es_llave": "llave"})
    hoja("Diccionario", d[["tabla", "columna", "descripcion", "tipo", "origen", "% con dato", "valores", "reglas de calidad", "llave"]],
         [20, 28, 70, 16, 38, 10, 45, 12, 8])
    hoja("Calidad de datos", calidad.rename(columns={"id": "regla", "regla_aplicada": "cómo se resolvió", "registros_afectados": "registros afectados"}),
         [7, 16, 50, 60, 12, 50])
    rec = pd.DataFrame(RECOMENDACIONES, columns=["recomendación", "sistema", "problema que resuelve", "qué cambiar", "responsable sugerido", "qué mejora en el tablero"])
    rec.insert(0, "#", range(1, len(rec) + 1))
    hoja("Recomendaciones de captura", rec, [5, 32, 14, 55, 60, 26, 40])
    ruta.parent.mkdir(parents=True, exist_ok=True)
    wb.save(ruta)


def main():
    ap = argparse.ArgumentParser(description="Diccionario de datos de ACTHO 360")
    ap.add_argument("--modelo", type=Path, default=RAIZ / "modelo_datos")
    ap.add_argument("--xlsx", type=Path, default=RAIZ / "entregables" / "Diccionario_y_calidad_ACTHO360.xlsx")
    args = ap.parse_args()
    tablas = leer_modelo(args.modelo)
    dic, resumen, faltan = generar(tablas)
    corte = str(tablas["dim_empresa"]["fecha_corte"].iloc[0]) if "dim_empresa" in tablas else ""
    exportar_excel(dic, resumen, tablas.get("calidad_datos", pd.DataFrame()), args.xlsx, corte)
    print(f"Diccionario: {len(dic)} columnas de {len(resumen)} tablas -> {args.xlsx}")
    if faltan:
        print("Columnas sin descripción:", ", ".join(faltan))


if __name__ == "__main__":
    main()
