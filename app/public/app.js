'use strict';
// ACTHO 360 — interfaz. Pide los datos al servidor, que ya los entrega recortados según el rol.

// ------------------------------------------------------------ Utilidades
const $ = (s, el = document) => el.querySelector(s);
function h(tag, attrs = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
function icono(d, tam = 20) {
  const s = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: tam, height: tam, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v);
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}
const nf = new Intl.NumberFormat('es-CO');
const nf1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const vacio = (v) => v === null || v === undefined || Number.isNaN(v);
const F = {
  int: (v) => (vacio(v) ? '—' : nf.format(v)),
  dec1: (v) => (vacio(v) ? '—' : nf1.format(v)),
  pct: (v) => (vacio(v) ? '—' : `${nf.format(v)} %`),
  signo: (v) => (vacio(v) ? '—' : `${v > 0 ? '+' : ''}${nf.format(v)}`),
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fecha = (s) => { if (!s) return '—'; const [y, m, d] = s.slice(0, 10).split('-'); return `${+d} ${MESES[+m - 1]} ${y}`; };
const mesCorto = (s) => { const [y, m] = s.split('-'); return `${MESES[+m - 1]} ${y.slice(2)}`; };
function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `el ${new Date(iso).toLocaleDateString('es-CO')}`;
}

const estado = {
  perfil: null,
  filtros: {},
  opciones: null,
  cargadoEn: null,
  reloj: null,
  sim: { bajo: 95, medio: 70, alto: 35, meta: 85 },
  seg: 'paga_no_participa',
  tema: '',
  verTodos: false,
  buscar: '',
  empresa: null,
  renov: { grupo: '', empresa: null, buscar: '', todos: false },
};
const VISTAS = {
  resumen: 'Resumen', renovacion: 'Renovación', cartera: 'Cartera y riesgo', eventos: 'Eventos y satisfacción',
  comunicaciones: 'Comunicaciones', calidad: 'Calidad de datos', gobierno: 'Gobierno de datos', informe: 'Informe Junta',
};
const ICONOS = {
  resumen: 'M4 4h6v8H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 16h6v4H4z',
  renovacion: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  cartera: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  eventos: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  comunicaciones: 'M4 10v4a1 1 0 0 0 1 1h3l7 4V5L8 9H5a1 1 0 0 0-1 1zM19 9a4 4 0 0 1 0 6',
  calidad: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4',
  gobierno: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  informe: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
};
// Color de cada línea de la oferta, como en la Presentación Comercial 2027.
const COLOR_LINEA = {
  Anticipar: { c: 'var(--morado)' }, Foro: { c: 'var(--naranja)' }, Pares: { c: 'var(--azul)' },
  'Evento grande': { c: 'var(--cian)', claro: true }, 'Sin línea': { c: '#8d86a3' },
};
const colorLinea = (l) => (COLOR_LINEA[l] || COLOR_LINEA['Sin línea']).c;

// ------------------------------------------------------------ Filtros
const O = () => estado.opciones || {};
const FILTROS = {
  kam: { t: 'Ejecutiva', op: () => O().kams },
  nivel: { t: 'Nivel', op: () => O().niveles },
  tipo: { t: 'Tipo', op: () => O().tipos },
  sector: { t: 'Sector', op: () => O().sectores },
  ciudad: { t: 'Ciudad', op: () => O().ciudades },
  tamano: { t: 'Tamaño', op: () => O().tamanos },
  riesgo: { t: 'Riesgo', op: () => ['Alto', 'Medio', 'Bajo'] },
  vence: { t: 'Vence', op: () => [['gracia', 'Ya venció (gracia)'], ['0-30', 'En 0 a 30 días'], ['31-60', 'En 31 a 60 días'], ['61-90', 'En 61 a 90 días'], ['90+', 'En más de 90 días']] },
  uso: { t: 'Participación', op: () => [['activo', 'Participó en 90 días'], ['inactivo', 'No participó en 90 días']] },
  desde: { t: 'Desde', fecha: true },
  hasta: { t: 'Hasta', fecha: true },
  linea: { t: 'Línea', op: () => O().lineas },
  formato: { t: 'Formato', op: () => O().formatos },
  modalidad: { t: 'Modalidad', op: () => O().modalidades },
  relacion: { t: 'Asistentes', op: () => [['vigente', 'Afiliados'], ['ex', 'Ex afiliados'], ['no', 'No afiliados']] },
};
const DE_EMPRESA = ['kam', 'nivel', 'tipo', 'sector', 'ciudad', 'tamano'];
const FILTROS_VISTA = {
  resumen: DE_EMPRESA,
  renovacion: [...DE_EMPRESA, 'riesgo'],
  cartera: [...DE_EMPRESA, 'riesgo', 'vence', 'uso'],
  comunicaciones: DE_EMPRESA,
  eventos: ['desde', 'hasta', 'linea', 'formato', 'modalidad', 'relacion', 'nivel', 'sector'],
};
const clavesDe = (vista) => FILTROS_VISTA[vista] || [];
const qs = (vista) => new URLSearchParams(clavesDe(vista).filter((k) => estado.filtros[k]).map((k) => [k, estado.filtros[k]])).toString();
const hayFiltros = (vista) => clavesDe(vista).some((k) => estado.filtros[k] && !(k === 'kam' && estado.perfil.kam));

function ir(vista) {
  const q = qs(vista);
  const nuevo = `#${vista}${q ? `?${q}` : ''}`;
  if (location.hash === nuevo) pintar(); else location.hash = nuevo;
}
function ponerFiltro(k, v, vista = vistaActual()) {
  estado.filtros[k] = v;
  estado.empresa = null;
  ir(vista);
}
const alternarFiltro = (k, v, vista) => ponerFiltro(k, estado.filtros[k] === v ? '' : v, vista);

// Lee los filtros de la dirección (#cartera?nivel=Crecer), así una vista filtrada se puede compartir.
function leerHash() {
  const [vista, q = ''] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(q);
  for (const k of clavesDe(vista)) estado.filtros[k] = params.get(k) || '';
  if (estado.perfil?.kam) estado.filtros.kam = estado.perfil.kam;
}

function barraFiltros(vista) {
  const claves = clavesDe(vista);
  const barra = $('#filtros');
  if (!claves.length) { barra.replaceChildren(); return barra; }
  const p = estado.perfil;
  const campos = claves.map((k) => {
    const def = FILTROS[k];
    const fijo = k === 'kam' && Boolean(p.kam);
    const valor = estado.filtros[k] || '';
    let control;
    if (def.fecha) {
      const f = O().fechas || {};
      control = h('input', { type: 'date', value: valor, min: f.min, max: f.max, 'aria-label': def.t });
      control.addEventListener('change', () => ponerFiltro(k, control.value, vista));
    } else {
      const opciones = (def.op() || []).map((o) => (Array.isArray(o) ? o : [o, o]));
      control = h('select', { 'aria-label': def.t, disabled: fijo }, ...(fijo ? [] : [new Option('Todos', '')]), ...opciones.map(([v, t]) => new Option(t, v)));
      control.value = valor;
      control.addEventListener('change', () => ponerFiltro(k, control.value, vista));
    }
    return h('label', { class: `filtro${valor ? ' activo' : ''}${fijo ? ' fijo' : ''}`, title: fijo ? 'Tu acceso está limitado a tu cartera' : null }, h('span', { text: def.t }), control);
  });
  barra.replaceChildren(
    h('span', { class: 'filtros-etq' }, icono('M4 5h16l-6 7v6l-4 2v-8z', 16), 'Filtrar'),
    ...campos,
    hayFiltros(vista) ? h('button', {
      class: 'limpiar', type: 'button',
      onclick: () => { for (const k of claves) if (!(k === 'kam' && p.kam)) estado.filtros[k] = ''; estado.empresa = null; ir(vista); },
    }, 'Quitar filtros') : '',
  );
  return barra;
}

// ------------------------------------------------------------ Servidor
class SesionTerminada extends Error {}
async function api(ruta, opciones = {}) {
  const r = await fetch(ruta, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opciones });
  if (r.status === 401 && ruta !== '/api/login') { mostrarIngreso(); throw new SesionTerminada(); }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

// ------------------------------------------------------------ Ingreso
async function mostrarIngreso() {
  estado.perfil = null;
  clearTimeout(estado.reloj);
  $('#app').hidden = true;
  $('#ingreso').hidden = false;
  try {
    const { usuarios } = await (await fetch('/api/demo')).json();
    if (usuarios.length) {
      $('#demo').hidden = false;
      $('#demo-lista').replaceChildren(...usuarios.map((u) => h('button', {
        class: 'demo-usuario', type: 'button', title: u.kam ? `${u.area} · ${u.kam}` : u.area,
        onclick: () => { $('#usuario').value = u.usuario; $('#clave').value = 'Actho360-Demo'; $('#form-ingreso').requestSubmit(); },
      }, h('i', { text: u.usuario.replace('kam.', '').slice(0, 2).toUpperCase() }), h('span', {}, u.kam ? u.kam : u.area))));
    }
  } catch { /* sin modo demo */ }
  $('#usuario').focus();
}

$('#form-ingreso').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#ingreso-error');
  err.hidden = true;
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ usuario: $('#usuario').value, clave: $('#clave').value }) });
    $('#clave').value = '';
    await iniciar();
  } catch (e) {
    err.textContent = e.message; err.hidden = false;
  }
});

$('#salir').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  estado.filtros = {}; estado.empresa = null;
  history.replaceState(null, '', location.pathname);
  mostrarIngreso();
});

// ------------------------------------------------------------ Arranque
async function iniciar() {
  try {
    estado.perfil = await api('/api/yo');
  } catch (e) {
    if (!(e instanceof SesionTerminada)) mostrarIngreso();
    return;
  }
  const p = estado.perfil;
  $('#ingreso').hidden = true;
  $('#app').hidden = false;
  $('#u-nombre').textContent = p.nombre;
  $('#u-inicial').textContent = (p.nombre || p.usuario).trim().charAt(0).toUpperCase();
  $('#u-rol').textContent = p.kam ? `${p.rolNombre} · ${p.kam}` : p.rolNombre;
  $('#u-nota').textContent = `${p.nota} ${p.exportar ? 'Puede exportar listas (queda registrado).' : 'No puede exportar datos.'}`;
  estado.cargadoEn = p.cargadoEn;
  estado.opciones = await api('/api/filtros');
  if (p.kam) estado.filtros.kam = p.kam;

  const permitidas = new Set(p.vistas.map((v) => v.id));
  $('#nav').replaceChildren(...Object.entries(VISTAS).map(([id, nombre]) => (permitidas.has(id)
    ? h('a', { href: `#${id}`, dataset: { vista: id } }, icono(ICONOS[id]), nombre)
    : h('a', { class: 'bloqueada', 'aria-disabled': 'true', title: 'Tu rol no tiene acceso a esta sección' }, icono(ICONOS[id]), nombre))));
  revisarDatos();
  pintar();
}

function vistaActual() {
  const pedida = location.hash.slice(1).split('?')[0];
  const permitidas = estado.perfil.vistas.map((v) => v.id);
  return permitidas.includes(pedida) ? pedida : permitidas[0];
}

