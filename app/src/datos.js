// Carga el modelo de datos que genera el script de limpieza (../modelo_datos)
// y convierte los textos del CSV a números, fechas y booleanos.
import fs from 'node:fs';
import path from 'node:path';
import { csvParse } from 'd3';

export const CARPETA_MODELO = path.resolve(
  process.env.MODELO_DATOS || path.join(import.meta.dirname, '../../modelo_datos'),
);

const ARCHIVOS = {
  empresas: 'dim_empresa.csv',
  eventos: 'dim_evento.csv',
  asistencia: 'fact_asistencia.csv',
  encuestas: 'fact_encuesta.csv',
  aspectos: 'fact_encuesta_aspecto.csv',
  temas: 'fact_tema_interes.csv',
  membresia: 'fact_membresia.csv',
  npsActho: 'fact_nps_actho.csv',
  calidad: 'auxiliares/calidad_datos.csv',
};

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const bool = (v) => v === 'True' || v === 'true' || v === '1';
const txt = (v) => (v === undefined || v === '' ? null : v);

function leer(nombre) {
  const ruta = path.join(CARPETA_MODELO, nombre);
  if (!fs.existsSync(ruta)) throw new Error(`Falta ${ruta}. Corre primero "npm run etl".`);
  const texto = fs.readFileSync(ruta, 'utf8').replace(/^﻿/, ''); // quita el BOM de utf-8-sig
  return csvParse(texto);
}

