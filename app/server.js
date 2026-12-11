// ACTHO 360 — servidor web.
// Cada ruta de datos verifica la sesión y el rol, y recorta los datos al alcance del usuario.
import express from 'express';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { cargarModelo, CARPETA_MODELO } from './src/datos.js';
import * as M from './src/metricas.js';
import { ROLES, VISTAS, perfil, alcance } from './src/permisos.js';
import { login, logout, sesion, requiereSesion, requiereVista, cargarUsuarios, secretoTemporal } from './src/auth.js';
import { registrar, ultimos } from './src/auditoria.js';
import { crearActualizador } from './src/actualizador.js';
import { crearRenovacion, finCiclo } from './src/renovacion.js';

const PUERTO = Number(process.env.PORT) || 3000;
const DEMO = process.env.DEMO !== 'false'; // muestra los usuarios de prueba en la pantalla de ingreso

let modelo = cargarModelo();

// Seguimiento de la renovación del ciclo (gestiones guardadas en app/datos_app/renovacion/).
const renov = crearRenovacion();

// Actualización automática: corre el script de limpieza cuando llegan exportes nuevos
// o cambia el día, y recarga los datos sin reiniciar (ver src/actualizador.js).
const actualizador = crearActualizador({
  carpetaModelo: CARPETA_MODELO,
  fechaCorte: () => modelo.fechaCorte,
  recargar: () => { modelo = cargarModelo(); },
  registrar,
});
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

// Cabeceras de seguridad: nada de scripts externos ni de marcos.
app.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  });
  next();
});
app.use(express.json({ limit: '10kb' }));
app.use(sesion);

app.use(express.static(path.join(import.meta.dirname, 'public'), { index: 'index.html' }));
app.get('/vendor/d3.min.js', (_req, res) => res.sendFile(path.join(import.meta.dirname, 'node_modules/d3/dist/d3.min.js')));
// Tipografía de la marca (Poppins), servida desde la app: no depende de internet.
app.get('/fuentes/:archivo', (req, res) => {
  const m = /^poppins-latin-(400|500|600|700|800)-normal\.woff2$/.exec(req.params.archivo);
  if (!m) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=604800');
  res.sendFile(path.join(import.meta.dirname, 'node_modules/@fontsource/poppins/files', m[0]));
});

// Registra cada consulta de datos en la auditoría.
const audita = (recurso) => (req, _res, next) => {
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'consulta', recurso, detalle: Object.keys(req.query).length ? req.query : null, ip: req.ip });
  next();
};
const rolDe = (req) => ROLES[req.usuario.rol];

// ------------------------------------------------------------ Sesión
app.post('/api/login', login);
app.post('/api/logout', logout);
app.get('/api/demo', (_req, res) => {
  if (!DEMO) return res.json({ usuarios: [] });
  res.json({
    usuarios: cargarUsuarios().filter((u) => u.activo !== false)
      .map((u) => ({ usuario: u.usuario, nombre: u.nombre, area: ROLES[u.rol].nombre, kam: u.kam || null })),
  });
});
app.get('/api/yo', requiereSesion, (req, res) => {
  res.json({ ...perfil(req.usuario), fechaCorte: modelo.fechaCorte, cargadoEn: modelo.cargadoEn });
});
// Estado de los datos para el indicador de la barra lateral (la app lo consulta cada minuto).
app.get('/api/estado-datos', requiereSesion, (_req, res) => {
  const e = actualizador.estado();
  res.json({ fechaCorte: modelo.fechaCorte, cargadoEn: modelo.cargadoEn, enCurso: e.enCurso, activo: e.activo, error: e.ultimoError?.mensaje || null });
});
app.get('/api/filtros', requiereSesion, (req, res) => {
  res.json(M.opcionesFiltro(modelo, alcance(req.usuario, {})));
});

// ------------------------------------------------------------ Vistas
app.get('/api/resumen', requiereVista('resumen'), audita('resumen'), (req, res) => {
  res.json(M.resumen(modelo, alcance(req.usuario, req.query)));
});

