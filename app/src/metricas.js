// Indicadores del tablero. Todo se calcula en el servidor con los filtros
// efectivos del usuario (ver permisos.alcance), así que cada área recibe
// solo lo que le corresponde.
import { group, rollup } from 'd3';
import { ESTADOS, GRUPOS, MOTIVOS } from './renovacion.js';

const prom = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
const nps = (xs) => (xs.length ? Math.round((100 * (xs.filter((v) => v >= 9).length - xs.filter((v) => v <= 6).length)) / xs.length) : null);
const ORDEN_NIVEL = ['Conectar', 'Crecer', 'Liderar', 'Persona Natural (oferta propia)'];

// ---------------------------------------------------------------- Filtros
// Atributos de la empresa (sirven también para el historial de membresías) y estado actual
// (riesgo, vencimiento, uso), que solo tiene sentido para afiliados vigentes.
const TRAMOS = {
  gracia: (d) => d < 0, '0-30': (d) => d >= 0 && d <= 30, '31-60': (d) => d > 30 && d <= 60,
  '61-90': (d) => d > 60 && d <= 90, '90+': (d) => d > 90,
};
const ATRIBUTOS = [['kam', 'ejecutiva_kam'], ['nivel', 'nivel_2027'], ['tipo', 'tipo_membresia'], ['sector', 'sector'], ['ciudad', 'ciudad'], ['tamano', 'tamano_empresa']];
const enAtributos = (f) => (e) => ATRIBUTOS.every(([k, campo]) => !f[k] || e[campo] === f[k]);
const enEstado = (f) => (e) => (!f.riesgo || (e.riesgo_modelo || 'Bajo') === f.riesgo)
  && (!f.vence || (e.dias_para_vencer !== null && Boolean(TRAMOS[f.vence]?.(e.dias_para_vencer))))
  && (!f.uso || (f.uso === 'activo' ? e.asistencias_ult_90d > 0 : e.asistencias_ult_90d === 0));
const enFiltro = (f) => { const a = enAtributos(f), b = enEstado(f); return (e) => a(e) && b(e); };
const hayFiltroEmpresa = (f) => [...ATRIBUTOS.map(([k]) => k), 'riesgo', 'vence', 'uso'].some((k) => f[k]);
export const vigentes = (m, f) => m.empresas.filter((e) => e.es_vigente && enFiltro(f)(e));
// Historial de membresías: cada registro con los atributos actuales de su empresa.
const membresiaFiltrada = (m, f) => {
  const ok = enAtributos(f);
  return m.membresia.filter((x) => ok({ ...(m.porEmpresa.get(x.id_empresa) || {}), ejecutiva_kam: x.ejecutiva_kam, nivel_2027: x.nivel_2027 }));
};
// Satisfacción baja: alguna calificación por debajo de 4,5 de 5 o un detractor (NPS 0-6).
// Las calificaciones de ACTHO son muy altas (mediana 5), así que "bajo" es relativo.
export const UMBRAL_SATISFACCION = 4.5;
const calificoBajo = (e) => e.detractores > 0 || (e.satisfaccion_minima !== null && e.satisfaccion_minima < UMBRAL_SATISFACCION);

// ---------------------------------------------------------------- Riesgo
// El semáforo viene del modelo predictivo que entrena el script de limpieza
// (regresión logística con las pérdidas de 2026): probabilidad de no renovar y sus factores.
// Aquí solo se suma el vencimiento y se elige la próxima acción.
const ORDEN_RIESGO = { Alto: 0, Medio: 1, Bajo: 2 };
export function evaluarRiesgo(e) {
  const dias = e.dias_para_vencer;
  const riesgo = e.riesgo_modelo || 'Bajo';
  const probabilidad = e.prob_no_renovar === null ? null : Math.round(e.prob_no_renovar * 100);
  const nuevo = e.antiguedad_dias !== null && e.antiguedad_dias <= 90;
  const bajo = calificoBajo(e);
  const vence = dias === null ? null : dias < 0 ? 'Ya venció (periodo de gracia)' : dias <= 90 ? `Vence en ${dias} días` : null;
  const satisf = bajo ? `Calificó ${String(e.satisfaccion_minima ?? '').replace('.', ',')} de 5 en una encuesta` : null;

  let accion;
  if (dias !== null && dias < 0) accion = 'Renovación urgente: está en periodo de gracia';
  else if (bajo) accion = 'Llamada personal antes de cualquier envío: quedó insatisfecho en un evento';
  else if (riesgo === 'Alto' && dias !== null && dias <= 90) accion = 'Reunión de renovación: alta probabilidad de perderlo y vence pronto';
  else if (riesgo === 'Alto') accion = 'Plan de reactivación antes del vencimiento: invitar a su línea y sumar personas';
  else if (dias !== null && dias <= 90 && e.asistencias_ult_90d === 0) accion = 'Llamada de renovación con el resumen de valor del año';
  else if (dias !== null && dias <= 90) accion = 'Enviar propuesta de renovación con el resumen de valor';
  else if (nuevo) accion = 'Bienvenida (Actho de Rumbo) y encuesta de 90 días';
  else if (e.asistencias_total === 0) accion = 'Activar: invitar al próximo webinar legal o foro';
  else if (e.personas_distintas <= 1) accion = 'Ampliar la relación: invitar a más personas del área';
  else if (e.promotores > 0) accion = 'Promotor: invitar a testimonio, columna o referidos';
  else accion = 'Mantener el contacto regular';
  return { probabilidad, riesgo, factores: [vence, satisf, e.factores_modelo].filter(Boolean).join(' · ') || 'Sin alertas', accion };
}

