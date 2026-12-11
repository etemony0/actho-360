// Seguimiento de la renovación del ciclo (31 de diciembre).
//
// - La cohorte del ciclo se "congela" la primera vez: los afiliados vigentes que vencen hasta el 31-dic
//   (incluidos los que ya están en periodo de gracia). Así, cuando el CRM muestre una nueva fecha de
//   expiración, la empresa sigue en la cohorte y cuenta como renovada.
// - Las ejecutivas registran la gestión de cada afiliado (contactado, propuesta, renovó, no renueva +
//   motivo...). Cada registro se agrega a un archivo (no se borra nada): es la historia de renovaciones y
//   de motivos de retiro que hoy no existe en el CRM.
// - Con cada exporte nuevo, el CRM confirma el resultado: si la fecha de expiración pasó al siguiente
//   ciclo, renovó; si ya no está vigente, se fue.
import fs from 'node:fs';
import path from 'node:path';

const CARPETA = path.resolve(process.env.DATOS_APP || path.join(import.meta.dirname, '../datos_app'), 'renovacion');
const ARCHIVO = path.join(CARPETA, 'gestiones.jsonl');

export const ESTADOS = {
  pendiente: { nombre: 'Sin gestionar', grupo: 'sin' },
  contactado: { nombre: 'Contactado', grupo: 'gestion' },
  no_contesta: { nombre: 'No contesta', grupo: 'gestion' },
  propuesta: { nombre: 'Propuesta enviada', grupo: 'gestion' },
  renovara: { nombre: 'Confirmó que renueva', grupo: 'confirmado' },
  renovo: { nombre: 'Renovó', grupo: 'renovado' },
  no_renueva: { nombre: 'No renueva', grupo: 'perdido' },
};
export const GRUPOS = {
  renovado: 'Renovaron', confirmado: 'Confirmaron', gestion: 'En gestión', sin: 'Sin gestionar', perdido: 'No renuevan',
};
export const MOTIVOS = [
  'Presupuesto o precio',
  'No usó los servicios',
  'Cambio de responsable o del área',
  'Insatisfacción con el servicio',
  'Fusión, cierre o reestructuración',
  'Prefiere otra asociación o proveedor',
  'Otro',
];

// Ciclo al que pertenece una fecha de corte: el 31-dic del año. En enero y febrero se sigue
// mostrando el ciclo anterior (periodo de gracia de la renovación de diciembre).
export function finCiclo(fechaCorte) {
  const [y, m] = String(fechaCorte || new Date().toISOString()).slice(0, 7).split('-').map(Number);
  return `${m <= 2 ? y - 1 : y}-12-31`;
}

function leerGestiones() {
  if (!fs.existsSync(ARCHIVO)) return [];
  return fs.readFileSync(ARCHIVO, 'utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export function crearRenovacion() {
  fs.mkdirSync(CARPETA, { recursive: true });
  const gestiones = leerGestiones();
  const cohortes = new Map();

  // Cohorte del ciclo: se guarda la primera vez y solo se le agregan empresas nuevas que venzan en el ciclo.
  function cohorte(m) {
    const fin = finCiclo(m.fechaCorte);
    const archivo = path.join(CARPETA, `cohorte-${fin}.json`);
    let c = cohortes.get(fin);
    if (!c) c = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf8')) : { fin, creada: new Date().toISOString(), fechaCorte: m.fechaCorte, ids: [] };
    const ids = new Set(c.ids);
    let cambio = !fs.existsSync(archivo);
    for (const e of m.empresas) {
      if (e.es_vigente && e.fecha_expiracion && e.fecha_expiracion <= fin && !ids.has(e.id_empresa)) { ids.add(e.id_empresa); cambio = true; }
    }
    c.ids = [...ids].sort();
    if (cambio) fs.writeFileSync(archivo, JSON.stringify(c, null, 1));
    cohortes.set(fin, c);
    return c;
  }

  function ultimas(fin) {
    const r = new Map();
    for (const g of gestiones) if (g.ciclo === fin) r.set(g.id_empresa, g);
    return r;
  }

  const historial = (fin, id) => gestiones.filter((g) => g.ciclo === fin && g.id_empresa === id).reverse();

  // Valida y guarda una gestión. Devuelve { error } si algo no cuadra.
  function guardar({ ciclo, id_empresa, estado, motivo, nota, proximo, usuario }) {
    if (!ESTADOS[estado]) return { error: 'Estado no válido.' };
    if (estado === 'no_renueva' && !MOTIVOS.includes(motivo)) return { error: 'Elige el motivo por el que no renueva.' };
    if (proximo && !/^\d{4}-\d{2}-\d{2}$/.test(proximo)) return { error: 'La fecha del próximo contacto no es válida.' };
    const texto = typeof nota === 'string' ? nota.trim().slice(0, 600) : '';
    const g = {
      fecha: new Date().toISOString(), ciclo, id_empresa, estado,
      motivo: estado === 'no_renueva' ? motivo : null, nota: texto || null,
      proximo: ['renovo', 'no_renueva'].includes(estado) ? null : (proximo || null), usuario,
    };
    fs.appendFileSync(ARCHIVO, `${JSON.stringify(g)}\n`);
    gestiones.push(g);
    return { gestion: g };
  }

  return { cohorte, ultimas, historial, guardar, carpeta: CARPETA };
}