// Roles sin detalle de empresa (Junta) reciben la cartera solo agregada: sin la lista de empresas.
app.get('/api/cartera', requiereVista('cartera'), audita('cartera'), (req, res) => {
  const c = M.cartera(modelo, alcance(req.usuario, req.query));
  if (!rolDe(req).detalleEmpresa) return res.json({ vencimientos: c.vencimientos, riesgoPorNivel: c.riesgoPorNivel, riesgo: null, agregado: true });
  // Estado de la renovación del ciclo en cada fila (solo para quien ve la vista de renovación).
  if (rolDe(req).vistas.includes('renovacion')) {
    const g = M.gestionPorEmpresa(modelo, renov);
    c.ciclo = g.ciclo;
    c.riesgo = c.riesgo.map((r) => {
      const x = g.mapa.get(r.id_empresa);
      return { ...r, gestion: x ? { grupo: x.grupo, estado_nombre: x.estado_nombre, confirmado_crm: x.confirmado_crm, proximo: x.proximo, vencido_contacto: x.vencido_contacto } : null };
    });
  }
  res.json(c);
});

const requiereDetalle = (req, res, next) => {
  if (rolDe(req).detalleEmpresa) return next();
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'acceso_denegado', recurso: req.path, ip: req.ip });
  return res.status(403).json({ error: 'Tu rol ve esta información solo en cifras agregadas.' });
};

app.get('/api/ficha/:id', requiereVista('cartera'), requiereDetalle, (req, res) => {
  const id = String(req.params.id).slice(0, 20);
  const f = M.ficha(modelo, alcance(req.usuario, {}), id);
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: f ? 'ver_ficha' : 'ficha_fuera_de_alcance', recurso: id, ip: req.ip });
  if (!f) return res.status(404).json({ error: 'Esa empresa no está en tu cartera o no es un afiliado vigente.' });
  if (rolDe(req).vistas.includes('renovacion')) {
    const r = M.renovacionEmpresa(modelo, alcance(req.usuario, {}), renov, id);
    f.renovacion = r ? {
      ciclo: r.ciclo, grupo: r.grupo, estado: r.estado, estado_nombre: r.estado_nombre, confirmado_crm: r.confirmado_crm,
      motivo: r.motivo, nota: r.nota, proximo: r.proximo, vencido_contacto: r.vencido_contacto,
      actualizado: r.actualizado, por: r.por, historial: r.historial.slice(0, 3),
    } : { ciclo: finCiclo(modelo.fechaCorte), fuera: true };
    // La próxima acción tiene en cuenta lo que ya se gestionó.
    const porGestion = {
      perdido: 'No renueva: registrar el retiro y el motivo en Zoho, y seguir invitándola a eventos abiertos (puede volver)',
      renovado: 'Renovó: enviar la bienvenida al nuevo ciclo y su plan de valor 2027',
      confirmado: 'Confirmó que renueva: hacer seguimiento a la factura y al pago antes del cierre',
    }[r?.grupo];
    if (porGestion) f.accion = porGestion;
  }
  res.json(f);
});

// ------------------------------------------------------------ Renovación del ciclo
const metaDe = (q) => { const n = Number(q.meta); return Number.isFinite(n) && n >= 50 && n <= 100 ? n : 85; };

app.get('/api/renovacion', requiereVista('renovacion'), audita('renovacion'), (req, res) => {
  const r = M.renovacion(modelo, alcance(req.usuario, req.query), renov, { meta: metaDe(req.query) });
  const rol = rolDe(req);
  // La Junta ve el avance agregado, sin empresas.
  if (!rol.detalleEmpresa) { delete r.filas; r.agregado = true; }
  r.gestiona = Boolean(rol.gestiona);
  res.json(r);
});

app.get('/api/renovacion/:id', requiereVista('renovacion'), requiereDetalle, (req, res) => {
  const id = String(req.params.id).slice(0, 20);
  const d = M.renovacionEmpresa(modelo, alcance(req.usuario, {}), renov, id);
  if (!d) return res.status(404).json({ error: 'Esa empresa no está en tu cartera o no vence en este ciclo.' });
  res.json(d);
});