async function pintar(opc = {}) {
  if (!estado.perfil) return;
  leerHash();
  const vista = vistaActual();
  document.querySelectorAll('#nav a[data-vista]').forEach((a) => {
    const id = a.dataset.vista;
    const q = qs(id);
    a.href = `#${id}${q ? `?${q}` : ''}`;
    if (id === vista) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const cont = $('#vista');
  const barra = barraFiltros(vista);
  if (!opc.suave) cont.replaceChildren(h('p', { class: 'cargando', text: 'Cargando…' }));
  try {
    const nodos = (await ({ resumen, renovacion, cartera, eventos, comunicaciones, calidad, gobierno, informe }[vista])()).filter(Boolean);
    // La barra de filtros va justo debajo del título de la vista.
    cont.replaceChildren(nodos[0], barra, ...nodos.slice(1));
  } catch (e) {
    if (e instanceof SesionTerminada) return;
    cont.replaceChildren(h('div', { class: 'tarjeta' }, h('h2', { text: 'No se pudo cargar esta sección' }), h('p', { class: 'nota', text: e.message })));
  }
}
window.addEventListener('hashchange', pintar);

// ------------------------------------------------------------ Estado de los datos (actualización automática)
async function revisarDatos() {
  clearTimeout(estado.reloj);
  if (!estado.perfil) return;
  let d;
  try { d = await api('/api/estado-datos'); } catch { estado.reloj = setTimeout(revisarDatos, 60000); return; }
  const caja = $('#estado-datos');
  if (d.enCurso) {
    caja.dataset.estado = 'actualizando';
    $('#estado-titulo').textContent = 'Actualizando datos…';
    $('#estado-detalle').textContent = 'Limpiando y uniendo los exportes';
  } else if (d.error) {
    caja.dataset.estado = 'error';
    $('#estado-titulo').textContent = `Datos al ${fecha(d.fechaCorte)}`;
    $('#estado-detalle').textContent = `No se pudo actualizar: ${d.error}`;
  } else {
    caja.dataset.estado = 'ok';
    $('#estado-titulo').textContent = `Datos al ${fecha(d.fechaCorte)}`;
    $('#estado-detalle').textContent = `Actualizados ${hace(d.cargadoEn)}${d.activo ? ' · se actualizan solos' : ''}`;
  }
  if (estado.cargadoEn && d.cargadoEn !== estado.cargadoEn) {
    estado.cargadoEn = d.cargadoEn;
    estado.perfil.fechaCorte = d.fechaCorte;
    estado.opciones = await api('/api/filtros').catch(() => estado.opciones);
    avisar(`Datos actualizados al ${fecha(d.fechaCorte)}.`);
    pintar();
  }
  estado.cargadoEn = d.cargadoEn;
  estado.reloj = setTimeout(revisarDatos, d.enCurso ? 3000 : 60000);
}

function avisar(texto) {
  const a = $('#aviso');
  a.textContent = texto; a.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => { a.hidden = true; }, 5000);
}

// ------------------------------------------------------------ Componentes
const em = (t) => h('em', { text: t });
const encabezado = (pildora, titulo, lede) => h('header', { class: 'encabezado' },
  h('p', { class: 'pildora pildora-naranja', text: pildora }), h('h1', {}, ...[].concat(titulo)), lede ? h('p', { class: 'lede' }, ...[].concat(lede)) : null);
const ayuda = (texto) => h('i', { class: 'ayuda', tabindex: '0', 'data-tip': texto, 'aria-label': texto, role: 'note' }, '?');
const kpi = (etiqueta, valor, pie, extra = {}) => h('div', { class: `kpi${extra.vacio ? ' kpi-vacio' : ''}` },
  h('p', { class: 'kpi-etiqueta' }, etiqueta, extra.ayuda ? ayuda(extra.ayuda) : null), h('p', { class: 'kpi-valor' }, valor), pie ? h('p', { class: 'kpi-pie' }, ...[].concat(pie)) : null);
const tarjeta = (titulo, ...hijos) => h('section', { class: 'tarjeta' }, titulo ? h('h2', {}, ...[].concat(titulo)) : null, ...hijos);
const chip = (r, texto) => h('span', { class: 'chip', dataset: { r: r || '' } }, r ? h('i', { class: 'punto', dataset: { r } }) : null, texto ?? r ?? '—');
const b = (texto) => h('b', { class: 'num', text: texto });
const trazo = (clase) => {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 420 90'); s.setAttribute('class', clase); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ d: 'M4 60 C 60 60, 70 18, 110 22 C 150 26, 128 76, 104 64 C 82 52, 120 14, 168 30 C 212 45, 220 70, 262 62 C 300 55, 296 22, 330 24 C 362 26, 352 66, 332 60 C 312 54, 344 20, 416 34', fill: 'none', stroke: '#00f9ff', 'stroke-width': '7', 'stroke-linecap': 'round' })) p.setAttribute(k, v);
  s.append(p);
  return s;
};

// Barras horizontales. Con `filtro`, cada barra es un botón que filtra todo el tablero por ese valor.
function barras(filas, { formato = F.int, color, extra, max, filtro, vista } = {}) {
  const m = max ?? Math.max(1, ...filas.map((f) => f.valor));
  return h('div', { class: 'barras' }, filas.map((f) => {
    const relleno = h('div', { class: 'barra-relleno' });
    relleno.style.width = `${Math.max(0, (100 * f.valor) / m)}%`;
    const c = typeof color === 'function' ? color(f) : color;
    if (c) relleno.style.background = c;
    const partes = [h('span', { class: 'barra-et', text: f.etiqueta, title: f.etiqueta }), h('div', { class: 'barra-pista' }, relleno),
      h('span', { class: 'barra-val' }, formato(f.valor), extra ? h('small', { text: extra(f) }) : null)];
    if (!filtro) return h('div', { class: 'barra-fila' }, partes);
    const sel = estado.filtros[filtro] === f.etiqueta;
    return h('button', {
      type: 'button', class: `barra-fila clic${sel ? ' sel' : ''}`, 'aria-pressed': String(sel),
      title: sel ? 'Quitar este filtro' : `Filtrar por ${f.etiqueta}`, onclick: () => alternarFiltro(filtro, f.etiqueta, vista),
    }, partes);
  }));
}

function tabla(columnas, filas, { alClic, seleccion, clave, vacioTexto = 'No hay registros con estos filtros.' } = {}) {
  const cab = h('tr', {}, columnas.map((c) => h('th', { class: c.n ? 'n' : null, text: c.t })));
  const cuerpo = filas.length ? filas.map((f) => {
    const tr = h('tr', { class: [alClic ? 'clic' : '', seleccion && f[clave] === seleccion ? 'sel' : ''].join(' ').trim() || null, tabindex: alClic ? '0' : null },
      columnas.map((c) => {
        const v = c.v ? c.v(f) : f[c.k];
        const celda = h('td', { class: [c.n ? 'n' : '', c.cls || ''].join(' ').trim() || null });
        if (v instanceof Node) celda.append(v); else celda.textContent = v ?? '—';
        if (c.estilo) c.estilo(celda, f);
        return celda;
      }));
    if (alClic) { tr.addEventListener('click', () => alClic(f)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') alClic(f); }); }
    return tr;
  }) : [h('tr', {}, h('td', { colspan: String(columnas.length), class: 'nota', text: vacioTexto }))];
  return h('div', { class: 'tabla-caja' }, h('table', {}, h('thead', {}, cab), h('tbody', {}, cuerpo)));
}

// Tabla cruzada con mapa de calor (p. ej. línea × nivel).
function tablaCruce(c, { etiqueta = 'Línea', color = 'var(--morado)' } = {}) {
  const max = Math.max(1, ...c.filas.flatMap((f) => Object.values(f.valores)));
  return tabla([
    { t: etiqueta, k: 'etiqueta', cls: 'fuerte' },
    ...c.columnas.map((col) => ({
      t: col.replace(' (oferta propia)', ''), n: true, cls: 'calor', v: (f) => F.int(f.valores[col]),
      estilo: (celda, f) => {
        const p = f.valores[col] / max;
        if (f.valores[col] > 0) celda.style.background = `color-mix(in srgb, ${color} ${Math.round(6 + 70 * p)}%, transparent)`;
        if (p > 0.55) celda.style.color = '#fff';
      },
    })),
    { t: 'Total', k: 'total', n: true },
  ], c.filas);
}

const tip = $('#tip');
function mostrarTip(ev, texto) { tip.textContent = texto; tip.hidden = false; tip.style.left = `${Math.min(ev.clientX + 12, innerWidth - 250)}px`; tip.style.top = `${ev.clientY + 12}px`; }

// Columnas agrupadas (altas y retiros) dibujadas con d3 al ancho real del contenedor.
function columnas(filas) {
  const caja = h('div', { class: 'grafico' });
  const dibujar = () => {
    const W = Math.max(280, caja.clientWidth || 600), H = 230, m = { t: 10, r: 4, b: 26, l: 28 };
    const x = d3.scaleBand().domain(filas.map((f) => f.mes)).range([m.l, W - m.r]).padding(0.22);
    const x1 = d3.scaleBand().domain(['altas', 'retiros']).range([0, x.bandwidth()]).padding(0.12);
    const y = d3.scaleLinear().domain([0, d3.max(filas, (f) => Math.max(f.altas, f.retiros)) || 1]).nice().range([H - m.b, m.t]);
    caja.replaceChildren();
    const svg = d3.select(caja).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%')
      .attr('role', 'img').attr('aria-label', 'Altas y retiros de afiliaciones por mes');
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('class', 'rejilla-y')
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', (v) => y(v)).attr('y2', (v) => y(v));
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text')
      .attr('x', m.l - 6).attr('y', (v) => y(v)).attr('dy', '0.32em').attr('text-anchor', 'end').text((v) => v);
    const paso = Math.max(1, Math.ceil(filas.length / Math.max(1, Math.floor((W - m.l) / 48))));
    svg.append('g').selectAll('text').data(filas.filter((_, i) => i % paso === 0)).join('text')
      .attr('x', (f) => x(f.mes) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text((f) => mesCorto(f.mes));
    const g = svg.append('g').selectAll('g').data(filas).join('g').attr('transform', (f) => `translate(${x(f.mes)},0)`);
    [['altas', '#5100bb'], ['retiros', '#ff5602']].forEach(([k, c]) => {
      g.append('rect').attr('x', x1(k)).attr('width', x1.bandwidth()).attr('y', (f) => y(f[k])).attr('height', (f) => y(0) - y(f[k])).attr('rx', 2).attr('fill', c);
    });
    g.append('rect').attr('x', (-x.step() * x.paddingInner()) / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev, f) => mostrarTip(ev, `${mesCorto(f.mes)}: ${f.altas} altas · ${f.retiros} retiros`))
      .on('pointerleave', () => { tip.hidden = true; });
  };
  new ResizeObserver(() => dibujar()).observe(caja);
  return caja;
}

const puede = (vista) => estado.perfil.vistas.some((v) => v.id === vista);

// ------------------------------------------------------------ Vista: Resumen
async function resumen() {
  const d = await api(`/api/resumen?${qs('resumen')}`);
  const k = d.kpis;
  const s = d.semaforo;
  const tot = s.alto + s.medio + s.bajo || 1;
  const p = estado.perfil;
  const filtrado = hayFiltros('resumen');
  const quien = p.kam ? `en tu cartera (${p.kam})` : filtrado ? 'con estos filtros' : '';
  const r = d.retencion;
  const baseEnero = r.retenidas + r.perdidas;

  const pila = h('div', { class: 'pila', role: 'img', 'aria-label': 'Proporción por nivel de riesgo' },
    [['alto', 'var(--alto)'], ['medio', 'var(--medio)'], ['bajo', 'var(--bajo)']].map(([c, col]) => {
      const i = h('i'); i.style.width = `${(100 * s[c]) / tot}%`; i.style.background = col; i.style.display = 'block'; return i;
    }));
  const irCartera = (riesgo) => { estado.filtros.riesgo = riesgo; estado.filtros.vence = ''; estado.filtros.uso = ''; ir('cartera'); };

  const npsPie = [`${F.int(k.respuestas_nps)} respuestas 2026`];
  if (k.respuestas_nps < 50) npsPie.push(' · ', h('span', { class: 'kpi-aviso', text: 'muestra pequeña' }));

  return [
    encabezado(`Resumen · datos al ${fecha(d.fechaCorte)}`, ['¿Cómo va la base de ', em('afiliados'), '?']),
    h('section', { class: 'banda' },
      trazo('banda-trazo'),
      h('p', { class: 'banda-frase' },
        'Hoy hay ', b(F.int(k.vigentes)), ` afiliados vigentes${quien ? ` ${quien}` : ''}. `, b(F.int(s.alto)), ' están en riesgo alto de no renovar, ',
        b(F.int(k.vencen_90d)), ' vencen en los próximos 90 días y ', b(F.int(k.sin_participar_90d)), ' no usaron ningún servicio en el último trimestre.'),
      h('div', { class: 'kpis' },
        kpi('Afiliados vigentes', F.int(k.vigentes), 'Activo, pronto a expirar o en periodo de gracia'),
        kpi('Usaron un servicio', F.pct(k.pct_activos_90d), `${F.int(k.activos_90d)} asistieron al menos una vez en 90 días`),
        kpi('Vencen en 90 días', F.int(k.vencen_90d), `y ${F.int(k.en_gracia)} ya vencieron (periodo de gracia)`),
        kpi('Riesgo alto', F.int(s.alto), 'según el modelo predictivo', { ayuda: 'Probabilidad de no renovar de al menos el doble de la tasa base. Ver "Cómo se calcula el riesgo" más abajo.' }))),
    h('div', { class: 'kpis kpis-sec' },
      kpi('Satisfacción en eventos', [F.dec1(k.satisfaccion_2026), h('small', { text: ' / 5' })], `${F.int(k.respuestas_2026)} respuestas 2026${k.filtro_encuestas ? ' de estas empresas' : ''}`),
      kpi('NPS de eventos', F.signo(k.nps_eventos), npsPie, { ayuda: 'Porcentaje de promotores (9-10) menos porcentaje de detractores (0-6). Solo una parte de las encuestas 2026 trae la pregunta de recomendación.' }),
      kpi('Calificaron bajo', F.int(k.insatisfechos), `de ${F.int(k.encuestados)} afiliados que respondieron encuestas`, { ayuda: 'Alguna calificación por debajo de 4,5 de 5 o un NPS de 0 a 6. Las calificaciones de ACTHO son muy altas, así que "bajo" es relativo.' }),
      kpi('Siguen desde enero', F.pct(r.tasa), `${F.int(r.retenidas)} de las ${F.int(baseEnero)} afiliadas que había en enero siguen vigentes`, { ayuda: 'Aún no incluye la renovación del 31 de diciembre: muestra cuántas empresas se han ido durante el año, no la tasa de renovación del ciclo.' }),
      k.respuestas_nps_actho
        ? kpi('NPS de ACTHO · 90 días', F.signo(k.nps_actho), `${F.int(k.respuestas_nps_actho)} respuestas`)
        : kpi('NPS de ACTHO · 90 días', 'Pendiente', 'Aparece solo cuando lleguen respuestas de la encuesta de 90 días', { vacio: true })),
    h('div', { class: 'rejilla' },
      tarjeta(['Semáforo de no renovación', ayuda('Un modelo entrenado con las empresas que se fueron en 2026 calcula, para cada afiliado vigente, la probabilidad de no renovar según su comportamiento de los últimos 60 días.')],
        h('div', { class: 'semaforo' }, [
          ['Alto', s.alto, d.modelo ? `${F.dec1(d.modelo.umbral_alto)} % o más de probabilidad` : ''],
          ['Medio', s.medio, d.modelo ? `desde ${F.dec1(d.modelo.umbral_medio)} %` : ''],
          ['Bajo', s.bajo, 'por debajo de la tasa base'],
        ].map(([rr, n, t]) => h(puede('cartera') ? 'button' : 'div', { class: 'sema', dataset: { r: rr }, type: puede('cartera') ? 'button' : null, title: puede('cartera') ? `Ver los de riesgo ${rr.toLowerCase()} en la cartera` : null, onclick: puede('cartera') ? () => irCartera(rr) : null },
          h('span', {}, h('i', { class: 'punto', dataset: { r: rr } }), `Riesgo ${rr.toLowerCase()}`), h('b', { text: F.int(n) }), h('span', { text: t })))),
        pila),
      tarjeta(['Quien participa, se queda', ayuda('Es una asociación, no una prueba de causa: parte de los cancelados se retiró antes de 2026. El modelo predictivo corrige ese sesgo.')],
        h('p', { class: 'nota', text: 'Empresas con al menos una asistencia en 2026, según su estado de membresía.' }),
        barras(d.evidencia.map((e) => ({ etiqueta: e.grupo, valor: e.pct })), {
          formato: F.pct, max: 100,
          color: (f) => (f.etiqueta === 'Cancelaron' ? 'var(--naranja)' : f.etiqueta === 'Afiliados activos' ? 'var(--morado)' : 'var(--azul)'),
        }))),
    !p.kam && d.porEjecutiva.length > 1 ? tarjetaEjecutivas(d.porEjecutiva) : null,
    simulador(d.cohorte, r),
    h('div', { class: 'rejilla' },
      tarjeta('Altas y retiros por mes',
        h('div', { class: 'leyenda' }, h('span', {}, h('i', { class: 's1' }), 'Altas'), h('span', {}, h('i', { class: 's2' }), 'Retiros'), ayuda('El CRM no guarda la fecha de cancelación: el retiro se ubica en el mes de la fecha de expiración, y los retiros sin ninguna fecha no aparecen.')),
        columnas(d.altasRetiros)),
      tarjeta(['Afiliados vigentes por nivel y tipo', ayuda('Haz clic en una barra para filtrar todo el tablero por ese valor.')],
        barras(d.porNivel, { filtro: 'nivel' }),
        h('h3', { text: 'Por tipo de membresía' }), barras(d.porTipo, { filtro: 'tipo', color: 'var(--azul)' }))),
    h('div', { class: 'rejilla-3' },
      tarjeta('Por sector', barras(d.porSector, { filtro: 'sector', color: 'var(--naranja)' })),
      tarjeta('Por ciudad', barras(d.porCiudad, { filtro: 'ciudad', color: 'var(--cian-osc)' })),
      tarjeta('Por tamaño', barras(d.porTamano, { filtro: 'tamano', color: 'var(--morado-90)' }))),
    d.modelo ? tarjetaModelo(d.modelo) : null,
  ];
}

// Cartera por ejecutiva: qué cartera necesita atención prioritaria.
function tarjetaEjecutivas(filas) {
  const max = Math.max(1, ...filas.map((f) => f.total));
  return tarjeta(['¿Qué cartera necesita atención?', ayuda('Ordenadas por afiliados en riesgo alto. Haz clic en una ejecutiva para filtrar el tablero por su cartera.')],
    tabla([
      { t: 'Ejecutiva', k: 'ejecutiva_kam', cls: 'fuerte' },
      { t: 'Afiliados', n: true, v: (f) => { const i = h('i'); i.style.width = `${Math.max(3, (80 * f.total) / max)}px`; return h('span', { class: 'mini-barra' }, i, F.int(f.total)); } },
      { t: 'Riesgo alto', n: true, v: (f) => F.int(f.alto), estilo: (c, f) => { if (f.alto >= 10) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Participaron (90 días)', n: true, v: (f) => F.pct(f.activos), estilo: (c, f) => { if (f.activos !== null && f.activos < 20) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Vencen en 90 días', k: 'vencen', n: true },
    ], filas, { alClic: (f) => ponerFiltro('kam', estado.filtros.kam === f.ejecutiva_kam ? '' : f.ejecutiva_kam), seleccion: estado.filtros.kam, clave: 'ejecutiva_kam' }));
}

// Explicación del modelo: métricas de validación y qué variables suben o bajan el riesgo.
function tarjetaModelo(mo) {
  const max = Math.max(...mo.variables.map((v) => Math.abs(v.valor))) || 1;
  const barrasDiv = h('div', { class: 'barras' }, mo.variables.map((v) => {
    const f = h('div', { class: 'div-relleno' });
    f.style.width = `${(50 * Math.abs(v.valor)) / max}%`;
    f.style.left = v.valor >= 0 ? '50%' : `${50 - (50 * Math.abs(v.valor)) / max}%`;
    f.style.background = v.valor > 0.05 ? 'var(--naranja)' : v.valor < -0.05 ? 'var(--morado)' : 'var(--tinta-tenue)';
    const etiqueta = v.etiqueta.replace(' (log)', '').replace('antes de esa ventana', 'antes de esos 60 días');
    return h('div', { class: 'barra-fila' }, h('span', { class: 'barra-et', text: etiqueta }),
      h('div', { class: 'div-pista' }, f), h('span', { class: 'barra-val', text: `${v.valor > 0 ? '+' : ''}${F.dec1(v.valor)}` }));
  }));
  return h('details', { class: 'tarjeta' },
    h('summary', { text: 'Cómo se calcula el riesgo de no renovar' }),
    h('p', { class: 'nota', text: `Regresión logística entrenada con ${mo.perdidas} empresas que dejaron de renovar en 2026 y ${mo.vigentes} afiliados vigentes, medidos en los 60 días previos a su fecha de decisión. Sirve para ordenar a quién llamar primero.` }),
    h('div', { class: 'datos' },
      h('div', { class: 'dato' }, h('b', { text: String(mo.auc).replace('.', ',') }), h('span', { text: 'AUC en validación cruzada (0,5 = azar; 1 = perfecto)' })),
      h('div', { class: 'dato' }, h('b', { text: F.pct(mo.captura_top20) }), h('span', { text: 'de las pérdidas estaban en el 20 % con más riesgo' })),
      h('div', { class: 'dato' }, h('b', { text: `${F.dec1(mo.tasa_base)} %` }), h('span', { text: 'tasa base de pérdida en el periodo' }))),
    h('h3', { text: 'Qué sube (naranja) y qué baja (morado) el riesgo' }),
    barrasDiv,
    h('ul', {}, mo.limitaciones.map((l) => h('li', { text: l }))));
}

function simulador(c, r) {
  const salida = h('div', { class: 'deslizadores' });
  const valor = h('p', { class: 'kpi-valor' });
  const relleno = h('div', { class: 'medidor-relleno' });
  const meta = h('div', { class: 'medidor-meta' }, h('span'));
  const texto = h('p', { class: 'nota' });
  const mensaje = h('p');
  const calcular = () => {
    const { bajo, medio, alto, meta: mt } = estado.sim;
    const ren = (c.bajo * bajo + c.medio * medio + c.alto * alto) / 100;
    const ret = c.total ? (100 * ren) / c.total : 0;
    const faltan = Math.max(0, Math.ceil((mt / 100) * c.total - ren));
    valor.textContent = F.pct(Math.round(ret));
    relleno.style.width = `${Math.min(100, ret)}%`;
    relleno.style.background = ret >= mt ? 'var(--bajo)' : 'var(--naranja)';
    meta.style.left = `${mt}%`; meta.firstChild.textContent = `meta ${mt} %`;
    texto.textContent = `De ${F.int(c.total)} afiliados que vencen en 90 días o están en periodo de gracia (${c.alto} en riesgo alto, ${c.medio} medio y ${c.bajo} bajo), renovarían ${F.int(Math.round(ren))}.`;
    mensaje.className = faltan ? 'mal' : 'bien';
    mensaje.textContent = faltan
      ? `Faltan ${faltan} renovaciones para la meta. Empieza por los ${c.alto} en riesgo alto.`
      : `Con estos supuestos se cumple la meta con ${Math.round(ret - mt)} puntos de margen.`;
  };
  const deslizador = (clave, etiqueta, rr, min = 0) => {
    const id = `s-${clave}`;
    const out = h('span', { class: 'num', text: `${estado.sim[clave]} %` });
    const input = h('input', { type: 'range', id, min: String(min), max: '100', step: clave === 'meta' ? '1' : '5', value: String(estado.sim[clave]) });
    input.addEventListener('input', () => { estado.sim[clave] = Number(input.value); out.textContent = `${input.value} %`; calcular(); });
    return h('div', { class: 'deslizador' }, h('label', { for: id }, rr ? h('i', { class: 'punto', dataset: { r: rr } }) : null, etiqueta), out, input);
  };
  const baseEnero = r.retenidas + r.perdidas;
  salida.append(
    deslizador('bajo', 'Renuevan del riesgo bajo', 'Bajo'),
    deslizador('medio', 'Renuevan del riesgo medio', 'Medio'),
    deslizador('alto', 'Renuevan del riesgo alto', 'Alto'),
    deslizador('meta', 'Meta de retención 2027', null, 50),
    baseEnero ? h('p', { class: 'nota', text: `Referencia: en lo corrido de 2026 se fueron ${r.perdidas} de ${baseEnero} afiliadas (${F.pct(Math.round((100 * r.perdidas) / baseEnero))}). Los porcentajes iniciales son supuestos del equipo.` }) : null,
  );
  calcular();
  return tarjeta(['Simulador de la próxima renovación', ayuda('Afiliados vigentes que vencen en los próximos 90 días o ya están en periodo de gracia. Mueve los porcentajes para ver si se alcanza la meta.')],
    h('div', { class: 'sim' }, salida, h('div', { class: 'sim-resultado' },
      h('p', { class: 'kpi-etiqueta', text: 'Retención proyectada' }), valor,
      h('div', { class: 'medidor', role: 'img', 'aria-label': 'Retención proyectada frente a la meta' }, relleno, meta), texto, mensaje)));
}

// ------------------------------------------------------------ Vista: Renovación del ciclo
const COLOR_GRUPO = { renovado: '#0f9d76', confirmado: '#3736fd', gestion: '#f59f00', sin: '#d6d0e4', perdido: '#ff5602' };
const ORDEN_GRUPOS = ['renovado', 'confirmado', 'gestion', 'sin', 'perdido'];
const chipGestion = (f) => h('span', { class: 'chip chip-g', dataset: { g: f.grupo }, title: f.confirmado_crm ? 'Confirmado con el exporte del CRM' : null },
  h('i', { class: 'punto', dataset: { g: f.grupo } }), f.estado_nombre);

// Barra de avance: cada color es un grupo; la raya negra es la meta.
function barraAvance(r, grupos, { alClic } = {}) {
  const barra = h('div', { class: 'avance', role: 'img', 'aria-label': `Avance de la renovación: ${r.renovado} de ${r.total} renovaron` });
  for (const g of ORDEN_GRUPOS) {
    if (!r[g]) continue;
    const t = h('i', { title: `${grupos[g]}: ${r[g]}` });
    t.style.width = `${(100 * r[g]) / (r.total || 1)}%`;
    t.style.background = COLOR_GRUPO[g];
    barra.append(t);
  }
  const meta = h('span', { class: 'avance-meta' }, h('small', { text: `meta ${r.meta} %` }));
  meta.style.left = `${r.meta}%`;
  barra.append(meta);
  const leyenda = h('div', { class: 'leyenda-grupos' }, ORDEN_GRUPOS.map((g) => {
    const p = h('i', { class: 'punto' }); p.style.background = COLOR_GRUPO[g];
    return h(alClic ? 'button' : 'span', {
      class: `grupo${estado.renov.grupo === g ? ' sel' : ''}`, type: alClic ? 'button' : null,
      onclick: alClic ? () => alClic(g) : null, title: alClic ? `Ver la lista: ${grupos[g]}` : null,
    }, p, h('b', { text: F.int(r[g]) }), grupos[g]);
  }));
  return h('div', { class: 'avance-caja' }, barra, leyenda);
}

async function renovacion() {
  const params = new URLSearchParams(qs('renovacion'));
  params.set('meta', String(estado.sim.meta));
  const d = await api(`/api/renovacion?${params}`);
  const r = d.resumen;
  const p = estado.perfil;
  const R = estado.renov;
  const cierre = fecha(d.ciclo.fin);
  const filtrarGrupo = (g) => { R.grupo = R.grupo === g ? '' : g; pintar({ suave: true }); };

  const banda = h('section', { class: 'banda' },
    h('p', { class: 'banda-frase' },
      'Van ', b(F.int(r.renovado)), ` renovaciones de ${F.int(r.total)} afiliados que vencen en este ciclo. `,
      r.faltan ? ['Para la meta de ', b(`${r.meta} %`), ' faltan ', b(F.int(r.faltan)), ' renovaciones. '] : ['La meta ya se cumplió. '],
      r.sin ? ['Hay ', b(F.int(r.sin)), ' sin ninguna gestión', r.alto_sin_gestion ? [', ', b(F.int(r.alto_sin_gestion)), ' de ellos en riesgo alto'] : '', '.'] : 'Todos tienen al menos una gestión.'),
    barraAvance(r, d.grupos, { alClic: d.agregado ? null : filtrarGrupo }));

  const kpis = h('div', { class: 'kpis kpis-sec' },
    kpi('Renovaron', F.pct(r.tasa_renovado), `${F.int(r.renovado)} de ${F.int(r.total)}`, { ayuda: 'Marcados como "Renovó" por la ejecutiva o confirmados por el CRM (la nueva fecha de expiración ya es del siguiente ciclo).' }),
    kpi('Si cumplen los que confirmaron', F.pct(r.tasa_posible), `${F.int(r.confirmado)} confirmaron que renuevan`),
    kpi('Gestionados', F.pct(r.pct_gestionados), `${F.int(r.gestionados)} con al menos un registro`),
    kpi('Días para el cierre', F.int(Math.max(0, d.ciclo.dias_restantes)), `vencen el ${cierre}`),
    kpi('Contactos atrasados', F.int(r.contactos_vencidos), 'la fecha de próximo contacto ya pasó', { ayuda: 'Afiliados en gestión cuyo "próximo contacto" es hoy o ya pasó.' }));

  const ejecutivas = !p.kam && d.porEjecutiva.length > 1 ? tarjeta(['Avance por ejecutiva', ayuda('Ordenadas por afiliados sin gestionar. Haz clic en una para filtrar por su cartera.')],
    tabla([
      { t: 'Ejecutiva', k: 'ejecutiva_kam', cls: 'fuerte nw' },
      { t: 'Afiliados', k: 'total', n: true },
      { t: 'Avance', v: (f) => { const mini = barraAvance({ ...f, meta: r.meta }, d.grupos); mini.classList.add('avance-mini'); return mini.firstChild; } },
      { t: 'Gestionados', n: true, v: (f) => F.pct(f.pct_gestionados), estilo: (c, f) => { if (f.pct_gestionados !== null && f.pct_gestionados < 50) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Riesgo alto sin gestionar', n: true, v: (f) => F.int(f.alto_sin), estilo: (c, f) => { if (f.alto_sin) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Renovaron', k: 'renovado', n: true },
      { t: 'No renuevan', k: 'perdido', n: true },
    ], d.porEjecutiva, { alClic: (f) => alternarFiltro('kam', f.ejecutiva_kam), seleccion: estado.filtros.kam, clave: 'ejecutiva_kam' })) : null;

  const motivos = tarjeta(['¿Por qué no renuevan?', ayuda('Motivo que registra la ejecutiva al marcar "No renueva". Es la información que hoy no guarda el CRM.')],
    d.motivos.length ? barras(d.motivos, { color: 'var(--naranja)' }) : h('p', { class: 'nota', text: 'Todavía no hay afiliados marcados como "No renueva".' }));
  const acierto = tarjeta(['¿Acierta el semáforo?', ayuda('Resultado de la renovación según el color que el modelo le dio a cada afiliado. Si el modelo funciona, los de riesgo alto deberían concentrar los "No renuevan".')],
    tabla([
      { t: 'Riesgo', v: (f) => chip(f.riesgo) },
      { t: 'Afiliados', k: 'total', n: true },
      { t: 'Renovaron', k: 'renovado', n: true },
      { t: 'No renuevan', k: 'perdido', n: true },
      { t: 'Pendientes', n: true, v: (f) => F.int(f.total - f.renovado - f.perdido) },
    ], d.porRiesgo));

  const titulo = ['¿Cómo va la ', em('renovación'), d.ciclo.fin.endsWith('12-31') ? ' de diciembre?' : '?'];
  const pildora = `Renovación · cierre ${cierre} · ${d.ciclo.dias_restantes > 0 ? `faltan ${d.ciclo.dias_restantes} días` : 'periodo de gracia'}`;
  if (d.agregado) {
    return [encabezado(pildora, titulo, 'Avance del ciclo en cifras agregadas; el detalle lo gestionan las ejecutivas.'), banda, kpis, ejecutivas, h('div', { class: 'rejilla' }, motivos, acierto)];
  }

  // Lista de trabajo y panel de gestión.
  const panel = h('aside', { class: 'tarjeta ficha', 'aria-live': 'polite' });
  const caja = h('div');
  const tituloLista = h('h2');
  const pestanas = h('div', { class: 'pestanas', role: 'tablist' });
  const opciones = [['', 'Todos', r.total], ['sin', 'Sin gestionar', r.sin], ['gestion', 'En gestión', r.gestion], ['atrasados', 'Contacto atrasado', r.contactos_vencidos],
    ['confirmado', 'Confirmaron', r.confirmado], ['perdido', 'No renuevan', r.perdido], ['renovado', 'Renovaron', r.renovado]];
  const pintarLista = () => {
    pestanas.replaceChildren(...opciones.map(([g, t, n]) => h('button', {
      type: 'button', role: 'tab', class: 'pestana', 'aria-selected': String(R.grupo === g),
      onclick: () => { R.grupo = g; pintarLista(); },
    }, t, h('small', { text: F.int(n) }))));
    const q = R.buscar.trim().toUpperCase();
    const filas = d.filas.filter((f) => (!R.grupo || (R.grupo === 'atrasados' ? f.vencido_contacto : f.grupo === R.grupo)) && (!q || f.id_empresa.includes(q)));
    if (!R.empresa || !d.filas.some((f) => f.id_empresa === R.empresa)) R.empresa = filas[0]?.id_empresa || null;
    tituloLista.textContent = `Lista de trabajo · ${F.int(filas.length)}`;
    const visibles = R.todos || q ? filas : filas.slice(0, 25);
    caja.replaceChildren(tabla([
      { t: 'Empresa', k: 'id_empresa', cls: 'fuerte nw' },
      { t: 'Riesgo', v: (f) => (f.riesgo ? chip(f.riesgo) : '—') },
      ...(p.kam ? [] : [{ t: 'Ejecutiva', v: (f) => f.ejecutiva_kam.replace('Sin asignar (cuenta ACTHO)', 'Sin asignar'), cls: 'nw' }]),
      { t: 'Vence', v: (f) => (f.dias_para_vencer === null ? '—' : f.dias_para_vencer < 0 ? 'En gracia' : fecha(f.fecha_expiracion)), cls: 'nw' },
      { t: 'Gestión', v: (f) => { const c = chipGestion(f); if (f.motivo || f.nota) c.title = f.motivo || f.nota; return c; }, cls: 'nw' },
      { t: 'Próximo contacto', v: (f) => (f.proximo ? h('span', { class: f.vencido_contacto ? 'mal' : null, text: fecha(f.proximo) }) : '—'), cls: 'nw' },
    ], visibles, {
      alClic: (f) => { R.empresa = f.id_empresa; pintarLista(); cargarGestion(panel, d); },
      seleccion: R.empresa, clave: 'id_empresa', vacioTexto: 'Ningún afiliado en este grupo.',
    }), !q && filas.length > 25 ? h('div', { class: 'acciones' },
      h('p', { class: 'nota', text: R.todos ? `Mostrando los ${filas.length}.` : `Mostrando los 25 primeros de ${filas.length}.` }),
      h('button', { class: 'boton', type: 'button', onclick: () => { R.todos = !R.todos; pintarLista(); } }, R.todos ? 'Ver solo 25' : 'Ver todos')) : '');
  };
  const buscador = h('input', { class: 'buscador', type: 'search', placeholder: 'Buscar código (EMP-…)', 'aria-label': 'Buscar empresa por código', value: R.buscar });
  buscador.addEventListener('input', () => { R.buscar = buscador.value; pintarLista(); });
  pintarLista();
  if (R.empresa) cargarGestion(panel, d); else panel.append(h('p', { class: 'nota', text: 'Elige un afiliado de la lista.' }));

  return [
    encabezado(pildora, titulo),
    banda,
    kpis,
    h('div', { class: 'cartera' },
      h('section', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, tituloLista, buscador), pestanas, caja),
      panel),
    ejecutivas,
    h('div', { class: 'rejilla' }, motivos, acierto),
  ];
}

// Panel de gestión de un afiliado: estado, motivo, próximo contacto, nota e historial.
async function cargarGestion(panel, d) {
  const R = estado.renov;
  panel.replaceChildren(h('p', { class: 'cargando', text: 'Cargando…' }));
  let f;
  try { f = await api(`/api/renovacion/${encodeURIComponent(R.empresa)}`); } catch (e) {
    if (!(e instanceof SesionTerminada)) panel.replaceChildren(h('p', { class: 'nota mal', text: e.message }));
    return;
  }
  const puedeEditar = d.gestiona && !f.confirmado_crm;
  let elegido = f.confirmado_crm ? f.estado : (f.estado === 'pendiente' ? '' : f.estado);
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const motivo = h('select', { class: 'suelto', 'aria-label': 'Motivo' }, new Option('Elige el motivo…', ''), ...d.motivosLista.map((x) => new Option(x, x)));
  const cajaMotivo = h('label', { class: 'campo' }, h('span', { text: '¿Por qué no renueva?' }), motivo);
  const proximo = h('input', { type: 'date', class: 'suelto', value: f.proximo || '', min: d.ciclo.fechaCorte, 'aria-label': 'Próximo contacto' });
  const cajaProximo = h('label', { class: 'campo' }, h('span', { text: 'Próximo contacto' }), proximo);
  const nota = h('textarea', { rows: '3', maxlength: '600', placeholder: 'Qué se habló, compromisos, a quién llamar…', 'aria-label': 'Nota' });
  const botones = h('div', { class: 'estados-gestion', role: 'radiogroup', 'aria-label': 'Estado de la gestión' });
  const ajustar = () => {
    botones.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.estado === elegido)));
    cajaMotivo.hidden = elegido !== 'no_renueva';
    cajaProximo.hidden = ['renovo', 'no_renueva', ''].includes(elegido);
  };
  botones.append(...d.estados.filter((e) => e.id !== 'pendiente').map((e) => {
    const p = h('i', { class: 'punto' }); p.style.background = COLOR_GRUPO[e.grupo];
    return h('button', { type: 'button', role: 'radio', class: 'estado-gestion', dataset: { estado: e.id }, onclick: () => { elegido = e.id; ajustar(); } }, p, e.nombre);
  }));
  ajustar();
  const guardar = h('button', {
    class: 'boton boton-primario', type: 'button',
    onclick: async () => {
      error.hidden = true;
      if (!elegido) { error.textContent = 'Elige en qué va la gestión.'; error.hidden = false; return; }
      guardar.disabled = true;
      try {
        await api(`/api/renovacion/${encodeURIComponent(f.id_empresa)}`, { method: 'POST', body: JSON.stringify({ estado: elegido, motivo: motivo.value, nota: nota.value, proximo: proximo.value }) });
        avisar(`Gestión de ${f.id_empresa} guardada.`);
        pintar({ suave: true });
      } catch (e) {
        if (e instanceof SesionTerminada) return;
        error.textContent = e.message; error.hidden = false; guardar.disabled = false;
      }
    },
  }, 'Guardar gestión');

  const venceTxt = f.dias_para_vencer === null ? 'sin fecha' : f.dias_para_vencer < 0 ? `venció hace ${-f.dias_para_vencer} días` : `vence el ${fecha(f.fecha_expiracion)}`;
  panel.replaceChildren(
    h('div', { class: 'tarjeta-cab' }, h('span', { class: 'ficha-id', text: f.id_empresa }), f.riesgo ? chip(f.riesgo, `Riesgo ${f.riesgo.toLowerCase()} · ${F.pct(f.probabilidad)}`) : null),
    h('p', { class: 'ficha-meta', text: `${f.nivel_2027} · ${f.sector} · ${f.ejecutiva_kam} · ${venceTxt} · ${F.int(f.asistencias_total)} asistencias en 2026` }),
    f.dias_para_vencer !== null && f.dias_para_vencer < -60 && !f.confirmado_crm ? h('p', { class: 'nota mal', text: 'Revisar en el CRM: sigue como vigente aunque venció hace más de 60 días.' }) : '',
    h('p', {}, 'Estado actual: ', chipGestion(f), f.actualizado ? h('small', { class: 'nota', text: ` · ${hace(f.actualizado)} por ${f.por}` }) : ''),
    f.accion && !['renovado', 'perdido'].includes(f.grupo) ? h('div', { class: 'accion' }, h('small', { text: 'Próxima acción sugerida' }), h('b', { text: f.accion }), h('small', { class: 'por-que', text: f.factores })) : '',
    f.confirmado_crm ? h('p', { class: 'nota', text: 'El resultado ya está confirmado por el exporte del CRM; no hace falta registrarlo.' }) : '',
    puedeEditar ? h('div', { class: 'form-gestion' }, h('h2', { text: 'Registrar gestión' }), botones, cajaMotivo, cajaProximo, nota, error, h('div', { class: 'acciones' }, guardar)) : '',
    !d.gestiona ? h('p', { class: 'nota', text: 'Tu rol consulta el seguimiento; las gestiones las registran las ejecutivas, la gerencia comercial y la dirección.' }) : '',
    h('h2', { text: 'Historial' }),
    f.historial.length
      ? h('ul', { class: 'historial' }, f.historial.map((g) => h('li', {},
        h('time', { datetime: g.fecha, text: new Date(g.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) }),
        h('div', {}, h('b', { text: d.estados.find((e) => e.id === g.estado)?.nombre || g.estado }), g.motivo ? ` · ${g.motivo}` : '', g.proximo ? ` · próximo contacto ${fecha(g.proximo)}` : '',
          g.nota ? h('p', { text: g.nota }) : '', h('small', { class: 'nota', text: g.usuario })))))
      : h('p', { class: 'nota', text: 'Sin gestiones registradas en este ciclo.' }),
    f.guion ? h('details', {}, h('summary', { text: 'Guion de la llamada' }), h('p', { class: 'guion', text: f.guion })) : '',
  );
}

// Estado de la renovación del ciclo dentro de la ficha de cartera, con acceso directo para registrar la gestión.
function bloqueRenovacion(f) {
  const r = f.renovacion;
  const cierre = fecha(r.ciclo);
  if (r.fuera) {
    return h('div', { class: 'bloque-renov' }, h('p', { class: 'bloque-renov-titulo', text: `Renovación · cierre ${cierre}` }),
      h('p', { class: 'nota', text: `No vence en este ciclo${f.fecha_expiracion ? `: su membresía vence el ${fecha(f.fecha_expiracion)}` : ''}.` }));
  }
  const ir_ = () => { Object.assign(estado.renov, { empresa: f.id_empresa, grupo: '', buscar: '' }); ir('renovacion'); };
  return h('div', { class: 'bloque-renov' },
    h('div', { class: 'tarjeta-cab' }, h('p', { class: 'bloque-renov-titulo', text: `Renovación · cierre ${cierre}` }),
      r.confirmado_crm ? '' : h('button', { class: 'boton', type: 'button', onclick: ir_ }, r.estado === 'pendiente' ? 'Registrar gestión' : 'Actualizar gestión')),
    h('p', {}, chipGestion(r), r.actualizado ? h('small', { class: 'nota', text: ` · ${hace(r.actualizado)} por ${r.por}` }) : ''),
    r.proximo ? h('p', { class: r.vencido_contacto ? 'mal' : 'nota', text: `Próximo contacto: ${fecha(r.proximo)}${r.vencido_contacto ? ' (atrasado)' : ''}` }) : '',
    r.motivo ? h('p', { class: 'nota', text: `Motivo: ${r.motivo}` }) : '',
    r.historial.length
      ? h('ul', { class: 'historial' }, r.historial.map((g) => h('li', {},
        h('time', { datetime: g.fecha, text: new Date(g.fecha).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }) }),
        h('div', {}, h('b', { text: { pendiente: 'Sin gestionar', contactado: 'Contactado', no_contesta: 'No contesta', propuesta: 'Propuesta enviada', renovara: 'Confirmó que renueva', renovo: 'Renovó', no_renueva: 'No renueva' }[g.estado] || g.estado }),
          g.nota ? h('p', { class: 'nota', text: g.nota }) : ''))))
      : (r.confirmado_crm ? '' : h('p', { class: 'nota', text: 'Nadie lo ha contactado en este ciclo.' })));
}