// Resumen del modelo para mostrarlo en el tablero (métricas y variables, sin datos de empresas).
export function resumenModelo(m) {
  const r = m.modelo;
  if (!r) return null;
  return {
    auc: r.auc_validacion_cruzada, captura_top20: Math.round(100 * r.captura_top20), tasa_base: Math.round(1000 * r.tasa_base) / 10,
    umbral_alto: Math.round(1000 * r.umbral_alto) / 10, umbral_medio: Math.round(1000 * r.umbral_medio) / 10,
    perdidas: r.perdidas_2026, vigentes: r.vigentes, limitaciones: r.limitaciones,
    variables: r.variables.map((v) => ({ etiqueta: v.descripcion, valor: v.coeficiente })).sort((a, b) => b.valor - a.valor),
  };
}

export function listaRiesgo(m, f) {
  return vigentes(m, f)
    .map((e) => ({
      id_empresa: e.id_empresa, ejecutiva_kam: e.ejecutiva_kam, nivel_2027: e.nivel_2027, sector: e.sector,
      fecha_expiracion: e.fecha_expiracion, dias_para_vencer: e.dias_para_vencer,
      asistencias_total: e.asistencias_total, asistencias_ult_90d: e.asistencias_ult_90d, personas_distintas: e.personas_distintas,
      ...evaluarRiesgo(e),
    }))
    .sort((a, b) => ORDEN_RIESGO[a.riesgo] - ORDEN_RIESGO[b.riesgo]
      || (a.dias_para_vencer ?? 9999) - (b.dias_para_vencer ?? 9999) || (b.probabilidad ?? 0) - (a.probabilidad ?? 0));
}

// Retención 2026 (aproximada): de las empresas que eran afiliadas al iniciar 2026,
// qué porcentaje sigue vigente. El CRM no registra renovaciones, así que se cuenta como
// "retenida" la que sigue vigente y se afilió antes de 2026, y como "perdida" la que se
// retiró con fecha de expiración entre enero y la fecha de corte.
export function retencion2026(m, f) {
  const corteMes = (m.fechaCorte || '9999-12').slice(0, 7);
  const vig = new Set(m.empresas.filter((e) => e.es_vigente && enAtributos(f)(e)).map((e) => e.id_empresa));
  const memb = membresiaFiltrada(m, f);
  const alta = new Map();
  for (const x of memb) {
    if (vig.has(x.id_empresa) && x.mes_alta && (!alta.has(x.id_empresa) || x.mes_alta < alta.get(x.id_empresa))) alta.set(x.id_empresa, x.mes_alta);
  }
  const retenidas = [...vig].filter((id) => !alta.has(id) || alta.get(id) < '2026-01').length;
  const perdidas = new Set(memb.filter((x) => x.es_retiro && x.mes_retiro_estimado && x.mes_retiro_estimado >= '2026-01'
    && x.mes_retiro_estimado <= corteMes && !vig.has(x.id_empresa)).map((x) => x.id_empresa)).size;
  return { retenidas, perdidas, tasa: pct(retenidas, retenidas + perdidas), nuevas: vig.size - retenidas };
}