app.post('/api/renovacion/:id', requiereVista('renovacion'), (req, res) => {
  const rol = rolDe(req);
  if (!rol.gestiona) return res.status(403).json({ error: 'Tu rol no registra gestiones de renovación.' });
  const id = String(req.params.id).slice(0, 20);
  // Solo empresas de la cohorte y dentro del alcance del usuario (la ejecutiva, solo su cartera).
  if (!M.renovacionEmpresa(modelo, alcance(req.usuario, {}), renov, id)) {
    registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'gestion_fuera_de_alcance', recurso: id, ip: req.ip });
    return res.status(404).json({ error: 'Esa empresa no está en tu cartera o no vence en este ciclo.' });
  }
  const { estado, motivo, nota, proximo } = req.body || {};
  const r = renov.guardar({ ciclo: finCiclo(modelo.fechaCorte), id_empresa: id, estado, motivo, nota, proximo, usuario: req.usuario.usuario });
  if (r.error) return res.status(400).json({ error: r.error });
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'gestion_renovacion', recurso: id, detalle: { estado, motivo: r.gestion.motivo }, ip: req.ip });
  res.json({ ok: true, gestion: r.gestion });
});

// ------------------------------------------------------------ Informe para la Junta (solo cifras agregadas)
app.get('/api/informe', requiereVista('informe'), audita('informe'), (req, res) => {
  const f = alcance(req.usuario, {});
  const ev = M.eventos(modelo, {});
  const rv = M.renovacion(modelo, f, renov, { meta: metaDe(req.query) });
  delete rv.filas;
  const c = M.cartera(modelo, f);
  const fuentes = [...new Set(modelo.calidad.map((r) => r.fuente))];
  res.json({
    fechaCorte: modelo.fechaCorte,
    generado: new Date().toISOString(),
    resumen: M.resumen(modelo, f),
    vencimientos: c.vencimientos,
    riesgoPorNivel: c.riesgoPorNivel,
    eventos: { kpis: ev.kpis, lineas: ev.lineas, formatos: ev.formatos, temas: ev.temas.slice(0, 8), aspectos: ev.aspectos.slice(0, 5) },
    oportunidades: M.oportunidades(modelo),
    segmentos: M.segmentos(modelo, f).map(({ id, nombre, empresas }) => ({ id, nombre, empresas })),
    renovacion: rv,
    calidad: { reglas: modelo.calidad.length, porFuente: fuentes.map((x) => ({ etiqueta: x, valor: modelo.calidad.filter((r) => r.fuente === x).length })) },
  });
});

app.get('/api/eventos', requiereVista('eventos'), audita('eventos'), (req, res) => {
  res.json(M.eventos(modelo, alcance(req.usuario, req.query)));
});

app.get('/api/segmentos', requiereVista('comunicaciones'), audita('segmentos'), (req, res) => {
  const rol = rolDe(req);
  res.json({
    detalle: Boolean(rol.detalleEmpresa),
    soloAutorizados: Boolean(rol.soloAutorizados),
    segmentos: M.segmentos(modelo, alcance(req.usuario, req.query), { soloAutorizados: rol.soloAutorizados }),
    oportunidades: M.oportunidades(modelo),
  });
});

function lista(req) {
  const rol = rolDe(req);
  const tema = typeof req.query.tema === 'string' ? req.query.tema.slice(0, 120) : '';
  return M.listaSegmento(modelo, alcance(req.usuario, req.query), req.params.id, tema,
    { soloAutorizados: rol.soloAutorizados, conRiesgoDetalle: req.usuario.rol !== 'comunicaciones' });
}

app.get('/api/segmentos/:id', requiereVista('comunicaciones'), requiereDetalle, (req, res) => {
  const r = lista(req);
  if (!r) return res.status(404).json({ error: 'Segmento desconocido.' });
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'ver_segmento', recurso: req.params.id, detalle: { filas: r.filas.length }, ip: req.ip });
  res.json(r);
});