// ------------------------------------------------------------ Vista: Cartera
async function cartera() {
  const d = await api(`/api/cartera?${qs('cartera')}`);
  const p = estado.perfil;
  const porNivel = tarjeta(['Riesgo por nivel 2027', ayuda('Perder un afiliado Liderar o Crecer pesa más en ingresos y en voz del sector.')],
    tabla([
      { t: 'Nivel', k: 'nivel_2027', cls: 'fuerte' },
      { t: 'Riesgo alto', k: 'alto', n: true, estilo: (c, f) => { if (f.alto) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Riesgo medio', k: 'medio', n: true },
      { t: 'Riesgo bajo', k: 'bajo', n: true },
      { t: 'Vencen en 90 días', k: 'vencen_90d', n: true },
      { t: 'Total', k: 'total', n: true },
    ], d.riesgoPorNivel, { alClic: (f) => alternarFiltro('nivel', f.nivel_2027), seleccion: estado.filtros.nivel, clave: 'nivel_2027' }));
  const maxV = Math.max(1, ...d.vencimientos.flatMap((v) => [v.vencida, v.d0_30, v.d31_60, v.d61_90]));
  const calor = (col) => (celda, f) => {
    if (f[col] > 0) celda.style.background = `color-mix(in srgb, var(--naranja) ${Math.round(8 + (62 * f[col]) / maxV)}%, transparent)`;
    if (f[col] / maxV > 0.6) celda.style.color = '#fff';
  };
  const vencimientos = tarjeta(['Vencimientos por ejecutiva', ayuda('Afiliados vigentes según los días que faltan para su fecha de expiración.')], tabla([
    { t: 'Ejecutiva', k: 'ejecutiva_kam', cls: 'fuerte' },
    { t: 'En gracia', k: 'vencida', n: true, cls: 'calor', estilo: calor('vencida') },
    { t: '0-30 días', k: 'd0_30', n: true, cls: 'calor', estilo: calor('d0_30') },
    { t: '31-60 días', k: 'd31_60', n: true, cls: 'calor', estilo: calor('d31_60') },
    { t: '61-90 días', k: 'd61_90', n: true, cls: 'calor', estilo: calor('d61_90') },
    { t: 'Más de 90', k: 'mas_90', n: true },
    { t: 'Riesgo alto', k: 'riesgo_alto', n: true },
    { t: 'Total', k: 'total', n: true },
  ], d.vencimientos, p.kam ? {} : { alClic: (f) => alternarFiltro('kam', f.ejecutiva_kam), seleccion: estado.filtros.kam, clave: 'ejecutiva_kam' }));

  if (d.agregado) {
    return [
      encabezado('Cartera y riesgo · vista agregada', ['¿Qué cartera necesita ', em('atención'), '?'],
        'Tu rol ve estas cifras sin nombres de empresas; el detalle lo gestionan la Dirección Ejecutiva y el equipo comercial.'),
      vencimientos, porNivel,
    ];
  }

  const panel = h('aside', { class: 'tarjeta ficha', 'aria-live': 'polite' }, h('p', { class: 'nota', text: 'Elige un afiliado de la lista.' }));
  const ids = new Set(d.riesgo.map((x) => x.id_empresa));
  if (!estado.empresa || !ids.has(estado.empresa)) estado.empresa = d.riesgo[0]?.id_empresa || null;

  const caja = h('div');
  const titulo = h('h2');
  const pintarLista = () => {
    const q = estado.buscar.trim().toUpperCase();
    const todas = q ? d.riesgo.filter((x) => x.id_empresa.includes(q)) : d.riesgo;
    const filas = estado.verTodos || q ? todas : todas.slice(0, 30);
    titulo.textContent = `Afiliados por atender primero · ${F.int(todas.length)}`;
    caja.replaceChildren(tabla([
      { t: 'Empresa', cls: 'nw', v: (f) => h('span', { class: 'celda-doble' }, h('b', { text: f.id_empresa }), h('small', { text: f.nivel_2027.replace(' (oferta propia)', '') })) },
      { t: 'Riesgo', v: (f) => chip(f.riesgo, `${f.riesgo} · ${F.pct(f.probabilidad)}`), cls: 'nw' },
      ...(p.kam ? [] : [{ t: 'Ejecutiva', v: (f) => f.ejecutiva_kam.replace('Sin asignar (cuenta ACTHO)', 'Sin asignar'), cls: 'nw' }]),
      { t: 'Vence', v: (f) => (f.dias_para_vencer === null ? '—' : f.dias_para_vencer < 0 ? 'En gracia' : `${f.dias_para_vencer} días`), n: true, cls: 'nw' },
      { t: 'Asist. 90 d', k: 'asistencias_ult_90d', n: true, cls: 'nw' },
      ...(d.ciclo ? [{ t: 'Renovación', cls: 'nw', v: (f) => (f.gestion ? chipGestion(f.gestion) : h('span', { class: 'nota', text: '—', title: 'No vence en este ciclo' })) }] : []),
    ], filas, { alClic: (f) => { estado.empresa = f.id_empresa; pintarLista(); cargarFicha(panel); }, seleccion: estado.empresa, clave: 'id_empresa' }),
    !q && todas.length > 30 ? h('div', { class: 'acciones' },
      h('p', { class: 'nota', text: estado.verTodos ? `Mostrando los ${todas.length}.` : `Mostrando los 30 de mayor prioridad de ${todas.length}.` }),
      h('button', { class: 'boton', type: 'button', onclick: () => { estado.verTodos = !estado.verTodos; pintarLista(); } }, estado.verTodos ? 'Ver solo 30' : 'Ver todos')) : '');
  };
  const buscador = h('input', { class: 'buscador', type: 'search', placeholder: 'Buscar código (EMP-…)', 'aria-label': 'Buscar empresa por código', value: estado.buscar });
  buscador.addEventListener('input', () => { estado.buscar = buscador.value; pintarLista(); });
  pintarLista();
  if (estado.empresa) cargarFicha(panel);

  return [
    encabezado(p.kam ? `Cartera de ${p.kam}` : 'Cartera y riesgo', ['¿A quién ', em('llamamos primero'), '?'],
      'Ordenados por riesgo y fecha de vencimiento. Elige un afiliado para ver su historia con ACTHO y el guion de la llamada.'),
    h('div', { class: 'cartera' },
      h('section', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, titulo, buscador), caja),
      panel),
    vencimientos,
    porNivel,
  ];
}

async function cargarFicha(panel) {
  panel.replaceChildren(h('p', { class: 'cargando', text: 'Cargando ficha…' }));
  try {
    const f = await api(`/api/ficha/${encodeURIComponent(estado.empresa)}`);
    const venceTxt = f.dias_para_vencer === null ? 'sin fecha de vencimiento' : f.dias_para_vencer < 0 ? `venció hace ${-f.dias_para_vencer} días` : `vence en ${f.dias_para_vencer} días`;
    const copiado = h('span', { class: 'nota bien', hidden: true });
    panel.replaceChildren(
      h('div', { class: 'tarjeta-cab' }, h('span', { class: 'ficha-id', text: f.id_empresa }), chip(f.riesgo, `Riesgo ${f.riesgo.toLowerCase()} · ${F.pct(f.probabilidad)}`)),
      h('p', { class: 'ficha-meta', text: `${f.nivel_2027} · ${f.tipo_membresia} · ${f.sector} · ${f.ciudad} · ${f.ejecutiva_kam} · ${venceTxt} (${fecha(f.fecha_expiracion)})` }),
      f.dias_para_vencer !== null && f.dias_para_vencer < -60 ? h('p', { class: 'nota mal', text: 'Revisar en el CRM: sigue como vigente aunque venció hace más de 60 días.' }) : '',
      h('div', { class: 'accion' }, h('small', { text: 'Próxima acción' }), h('b', { text: f.accion }), h('small', { class: 'por-que', text: f.factores })),
      f.renovacion ? bloqueRenovacion(f) : '',
      h('div', { class: 'datos' },
        h('div', { class: 'dato' }, h('b', { text: F.int(f.asistencias) }), h('span', { text: 'asistencias 2026' })),
        h('div', { class: 'dato' }, h('b', { text: F.int(f.personas) }), h('span', { text: 'personas que participan' })),
        h('div', { class: 'dato' }, h('b', { text: F.dec1(f.satisfaccion) }), h('span', { text: `satisfacción (${f.encuestas} encuestas)` })),
        h('div', { class: 'dato' }, h('b', { text: F.int(f.contactos_autorizados) }), h('span', { text: 'contactos con autorización' }))),
      h('div', { class: 'tarjeta-cab' }, h('h2', { text: 'Guion de la llamada' }),
        h('span', { class: 'acciones' }, copiado, h('button', {
          class: 'boton', type: 'button',
          onclick: () => navigator.clipboard.writeText(f.guion).then(() => { copiado.textContent = 'Copiado'; copiado.hidden = false; })
            .catch(() => { copiado.textContent = 'Selecciona el texto y cópialo'; copiado.hidden = false; }),
        }, 'Copiar'))),
      h('p', { class: 'guion', text: f.guion }),
      h('h2', { text: 'Eventos a los que asistió' }),
      f.eventos.length
        ? h('ul', { class: 'linea-tiempo' }, f.eventos.map((e) => h('li', {}, h('time', { datetime: e.fecha, text: fecha(e.fecha) }), h('span', { text: `${e.nombre} · ${e.linea} · ${e.personas} ${e.personas === 1 ? 'persona' : 'personas'}` }))))
        : h('p', { class: 'nota', text: 'Ninguno en 2026.' }),
      h('p', { class: 'nota', text: `Temas que pidió: ${f.temas.length ? f.temas.join(', ') : 'no ha respondido encuestas con temas'}.` }),
      h('p', { class: 'nota', text: `Cargos que participan: ${f.cargos.length ? f.cargos.join(', ') : 'sin dato'}. Afiliada desde ${fecha(f.fecha_afiliacion)}.` }),
    );
  } catch (e) {
    if (!(e instanceof SesionTerminada)) panel.replaceChildren(h('p', { class: 'nota mal', text: e.message }));
  }
}

// ------------------------------------------------------------ Vista: Eventos
async function eventos() {
  const d = await api(`/api/eventos?${qs('eventos')}`);
  const k = d.kpis;
  const maxA = Math.max(1, ...d.tabla.map((t) => t.asistentes));
  const lo = 3, hi = 5;
  const puntos = h('div', { class: 'puntos' }, d.aspectos.map((a) => {
    const marca = h('span', { class: 'punto-marca' });
    marca.style.left = `${Math.max(0, Math.min(100, ((a.valor - lo) / (hi - lo)) * 100))}%`;
    if (a.valor < 4.5) marca.style.background = 'var(--naranja)';
    return h('div', { class: 'punto-fila' }, h('span', { text: a.etiqueta }), h('div', { class: 'punto-pista' }, marca), h('span', { class: 'num', text: F.dec1(a.valor) }));
  }), h('div', { class: 'escala' }, h('span'), h('div', {}, ['3', '3,5', '4', '4,5', '5'].map((t) => h('span', { text: t }))), h('span')));

  const lineas = h('div', { class: 'lineas' }, d.lineas.map((l) => {
    const sel = estado.filtros.linea === l.etiqueta;
    const def = COLOR_LINEA[l.etiqueta] || COLOR_LINEA['Sin línea'];
    const boton = h('button', {
      type: 'button', class: `linea${def.claro ? ' claro' : ''}`, 'aria-pressed': String(sel), title: sel ? 'Quitar este filtro' : `Ver solo ${l.etiqueta}`,
      onclick: () => alternarFiltro('linea', l.etiqueta, 'eventos'),
    },
    h('span', { class: 'linea-nombre', text: l.etiqueta }),
    h('span', { class: 'linea-cifra', text: F.int(l.valor) }),
    h('span', { class: 'linea-pie', text: `asistencias en ${l.eventos} ${l.eventos === 1 ? 'evento' : 'eventos'} · ${F.int(l.empresas)} empresas` }),
    h('span', { class: 'linea-sat', text: l.satisfaccion !== null ? `Satisfacción ${F.dec1(l.satisfaccion)} / 5 · ${l.respuestas} resp.` : 'Sin encuestas asignadas' }));
    boton.style.background = def.c;
    return boton;
  }));

  const periodo = k.desde ? `${fecha(k.desde)} – ${fecha(k.hasta)}` : 'sin eventos';
  const npsPie = [`${F.int(k.respuestas_nps)} respuestas`];
  if (k.respuestas_nps && k.respuestas_nps < 50) npsPie.push(' · ', h('span', { class: 'kpi-aviso', text: 'muestra pequeña' }));
  return [
    encabezado(`Eventos y satisfacción · ${periodo}`, ['¿Qué ', em('convoca'), ' y cómo quedan los asistentes?']),
    lineas,
    h('div', { class: 'kpis kpis-sec' },
      kpi('Eventos', F.int(k.eventos)),
      kpi('Asistencias', F.int(k.asistencias), 'una persona cuenta una vez por evento'),
      kpi('Personas distintas', F.int(k.personas)),
      kpi('Empresas distintas', F.int(k.empresas), `${F.pct(k.pct_afiliados)} de las asistencias son de afiliados`),
      kpi('Satisfacción', [F.dec1(k.satisfaccion), h('small', { text: ' / 5' })], `${F.int(k.respuestas)} respuestas 2026`),
      kpi('NPS', F.signo(k.nps), npsPie, { ayuda: 'Promotores (9-10) menos detractores (0-6).' })),
    h('div', { class: 'rejilla' },
      tarjeta('Por formato', barras(d.formatos, { filtro: 'formato', vista: 'eventos', color: 'var(--azul)' })),
      tarjeta('Por nivel de cargo', barras(d.cargos, { color: (f) => (f.etiqueta === 'Sin dato' ? 'var(--linea)' : 'var(--morado)') }))),
    tarjeta(['¿A qué segmentos convoca cada línea?', ayuda('"Ex afiliado" y "No afiliado" muestran el alcance de cada línea fuera de la base actual.')],
      tablaCruce(d.lineaPorNivel),
      h('h3', { text: 'Asistencias de afiliados por línea y sector' }),
      tablaCruce(d.lineaPorSector, { color: 'var(--naranja)' })),
    tarjeta(['Eventos', ayuda('La encuesta no dice a qué evento corresponde: se asigna por fecha (hasta 7 días después) y modalidad. El NPS se muestra con 5 respuestas o más.')],
      tabla([
        { t: 'Fecha', v: (f) => fecha(f.fecha), cls: 'nw' },
        { t: 'Evento', k: 'nombre', cls: 'ancho' },
        { t: 'Línea', v: (f) => { const s = h('span', { class: 'chip' }, h('i', { class: 'punto' }), f.linea); s.firstChild.style.background = colorLinea(f.linea); return s; } },
        { t: 'Modalidad', k: 'modalidad' },
        { t: 'Asistentes', n: true, v: (f) => { const i = h('i'); i.style.width = `${Math.max(2, (60 * f.asistentes) / maxA)}px`; i.style.background = colorLinea(f.linea); return h('span', { class: 'mini-barra' }, i, F.int(f.asistentes)); } },
        { t: 'Empresas', k: 'empresas', n: true },
        { t: '% afiliados', v: (f) => F.pct(f.pct_afiliados), n: true },
        { t: 'Satisfacción', v: (f) => F.dec1(f.satisfaccion), n: true, estilo: (c, f) => { if (f.satisfaccion !== null && f.satisfaccion < 4.5) { c.style.color = 'var(--naranja)'; c.style.fontWeight = '700'; } } },
        { t: 'NPS', v: (f) => F.signo(f.nps), n: true },
      ], d.tabla)),
    h('div', { class: 'rejilla' },
      tarjeta(['Calificación por aspecto', ayuda('Promedio de 1 a 5 en 2026. Arriba lo que más conviene mejorar; en naranja lo que está por debajo de 4,5.')], puntos),
      tarjeta(['Temas que piden para próximos espacios', ayuda('Temas marcados en las encuestas y respuestas abiertas clasificadas por palabras clave.')],
        barras(d.temas.slice(0, 12), { color: 'var(--naranja)', extra: (f) => (f.empresas ? ` · ${f.empresas} emp.` : '') }))),
  ];
}

// ------------------------------------------------------------ Vista: Comunicaciones
async function comunicaciones() {
  const d = await api(`/api/segmentos?${qs('comunicaciones')}`);
  const p = estado.perfil;
  const oportunidades = tarjeta(['Oportunidades de crecimiento', ayuda('Empresas y personas que ya conocen ACTHO sin estar afiliadas: punto de partida de la campaña de afiliación y de recuperación.')],
    h('div', { class: 'oportunidades' }, d.oportunidades.map((o) => h('div', { class: 'dato' }, h('b', { text: F.int(o.valor) }), h('span', { text: o.texto }), h('span', { text: o.nota })))));
  if (!d.detalle) {
    return [
      encabezado('Comunicaciones · vista agregada', ['¿Qué tan grande es cada ', em('segmento'), '?'], 'Tu rol ve el tamaño de cada segmento, sin listas de empresas.'),
      h('div', { class: 'segmentos' }, d.segmentos.map((s) => h('div', { class: 'seg' }, h('b', { text: F.int(s.empresas) }), h('span', { text: s.nombre }), h('span', { class: 'nota', text: s.uso })))),
      oportunidades,
    ];
  }
  if (!d.segmentos.some((s) => s.id === estado.seg)) estado.seg = d.segmentos[0]?.id;
  const lista = h('div', { class: 'tarjeta' });
  const botones = h('div', { class: 'segmentos' });

  const cargarLista = async () => {
    botones.querySelectorAll('.seg').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.id === estado.seg)));
    lista.replaceChildren(h('p', { class: 'cargando', text: 'Cargando lista…' }));
    const params = new URLSearchParams(qs('comunicaciones'));
    if (estado.seg === 'tema' && estado.tema) params.set('tema', estado.tema);
    try {
      const r = await api(`/api/segmentos/${estado.seg}?${params}`);
      const copiado = h('span', { class: 'nota', hidden: true });
      const selTema = estado.seg === 'tema' ? h('select', { class: 'suelto', 'aria-label': 'Tema', onchange: (e) => { estado.tema = e.target.value; cargarLista(); } },
        new Option('Todos los temas', ''), ...estado.opciones.temas.map((t) => new Option(t, t))) : null;
      if (selTema) selTema.value = estado.tema;
      lista.replaceChildren(
        h('div', { class: 'tarjeta-cab' }, h('h2', { text: `${r.segmento.nombre} · ${F.int(r.filas.length)} empresas` }),
          h('span', { class: 'acciones' }, selTema, copiado,
            h('button', {
              class: 'boton', type: 'button',
              onclick: () => navigator.clipboard.writeText(r.filas.map((f) => f.id_empresa).join('\n'))
                .then(() => { copiado.textContent = 'Códigos copiados'; copiado.hidden = false; })
                .catch(() => { copiado.textContent = 'No se pudo copiar'; copiado.hidden = false; }),
            }, 'Copiar códigos'),
            p.exportar ? h('a', { class: 'boton boton-primario', href: `/api/segmentos/${estado.seg}/csv?${params}`, download: '' }, 'Descargar CSV') : null)),
        h('p', { class: 'nota', text: r.segmento.uso }),
        tabla([
          { t: 'Empresa', k: 'id_empresa', cls: 'fuerte nw' },
          { t: 'Relación', v: (f) => f.relacion.replace(' / sin membresía vigente', '').replace(' (prospecto)', ''), cls: 'nw' },
          { t: 'Ejecutiva', v: (f) => (f.ejecutiva_kam || '—').replace('Sin asignar (cuenta ACTHO)', 'Sin asignar'), cls: 'nw' },
          { t: 'Nivel', v: (f) => (f.nivel_2027 || '—').replace(' (oferta propia)', ''), cls: 'nw' },
          ...(d.soloAutorizados ? [] : [{ t: 'Riesgo', v: (f) => (f.riesgo ? chip(f.riesgo) : '—') }]),
          { t: 'Asistencias', k: 'asistencias', n: true },
          { t: 'Contactos autorizados', k: 'contactos_autorizados', n: true },
          { t: 'Detalle', k: 'detalle', cls: 'ancho' },
        ], r.filas));
    } catch (e) {
      if (!(e instanceof SesionTerminada)) lista.replaceChildren(h('p', { class: 'nota mal', text: e.message }));
    }
  };

  botones.append(...d.segmentos.map((s) => h('button', {
    class: 'seg', type: 'button', dataset: { id: s.id }, 'aria-pressed': String(s.id === estado.seg), title: s.uso,
    onclick: () => { estado.seg = s.id; cargarLista(); },
  }, h('b', { text: F.int(s.empresas) }), h('span', { text: s.nombre }))));
  cargarLista();

  return [
    encabezado('Comunicaciones y mercadeo', ['¿A quién le ', em('enviamos'), ' cada mensaje?'],
      d.soloAutorizados ? 'Por gobierno de datos, solo ves empresas con al menos un contacto que autorizó el uso de sus datos.' : 'Las campañas se envían solo a contactos que autorizaron el uso de sus datos.'),
    botones,
    lista,
    p.kam ? null : oportunidades,
  ];
}