export function cargarModelo() {
  const r = Object.fromEntries(Object.entries(ARCHIVOS).map(([k, f]) => [k, leer(f)]));

  const empresas = r.empresas.map((e) => ({
    id_empresa: e.id_empresa,
    fecha_corte: e.fecha_corte,
    en_crm: bool(e.en_crm),
    es_vigente: bool(e.es_vigente),
    segmento_relacion: e.segmento_relacion,
    ejecutiva_kam: e.ejecutiva_kam,
    estado_membresia: e.estado_membresia,
    nivel_2027: e.nivel_2027,
    tipo_membresia: e.tipo_membresia,
    sector: e.sector,
    ciudad: e.ciudad,
    tamano_empresa: e.tamano_empresa,
    fecha_afiliacion: txt(e.fecha_afiliacion),
    fecha_expiracion: txt(e.fecha_expiracion),
    dias_para_vencer: num(e.dias_para_vencer),
    antiguedad_dias: num(e.antiguedad_dias),
    asistencias_total: num(e.asistencias_total) || 0,
    asistencias_ult_90d: num(e.asistencias_ult_90d) || 0,
    eventos_distintos: num(e.eventos_distintos) || 0,
    personas_distintas: num(e.personas_distintas) || 0,
    ultima_asistencia: txt(e.ultima_asistencia),
    lineas_usadas: txt(e.lineas_usadas),
    niveles_cargo: txt(e.niveles_cargo),
    encuestas_respondidas: num(e.encuestas_respondidas) || 0,
    satisfaccion_promedio: num(e.satisfaccion_promedio),
    satisfaccion_minima: num(e.satisfaccion_minima),
    promotores: num(e.promotores) || 0,
    detractores: num(e.detractores) || 0,
    prob_no_renovar: num(e.prob_no_renovar),
    riesgo_modelo: txt(e.riesgo_modelo),
    factores_modelo: txt(e.factores_modelo),
    seg_paga_no_participa: bool(e.seg_paga_no_participa),
    seg_vence_90d: bool(e.seg_vence_90d),
    seg_un_solo_contacto: bool(e.seg_un_solo_contacto),
    seg_nuevo_afiliado: bool(e.seg_nuevo_afiliado),
    seg_detractor: bool(e.seg_detractor),
    seg_promotor: bool(e.seg_promotor),
    seg_asistente_no_afiliado: bool(e.seg_asistente_no_afiliado),
  }));

  const asistencia = r.asistencia.map((a) => ({
    id_evento: num(a.id_evento),
    id_empresa: a.id_empresa,
    id_persona: txt(a.id_persona),
    nivel_cargo: a.nivel_cargo || 'Sin dato',
    autoriza_datos: txt(a.autoriza_datos),
    fecha_evento: a.fecha_evento,
    empresa_afiliada_vigente: bool(a.empresa_afiliada_vigente),
  }));

  const eventos = r.eventos.map((e) => ({
    id_evento: num(e.id_evento),
    nombre_evento: e.nombre_evento,
    fecha_inicio: e.fecha_inicio,
    fecha_fin: e.fecha_fin,
    linea_2027: e.linea_2027,
    experiencia: e.experiencia,
    modalidad: e.modalidad,
    formato: e.formato,
    ciudad_evento: txt(e.ciudad_evento),
  }));

  const encuestas = r.encuestas.map((e) => ({
    id_respuesta: e.id_respuesta,
    fuente: e.fuente,
    fecha_respuesta: txt(e.fecha_respuesta),
    anio: num(e.anio),
    id_empresa: e.id_empresa,
    id_persona: txt(e.id_persona),
    id_evento: num(e.id_evento),
    modalidad: txt(e.modalidad),
    satisfaccion_indice: num(e.satisfaccion_indice),
    nps_puntaje: num(e.nps_puntaje),
    afiliado_declarado: txt(e.afiliado_declarado),
    interes_afiliarse: txt(e.interes_afiliarse),
  }));

  const aspectos = r.aspectos.map((a) => ({
    id_respuesta: a.id_respuesta, aspecto: a.aspecto, calificacion: num(a.calificacion), modalidad_aspecto: a.modalidad_aspecto,
  }));
  const temas = r.temas.map((t) => ({ id_respuesta: t.id_respuesta, tema: t.tema, origen: t.origen, id_empresa: txt(t.id_empresa) }));
  const membresia = r.membresia.map((m) => ({
    id_empresa: m.id_empresa, ejecutiva_kam: m.ejecutiva_kam, nivel_2027: m.nivel_2027, estado_membresia: m.estado_membresia,
    mes_alta: txt(m.mes_alta), es_retiro: bool(m.es_retiro), mes_retiro_estimado: txt(m.mes_retiro_estimado),
  }));
  const npsActho = r.npsActho.map((n) => ({ nps_puntaje: num(n.nps_puntaje), intencion_renovar: num(n.intencion_renovar) }));
  const calidad = r.calidad.map((c) => ({
    id: num(c.id), fuente: c.fuente, problema: c.problema, regla_aplicada: c.regla_aplicada,
    registros_afectados: num(c.registros_afectados), detalle: txt(c.detalle),
  }));

  // Contactos que autorizaron el uso de sus datos, por empresa (para comunicaciones).
  const autorizados = new Map();
  for (const a of asistencia) {
    if (a.autoriza_datos !== 'Sí' || !a.id_persona) continue;
    if (!autorizados.has(a.id_empresa)) autorizados.set(a.id_empresa, new Set());
    autorizados.get(a.id_empresa).add(a.id_persona);
  }

  // Diccionario de datos (lo genera el script de limpieza; puede faltar en cargas viejas).
  const opcional = (nombre) => (fs.existsSync(path.join(CARPETA_MODELO, nombre)) ? leer(nombre) : []);
  const diccionario = opcional('auxiliares/diccionario_datos.csv').map((d) => ({
    tabla: d.tabla, columna: d.columna, descripcion: d.descripcion, tipo: d.tipo, origen: txt(d.origen),
    pct_con_dato: num(d.pct_con_dato), valores: txt(d.valores), reglas_calidad: txt(d.reglas_calidad), es_llave: d.es_llave === 'Sí',
  }));
  const diccionarioTablas = opcional('auxiliares/diccionario_tablas.csv').map((t) => ({
    tabla: t.tabla, archivo: t.archivo, filas: num(t.filas), columnas: num(t.columnas), contenido: t.contenido,
    granularidad: t.granularidad, llave: t.llave, relaciones: t.relaciones, fuente: t.fuente,
  }));

  // Reporte del modelo predictivo de riesgo (lo genera el script de limpieza).
  const rutaModelo = path.join(CARPETA_MODELO, 'auxiliares/modelo_riesgo.json');
  const modelo = fs.existsSync(rutaModelo) ? JSON.parse(fs.readFileSync(rutaModelo, 'utf8')) : null;

  return {
    cargadoEn: new Date().toISOString(),
    modelo,
    fechaCorte: empresas[0]?.fecha_corte ?? null,
    empresas, asistencia, eventos, encuestas, aspectos, temas, membresia, npsActho, calidad, diccionario, diccionarioTablas,
    autorizados: new Map([...autorizados].map(([k, v]) => [k, v.size])),
    porEmpresa: new Map(empresas.map((e) => [e.id_empresa, e])),
  };
}