// Exportación en CSV: solo roles con permiso de exportar, y queda auditada.
app.get('/api/segmentos/:id/csv', requiereVista('comunicaciones'), requiereDetalle, (req, res) => {
  if (!rolDe(req).exportar) return res.status(403).json({ error: 'Tu rol no puede exportar listas.' });
  const r = lista(req);
  if (!r) return res.status(404).json({ error: 'Segmento desconocido.' });
  const cols = ['id_empresa', 'relacion', 'ejecutiva_kam', 'nivel_2027', 'riesgo', 'asistencias', 'personas', 'contactos_autorizados', 'detalle'];
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '﻿' + [cols.join(','), ...r.filas.map((f) => cols.map((c) => esc(f[c])).join(','))].join('\n');
  registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'exportar_csv', recurso: req.params.id, detalle: { filas: r.filas.length }, ip: req.ip });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="segmento_${req.params.id}.csv"` });
  res.send(csv);
});

app.get('/api/calidad', requiereVista('calidad'), audita('calidad'), (_req, res) => {
  res.json({ reglas: modelo.calidad, diccionario: modelo.diccionario, tablas: modelo.diccionarioTablas, fechaCorte: modelo.fechaCorte, cargadoEn: modelo.cargadoEn });
});

// Diccionario y diagnóstico en Excel (entregable 5), generado con los datos del momento.
app.get('/api/diccionario.xlsx', requiereVista('calidad'), (req, res) => {
  const raiz = path.resolve(import.meta.dirname, '..');
  const destino = path.join(os.tmpdir(), `diccionario_actho_${Date.now()}.xlsx`);
  const py = process.env.PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
  execFile(py, [path.join(raiz, 'etl', 'diccionario.py'), '--modelo', CARPETA_MODELO, '--xlsx', destino], { timeout: 60_000, windowsHide: true }, (err) => {
    if (err) return res.status(500).json({ error: 'No se pudo generar el Excel del diccionario.' });
    registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'descargar_diccionario', ip: req.ip });
    res.download(destino, `Diccionario_y_calidad_ACTHO360_${modelo.fechaCorte}.xlsx`, () => fs.rm(destino, { force: true }, () => {}));
  });
});

// ------------------------------------------------------------ Gobierno de datos
app.get('/api/gobierno', requiereVista('gobierno'), audita('gobierno'), (_req, res) => {
  res.json({
    vistas: VISTAS,
    roles: Object.entries(ROLES).map(([id, r]) => ({ id, ...r })),
    usuarios: cargarUsuarios().map((u) => ({ usuario: u.usuario, nombre: u.nombre, rol: u.rol, area: ROLES[u.rol].nombre, kam: u.kam || null, activo: u.activo !== false })),
    auditoria: ultimos(300),
    datos: { carpeta: CARPETA_MODELO, fechaCorte: modelo.fechaCorte, cargadoEn: modelo.cargadoEn },
    actualizacion: actualizador.estado(),
  });
});

// Corre el script de limpieza ahora mismo (además de la actualización automática).
app.post('/api/actualizar', requiereVista('gobierno'), (req, res) => {
  const iniciada = actualizador.ahora(req.usuario.usuario);
  res.json({ ok: true, iniciada, mensaje: iniciada ? 'Actualización en curso.' : 'Ya había una actualización en curso; se repetirá al terminar.' });
});

app.post('/api/recargar', requiereVista('gobierno'), (req, res) => {
  try {
    modelo = cargarModelo();
    registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'recargar_datos', detalle: { fechaCorte: modelo.fechaCorte }, ip: req.ip });
    res.json({ ok: true, fechaCorte: modelo.fechaCorte, cargadoEn: modelo.cargadoEn });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

app.listen(PUERTO, () => {
  console.log(`ACTHO 360 listo en http://localhost:${PUERTO}`);
  console.log(`Datos: ${CARPETA_MODELO} (corte ${modelo.fechaCorte})`);
  if (secretoTemporal) console.log('Aviso: sin SESSION_SECRET; las sesiones se cierran al reiniciar el servidor.');
  actualizador.iniciar();
  const e = actualizador.estado();
  console.log(e.activo ? `Actualización automática: vigilando ${e.carpeta}` : 'Actualización automática desactivada (AUTO_ACTUALIZAR=false).');
  if (DEMO) console.log('Modo demostración: la pantalla de ingreso lista los usuarios de prueba (DEMO=false para ocultarlos).');
});