// ------------------------------------------------------------ Vista: Informe para la Junta
// Documento de varias páginas, solo con cifras agregadas, listo para imprimir o guardar en PDF.
// Todo sale de los datos del momento: si los datos se actualizan, el informe también.
const hoja = (n, titulo, ...contenido) => h('section', { class: 'hoja' },
  h('header', { class: 'hoja-cab' }, h('img', { src: '/img/logo_color.png', alt: 'ACTHO', width: '447', height: '114' }), h('span', { text: `Informe para la Junta Directiva · ${n}` })),
  titulo ? h('h2', { class: 'hoja-titulo' }, ...[].concat(titulo)) : null,
  ...contenido);
const cifra = (valor, texto, extra) => h('div', { class: 'cifra-inf' }, h('b', {}, valor), h('span', { text: texto }), extra ? h('small', { text: extra }) : null);

async function informe() {
  const d = await api(`/api/informe?meta=${estado.sim.meta}`);
  const r = d.resumen;
  const k = r.kpis;
  const s = r.semaforo;
  const rv = d.renovacion.resumen;
  const ret = r.retencion;
  const ev = d.eventos.kpis;
  const evid = Object.fromEntries(r.evidencia.map((e) => [e.grupo, e.pct]));
  const corte = fecha(d.fechaCorte);
  const opor = Object.fromEntries(d.oportunidades.map((o) => [o.id, o.valor]));
  const ejecTop = r.porEjecutiva[0];
  const nivel = Object.fromEntries(d.riesgoPorNivel.map((n) => [n.nivel_2027, n]));
  const crecer = nivel.Crecer;
  const pn = nivel['Persona Natural (oferta propia)'];
  const conectar = nivel.Conectar;
  const pctAlto = (n) => (n && n.total ? Math.round((100 * n.alto) / n.total) : null);

  // Mensajes clave: se escriben con las cifras del corte.
  const mensajes = [
    ['La participación es el principal riesgo.', ` Solo ${F.pct(k.pct_activos_90d)} de los afiliados usó algún servicio en los últimos 90 días: ${F.int(k.sin_participar_90d)} pagan la membresía y no participan.`],
    ['Quien participa, se queda.', ` ${F.pct(evid['Afiliados activos'])} de los afiliados activos asistió a algo en 2026, frente a ${F.pct(evid.Cancelaron)} de los que cancelaron.`],
    ['La renovación de diciembre define el año.', ` ${F.int(rv.total)} afiliados vencen al ${fecha(d.renovacion.ciclo.fin)}; para la meta de ${rv.meta} % se necesitan ${F.int(rv.necesarias)} renovaciones y van ${F.int(rv.renovado)}.`],
    ejecTop ? ['La atención no está repartida por igual.', ` La cartera de ${ejecTop.ejecutiva_kam} tiene ${F.int(ejecTop.alto)} de los ${F.int(s.alto)} afiliados en riesgo alto, y solo ${F.pct(ejecTop.activos)} de sus afiliados participó en 90 días.`] : null,
    crecer && pn ? ['Los niveles de mayor valor tienen más riesgo.', ` ${F.pct(pctAlto(crecer))} de los afiliados Crecer está en riesgo alto (Conectar: ${F.pct(pctAlto(conectar))}); en Persona Natural son ${pn.alto} de ${pn.total}.`] : null,
    ['Hay una base para crecer.', ` ${F.int(opor.prospectos)} empresas no afiliadas asistieron a eventos en 2026 (${F.int(opor.recurrentes)} dos veces o más) y ${F.int(opor.ex)} ex afiliados siguen asistiendo.`],
  ].filter(Boolean);

  const portada = h('section', { class: 'hoja hoja-portada' },
    h('div', { class: 'portada' },
      h('img', { src: '/img/logo_blanco.png', alt: 'ACTHO', width: '611', height: '155' }),
      h('div', {},
        h('p', { class: 'pildora pildora-cian', text: 'Informe para la Junta Directiva' }),
        h('h1', {}, 'Estado de la base ', h('span', { text: 'de afiliados' })),
        h('p', { class: 'portada-sub', text: `Datos al ${corte} · afiliación, participación, satisfacción y renovación` })),
      trazo('portada-trazo')),
    h('div', { class: 'cifras-inf' },
      cifra(F.int(k.vigentes), 'afiliados vigentes'),
      cifra(F.pct(k.pct_activos_90d), 'usaron un servicio en 90 días'),
      cifra(F.int(rv.total), `vencen al ${fecha(d.renovacion.ciclo.fin)}`),
      cifra(F.int(s.alto), 'en riesgo alto de no renovar'),
      cifra([F.dec1(k.satisfaccion_2026), h('small', { text: ' / 5' })], 'satisfacción en eventos', `${F.int(k.respuestas_2026)} respuestas 2026`)),
    h('h2', { class: 'hoja-titulo', text: 'Lo que la Junta debe saber' }),
    h('ol', { class: 'mensajes' }, mensajes.map(([t, x]) => h('li', {}, h('span', {}, h('b', { text: t }), x)))));

  const maxEj = Math.max(1, ...r.porEjecutiva.map((e) => e.total));
  const pRenov = hoja(2, ['Renovación del ciclo · ', em(`cierre ${fecha(d.renovacion.ciclo.fin)}`)],
    h('div', { class: 'banda banda-inf' },
      h('p', { class: 'banda-frase' }, 'Van ', b(F.int(rv.renovado)), ` renovaciones de ${F.int(rv.total)}. Para la meta de `, b(`${rv.meta} %`), ' faltan ', b(F.int(rv.faltan)),
        `. ${F.int(rv.sin)} aún no tienen gestión registrada (${F.int(rv.alto_sin_gestion)} en riesgo alto). Faltan ${Math.max(0, d.renovacion.ciclo.dias_restantes)} días para el cierre.`),
      barraAvance(rv, d.renovacion.grupos)),
    h('div', {},
      h('div', {}, h('h3', { text: 'Avance por ejecutiva' }), tabla([
        { t: 'Ejecutiva', v: (f) => f.ejecutiva_kam.replace('Sin asignar (cuenta ACTHO)', 'Sin asignar'), cls: 'fuerte nw' },
        { t: 'Por renovar', k: 'total', n: true },
        { t: 'Gestionados', v: (f) => F.pct(f.pct_gestionados), n: true },
        { t: 'Renovaron', k: 'renovado', n: true },
        { t: 'No renuevan', k: 'perdido', n: true },
      ], d.renovacion.porEjecutiva))),
    h('div', { class: 'dos' },
      h('div', {}, h('h3', { text: 'Según el semáforo de riesgo' }), tabla([
        { t: 'Riesgo', v: (f) => chip(f.riesgo) },
        { t: 'Por renovar', k: 'total', n: true },
        { t: 'Renovaron', k: 'renovado', n: true },
        { t: 'No renuevan', k: 'perdido', n: true },
      ], d.renovacion.porRiesgo)),
      h('div', {}, h('h3', { text: 'Motivos de no renovación' }),
      d.renovacion.motivos.length ? barras(d.renovacion.motivos, { color: 'var(--naranja)' }) : h('p', { class: 'nota', text: 'Aún no hay retiros con motivo registrado.' }))),
    h('p', { class: 'nota', text: `Referencia: en lo corrido de 2026 se fueron ${F.int(ret.perdidas)} de ${F.int(ret.retenidas + ret.perdidas)} afiliadas que había en enero (${F.pct(Math.round((100 * ret.perdidas) / Math.max(1, ret.retenidas + ret.perdidas)))}). La renovación se confirma con cada exporte del CRM y con la gestión que registran las ejecutivas.` }));

  const pRiesgo = hoja(3, ['¿Qué cartera necesita ', em('atención'), '?'],
    h('div', { class: 'cifras-inf cifras-3' },
      cifra(F.int(s.alto), 'riesgo alto', d.resumen.modelo ? `probabilidad de ${F.dec1(d.resumen.modelo.umbral_alto)} % o más` : null),
      cifra(F.int(s.medio), 'riesgo medio'),
      cifra(F.int(s.bajo), 'riesgo bajo')),
    h('h3', { text: 'Carteras por ejecutiva' }),
    tabla([
      { t: 'Ejecutiva', k: 'ejecutiva_kam', cls: 'fuerte nw' },
      { t: 'Afiliados', n: true, v: (f) => { const i = h('i'); i.style.width = `${Math.max(3, (70 * f.total) / maxEj)}px`; return h('span', { class: 'mini-barra' }, i, F.int(f.total)); } },
      { t: 'Riesgo alto', k: 'alto', n: true, estilo: (c, f) => { if (f.alto >= 10) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Participaron (90 días)', v: (f) => F.pct(f.activos), n: true, estilo: (c, f) => { if (f.activos !== null && f.activos < 20) { c.style.color = 'var(--alto)'; c.style.fontWeight = '700'; } } },
      { t: 'Vencen en 90 días', k: 'vencen', n: true },
    ], r.porEjecutiva),
    h('h3', { text: 'Riesgo por nivel 2027' }),
    tabla([
      { t: 'Nivel', k: 'nivel_2027', cls: 'fuerte' },
      { t: 'Riesgo alto', k: 'alto', n: true },
      { t: '% en riesgo alto', v: (f) => F.pct(pctAlto(f)), n: true },
      { t: 'Riesgo medio', k: 'medio', n: true },
      { t: 'Total', k: 'total', n: true },
    ], d.riesgoPorNivel),
    d.resumen.modelo ? h('p', { class: 'nota', text: `El semáforo sale de un modelo entrenado con las ${d.resumen.modelo.perdidas} empresas que dejaron de renovar en 2026: el 20 % de afiliados con más riesgo concentró el ${d.resumen.modelo.captura_top20} % de las pérdidas (AUC ${String(d.resumen.modelo.auc).replace('.', ',')}). Sirve para ordenar a quién llamar primero; no explica por qué se van.` }) : null);

  const pParticipa = hoja(4, ['Participación y ', em('satisfacción')],
    h('div', { class: 'cifras-inf' },
      cifra(F.int(ev.eventos), 'eventos en 2026'),
      cifra(F.int(ev.asistencias), 'asistencias'),
      cifra(F.int(ev.empresas), 'empresas distintas', `${F.pct(ev.pct_afiliados)} de las asistencias son de afiliados`),
      cifra([F.dec1(ev.satisfaccion), h('small', { text: ' / 5' })], 'satisfacción'),
      cifra(F.signo(ev.nps), 'NPS de eventos', `${F.int(ev.respuestas_nps)} respuestas · muestra pequeña`)),
    h('div', { class: 'dos' },
      h('div', {}, h('h3', { text: 'Asistencias por línea 2027' }), barras(d.eventos.lineas, { color: (f) => colorLinea(f.etiqueta), extra: (f) => (f.satisfaccion !== null ? ` · ${F.dec1(f.satisfaccion)}/5` : '') })),
      h('div', {}, h('h3', { text: 'Quien participa, se queda' }),
        barras(r.evidencia.map((e) => ({ etiqueta: e.grupo, valor: e.pct })), { formato: F.pct, max: 100, color: (f) => (f.etiqueta === 'Cancelaron' ? 'var(--naranja)' : 'var(--morado)') }),
        h('p', { class: 'nota', text: 'Empresas con al menos una asistencia en 2026, según su estado de membresía.' }))),
    h('div', { class: 'dos' },
      h('div', {}, h('h3', { text: 'Temas que piden para 2027' }), barras(d.eventos.temas, { color: 'var(--naranja)' })),
      h('div', {}, h('h3', { text: 'Aspectos peor calificados' }), barras(d.eventos.aspectos.map((a) => ({ etiqueta: a.etiqueta, valor: a.valor })), { formato: F.dec1, max: 5, color: 'var(--azul)' }),
        h('p', { class: 'nota', text: 'Promedio de 1 a 5 en 2026. Aun los aspectos más bajos superan 4,5: la satisfacción no es el problema; la participación sí.' }))));

  const seg = Object.fromEntries(d.segmentos.map((x) => [x.id, x.empresas]));
  const pCrece = hoja(5, ['Base y ', em('crecimiento')],
    h('div', { class: 'dos' },
      h('div', {}, h('h3', { text: 'Afiliados vigentes por nivel 2027' }), barras(r.porNivel)),
      h('div', {}, h('h3', { text: 'Por tipo de membresía' }), barras(r.porTipo, { color: 'var(--azul)' }))),
    h('h3', { text: 'Altas y retiros por mes' }),
    h('div', { class: 'leyenda' }, h('span', {}, h('i', { class: 's1' }), 'Altas'), h('span', {}, h('i', { class: 's2' }), 'Retiros (por fecha de expiración; los retiros sin fecha no aparecen)')),
    columnas(r.altasRetiros),
    h('h3', { text: 'Oportunidades' }),
    h('div', { class: 'cifras-inf' },
      cifra(F.int(opor.prospectos), 'empresas no afiliadas asistieron en 2026', `${F.int(opor.recurrentes)} de ellas dos veces o más`),
      cifra(F.int(opor.ex), 'ex afiliados siguen asistiendo', 'campaña de recuperación'),
      cifra(F.int(opor.interesados), 'no afiliados quieren conocer la afiliación', 'respondieron "Sí" o "Tal vez"'),
      cifra(F.int(seg.promotor), 'afiliados promotores', 'testimonios y referidos')));

  const pDecide = hoja(6, ['Propuestas para ', em('decisión de la Junta')],
    h('ol', { class: 'decisiones' },
      h('li', {}, h('span', {}, h('b', { text: 'Fijar las metas oficiales 2027 de retención y NPS.' }), ` El tablero hoy usa ${rv.meta} % de retención como meta de trabajo; con la meta oficial, el seguimiento y el simulador quedan alineados.`)),
      h('li', {}, h('span', {}, h('b', { text: 'Hacer de la participación el indicador de gestión de cada ejecutiva.' }), ` ${F.int(k.sin_participar_90d)} afiliados no participaron en 90 días; es la señal de riesgo más fuerte del modelo.`)),
      h('li', {}, h('span', {}, h('b', { text: 'Revisar la propuesta de valor de Crecer y Persona Natural.' }), ' Son los niveles con mayor proporción en riesgo alto; conviene entender si es precio o uso.')),
      h('li', {}, h('span', {}, h('b', { text: 'Registrar en Zoho la fecha y el motivo de cada cancelación.' }), ' Hoy no se guardan; sin ellos no se puede medir la retención real ni aprender por qué se van.')),
      h('li', {}, h('span', {}, h('b', { text: 'Lanzar la encuesta de 90 días pidiendo el código de empresa.' }), ' El tablero ya está listo para mostrar el NPS de ACTHO en cuanto lleguen respuestas.')),
      h('li', {}, h('span', {}, h('b', { text: 'Campaña de afiliación con quienes ya asisten.' }), ` ${F.int(opor.recurrentes)} empresas no afiliadas vinieron dos veces o más y ${F.int(opor.ex)} ex afiliados siguen asistiendo.`))),
    h('h3', { text: 'Sobre los datos' }),
    h('p', { class: 'nota', text: `Las cifras unen el CRM (Zoho), la asistencia a eventos y las encuestas con un código común por empresa y por persona. En la limpieza se aplicaron ${d.calidad.reglas} reglas de calidad (${d.calidad.porFuente.map((x) => `${x.etiqueta}: ${x.valor}`).join(' · ')}); cada una está documentada en el tablero. El informe se genera con los datos del ${corte} y se actualiza cada vez que llegan exportes nuevos.` }),
    h('p', { class: 'nota', text: `Generado por ACTHO 360 el ${new Date(d.generado).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' })}. Contiene solo cifras agregadas.` }));

  const enc = encabezado(`Informe · datos al ${corte}`, ['Informe para la ', em('Junta Directiva')],
      'Seis páginas con cifras agregadas, sin nombres de empresas. Se actualiza solo con los datos.');
  enc.append(h('div', { class: 'acciones' }, h('button', { class: 'boton boton-naranja', type: 'button', onclick: () => window.print() }, 'Descargar PDF'),
    h('span', { class: 'nota', text: 'En la ventana de impresión, elige "Guardar como PDF".' })));
  enc.classList.add('no-imprimir');
  return [
    enc,
    h('div', { class: 'informe' }, portada, pRenov, pRiesgo, pParticipa, pCrece, pDecide),
  ];
}

// ------------------------------------------------------------ Vista: Calidad
async function calidad() {
  const d = await api('/api/calidad');
  const fuentes = [...new Set(d.reglas.map((r) => r.fuente))];
  const caja = h('div');
  const sel = h('select', { class: 'suelto', 'aria-label': 'Fuente' }, new Option('Todas las fuentes', ''), ...fuentes.map((f) => new Option(f, f)));
  const pintarReglas = () => caja.replaceChildren(tabla([
    { t: '#', k: 'id', n: true },
    { t: 'Fuente', k: 'fuente' },
    { t: 'Problema encontrado', k: 'problema', cls: 'ancho' },
    { t: 'Cómo se resolvió', k: 'regla_aplicada', cls: 'ancho' },
    { t: 'Registros', v: (f) => F.int(f.registros_afectados), n: true },
    { t: 'Detalle', k: 'detalle' },
  ], d.reglas.filter((r) => !sel.value || r.fuente === sel.value)));
  sel.addEventListener('change', pintarReglas);
  pintarReglas();
  const porFuente = fuentes.map((f) => ({ etiqueta: f, valor: d.reglas.filter((r) => r.fuente === f).length }));
  return [
    encabezado('Calidad de datos', ['¿Cómo llegamos a ', em('estos números'), '?'],
      'Las tres fuentes (CRM, asistencia y encuestas) se limpian y se unen con un proceso reproducible que usa el código de empresa y de persona. Cada corrección quedó registrada.'),
    h('div', { class: 'rejilla' },
      tarjeta('Reglas aplicadas por fuente', barras(porFuente)),
      tarjeta('Recomendaciones de captura', h('ol', { class: 'lista-recom' },
        h('li', { text: 'Registrar en Zoho la fecha y el motivo de cada cancelación, y la fecha de cada renovación.' }),
        h('li', { text: 'Pedir el código de empresa (o NIT sin dígito de verificación) en todas las encuestas, incluida la de 90 días.' }),
        h('li', { text: 'Agregar a cada encuesta el código del evento, en vez de inferirlo por la fecha.' }),
        h('li', { text: 'Usar una sola plantilla de asistencia con columnas fijas y listas desplegables.' }),
        h('li', { text: 'Restringir ciudad, categoría y tipo de membresía a listas cerradas en Zoho y validar que la fecha de afiliación no sea futura.' })))),
    h('section', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', { text: `Diagnóstico · ${d.reglas.length} reglas` }), sel), caja),
    d.diccionario.length ? tarjetaDiccionario(d) : null,
  ];
}

// Diccionario de datos: qué significa cada columna de cada tabla del modelo.
function tarjetaDiccionario(d) {
  const selTabla = h('select', { class: 'suelto', 'aria-label': 'Tabla' }, ...d.tablas.map((t) => new Option(`${t.tabla} (${F.int(t.columnas)} columnas)`, t.tabla)));
  const buscar = h('input', { class: 'buscador', type: 'search', placeholder: 'Buscar columna o palabra', 'aria-label': 'Buscar en el diccionario' });
  const info = h('div');
  const caja = h('div');
  const pintar_ = () => {
    const q = buscar.value.trim().toLowerCase();
    const t = d.tablas.find((x) => x.tabla === selTabla.value);
    info.replaceChildren(q ? '' : h('div', { class: 'datos' },
      h('div', { class: 'dato' }, h('b', { text: F.int(t.filas) }), h('span', { text: `filas · una por ${t.granularidad.toLowerCase()}` })),
      h('div', { class: 'dato dato-ancho' }, h('span', { text: t.contenido }), h('span', { text: `Llave: ${t.llave}. ${t.relaciones}.` }), h('span', { text: `Fuente: ${t.fuente}. Archivo: ${t.archivo}` }))));
    const filas = d.diccionario.filter((c) => (q ? `${c.tabla} ${c.columna} ${c.descripcion} ${c.origen || ''}`.toLowerCase().includes(q) : c.tabla === selTabla.value));
    caja.replaceChildren(tabla([
      ...(q ? [{ t: 'Tabla', k: 'tabla', cls: 'nw' }] : []),
      { t: 'Columna', v: (c) => h('span', { class: 'celda-doble' }, h('b', { text: c.columna }), c.es_llave ? h('small', { text: 'llave' }) : ''), cls: 'nw' },
      { t: 'Qué significa', k: 'descripcion', cls: 'ancho' },
      { t: 'Tipo', k: 'tipo', cls: 'nw' },
      { t: 'Origen', k: 'origen' },
      { t: '% con dato', v: (c) => F.pct(c.pct_con_dato), n: true, estilo: (el, c) => { if (c.pct_con_dato !== null && c.pct_con_dato < 50) el.style.color = 'var(--naranja)'; } },
      { t: 'Valores', k: 'valores' },
      { t: 'Reglas', v: (c) => c.reglas_calidad || '—', cls: 'nw' },
    ], filas, { vacioTexto: 'Ninguna columna coincide con la búsqueda.' }));
  };
  selTabla.addEventListener('change', pintar_);
  buscar.addEventListener('input', pintar_);
  pintar_();
  return h('section', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', {}, `Diccionario de datos · ${F.int(d.diccionario.length)} columnas en ${d.tablas.length} tablas`,
      ayuda('Se genera con cada carga de datos. "% con dato" y "Valores" se calculan de los datos actuales; "Reglas" remite al número de regla del diagnóstico de arriba.')),
    h('a', { class: 'boton boton-primario', href: '/api/diccionario.xlsx' }, 'Descargar Excel')),
    h('div', { class: 'acciones' }, selTabla, buscar),
    info, caja);
}

// ------------------------------------------------------------ Vista: Gobierno
async function gobierno() {
  const d = await api('/api/gobierno');
  const vistas = Object.entries(d.vistas);
  const filtroAccion = h('select', { class: 'suelto', 'aria-label': 'Filtrar auditoría por acción' }, new Option('Todas las acciones', ''),
    ...[...new Set(d.auditoria.map((a) => a.accion))].sort().map((a) => new Option(a, a)));
  const caja = h('div');
  const pintarAuditoria = () => caja.replaceChildren(tabla([
    { t: 'Fecha', v: (f) => new Date(f.fecha).toLocaleString('es-CO'), cls: 'nw' },
    { t: 'Usuario', k: 'usuario', cls: 'mono' },
    { t: 'Rol', k: 'rol' },
    { t: 'Acción', k: 'accion' },
    { t: 'Recurso', k: 'recurso' },
    { t: 'Detalle', v: (f) => (f.detalle ? JSON.stringify(f.detalle) : '—'), cls: 'mono' },
  ], d.auditoria.filter((a) => !filtroAccion.value || a.accion === filtroAccion.value)));
  filtroAccion.addEventListener('change', pintarAuditoria);
  pintarAuditoria();

  const a = d.actualizacion;
  const estadoTxt = h('p', { class: 'nota' });
  const boton = h('button', {
    class: 'boton boton-naranja', type: 'button', disabled: a.enCurso,
    onclick: async () => {
      boton.disabled = true;
      estadoTxt.textContent = 'Actualizando: limpiando y uniendo los exportes…';
      try {
        await api('/api/actualizar', { method: 'POST' });
        revisarDatos();
        const esperar = async () => {
          const g = await api('/api/gobierno');
          if (g.actualizacion.enCurso) { setTimeout(esperar, 2000); return; }
          if (g.actualizacion.ultimoError) { estadoTxt.textContent = `No se pudo actualizar: ${g.actualizacion.ultimoError.mensaje}`; boton.disabled = false; } else pintar();
        };
        setTimeout(esperar, 2000);
      } catch (e) { estadoTxt.textContent = e.message; boton.disabled = false; }
    },
  }, a.enCurso ? 'Actualizando…' : 'Actualizar ahora');

  return [
    encabezado('Gobierno de datos', ['¿Quién ve qué, y ', em('quién vio qué'), '?'],
      'Los permisos se aplican en el servidor: cada consulta revisa el rol y recorta los datos antes de enviarlos. Todo ingreso, consulta y exportación queda registrado.'),
    tarjeta('Actualización de los datos',
      h('div', { class: 'datos' },
        h('div', { class: 'dato' }, h('b', { text: fecha(d.datos.fechaCorte) }), h('span', { text: 'fecha de corte de los datos' })),
        h('div', { class: 'dato' }, h('b', { text: a.ultimaActualizacion ? hace(a.ultimaActualizacion) : hace(d.datos.cargadoEn) }), h('span', { text: 'última actualización' })),
        h('div', { class: 'dato' }, h('b', { text: a.activo ? 'Automática' : 'Manual' }), h('span', { text: a.activo ? 'al llegar exportes nuevos y cada día' : 'AUTO_ACTUALIZAR=false' }))),
      h('p', { class: 'nota' }, 'Para actualizar basta con guardar los exportes nuevos de Zoho, asistencia y encuestas (con el mismo nombre) en ', h('code', { text: a.carpeta }),
        '. La app los detecta, limpia y une los datos y recalcula el riesgo en unos segundos. Si algo falla, sigue mostrando los datos anteriores.'),
      a.ultimoError ? h('p', { class: 'mal', text: `Último intento falló: ${a.ultimoError.mensaje}` }) : null,
      h('div', { class: 'acciones' }, boton, estadoTxt),
      a.historial.length ? tabla([
        { t: 'Fecha', v: (f) => new Date(f.fecha).toLocaleString('es-CO') },
        { t: 'Motivo', k: 'origen' },
        { t: 'Resultado', v: (f) => (f.ok ? chip('Bajo', 'Correcto') : chip('Alto', 'Falló')) },
        { t: 'Segundos', k: 'segundos', n: true },
        { t: 'Detalle', k: 'mensaje', cls: 'ancho' },
      ], a.historial) : null),
    tarjeta('Matriz de acceso por área', h('div', { class: 'tabla-caja' }, h('table', { class: 'matriz' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Área y regla' }), vistas.map(([, n]) => h('th', { text: n })), h('th', { text: 'Alcance' }), h('th', { text: 'Empresas' }), h('th', { text: 'Exporta' }))),
      h('tbody', {}, d.roles.map((r) => h('tr', {},
        h('td', {}, h('b', { text: r.nombre }), h('br'), h('span', { class: 'nota', text: r.nota })),
        vistas.map(([id]) => h('td', { class: r.vistas.includes(id) ? 'si' : 'no', text: r.vistas.includes(id) ? '✓' : '—' })),
        h('td', { text: r.alcance === 'propia' ? 'Solo su cartera' : 'Toda la base' }),
        h('td', { text: r.detalleEmpresa ? 'Con detalle' : 'Solo agregado' }),
        h('td', { text: r.exportar ? 'Sí' : 'No' }))))))),
    tarjeta('Usuarios', tabla([
      { t: 'Usuario', k: 'usuario', cls: 'mono' },
      { t: 'Nombre', k: 'nombre' },
      { t: 'Área', k: 'area' },
      { t: 'Cartera', v: (f) => f.kam || '—' },
      { t: 'Estado', v: (f) => (f.activo ? 'Activo' : 'Desactivado') },
    ], d.usuarios), h('p', { class: 'nota' }, 'Para crear, cambiar la contraseña o desactivar un usuario: ', h('code', { text: 'npm run usuario -- <usuario> <clave> [rol] [nombre] [cartera]' }))),
    h('section', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', { text: `Auditoría · últimos ${d.auditoria.length} registros` }), filtroAccion), caja),
  ];
}

iniciar();
