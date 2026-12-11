// Actualización automática de los datos.
//
// La app corre sola el script de limpieza (etl/etl_actho.py) y recarga los datos cuando:
//   1. Cambia un exporte en "informacion y datos/" (alguien guardó un Excel nuevo de Zoho,
//      de asistencia o de encuestas). Se espera un momento a que termine de copiarse.
//   2. Cambia el día: vencimientos, "últimos 90 días" y el semáforo dependen de la fecha.
//   3. Arranca el servidor y los datos están viejos (de otro día o más viejos que los exportes).
//   4. Gobierno de datos pulsa "Actualizar ahora".
//
// El script escribe primero en una carpeta temporal; solo si termina bien se copian los
// archivos a modelo_datos/ y se recargan. Si falla (por ejemplo, un Excel abierto), la app
// sigue mostrando los datos anteriores y el error queda visible en Gobierno de datos.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const RAIZ = path.resolve(import.meta.dirname, '../..');
export const CARPETA_EXPORTES = path.resolve(process.env.ENTRADA_DATOS || path.join(RAIZ, 'informacion y datos'));
const SCRIPT = path.join(RAIZ, 'etl', 'etl_actho.py');
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
const ESPERA_CAMBIO_MS = 20_000;       // tiempo para que Excel u OneDrive terminen de escribir
const REVISION_DIA_MS = 5 * 60_000;    // cada cuánto se revisa si cambió el día
const LIMITE_MS = 5 * 60_000;          // el script tarda ~10 s; si pasa de 5 min se cancela
const EXTENSIONES = /\.(xlsx|xlsm|xls|csv)$/i;

const hoy = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en hora local

function masReciente(carpeta) {
  let max = 0;
  const recorrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) recorrer(ruta);
      else if (EXTENSIONES.test(e.name) && !e.name.startsWith('~$')) max = Math.max(max, fs.statSync(ruta).mtimeMs);
    }
  };
  try { recorrer(carpeta); } catch { /* carpeta inexistente */ }
  return max;
}

// Mensaje entendible a partir de la salida del script.
function explicarError(salida, codigo) {
  const lineas = salida.trim().split(/\r?\n/).filter(Boolean);
  const util = lineas.filter((l) => !/^\s*(File |Traceback|\^)/.test(l));
  const ultimo = util.slice(-3).join(' ').trim();
  if (/abierto en Excel|PermissionError/i.test(salida)) return 'Un archivo está abierto en Excel. Ciérrelo y se actualizará solo.';
  if (/No se encontraron estos archivos/i.test(salida)) return `Falta un exporte en la carpeta de datos. ${ultimo}`;
  return ultimo || `El script terminó con código ${codigo}.`;
}

export function crearActualizador({ carpetaModelo, fechaCorte, recargar, registrar }) {
  const estado = {
    activo: process.env.AUTO_ACTUALIZAR !== 'false',
    enCurso: false,
    origen: null,
    ultimoIntento: null,
    ultimaActualizacion: null,
    ultimoError: null,
    historial: [], // últimas ejecuciones
  };
  let pendiente = null;
  let temporizador = null;

  function anotar(entrada) {
    estado.historial.unshift(entrada);
    estado.historial.length = Math.min(estado.historial.length, 20);
  }

  function ejecutar(origen, usuario = 'sistema') {
    if (estado.enCurso) { pendiente = origen; return false; }
    estado.enCurso = true;
    estado.origen = origen;
    const inicio = Date.now();
    estado.ultimoIntento = new Date(inicio).toISOString();
    const temporal = path.join(path.dirname(carpetaModelo), '.modelo_datos_nuevo');
    fs.rmSync(temporal, { recursive: true, force: true });

    let salida = '';
    const proceso = spawn(PYTHON, [SCRIPT, '--entrada', CARPETA_EXPORTES, '--salida', temporal, '--fecha-corte', hoy()], {
      cwd: RAIZ, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, windowsHide: true,
    });
    const limite = setTimeout(() => proceso.kill(), LIMITE_MS);
    const guardar = (d) => { salida = (salida + d.toString()).slice(-20_000); };
    proceso.stdout.on('data', guardar);
    proceso.stderr.on('data', guardar);

    const terminar = (error) => {
      clearTimeout(limite);
      const segundos = Math.round((Date.now() - inicio) / 100) / 10;
      if (!error) {
        try {
          fs.cpSync(temporal, carpetaModelo, { recursive: true, force: true });
          recargar();
        } catch (e) {
          error = e.code === 'EBUSY' || e.code === 'EPERM'
            ? 'Un CSV de modelo_datos está abierto (Excel o Power BI). Ciérrelo y se actualizará solo.'
            : `No se pudieron copiar los datos nuevos: ${e.message}`;
        }
      }
      fs.rmSync(temporal, { recursive: true, force: true });
      estado.enCurso = false;
      if (error) {
        estado.ultimoError = { fecha: new Date().toISOString(), mensaje: error };
      } else {
        estado.ultimaActualizacion = new Date().toISOString();
        estado.ultimoError = null;
      }
      anotar({ fecha: new Date().toISOString(), origen, ok: !error, segundos, mensaje: error || `Datos al ${fechaCorte()}` });
      registrar({ usuario, rol: usuario === 'sistema' ? 'sistema' : 'datos', accion: error ? 'actualizacion_fallida' : 'actualizacion_datos', recurso: origen, detalle: error ? { error } : { fechaCorte: fechaCorte(), segundos } });
      if (pendiente) { const o = pendiente; pendiente = null; ejecutar(o); }
    };

    proceso.on('error', (e) => terminar(e.code === 'ENOENT' ? `No se encontró Python ("${PYTHON}"). Instálelo o defina la variable PYTHON.` : e.message));
    proceso.on('close', (codigo) => { if (estado.enCurso) terminar(codigo === 0 ? null : explicarError(salida, codigo)); });
    return true;
  }

  // Espera a que los archivos dejen de cambiar antes de correr el script.
  function programar(origen) {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => ejecutar(origen), ESPERA_CAMBIO_MS);
  }

  function iniciar() {
    if (!estado.activo) return;
    // 1. Exportes nuevos en la carpeta de datos.
    try {
      fs.watch(CARPETA_EXPORTES, { recursive: true }, (_evento, archivo) => {
        if (!archivo) return;
        const nombre = path.basename(String(archivo));
        if (nombre.startsWith('~$') || !EXTENSIONES.test(nombre)) return;
        programar(`Exporte nuevo: ${nombre}`);
      });
    } catch (e) {
      console.warn(`No se pudo vigilar ${CARPETA_EXPORTES}: ${e.message}`);
    }
    // 2. Cambio de día.
    setInterval(() => { if (!estado.enCurso && fechaCorte() && fechaCorte() < hoy()) ejecutar('Cambio de día'); }, REVISION_DIA_MS).unref();
    // 3. Al arrancar, si los datos están viejos.
    let datosEn = 0;
    try { datosEn = fs.statSync(path.join(carpetaModelo, 'dim_empresa.csv')).mtimeMs; } catch { /* sin datos */ }
    if (!fechaCorte() || fechaCorte() < hoy()) ejecutar('Inicio: datos de otro día');
    else if (masReciente(CARPETA_EXPORTES) > datosEn) ejecutar('Inicio: hay exportes más nuevos');
  }

  return {
    iniciar,
    ahora: (usuario) => ejecutar('Actualización manual', usuario),
    estado: () => ({ ...estado, historial: estado.historial.slice(0, 10), carpeta: CARPETA_EXPORTES }),
  };
}