// ---------------------------------------------------------------- Resumen
export function resumen(m, f) {
  const vig = vigentes(m, f);
  const riesgo = listaRiesgo(m, f);
  const act = vig.filter((e) => e.asistencias_ult_90d > 0).length;
  // Encuestas 2026: de todos los asistentes o, si hay filtros de empresa, solo de las empresas filtradas.
  const ids = new Set(vig.map((e) => e.id_empresa));
  const enc26 = m.encuestas.filter((e) => e.anio === 2026 && (!hayFiltroEmpresa(f) || ids.has(e.id_empresa)));
  const puntNps = enc26.map((e) => e.nps_puntaje).filter((v) => v !== null);
  const sat = enc26.map((e) => e.satisfaccion_indice).filter((v) => v !== null);
  const npsAct = m.npsActho.map((n) => n.nps_puntaje).filter((v) => v !== null);
  const cohorte = riesgo.filter((r) => r.dias_para_vencer !== null && r.dias_para_vencer <= 90);
  const cuenta = (xs, nivel) => xs.filter((r) => r.riesgo === nivel).length;

  // Altas y retiros por mes desde enero de 2025.
  const memb = membresiaFiltrada(m, f);
  const ultimo = m.membresia.map((x) => x.mes_alta).filter(Boolean).sort().pop() || '2026-12';
  const meses = [];
  for (let y = 2025; y <= Number(ultimo.slice(0, 4)); y++) {
    for (let mm = 1; mm <= 12; mm++) {
      const k = `${y}-${String(mm).padStart(2, '0')}`;
      if (k <= ultimo) meses.push(k);
    }
  }
  const altas = rollup(memb, (v) => v.length, (x) => x.mes_alta);
  const retiros = rollup(memb.filter((x) => x.es_retiro), (v) => v.length, (x) => x.mes_retiro_estimado);

  const grupoEvid = (nombre, estados) => {
    const v = m.empresas.filter((e) => estados.includes(e.estado_membresia) && enAtributos(f)(e));
    return { grupo: nombre, empresas: v.length, pct: pct(v.filter((e) => e.asistencias_total > 0).length, v.length) };
  };

  return {
    fechaCorte: m.fechaCorte,
    kpis: {
      vigentes: vig.length,
      activos_90d: act,
      pct_activos_90d: pct(act, vig.length),
      sin_participar_90d: vig.length - act,
      nps_eventos: nps(puntNps),
      respuestas_nps: puntNps.length,
      insatisfechos: vig.filter(calificoBajo).length,
      encuestados: vig.filter((e) => e.encuestas_respondidas > 0).length,
      filtro_encuestas: hayFiltroEmpresa(f),
      satisfaccion_2026: r1(prom(sat)),
      respuestas_2026: sat.length,
      vencen_90d: vig.filter((e) => e.dias_para_vencer !== null && e.dias_para_vencer >= 0 && e.dias_para_vencer <= 90).length,
      en_gracia: vig.filter((e) => e.dias_para_vencer !== null && e.dias_para_vencer < 0).length,
      nps_actho: nps(npsAct),
      respuestas_nps_actho: npsAct.length,
    },
    retencion: retencion2026(m, f),
    semaforo: { alto: cuenta(riesgo, 'Alto'), medio: cuenta(riesgo, 'Medio'), bajo: cuenta(riesgo, 'Bajo') },
    cohorte: {
      total: cohorte.length, alto: cuenta(cohorte, 'Alto'), medio: cuenta(cohorte, 'Medio'), bajo: cuenta(cohorte, 'Bajo'),
      perdidas_modelo: Math.round(cohorte.reduce((s, r) => s + (r.probabilidad ?? 0) / 100, 0)),
    },
    modelo: resumenModelo(m),
    altasRetiros: meses.map((mes) => ({ mes, altas: altas.get(mes) || 0, retiros: retiros.get(mes) || 0 })),
    porNivel: [...rollup(vig, (v) => v.length, (e) => e.nivel_2027)].map(([nivel, n]) => ({ etiqueta: nivel, valor: n }))
      .sort((a, b) => (ORDEN_NIVEL.indexOf(a.etiqueta) + 1 || 99) - (ORDEN_NIVEL.indexOf(b.etiqueta) + 1 || 99)),
    porSector: [...rollup(vig, (v) => v.length, (e) => e.sector)].map(([s, n]) => ({ etiqueta: s, valor: n }))
      .sort((a, b) => b.valor - a.valor).slice(0, 8),
    porCiudad: [...rollup(vig, (v) => v.length, (e) => e.ciudad)].map(([s, n]) => ({ etiqueta: s, valor: n }))
      .sort((a, b) => b.valor - a.valor).slice(0, 6),
    porTipo: [...rollup(vig, (v) => v.length, (e) => e.tipo_membresia)].map(([s, n]) => ({ etiqueta: s, valor: n }))
      .sort((a, b) => b.valor - a.valor),
    porTamano: [...rollup(vig, (v) => v.length, (e) => e.tamano_empresa)].map(([s, n]) => ({ etiqueta: s, valor: n }))
      .sort((a, b) => b.valor - a.valor),
    // Cartera por ejecutiva: tamaño, participación y riesgo, para ver cuál necesita atención.
    porEjecutiva: [...group(riesgo, (r) => r.ejecutiva_kam)].map(([kam, v]) => ({
      ejecutiva_kam: kam, total: v.length, alto: v.filter((r) => r.riesgo === 'Alto').length,
      activos: pct(v.filter((r) => r.asistencias_ult_90d > 0).length, v.length),
      vencen: v.filter((r) => r.dias_para_vencer !== null && r.dias_para_vencer >= 0 && r.dias_para_vencer <= 90).length,
    })).sort((a, b) => b.alto - a.alto || b.total - a.total),
    evidencia: [
      grupoEvid('Afiliados activos', ['Activo']),
      grupoEvid('En gracia o por expirar', ['Periodo de Gracia', 'Pronto a Expirar']),
      grupoEvid('Cancelaron', ['Cancelado']),
    ],
  };
}

// ---------------------------------------------------------------- Cartera
export function cartera(m, f) {
  const riesgo = listaRiesgo(m, f);
  const vencimientos = [...group(riesgo, (r) => r.ejecutiva_kam)].map(([kam, v]) => {
    const d = (cond) => v.filter((r) => r.dias_para_vencer !== null && cond(r.dias_para_vencer)).length;
    return {
      ejecutiva_kam: kam, vencida: d((x) => x < 0), d0_30: d((x) => x >= 0 && x <= 30), d31_60: d((x) => x > 30 && x <= 60),
      d61_90: d((x) => x > 60 && x <= 90), mas_90: d((x) => x > 90), riesgo_alto: v.filter((r) => r.riesgo === 'Alto').length, total: v.length,
    };
  }).sort((a, b) => b.total - a.total);
  // Riesgo por nivel 2027: deja ver, sin nombres, si hay afiliados clave (Liderar, Crecer) en riesgo.
  const riesgoPorNivel = [...group(riesgo, (r) => r.nivel_2027)].map(([nivel, v]) => ({
    nivel_2027: nivel, alto: v.filter((r) => r.riesgo === 'Alto').length, medio: v.filter((r) => r.riesgo === 'Medio').length,
    bajo: v.filter((r) => r.riesgo === 'Bajo').length, vencen_90d: v.filter((r) => r.dias_para_vencer !== null && r.dias_para_vencer >= 0 && r.dias_para_vencer <= 90).length, total: v.length,
  })).sort((a, b) => (ORDEN_NIVEL.indexOf(a.nivel_2027) + 1 || 99) - (ORDEN_NIVEL.indexOf(b.nivel_2027) + 1 || 99));
  return { vencimientos, riesgoPorNivel, riesgo };
}

