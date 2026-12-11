// Crea o actualiza un usuario.
// Uso:
//   npm run usuario -- <usuario> <contraseña> [rol] [nombre] [kam]
//   npm run usuario -- kam.a NuevaClave123            (cambia la contraseña)
//   npm run usuario -- ana.perez Clave123 ejecutiva "Ana Pérez" "KAM A"
//   npm run usuario -- kam.f --desactivar             (bloquea el acceso)
// Roles: direccion, comercial, ejecutiva, experiencias, comunicaciones, datos
import fs from 'node:fs';
import path from 'node:path';
import { hashClave } from '../src/auth.js';
import { ROLES } from '../src/permisos.js';

const ruta = path.resolve(import.meta.dirname, '../config/usuarios.json');
const [usuario, clave, rol, nombre, kam] = process.argv.slice(2);
if (!usuario || !clave) {
  console.log('Uso: npm run usuario -- <usuario> <contraseña> [rol] [nombre] [kam]');
  process.exit(1);
}
const doc = JSON.parse(fs.readFileSync(ruta, 'utf8'));
let u = doc.usuarios.find((x) => x.usuario === usuario.toLowerCase());

if (clave === '--desactivar') {
  if (!u) { console.log(`No existe el usuario ${usuario}.`); process.exit(1); }
  u.activo = false;
} else {
  if (clave.length < 10) { console.log('La contraseña debe tener al menos 10 caracteres.'); process.exit(1); }
  if (!u) {
    if (!rol || !ROLES[rol]) { console.log(`Para un usuario nuevo indica un rol: ${Object.keys(ROLES).join(', ')}`); process.exit(1); }
    if (ROLES[rol].alcance === 'propia' && !kam) { console.log('El rol ejecutiva necesita la cartera (ej. "KAM A").'); process.exit(1); }
    u = { usuario: usuario.toLowerCase(), nombre: nombre || usuario, rol, activo: true };
    if (kam) u.kam = kam;
    doc.usuarios.push(u);
  } else {
    if (rol) { if (!ROLES[rol]) { console.log('Rol desconocido.'); process.exit(1); } u.rol = rol; }
    if (nombre) u.nombre = nombre;
    if (kam) u.kam = kam;
    u.activo = true;
  }
  Object.assign(u, hashClave(clave));
}
fs.writeFileSync(ruta, JSON.stringify(doc, null, 2) + '\n');
console.log(`Usuario ${u.usuario} guardado (${ROLES[u.rol].nombre}${u.kam ? ', ' + u.kam : ''}${u.activo === false ? ', desactivado' : ''}).`);
