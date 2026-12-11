// Gobierno de datos: qué ve cada área.
//
// La regla se aplica en el SERVIDOR: cada API revisa el rol antes de responder
// y recorta los datos (por ejemplo, una ejecutiva solo recibe su cartera).
// Ocultar botones en la pantalla es solo comodidad; la seguridad está aquí.

export const VISTAS = {
  resumen: 'Resumen ejecutivo',
  renovacion: 'Renovación del ciclo',
  cartera: 'Cartera y riesgo',
  eventos: 'Eventos y satisfacción',
  comunicaciones: 'Comunicaciones',
  calidad: 'Calidad de datos',
  gobierno: 'Gobierno de datos',
  informe: 'Informe para la Junta',
};

// alcance: 'todas' = toda la base; 'propia' = solo la cartera de la ejecutiva del usuario.
// detalleEmpresa: puede ver datos de una empresa concreta (códigos, fichas, listas).
// exportar: puede descargar listas en CSV (queda registrado en la auditoría).
// gestiona: puede registrar la gestión de renovación (la ejecutiva, solo de su cartera).
export const ROLES = {
  junta: {
    nombre: 'Junta Directiva',
    proposito: 'Gobierno de la asociación: metas de retención y NPS 2027 y prioridades.',
    vistas: ['resumen', 'renovacion', 'cartera', 'eventos', 'comunicaciones', 'calidad', 'informe'],
    alcance: 'todas',
    detalleEmpresa: false,
    gestiona: false,
    exportar: false,
    nota: 'Ve todo en cifras agregadas (por ejecutiva, nivel, segmento); no ve empresas individuales ni exporta.',
  },
  direccion: {
    nombre: 'Dirección Ejecutiva',
    proposito: 'Dirigir la operación: metas 2027, carteras que requieren atención y afiliados clave en riesgo.',
    vistas: ['resumen', 'renovacion', 'cartera', 'eventos', 'comunicaciones', 'calidad', 'informe'],
    alcance: 'todas',
    detalleEmpresa: true,
    gestiona: true,
    exportar: true,
    nota: 'Ve todo, incluidas fichas de empresas y listas por segmento.',
  },
  comercial: {
    nombre: 'Gerencia comercial',
    proposito: 'Priorizar la cartera de todas las ejecutivas.',
    vistas: ['resumen', 'renovacion', 'cartera', 'eventos', 'comunicaciones', 'informe'],
    alcance: 'todas',
    detalleEmpresa: true,
    gestiona: true,
    exportar: true,
    nota: 'Ve todas las carteras y sus fichas.',
  },
  ejecutiva: {
    nombre: 'Ejecutiva de cuenta',
    proposito: 'Contactar a tiempo a sus afiliados en riesgo.',
    vistas: ['resumen', 'renovacion', 'cartera', 'comunicaciones'],
    alcance: 'propia',
    detalleEmpresa: true,
    gestiona: true,
    exportar: true,
    nota: 'Solo ve las empresas de su propia cartera, incluidos sus segmentos (calificaron bajo, promotores, nuevos…).',
  },
  experiencias: {
    nombre: 'Experiencias y eventos',
    proposito: 'Diseñar la agenda según participación y temas pedidos.',
    vistas: ['eventos'],
    alcance: 'todas',
    detalleEmpresa: false,
    gestiona: false,
    exportar: false,
    nota: 'Ve participación, satisfacción y qué niveles y sectores van a cada línea, en agregado; no ve membresías ni empresas.',
  },
  comunicaciones: {
    nombre: 'Comunicaciones y mercadeo',
    proposito: 'Enviar a cada segmento el mensaje que le sirve.',
    vistas: ['comunicaciones', 'eventos'],
    alcance: 'todas',
    detalleEmpresa: true,
    gestiona: false,
    exportar: true,
    soloAutorizados: true,
    sinRiesgo: true,
    nota: 'Ve listas por segmento solo de empresas con contactos que autorizaron el uso de sus datos; no ve el detalle del riesgo.',
  },
  datos: {
    nombre: 'Gobierno de datos',
    proposito: 'Administrar accesos, calidad y actualización de los datos.',
    vistas: ['resumen', 'renovacion', 'cartera', 'eventos', 'comunicaciones', 'calidad', 'gobierno', 'informe'],
    alcance: 'todas',
    detalleEmpresa: true,
    gestiona: false,
    exportar: true,
    nota: 'Acceso completo y auditoría.',
  },
};

export function perfil(usuario) {
  const rol = ROLES[usuario.rol];
  return {
    usuario: usuario.usuario,
    nombre: usuario.nombre,
    rol: usuario.rol,
    rolNombre: rol.nombre,
    proposito: rol.proposito,
    nota: rol.nota,
    vistas: rol.vistas.map((id) => ({ id, nombre: VISTAS[id] })),
    alcance: rol.alcance,
    kam: rol.alcance === 'propia' ? usuario.kam : null,
    detalleEmpresa: rol.detalleEmpresa,
    exportar: rol.exportar,
    gestiona: Boolean(rol.gestiona),
  };
}

export function puedeVer(usuario, vista) {
  const rol = ROLES[usuario?.rol];
  return Boolean(rol && rol.vistas.includes(vista));
}

// Filtros que entiende el servidor. Los de empresa aplican a resumen, cartera y comunicaciones;
// los de evento, a la vista de eventos. Cualquier otro parámetro se ignora.
export const FILTROS = ['kam', 'nivel', 'tipo', 'sector', 'ciudad', 'tamano', 'riesgo', 'vence', 'uso',
  'desde', 'hasta', 'linea', 'formato', 'modalidad', 'relacion'];

// Filtros efectivos: una ejecutiva SIEMPRE queda limitada a su cartera,
// aunque intente pedir otra por la URL; Comunicaciones no puede filtrar por riesgo.
export function alcance(usuario, query = {}) {
  const rol = ROLES[usuario.rol];
  const limpio = (v) => (typeof v === 'string' && v.length <= 80 ? v : '');
  const f = Object.fromEntries(FILTROS.map((k) => [k, limpio(query[k])]));
  for (const k of ['desde', 'hasta']) if (f[k] && !/^\d{4}-\d{2}-\d{2}$/.test(f[k])) f[k] = '';
  if (rol.alcance === 'propia') f.kam = usuario.kam;
  if (rol.sinRiesgo) f.riesgo = '';
  return f;
}