// Ficha de valor y guion de renovación. Devuelve null si la empresa no está en el alcance del usuario.
export function ficha(m, f, id) {
  const e = m.porEmpresa.get(id);
  if (!e || !e.es_vigente || !enFiltro(f)(e)) return null;
  const evMap = new Map(m.eventos.map((x) => [x.id_evento, x]));
  const a = m.asistencia.filter((x) => x.id_empresa === id);
  const lineas = [...rollup(a, (v) => v.length, (x) => evMap.get(x.id_evento)?.linea_2027 || 'Sin línea')].sort((x, y) => y[1] - x[1]);
  const enc = m.encuestas.filter((x) => x.id_empresa === id);
  const sat = enc.map((x) => x.satisfaccion_indice).filter((v) => v !== null);
  const temas = [...new Set(m.temas.filter((t) => t.id_empresa === id && !t.tema.startsWith('Otro')).map((t) => t.tema))];
  const r = evaluarRiesgo(e);
  const eventos = [...rollup(a, (v) => v.length, (x) => x.id_evento)].map(([idEv, personas]) => {
    const ev = evMap.get(idEv) || {};
    return { fecha: ev.fecha_inicio, nombre: ev.nombre_evento, linea: ev.linea_2027, personas };
  }).sort((x, y) => (x.fecha < y.fecha ? 1 : -1));

  const datos = {
    id_empresa: id, nivel_2027: e.nivel_2027, tipo_membresia: e.tipo_membresia, ejecutiva_kam: e.ejecutiva_kam,
    sector: e.sector, ciudad: e.ciudad, estado_membresia: e.estado_membresia, fecha_afiliacion: e.fecha_afiliacion,
    fecha_expiracion: e.fecha_expiracion, dias_para_vencer: e.dias_para_vencer,
    asistencias: a.length, eventos_distintos: new Set(a.map((x) => x.id_evento)).size,
    personas: new Set(a.map((x) => x.id_persona).filter(Boolean)).size,
    lineas: lineas.map(([l, n]) => ({ linea: l, asistencias: n })),
    cargos: [...new Set(a.map((x) => x.nivel_cargo).filter((c) => c !== 'Sin dato'))],
    temas, encuestas: enc.length, satisfaccion: r1(prom(sat)),
    contactos_autorizados: m.autorizados.get(id) || 0,
    ...r, eventos,
  };
  datos.guion = guion(datos);
  return datos;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (s) => { if (!s) return 'sin fecha'; const [y, mm, d] = s.split('-'); return `${+d} de ${MESES[+mm - 1]} de ${y}`; };

// Guion de la llamada de renovación, armado con los datos reales del afiliado.
export function guion(d) {
  const vence = d.dias_para_vencer === null ? 'tiene la fecha de expiración por confirmar'
    : d.dias_para_vencer < 0 ? `venció el ${fechaLarga(d.fecha_expiracion)} y está en periodo de gracia`
    : `vence el ${fechaLarga(d.fecha_expiracion)}`;
  const temas = d.temas.length ? d.temas.join(', ').toLowerCase() : null;
  if (d.asistencias === 0) {
    return `Su membresía ${d.nivel_2027} ${vence}. En 2026 su equipo aún no ha usado los espacios incluidos en su nivel, `
      + 'como los webinars legales, los foros y las comunidades. Queremos entender qué necesita su área para que la afiliación '
      + 'le dé valor desde el primer mes de 2027.' + (temas ? ` Sabemos que le interesa ${temas}.` : '');
  }
  const linea = d.lineas[0]?.linea;
  return `En 2026, ${d.personas === 1 ? 'una persona de su equipo participó' : `${d.personas} personas de su equipo participaron`} en `
    + `${d.eventos_distintos} ${d.eventos_distintos === 1 ? 'espacio' : 'espacios'} de ACTHO`
    + (linea ? `, sobre todo de la línea ${linea}` : '') + '.'
    + (d.cargos.length ? ` Participaron perfiles de ${d.cargos.join(', ').toLowerCase()}.` : '')
    + (d.satisfaccion !== null ? ` Su calificación promedio fue ${String(d.satisfaccion).replace('.', ',')} de 5.` : '')
    + ` Su membresía ${d.nivel_2027} ${vence}.`
    + (temas ? ` Nos pidieron trabajar ${temas}: lo tenemos en la agenda 2027.` : ' Queremos saber qué temas le interesan para la agenda 2027.')
    + (d.personas <= 1 ? ' Su nivel permite que más personas del área participen: ¿a quién más invitamos?' : '');
}

// Tabla cruzada: filas (p. ej. línea) × columnas (p. ej. nivel), con conteos.
function cruce(datos, fila, columna, ordenColumnas) {
  const conteo = rollup(datos, (v) => v.length, fila, columna);
  const columnas = ordenColumnas.filter((c) => [...conteo.values()].some((mm) => mm.has(c)));
  return {
    columnas,
    filas: [...conteo].map(([f, mm]) => ({
      etiqueta: f, valores: Object.fromEntries(columnas.map((c) => [c, mm.get(c) || 0])), total: [...mm.values()].reduce((a, b) => a + b, 0),
    })).sort((a, b) => b.total - a.total),
  };
}

// ---------------------------------------------------------------- Eventos
// Eventos, asistencias y encuestas que cumplen los filtros de la vista de eventos:
// periodo, línea, formato y modalidad del evento; relación, nivel y sector de la empresa.
const relacionDe = (m, id) => { const e = m.porEmpresa.get(id); return !e ? 'no' : e.es_vigente ? 'vigente' : e.en_crm ? 'ex' : 'no'; };
function filtrarEventos(m, f) {
  const ev = m.eventos.filter((e) => (!f.desde || e.fecha_inicio >= f.desde) && (!f.hasta || e.fecha_inicio <= f.hasta)
    && (!f.linea || e.linea_2027 === f.linea) && (!f.formato || e.formato === f.formato) && (!f.modalidad || e.modalidad === f.modalidad));
  const ids = new Set(ev.map((e) => e.id_evento));
  const porEvento = f.linea || f.formato || f.modalidad;
  const okEmpresa = (id) => {
    if (f.relacion && relacionDe(m, id) !== f.relacion) return false;
    if (!f.nivel && !f.sector) return true;
    const e = m.porEmpresa.get(id);
    return Boolean(e && e.es_vigente && (!f.nivel || e.nivel_2027 === f.nivel) && (!f.sector || e.sector === f.sector));
  };
  const asistencia = m.asistencia.filter((a) => ids.has(a.id_evento) && okEmpresa(a.id_empresa));
  // Una encuesta sin evento identificado entra por su fecha, salvo que se filtre por línea, formato o modalidad.
  const encuestas = m.encuestas.filter((x) => (x.id_evento !== null ? ids.has(x.id_evento)
    : !porEvento && (!f.desde || (x.fecha_respuesta || '') >= f.desde) && (!f.hasta || (x.fecha_respuesta || '') <= f.hasta))
    && okEmpresa(x.id_empresa));
  return { ev, asistencia, encuestas };
}

export function eventos(m0, f = {}) {
  const { ev, asistencia, encuestas } = filtrarEventos(m0, f);
  const resp = new Set(encuestas.map((e) => e.id_respuesta));
  const m = { ...m0, eventos: ev, asistencia, encuestas, aspectos: m0.aspectos.filter((a) => resp.has(a.id_respuesta)), temas: m0.temas.filter((t) => resp.has(t.id_respuesta)) };
  const aPor = group(m.asistencia, (a) => a.id_evento);
  const ePor = group(m.encuestas.filter((e) => e.id_evento !== null), (e) => e.id_evento);
  const linea = new Map(m.eventos.map((e) => [e.id_evento, e.linea_2027]));
  const formato = new Map(m.eventos.map((e) => [e.id_evento, e.formato]));
  const de2026 = new Set(m.encuestas.filter((e) => e.anio === 2026).map((e) => e.id_respuesta));
  const conEmpresa = (xs) => new Set(xs.filter((a) => a.id_empresa !== 'SIN-EMPRESA').map((a) => a.id_empresa)).size;
  const enc26 = m.encuestas.filter((e) => e.anio === 2026);
  const puntNps = enc26.map((e) => e.nps_puntaje).filter((v) => v !== null);

  return {
    kpis: {
      asistencias: m.asistencia.length,
      personas: new Set(m.asistencia.map((a) => a.id_persona).filter(Boolean)).size,
      empresas: conEmpresa(m.asistencia),
      pct_afiliados: pct(m.asistencia.filter((a) => a.empresa_afiliada_vigente).length, m.asistencia.length),
      eventos: m.eventos.length,
      satisfaccion: r1(prom(enc26.map((e) => e.satisfaccion_indice).filter((v) => v !== null))),
      respuestas: enc26.filter((e) => e.satisfaccion_indice !== null).length,
      nps: nps(puntNps),
      respuestas_nps: puntNps.length,
      desde: m.eventos.map((e) => e.fecha_inicio).sort()[0] || null,
      hasta: m.eventos.map((e) => e.fecha_inicio).sort().pop() || null,
    },
    tabla: m.eventos.map((e) => {
      const a = aPor.get(e.id_evento) || [];
      const enc = ePor.get(e.id_evento) || [];
      const n = enc.map((x) => x.nps_puntaje).filter((v) => v !== null);
      return {
        id_evento: e.id_evento, fecha: e.fecha_inicio, nombre: e.nombre_evento, linea: e.linea_2027, experiencia: e.experiencia,
        formato: e.formato, modalidad: e.modalidad, asistentes: a.length, empresas: conEmpresa(a),
        pct_afiliados: pct(a.filter((x) => x.empresa_afiliada_vigente).length, a.length),
        respuestas: enc.length, satisfaccion: r1(prom(enc.map((x) => x.satisfaccion_indice).filter((v) => v !== null))),
        nps: n.length >= 5 ? nps(n) : null,
      };
    }).sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    lineas: [...group(m.asistencia, (a) => linea.get(a.id_evento) || 'Sin línea')]
      .map(([l, v]) => {
        const s = enc26.filter((e) => e.id_evento !== null && linea.get(e.id_evento) === l).map((e) => e.satisfaccion_indice).filter((x) => x !== null);
        return { etiqueta: l, valor: v.length, empresas: conEmpresa(v), eventos: m.eventos.filter((e) => e.linea_2027 === l).length, satisfaccion: r1(prom(s)), respuestas: s.length };
      }).sort((a, b) => b.valor - a.valor),
    formatos: [...group(m.asistencia, (a) => formato.get(a.id_evento) || 'Sin formato')]
      .map(([l, v]) => ({ etiqueta: l, valor: v.length })).sort((a, b) => b.valor - a.valor),
    cargos: [...rollup(m.asistencia, (v) => v.length, (a) => a.nivel_cargo)].map(([c, n]) => ({ etiqueta: c, valor: n })).sort((a, b) => b.valor - a.valor),
    aspectos: [...group(m.aspectos.filter((a) => de2026.has(a.id_respuesta)), (a) => `${a.aspecto} · ${a.modalidad_aspecto}`)]
      .map(([asp, v]) => ({ etiqueta: asp, valor: Math.round(100 * prom(v.map((x) => x.calificacion))) / 100, n: v.length }))
      .filter((x) => x.n >= 5).sort((a, b) => a.valor - b.valor),
    // A qué segmentos convoca cada línea: asistencias por nivel 2027 (o relación) y por sector.
    lineaPorNivel: cruce(m.asistencia, (a) => linea.get(a.id_evento) || 'Sin línea', (a) => {
      const e = m.porEmpresa.get(a.id_empresa);
      if (!e) return 'No afiliado';
      return e.es_vigente ? e.nivel_2027 : e.en_crm ? 'Ex afiliado' : 'No afiliado';
    }, [...ORDEN_NIVEL, 'Ex afiliado', 'No afiliado']),
    lineaPorSector: (() => {
      const deAfiliados = m.asistencia.filter((a) => m.porEmpresa.get(a.id_empresa)?.es_vigente);
      const sector = (a) => m.porEmpresa.get(a.id_empresa).sector;
      const top = [...rollup(deAfiliados, (v) => v.length, sector)].filter(([s]) => s !== 'Sin dato').sort((a, b) => b[1] - a[1]).slice(0, 7).map(([s]) => s);
      return cruce(deAfiliados, (a) => linea.get(a.id_evento) || 'Sin línea', (a) => (top.includes(sector(a)) ? sector(a) : 'Otros / sin dato'), [...top, 'Otros / sin dato']);
    })(),
    temas: [...group(m.temas.filter((t) => !t.tema.startsWith('Otro')), (t) => t.tema)]
      .map(([t, v]) => ({ etiqueta: t, valor: v.length, empresas: new Set(v.map((x) => x.id_empresa).filter((x) => x && x !== 'SIN-EMPRESA')).size }))
      .sort((a, b) => b.valor - a.valor),
  };
}

// ---------------------------------------------------------------- Comunicaciones
export const SEGMENTOS = [
  { id: 'paga_no_participa', nombre: 'Afiliados que no participan', uso: 'Recordarles qué incluye su nivel y proponerles la próxima experiencia de su interés.', cumple: (e) => e.seg_paga_no_participa },
  { id: 'vence_90d', nombre: 'Vencimientos próximos', uso: 'Campaña de renovación con el valor recibido durante el año, ordenada por riesgo.', cumple: (e) => e.seg_vence_90d },
  { id: 'insatisfecho', nombre: 'Calificaron bajo', uso: 'Llamada personal de la ejecutiva antes de cualquier envío masivo: alguna calificación por debajo de 4,5 de 5 o NPS de 0 a 6.', cumple: (e) => e.es_vigente && calificoBajo(e) },
  { id: 'promotor', nombre: 'Promotores', uso: 'Invitarlos a tomar la palabra: testimonio, columna, podcast o referidos.', cumple: (e) => e.seg_promotor },
  { id: 'no_afiliado', nombre: 'Asistentes no afiliados', uso: 'Comunicación de afiliación desde canales propios.', cumple: (e) => e.seg_asistente_no_afiliado && e.asistencias_total > 0 },
  { id: 'un_contacto', nombre: 'Un solo contacto', uso: 'Abrir la relación a más personas del área y a otros niveles de cargo.', cumple: (e) => e.seg_un_solo_contacto },
  { id: 'tema', nombre: 'Interés por tema', uso: 'Convocar cada experiencia a quienes pidieron ese tema.', cumple: null },
  { id: 'nuevo', nombre: 'Nuevos afiliados', uso: 'Secuencia de bienvenida y encuesta de 90 días.', cumple: (e) => e.seg_nuevo_afiliado },
];

function miembros(m, f, seg, tema, soloAutorizados) {
  const temasPor = group(m.temas.filter((t) => t.id_empresa && !t.tema.startsWith('Otro')), (t) => t.id_empresa);
  let lista = seg.id === 'tema'
    ? m.empresas.filter((e) => (temasPor.get(e.id_empresa) || []).some((t) => !tema || t.tema === tema))
    : m.empresas.filter(seg.cumple);
  // Los segmentos respetan el alcance del usuario y los filtros de empresa que haya elegido.
  if (!['no_afiliado', 'tema'].includes(seg.id) || hayFiltroEmpresa(f)) lista = lista.filter(enFiltro(f));
  if (soloAutorizados) lista = lista.filter((e) => (m.autorizados.get(e.id_empresa) || 0) > 0);
  return { lista, temasPor };
}

// Una ejecutiva no ve "asistentes no afiliados": no pertenecen a ninguna cartera.
const segmentosPara = (f) => SEGMENTOS.filter((s) => !(f.kam && s.id === 'no_afiliado'));

export function segmentos(m, f, { soloAutorizados = false } = {}) {
  return segmentosPara(f).map((s) => ({ id: s.id, nombre: s.nombre, uso: s.uso, empresas: miembros(m, f, s, null, soloAutorizados).lista.length }));
}

export function listaSegmento(m, f, segId, tema, { soloAutorizados = false, conRiesgoDetalle = true } = {}) {
  const seg = segmentosPara(f).find((s) => s.id === segId);
  if (!seg) return null;
  const { lista, temasPor } = miembros(m, f, seg, tema, soloAutorizados);
  const filas = lista.map((e) => {
    const r = e.es_vigente ? evaluarRiesgo(e) : null;
    let detalle;
    if (seg.id === 'paga_no_participa') detalle = e.ultima_asistencia ? `Última asistencia: ${fechaLarga(e.ultima_asistencia)}` : 'Sin asistencias en 2026';
    else if (seg.id === 'vence_90d') detalle = `Vence el ${fechaLarga(e.fecha_expiracion)}` + (conRiesgoDetalle && r ? ` · ${r.accion}` : '');
    else if (seg.id === 'insatisfecho') detalle = `Calificación más baja: ${String(e.satisfaccion_minima ?? '—').replace('.', ',')} de 5 · promedio ${String(e.satisfaccion_promedio ?? '—').replace('.', ',')}` + (e.detractores ? ` · ${e.detractores} detractor(es)` : '');
    else if (seg.id === 'promotor') detalle = `${e.promotores} promotor(es) · satisfacción ${e.satisfaccion_promedio ?? '—'}`;
    else if (seg.id === 'no_afiliado') detalle = `${e.eventos_distintos} eventos · líneas: ${e.lineas_usadas || '—'}`;
    else if (seg.id === 'tema') detalle = [...new Set((temasPor.get(e.id_empresa) || []).map((t) => t.tema))].join(', ');
    else if (seg.id === 'un_contacto') detalle = `Cargo que asiste: ${e.niveles_cargo || 'Sin dato'}`;
    else detalle = `Afiliada el ${fechaLarga(e.fecha_afiliacion)}`;
    return {
      id_empresa: e.id_empresa, relacion: e.segmento_relacion, ejecutiva_kam: e.ejecutiva_kam, nivel_2027: e.nivel_2027,
      riesgo: r?.riesgo ?? null, probabilidad: r?.probabilidad ?? null, asistencias: e.asistencias_total, personas: e.personas_distintas,
      contactos_autorizados: m.autorizados.get(e.id_empresa) || 0, detalle,
    };
  }).sort((a, b) => (b.probabilidad ?? -1) - (a.probabilidad ?? -1) || b.asistencias - a.asistencias);
  // Sin detalle de riesgo (rol Comunicaciones): se ordena por probabilidad pero no se entrega.
  if (!conRiesgoDetalle) filas.forEach((f) => { delete f.probabilidad; });
  return { segmento: { id: seg.id, nombre: seg.nombre, uso: seg.uso }, filas };
}

export function oportunidades(m) {
  const pros = m.empresas.filter((e) => e.segmento_relacion === 'No afiliado (prospecto)');
  const ex = m.empresas.filter((e) => e.segmento_relacion.startsWith('Ex afiliado'));
  const interes = m.encuestas.filter((e) => e.afiliado_declarado === 'No' && ['Sí', 'Tal vez más adelante'].includes(e.interes_afiliarse));
  return [
    { id: 'prospectos', valor: pros.filter((e) => e.asistencias_total > 0).length, texto: 'Empresas no afiliadas que asistieron en 2026', nota: 'Ya probaron un espacio de ACTHO.' },
    { id: 'recurrentes', valor: pros.filter((e) => e.asistencias_total >= 2).length, texto: 'De ellas, asistieron 2 veces o más', nota: 'Las más cercanas a afiliarse.' },
    { id: 'ex', valor: ex.filter((e) => e.asistencias_total > 0).length, texto: 'Ex afiliados que siguen asistiendo', nota: 'Campaña de recuperación: ya conocen el valor.' },
    { id: 'interesados', valor: interes.length, texto: 'Personas no afiliadas que quieren conocer la afiliación', nota: 'Respondieron "Sí" o "Tal vez" en la encuesta post-evento.' },
  ];
}

// Valores posibles de cada filtro, ordenados por frecuencia (los más comunes primero).
export function opcionesFiltro(m, f) {
  const vig = m.empresas.filter((e) => e.es_vigente && (!f.kam || e.ejecutiva_kam === f.kam));
  const porFrecuencia = (xs) => [...rollup(xs.filter((x) => x !== null && x !== undefined && x !== ''), (v) => v.length, (x) => x)]
    .sort((a, b) => b[1] - a[1]).map(([x]) => x);
  const ordenNivel = (a, b) => (ORDEN_NIVEL.indexOf(a) + 1 || 99) - (ORDEN_NIVEL.indexOf(b) + 1 || 99);
  const fechas = m.eventos.map((e) => e.fecha_inicio).filter(Boolean).sort();
  return {
    kams: [...new Set(vig.map((e) => e.ejecutiva_kam))].sort(),
    niveles: [...new Set(vig.map((e) => e.nivel_2027))].sort(ordenNivel),
    tipos: porFrecuencia(vig.map((e) => e.tipo_membresia)),
    sectores: porFrecuencia(vig.map((e) => e.sector)),
    ciudades: porFrecuencia(vig.map((e) => e.ciudad)),
    tamanos: ['Micro', 'Pequeña', 'Mediana', 'Grande', 'Sin dato'].filter((t) => vig.some((e) => e.tamano_empresa === t)),
    lineas: porFrecuencia(m.eventos.map((e) => e.linea_2027)),
    formatos: porFrecuencia(m.eventos.map((e) => e.formato)),
    modalidades: porFrecuencia(m.eventos.map((e) => e.modalidad)),
    temas: [...new Set(m.temas.filter((t) => !t.tema.startsWith('Otro')).map((t) => t.tema))].sort(),
    fechas: { min: fechas[0] || null, max: fechas.at(-1) || null },
  };
}

// ---------------------------------------------------------------- Renovación del ciclo
// Combina la gestión que registran las ejecutivas con lo que confirma el CRM en cada exporte:
// si la fecha de expiración ya pasó al siguiente ciclo, renovó; si ya no está vigente, se fue.
const ORDEN_GRUPO = { sin: 0, gestion: 1, confirmado: 2, perdido: 3, renovado: 4 };
function filasRenovacion(m, f, reg) {
  const c = reg.cohorte(m);
  const ult = reg.ultimas(c.fin);
  const okAtrib = enAtributos(f);
  const hoy = m.fechaCorte;
  return {
    ciclo: c,
    filas: c.ids.map((id) => {
      const e = m.porEmpresa.get(id);
      if (!e || !okAtrib(e)) return null;
      const g = ult.get(id);
      const crm = e.es_vigente && e.fecha_expiracion && e.fecha_expiracion > c.fin ? 'renovo' : !e.es_vigente ? 'no_renueva' : null;
      const estado = crm || g?.estado || 'pendiente';
      const riesgo = e.es_vigente ? (e.riesgo_modelo || 'Bajo') : null;
      if (f.riesgo && riesgo !== f.riesgo) return null;
      return {
        id_empresa: id, ejecutiva_kam: e.ejecutiva_kam, nivel_2027: e.nivel_2027, sector: e.sector,
        riesgo, probabilidad: e.prob_no_renovar === null ? null : Math.round(e.prob_no_renovar * 100),
        fecha_expiracion: e.fecha_expiracion, dias_para_vencer: e.dias_para_vencer,
        asistencias_ult_90d: e.asistencias_ult_90d, asistencias_total: e.asistencias_total,
        estado, estado_nombre: crm === 'renovo' ? 'Renovó (confirmado en el CRM)' : crm ? 'Se fue (según el CRM)' : ESTADOS[estado].nombre,
        grupo: ESTADOS[estado].grupo, confirmado_crm: Boolean(crm),
        motivo: g?.estado === 'no_renueva' ? g.motivo : null, nota: g?.nota ?? null, proximo: g?.proximo ?? null,
        vencido_contacto: Boolean(g?.proximo && g.proximo <= hoy && ['sin', 'gestion'].includes(ESTADOS[estado].grupo)),
        actualizado: g?.fecha ?? null, por: g?.usuario ?? null,
      };
    }).filter(Boolean),
  };
}

export function renovacion(m, f, reg, { meta = 85 } = {}) {
  const { ciclo, filas } = filasRenovacion(m, f, reg);
  const cuenta = (xs) => Object.fromEntries(Object.keys(GRUPOS).map((k) => [k, xs.filter((r) => r.grupo === k).length]));
  const total = filas.length;
  const g = cuenta(filas);
  const dias = Math.round((new Date(`${ciclo.fin}T00:00:00`) - new Date(`${m.fechaCorte}T00:00:00`)) / 86400000);
  const necesarias = Math.ceil((meta / 100) * total);
  return {
    ciclo: { fin: ciclo.fin, creada: ciclo.creada, dias_restantes: dias, fechaCorte: m.fechaCorte },
    estados: Object.entries(ESTADOS).map(([id, e]) => ({ id, ...e })),
    grupos: GRUPOS,
    motivosLista: MOTIVOS,
    resumen: {
      total, ...g, meta, necesarias,
      faltan: Math.max(0, necesarias - g.renovado),
      tasa_renovado: pct(g.renovado, total),
      tasa_posible: pct(g.renovado + g.confirmado, total),
      gestionados: total - g.sin,
      pct_gestionados: pct(total - g.sin, total),
      alto_sin_gestion: filas.filter((r) => r.riesgo === 'Alto' && r.grupo === 'sin').length,
      contactos_vencidos: filas.filter((r) => r.vencido_contacto).length,
    },
    porEjecutiva: [...group(filas, (r) => r.ejecutiva_kam)].map(([kam, v]) => ({
      ejecutiva_kam: kam, total: v.length, ...cuenta(v),
      pct_gestionados: pct(v.filter((r) => r.grupo !== 'sin').length, v.length),
      alto_sin: v.filter((r) => r.riesgo === 'Alto' && r.grupo === 'sin').length,
    })).sort((a, b) => b.sin - a.sin || b.total - a.total),
    motivos: [...rollup(filas.filter((r) => r.grupo === 'perdido'), (v) => v.length, (r) => r.motivo || (r.confirmado_crm ? 'Sin registrar (se fue en el CRM)' : 'Sin motivo'))]
      .map(([etiqueta, valor]) => ({ etiqueta, valor })).sort((a, b) => b.valor - a.valor),
    porRiesgo: ['Alto', 'Medio', 'Bajo'].map((r) => ({ riesgo: r, ...cuenta(filas.filter((x) => x.riesgo === r)), total: filas.filter((x) => x.riesgo === r).length })),
    filas: filas.sort((a, b) => ORDEN_GRUPO[a.grupo] - ORDEN_GRUPO[b.grupo] || (ORDEN_RIESGO[a.riesgo] ?? 3) - (ORDEN_RIESGO[b.riesgo] ?? 3)
      || (b.vencido_contacto - a.vencido_contacto) || (a.dias_para_vencer ?? 9999) - (b.dias_para_vencer ?? 9999)),
  };
}

// Estado de la gestión de renovación de cada empresa de la cohorte (para la lista y la ficha de cartera).
export function gestionPorEmpresa(m, reg) {
  const { ciclo, filas } = filasRenovacion(m, {}, reg);
  return { ciclo: ciclo.fin, mapa: new Map(filas.map((r) => [r.id_empresa, r])) };
}

// Detalle de una empresa de la cohorte: su fila, la acción sugerida, el guion y el historial de gestión.
export function renovacionEmpresa(m, f, reg, id) {
  const { ciclo, filas } = filasRenovacion(m, { kam: f.kam }, reg);
  const fila = filas.find((r) => r.id_empresa === id);
  if (!fila) return null;
  const e = m.porEmpresa.get(id);
  const fi = e.es_vigente ? ficha(m, { kam: f.kam }, id) : null;
  return {
    ...fila, ciclo: ciclo.fin,
    accion: fi?.accion ?? null, factores: fi?.factores ?? null, guion: fi?.guion ?? null,
    personas: e.personas_distintas, satisfaccion: e.satisfaccion_promedio,
    historial: reg.historial(ciclo.fin, id),
  };
}
