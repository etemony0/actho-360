# ACTHO 360 — aplicación web

Tablero integral de afiliados con **un usuario por área** y gobierno de datos aplicado en el servidor.

## Cómo correrla

```
cd app
npm install          # solo la primera vez
npm run dev          # http://localhost:3000 (se reinicia al guardar cambios)
```

Requiere Node.js 20 o superior y los CSV de `../modelo_datos` (los genera el script de limpieza).

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo con recarga automática |
| `npm start` | Servidor normal |
| `npm run etl` | Corre el script de limpieza (`../etl/etl_actho.py`) y regenera `../modelo_datos` |
| `npm run usuario -- <usuario> <clave> [rol] [nombre] [cartera]` | Crea un usuario o cambia su contraseña |
| `npm run usuario -- <usuario> --desactivar` | Bloquea el acceso de un usuario |

## Actualización automática de los datos

La app corre sola el script de limpieza y recarga los datos (sin reiniciar) cuando:

1. **Llega un exporte nuevo** a `../informacion y datos/` (mismo nombre de archivo): espera 20 s a que termine de copiarse y lo procesa (~10 s).
2. **Cambia el día**: vencimientos, "últimos 90 días" y el semáforo dependen de la fecha.
3. **Arranca** con datos de otro día o más viejos que los exportes.
4. Gobierno de datos pulsa **Actualizar ahora**.

El script escribe en una carpeta temporal y solo si termina bien reemplaza `../modelo_datos`; si falla (p. ej. un Excel abierto), la app sigue con los datos anteriores y muestra el error en la barra lateral y en Gobierno de datos.
Variables: `AUTO_ACTUALIZAR=false` la desactiva; `PYTHON` cambia el comando de Python (por defecto `py` en Windows); `ENTRADA_DATOS` cambia la carpeta de exportes.

## Seguimiento de la renovación del ciclo

Vista **Renovación** (Junta en agregado; Dirección, Comercial, ejecutivas y Gobierno de datos con la lista).
- **Cohorte**: afiliados vigentes que vencen hasta el 31-dic (incluidos los que están en periodo de gracia). Se congela en
  `datos_app/renovacion/cohorte-AAAA-12-31.json` la primera vez, para que una empresa que renueve siga contando.
- **Gestión**: la ejecutiva (solo su cartera), la gerencia comercial y la dirección registran el estado (contactado, no contesta,
  propuesta enviada, confirmó que renueva, renovó, no renueva + motivo), una nota y la fecha del próximo contacto.
  Cada registro se agrega a `datos_app/renovacion/gestiones.jsonl` (no se borra nada) y queda en la auditoría.
- **Confirmación con el CRM**: con cada exporte nuevo, si la fecha de expiración ya es del siguiente ciclo cuenta como renovada;
  si dejó de estar vigente, como perdida.
- Indicadores: avance frente a la meta (la del simulador), avance por ejecutiva, contactos atrasados, motivos de no renovación
  y "¿Acierta el semáforo?" (resultado según el color del modelo).
- En enero y febrero se sigue mostrando el ciclo de diciembre (periodo de gracia). **Respalde la carpeta `datos_app/`**: es lo único
  que la app genera y no se puede reconstruir desde los exportes.

## Informe para la Junta (PDF)

Vista **Informe Junta** (Junta, Dirección, Comercial y Gobierno de datos): seis páginas solo con cifras agregadas
(mensajes clave, renovación del ciclo, carteras y riesgo, participación y satisfacción, base y crecimiento, propuestas
para decisión). Los textos se escriben con las cifras del momento, así que el informe se actualiza con los datos.
**Descargar PDF** abre la impresión del navegador: elegir "Guardar como PDF" (tamaño A4, con gráficos de fondo).
Endpoint: `/api/informe`. Copia generada el 28-nov-2026 en `../entregables/`.

## Filtros

Resumen, cartera y comunicaciones se filtran por ejecutiva, nivel, tipo, sector, ciudad y tamaño (la cartera además por riesgo, vencimiento y participación); eventos por periodo, línea, formato, modalidad, tipo de asistente, nivel y sector. Hacer clic en una barra, en una ejecutiva o en una tarjeta de línea también filtra. Los filtros quedan en la dirección (`#cartera?nivel=Crecer&riesgo=Alto`), así que una vista filtrada se puede compartir. El servidor ignora filtros que el rol no puede usar.

## Marca

Colores, logo y tipografía (Poppins, servida localmente desde `@fontsource/poppins`) tomados de la Presentación Comercial ACTHO 2027. Logos en `public/img/`.

## Usuarios de demostración

Contraseña de todos: `Actho360-Demo` (cámbiala antes de usar datos reales).

| Usuario | Área | Ve |
|---|---|---|
| `junta` | Junta Directiva | Todas las secciones salvo Gobierno, **solo en cifras agregadas** (por ejecutiva, nivel y segmento); sin empresas ni exportación |
| `direccion` | Dirección Ejecutiva | Todo lo de la Junta más fichas de empresas y listas por segmento; exporta |
| `comercial` | Gerencia comercial | Resumen, todas las carteras con fichas, eventos y comunicaciones |
| `kam.a` … `kam.f` | Ejecutiva de cuenta | Resumen, cartera y segmentos **solo de su propia cartera** |
| `experiencias` | Experiencias y eventos | Participación, satisfacción, temas y qué niveles y sectores van a cada línea; no ve membresías ni empresas |
| `comunicaciones` | Comunicaciones y mercadeo | Segmentos solo con empresas que tienen contactos con autorización de datos; sin detalle del riesgo |
| `datos` | Gobierno de datos | Todo, más la matriz de acceso, usuarios, auditoría y recarga de datos |

## Gobierno de datos

- **Permisos en el servidor** (`src/permisos.js`): cada API revisa el rol antes de responder. Una ejecutiva que pida otra cartera por la URL recibe igual solo la suya; la ficha de una empresa ajena responde 404.
- **Mínimo necesario:** la Junta ve agregados; Experiencias no ve membresías; Comunicaciones no ve la probabilidad de riesgo; una ejecutiva no ve asistentes no afiliados (no son de ninguna cartera).
- **Auditoría** (`logs/auditoria.jsonl`): ingresos, intentos fallidos, consultas, fichas vistas, exportaciones y accesos denegados.
- **Contraseñas** cifradas con scrypt (`config/usuarios.json`); sesión en cookie firmada, `HttpOnly` y `SameSite=Strict`, de 8 horas; bloqueo tras 5 intentos fallidos.
- **Cabeceras de seguridad:** CSP sin scripts externos, sin marcos, `nosniff`.

## Producción

```
set SESSION_SECRET=<texto aleatorio largo>
set DEMO=false
set NODE_ENV=production
npm start
```

`DEMO=false` oculta la lista de usuarios de prueba en la pantalla de ingreso. Con `NODE_ENV=production` la cookie exige HTTPS.

## Estructura

```
server.js            rutas y cabeceras de seguridad
src/permisos.js      roles, vistas y alcance de cada área
src/auth.js          contraseñas, sesión, límite de intentos
src/auditoria.js     registro de auditoría
src/datos.js         carga de ../modelo_datos
src/metricas.js      indicadores, semáforo de riesgo, guion de renovación, segmentos
public/              interfaz (HTML, CSS, JS) con d3 servido localmente
config/usuarios.json usuarios con contraseñas cifradas
scripts/usuario.js   alta y cambio de contraseña de usuarios
```
