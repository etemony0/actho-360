// Autenticación: contraseñas con scrypt, sesión en una cookie firmada (HMAC),
// límite de intentos de ingreso y middleware de permisos.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { puedeVer } from './permisos.js';
import { registrar } from './auditoria.js';

const RUTA_USUARIOS = path.resolve(import.meta.dirname, '../config/usuarios.json');
const DURACION_MS = 8 * 60 * 60 * 1000; // una jornada laboral
const COOKIE = 'actho_sesion';

// Si no hay SESSION_SECRET, se genera uno al arrancar (las sesiones se cierran al reiniciar).
const SECRETO = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
export const secretoTemporal = !process.env.SESSION_SECRET;

export function cargarUsuarios() {
  return JSON.parse(fs.readFileSync(RUTA_USUARIOS, 'utf8')).usuarios;
}

export function hashClave(clave, sal = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(clave, sal, 64).toString('hex');
  return { sal, hash };
}

function claveCorrecta(clave, usuario) {
  const { hash } = hashClave(clave, usuario.sal);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(usuario.hash, 'hex'));
}

function firmar(texto) {
  return crypto.createHmac('sha256', SECRETO).update(texto).digest('base64url');
}

function crearToken(usuario) {
  const cuerpo = Buffer.from(JSON.stringify({ u: usuario, exp: Date.now() + DURACION_MS })).toString('base64url');
  return `${cuerpo}.${firmar(cuerpo)}`;
}

function leerToken(token) {
  if (!token || !token.includes('.')) return null;
  const [cuerpo, firma] = token.split('.');
  const esperada = firmar(cuerpo);
  if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null;
  try {
    const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
    return datos.exp > Date.now() ? datos.u : null;
  } catch {
    return null;
  }
}

function leerCookie(req, nombre) {
  const cab = req.headers.cookie || '';
  for (const parte of cab.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nombre) return decodeURIComponent(v.join('='));
  }
  return null;
}

// Límite simple: 5 intentos fallidos por usuario+IP cada 15 minutos.
const intentos = new Map();
function bloqueado(clave) {
  const r = intentos.get(clave);
  if (!r) return false;
  if (Date.now() - r.desde > 15 * 60 * 1000) { intentos.delete(clave); return false; }
  return r.n >= 5;
}
function fallo(clave) {
  const r = intentos.get(clave) || { n: 0, desde: Date.now() };
  r.n += 1; intentos.set(clave, r);
}

export function login(req, res) {
  const { usuario, clave } = req.body || {};
  const ip = req.ip;
  const llave = `${usuario}|${ip}`;
  if (typeof usuario !== 'string' || typeof clave !== 'string') return res.status(400).json({ error: 'Escribe usuario y contraseña.' });
  if (bloqueado(llave)) {
    registrar({ usuario, accion: 'login_bloqueado', ip });
    return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.' });
  }
  const u = cargarUsuarios().find((x) => x.usuario === usuario.trim().toLowerCase() && x.activo !== false);
  if (!u || !claveCorrecta(clave, u)) {
    fallo(llave);
    registrar({ usuario, accion: 'login_fallido', ip });
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  intentos.delete(llave);
  res.cookie(COOKIE, crearToken(u.usuario), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: DURACION_MS,
  });
  registrar({ usuario: u.usuario, rol: u.rol, accion: 'login', ip });
  return res.json({ ok: true });
}

export function logout(req, res) {
  if (req.usuario) registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'logout', ip: req.ip });
  res.clearCookie(COOKIE);
  res.json({ ok: true });
}

// Adjunta req.usuario si la sesión es válida (se relee el archivo: desactivar un usuario surte efecto de inmediato).
export function sesion(req, _res, next) {
  const nombre = leerToken(leerCookie(req, COOKIE));
  if (nombre) {
    const u = cargarUsuarios().find((x) => x.usuario === nombre && x.activo !== false);
    if (u) req.usuario = u;
  }
  next();
}

export function requiereSesion(req, res, next) {
  if (!req.usuario) return res.status(401).json({ error: 'Tu sesión terminó. Vuelve a ingresar.' });
  next();
}

export function requiereVista(vista) {
  return (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ error: 'Tu sesión terminó. Vuelve a ingresar.' });
    if (!puedeVer(req.usuario, vista)) {
      registrar({ usuario: req.usuario.usuario, rol: req.usuario.rol, accion: 'acceso_denegado', recurso: vista, ip: req.ip });
      return res.status(403).json({ error: 'Tu rol no tiene acceso a esta sección.' });
    }
    next();
  };
}
