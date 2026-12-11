// Registro de auditoría: quién vio o exportó qué y cuándo.
// Se guarda como JSON por línea en app/logs/auditoria.jsonl.
import fs from 'node:fs';
import path from 'node:path';

const CARPETA = path.resolve(import.meta.dirname, '../logs');
const ARCHIVO = path.join(CARPETA, 'auditoria.jsonl');
fs.mkdirSync(CARPETA, { recursive: true });

export function registrar({ usuario, rol = null, accion, recurso = null, detalle = null, ip = null }) {
  const linea = { fecha: new Date().toISOString(), usuario: usuario ?? null, rol, accion, recurso, detalle, ip };
  fs.appendFile(ARCHIVO, JSON.stringify(linea) + '\n', () => {});
}

export function ultimos(n = 200) {
  if (!fs.existsSync(ARCHIVO)) return [];
  const lineas = fs.readFileSync(ARCHIVO, 'utf8').trim().split('\n').filter(Boolean);
  return lineas.slice(-n).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
