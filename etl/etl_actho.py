#!/usr/bin/env python3
"""
ETL ACTHO - Limpieza y union de afiliacion, participacion y satisfaccion.

Lee los exportes del paquete del reto ("informacion y datos"), corrige los
problemas de calidad descritos en "Gestion de la informacion y dificultades
ACTHO.pdf" y genera un modelo en estrella en CSV listo para Power BI / Looker
Studio. Cada regla de limpieza queda registrada en calidad_datos.csv.

Uso (desde la carpeta "Proyecto ACTHOS"):
    py etl/etl_actho.py
    py etl/etl_actho.py --fecha-corte 2026-11-21
    py etl/etl_actho.py --entrada "otra/carpeta" --salida "otra/salida"

Requisitos: pandas >= 2.0, openpyxl   (py -m pip install -r etl/requirements.txt)

Para actualizar el tablero basta con reemplazar los Excel de entrada por los
nuevos exportes (mismos nombres) y volver a correr el script.
"""
from __future__ import annotations

import argparse
import re
import sys
import unicodedata
import warnings
from datetime import date, datetime
from pathlib import Path

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore", category=UserWarning, module="openpyxl")

# Carpeta "Proyecto ACTHOS" (el script vive en Proyecto ACTHOS/etl/).
RAIZ = Path(__file__).resolve().parent.parent

# Rutas de cada fuente, relativas a la carpeta de entrada. Si ACTHO cambia el
# nombre de un exporte, solo hay que actualizarlo aqui.
ARCHIVOS = {
    "crm": "1. Base de datos de afiliados/Base de datos Hackaton_anonimizada.xlsx",
    "asistencia": "2. Registros de participación en actividades/BASE ASISTENCIA A EVENTOS 2026 - EAFIT_anonimizada.xlsx",
    "enc_post": "3. Encuestas y NPS/ENCUESTA-POST-EVENTOS (PRESENCIAL Y VIRTUAL)_anonimizada.xlsx",
    "enc_pres": "3. Encuestas y NPS/Eventos Presenciales 2026_anonimizada.xlsx",
    "enc_virt": "3. Encuestas y NPS/Eventos Virtuales ACRIP 2026_anonimizada.xlsx",
    "enc_90": "3. Encuestas y NPS/90 días - NPS_sin respuestas (instrumento).xlsx",
}

# Estados del CRM que cuentan como "afiliado vigente" (todavia con membresia).
ESTADOS_VIGENTES = {"Activo", "Pronto a Expirar", "Periodo de Gracia"}
# Equivalencia categoria de Zoho -> nivel de la oferta 2027 (documento "Servicios y equivalencias").
NIVEL_2027 = {"Estándar": "Conectar", "Premium": "Crecer", "Elite": "Liderar",
              "Personal": "Persona Natural (oferta propia)"}
VENTANA_TRIMESTRE = 90          # dias para "ultimo trimestre"
VENTANA_ENCUESTA = 7            # dias maximos entre evento y respuesta de encuesta


# ----------------------------------------------------------------------------
# Utilidades de texto y fechas
# ----------------------------------------------------------------------------
def vacio(v) -> bool:
    """Dice si una celda esta vacia.

    Excel y pandas representan "vacio" de muchas formas: None, NaN, NaT, un texto
    con solo espacios o el texto "nan". Esta funcion las trata todas igual para
    no tener que repetir esas comprobaciones en el resto del script.
    """
    if v is None:
        return True
    if isinstance(v, str):
        return v.strip() == "" or v.strip().lower() == "nan"
    try:
        return bool(pd.isna(v))
    except (TypeError, ValueError):
        return False


# Caracteres japoneses de ancho medio: aparecen solo cuando una tilde se dano.
_KATAKANA = re.compile(r"[｡-ﾟ]")


def arreglar_mojibake(v):
    """Repara las tildes danadas del exporte de Zoho: 'Bogotﾃ｡' -> 'Bogotá'.

    El CRM guardo el texto en UTF-8 pero en algun paso se leyo como Shift-JIS
    (codificacion japonesa), por eso "á" se convirtio en "ﾃ｡". Si el texto tiene
    esos caracteres, se deshace el error: se vuelve a convertir a bytes con la
    codificacion japonesa (cp932) y se lee como UTF-8. Si el texto esta bien,
    se devuelve igual.
    """
    if not isinstance(v, str) or not _KATAKANA.search(v):
        return v
    try:
        return v.encode("cp932").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return v


def sin_tildes(s: str) -> str:
    """Quita tildes y dieresis: 'Medellín' -> 'Medellin', 'Itagüí' -> 'Itagui'."""
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def clave(v) -> str:
    """Convierte un texto a una forma estandar para COMPARAR, no para mostrar.

    'BOGOTÁ  D.C.', 'Bogota d.c.' y 'Bogotﾃ｡ D.C.' dan todas 'bogota d.c.':
    arregla tildes danadas, quita tildes, pasa a minusculas y deja un solo
    espacio entre palabras. Se usa para buscar columnas por nombre y para
    detectar valores que son el mismo aunque esten escritos distinto.
    """
    if vacio(v):
        return ""
    return re.sub(r"\s+", " ", sin_tildes(str(arreglar_mojibake(v))).lower()).strip()


def limpiar_texto(v):
    """Limpia un texto para MOSTRARLO: arregla tildes, quita espacios sobrantes.

    A diferencia de clave(), conserva mayusculas y tildes. Devuelve None si la
    celda esta vacia, para que pandas la trate como dato faltante.
    """
    if vacio(v):
        return None
    return re.sub(r"\s+", " ", str(arreglar_mojibake(v))).strip()


def unificar_variantes(serie: pd.Series) -> pd.Series:
    """Unifica una columna cuyos valores estan escritos de varias formas.

    Ejemplo: 'Tecnologia' (35) y 'Tecnología' (2) son el mismo sector. La funcion
    agrupa los valores que tienen la misma clave() y a todos les pone una sola
    escritura: la que tiene tildes si existe; si no, la mas frecuente.
    Sirve para cualquier columna de texto (sector, region, tamano...), sin tener
    que escribir a mano la lista de variantes.
    """
    limpio = serie.map(limpiar_texto)
    conteo = limpio.dropna().value_counts()
    elegido: dict[str, str] = {}
    for texto, n in conteo.items():
        k = clave(texto)
        actual = elegido.get(k)
        if actual is None:
            elegido[k] = texto
        else:
            tiene_tilde = texto != sin_tildes(texto)
            actual_tilde = actual != sin_tildes(actual)
            if tiene_tilde and not actual_tilde:
                elegido[k] = texto
    return limpio.map(lambda x: None if vacio(x) else elegido.get(clave(x), x))


# Nombre oficial de las ciudades mas frecuentes, indexado por su clave sin tildes.
CIUDADES = {
    "bogota": "Bogotá", "medellin": "Medellín", "cali": "Cali", "barranquilla": "Barranquilla",
    "envigado": "Envigado", "itagui": "Itagüí", "bucaramanga": "Bucaramanga", "cartagena": "Cartagena",
    "pereira": "Pereira", "manizales": "Manizales", "rionegro": "Rionegro", "sabaneta": "Sabaneta",
    "chia": "Chía", "cucuta": "Cúcuta", "ibague": "Ibagué", "monteria": "Montería", "popayan": "Popayán",
    "tunja": "Tunja", "villavicencio": "Villavicencio", "neiva": "Neiva", "santa marta": "Santa Marta",
    "armenia": "Armenia", "bello": "Bello", "funza": "Funza", "mosquera": "Mosquera", "cajica": "Cajicá",
    "tocancipa": "Tocancipá", "soacha": "Soacha", "zipaquira": "Zipaquirá", "yumbo": "Yumbo",
    "palmira": "Palmira", "la estrella": "La Estrella", "cota": "Cota", "girardota": "Girardota",
    "tulua": "Tuluá", "jamundi": "Jamundí", "sopo": "Sopó", "gachancipa": "Gachancipá",
    "fusagasuga": "Fusagasugá", "facatativa": "Facatativá", "apartado": "Apartadó",
    # Errores de digitación vistos en asistencia y encuestas
    "bigota": "Bogotá", "bogots": "Bogotá", "bogta": "Bogotá", "medellib": "Medellín", "mediellin": "Medellín",
    "medelon": "Medellín", "mede": "Medellín", "medelin": "Medellín", "barranquila": "Barranquilla",
}
# Respuestas que no son una ciudad.
NO_ES_CIUDAD = {"ciudad", "na", "n/a", "no aplica", "ninguna", "x", "-"}


def normalizar_ciudad(v):
    """Lleva cualquier forma de escribir una ciudad a su nombre oficial.

    'BOGOTÁ D.C.', 'Bogota', 'bogotá, d.c.' -> 'Bogotá'. Pasos: 1) clave sin
    tildes, 2) quita 'D.C.', 3) corta en la primera coma, parentesis o guion
    ('Medellín - Antioquia' -> 'medellin'), 4) busca en CIUDADES. Si la ciudad
    no esta en la lista, la devuelve con mayuscula inicial ('PASTO' -> 'Pasto').
    """
    if vacio(v):
        return None
    k = clave(v)
    k = re.sub(r"\bd\.?\s?c\.?\b", "", k)          # Bogota D.C.
    k = re.split(r"[,(/-]", k)[0].strip(" .")
    if not k or k in NO_ES_CIUDAD:
        return None
    return CIUDADES.get(k, limpiar_texto(v).title())


MESES_ES = {"ene": 1, "feb": 2, "mar": 3, "abr": 4, "may": 5, "jun": 6, "jul": 7, "ago": 8,
            "sep": 9, "set": 9, "oct": 10, "nov": 11, "dic": 12}


def parse_fecha(v):
    """Convierte cualquier formato de fecha de las fuentes a una fecha real.

    Formatos que entiende, en este orden:
      - Fecha que Excel ya reconocio como fecha (datetime).
      - Numero de serie de Excel (ej. 46027 = 5-ene-2026).
      - Fecha de las encuestas: 'oct. 27, 2026 10:06:21 a. m.' (mes en espanol, hora AM/PM).
      - ISO: '2026-12-31'.
      - Rango en texto: '17-20/03/2026' -> toma el primer dia (17-mar-2026).
      - Dia/mes/ano: '05/01/2026'. Si el segundo numero es mayor que 12 no puede
        ser un mes, asi que se interpreta como mes/dia: '7/16/2026' -> 16-jul-2026.
    Si nada funciona devuelve NaT (fecha vacia) en vez de fallar.
    """
    if vacio(v):
        return pd.NaT
    if isinstance(v, (pd.Timestamp, datetime, date)):
        return pd.Timestamp(v)
    if isinstance(v, (int, float, np.integer, np.floating)):
        if 20000 < float(v) < 80000:
            return pd.Timestamp("1899-12-30") + pd.Timedelta(days=float(v))
        return pd.NaT
    s = str(v).replace("\xa0", " ").strip().lower()
    m = re.match(r"^([a-z]{3})\.? (\d{1,2}),? (\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))? ?([ap])\.? ?m\.?)?", s)
    if m and m.group(1) in MESES_ES:
        h = int(m.group(4) or 0)
        if m.group(7) == "p" and h < 12:
            h += 12
        if m.group(7) == "a" and h == 12:
            h = 0
        return pd.Timestamp(int(m.group(3)), MESES_ES[m.group(1)], int(m.group(2)),
                            h, int(m.group(5) or 0), int(m.group(6) or 0))
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        return pd.Timestamp(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.match(r"^(\d{1,2})\s*[-–]\s*\d{1,2}\s*/\s*(\d{1,2})\s*/\s*(\d{4})", s)  # rango 17-20/03/2026
    if m:
        return pd.Timestamp(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.match(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", s)
    if m:
        a, b, anio = int(m.group(1)), int(m.group(2)), int(m.group(3))
        dia, mes = (b, a) if (b > 12 and a <= 12) else (a, b)   # 7/16/2026 -> 16 de julio
        try:
            return pd.Timestamp(anio, mes, dia)
        except ValueError:
            return pd.NaT
    return pd.to_datetime(s, dayfirst=True, errors="coerce")


def a_numero(v):
    """Extrae el numero del inicio de una celda: '10 (Promoter)' -> 10, '4' -> 4.

    Las encuestas guardan las calificaciones como texto, a veces con una etiqueta.
    Si la celda no empieza con un numero ('No aplica') devuelve NaN.
    """
    if vacio(v):
        return np.nan
    if isinstance(v, (int, float, np.integer, np.floating)):
        return float(v)
    m = re.match(r"\s*(\d+(?:[.,]\d+)?)", str(v))
    return float(m.group(1).replace(",", ".")) if m else np.nan


def si_no(v):
    """Normaliza respuestas de si/no: 'SI', 'Sí ', 'SÍ, AUTORIZO...' -> 'Sí'; 'NO, ...' -> 'No'.

    Las hojas de asistencia escriben la autorizacion de datos de 8 formas distintas.
    Cualquier otro valor devuelve None (sin dato).
    """
    k = clave(v)
    if not k:
        return None
    if k.startswith("si"):
        return "Sí"
    if k.startswith("no"):
        return "No"
    return None


def categoria_nps(p):
    """Clasifica un puntaje de 0 a 10: 9-10 Promotor, 7-8 Pasivo, 0-6 Detractor."""
    if pd.isna(p):
        return None
    return "Promotor" if p >= 9 else ("Pasivo" if p >= 7 else "Detractor")


def calcular_nps(puntajes: pd.Series):
    """NPS = % de promotores (9-10) menos % de detractores (0-6). Va de -100 a 100.

    Ignora las respuestas sin puntaje. Si no hay ninguna, devuelve NaN (no 0),
    para no confundir "sin datos" con "NPS neutro".
    """
    p = puntajes.dropna()
    if p.empty:
        return np.nan
    return round(100 * ((p >= 9).mean() - (p <= 6).mean()), 1)


# ----------------------------------------------------------------------------
# Registro de calidad de datos (entregable 5)
# ----------------------------------------------------------------------------
class Calidad:
    """Bitacora de calidad de datos: cada regla de limpieza deja aqui una fila.

    Al final se guarda como auxiliares/calidad_datos.csv, que es la base del
    entregable "Diccionario de datos y diagnostico de calidad": que problema se
    encontro, en que fuente, como se resolvio y a cuantos registros afecto.
    """

    def __init__(self):
        self.filas: list[dict] = []

    def log(self, fuente, problema, regla, afectados, detalle=""):
        """Registra un problema encontrado y la regla aplicada para resolverlo."""
        self.filas.append({
            "id": len(self.filas) + 1, "fuente": fuente, "problema": problema,
            "regla_aplicada": regla, "registros_afectados": int(afectados), "detalle": detalle,
        })

    def df(self):
        """Devuelve la bitacora como tabla para guardarla en CSV."""
        return pd.DataFrame(self.filas)


def renombrar(df: pd.DataFrame, mapa: dict[str, str]) -> pd.DataFrame:
    """Cambia los nombres de columna de Zoho por nombres cortos y estables.

    'Estado de la Membresía' -> 'estado_membresia_orig'. La comparacion se hace con
    clave(), asi que funciona aunque el exporte traiga la columna con tildes
    danadas, en mayusculas o con espacios de mas. Las columnas que no estan en
    el mapa se dejan con su nombre original.
    """
    por_clave = {clave(c): c for c in df.columns}
    ren = {}
    for origen, destino in mapa.items():
        c = por_clave.get(clave(origen))
        if c is not None:
            ren[c] = destino
    return df.rename(columns=ren)


# ----------------------------------------------------------------------------
# 1. CRM (afiliacion)
# ----------------------------------------------------------------------------
# Nombre de la columna en el exporte de Zoho -> nombre que usa el modelo.
MAPA_CRM = {
    "ID de registro [anonimizado]": "id_registro_crm",
    "Nombre de Empresa [anonimizado]": "id_empresa",
    "Propietario de Empresa [anonimizado]": "ejecutiva_kam",
    "Tipo de Empresa": "tipo_empresa",
    "Ciudad de facturación": "ciudad_facturacion",
    "Hora de la última actividad": "ultima_actividad_crm",
    "Etiqueta": "etiqueta",
    "Región": "region",
    "Tipo de Compañía": "tipo_compania",
    "Estado": "estado_registro",
    "Fecha de Afiliación": "fecha_afiliacion",
    "Independiente": "independiente",
    "Cantidad de Empleados": "cantidad_empleados",
    "Sector Económico": "sector",
    "Departamento": "departamento",
    "Ciudad": "ciudad",
    "Subsector Económico [anonimizado]": "subsector",
    "Tipo de Membresía": "tipo_membresia_orig",
    "Categoría de Membresía": "categoria_membresia_orig",
    "Tipo de Consultora": "tipo_consultora",
    "% de Mujeres en la Compañía": "pct_mujeres",
    "Fecha de Expiración Afiliación": "fecha_expiracion",
    "Estado de la Membresía": "estado_membresia_orig",
    "Tamaño de la Empresa": "tamano_empresa",
    "Miembro Desde el": "miembro_desde",
    "Vinculado a Comunidades": "vinculado_comunidades",
    "Influenciador": "influenciador",
    "Cantidad Miembros": "cantidad_miembros",
}
# Columnas de Zoho con el numero de personas de la empresa en cada comunidad.
COMUNIDADES = {
    "HR Estratégico": "com_hr_estrategico",
    "Mas que un Salario": "com_mas_que_un_salario",
    "Gente que Crece": "com_gente_que_crece",
    "Talento Aumentado": "com_talento_aumentado",
    "Talento que Elige": "com_talento_que_elige",
    "Mujeres HR": "com_mujeres_hr",
    "Conexión Jurídico y Legal": "com_conexion_juridico_legal",
}


def homologar_membresia(tipo, cat):
    """Separa bien el TIPO (quien se afilia) y la CATEGORIA (nivel) de una membresia.

    Zoho mezcla nombres de la oferta antigua con la actual. En registros viejos el
    tipo trae el nivel pegado y la categoria trae el tipo, por ejemplo:
        tipo='Corporativa Estándar', categoria='Empresas'
    que en realidad significa tipo='Empresa', categoria='Estándar'.

    Reglas:
      - Tipo: Corporativa/Empresa -> Empresa; Consultor... -> Consultoras;
        Personal/Persona Natural/Jovenes -> Persona Natural; Universidad -> Universidades.
      - Categoria: Estándar, Estandar, Estándar Colaborador -> Estándar; Premium; Elite; Plus; Personal.
      - Si la categoria contiene un tipo ('Empresas', 'Consultoras', 'Persona Natural'),
        el nivel se toma del sufijo del tipo antiguo ('... Premium' -> Premium) y se
        marca corregido=True para contarlo en la bitacora de calidad.
    Devuelve (tipo_limpio, categoria_limpia, corregido).
    """
    t, c = clave(tipo), clave(cat)
    tipo_l = None
    if t.startswith("corporativa") or t == "empresa":
        tipo_l = "Empresa"
    elif t.startswith("consultor"):
        tipo_l = "Consultoras"
    elif t.startswith("personal") or t.startswith("persona natural") or t.startswith("jovenes"):
        tipo_l = "Persona Natural"
    elif t.startswith("universidad"):
        tipo_l = "Universidades"

    nivel_en_tipo = "Premium" if "premium" in t else ("Estándar" if "estandar" in t else None)
    cat_l = {"estandar": "Estándar", "estandar colaborador": "Estándar", "corporativa estandar": "Estándar",
             "premium": "Premium", "elite": "Elite", "plus": "Plus", "personal": "Personal"}.get(c)

    corregido = False
    if c in ("empresas", "consultoras", "persona natural"):       # la categoria trae un tipo
        corregido = True
        cat_l = nivel_en_tipo
        if tipo_l is None:
            tipo_l = {"empresas": "Empresa", "consultoras": "Consultoras",
                      "persona natural": "Persona Natural"}[c]
    return tipo_l, cat_l, corregido


def procesar_crm(ruta: Path, cal: Calidad, corte: pd.Timestamp) -> pd.DataFrame:
    """Lee y limpia la base de afiliados del CRM (Zoho). Devuelve todos los registros limpios.

    Pasos, en orden (cada uno deja su fila en la bitacora de calidad):
      1. Renombra columnas y repara las tildes danadas de todas las celdas.
      2. Elimina los 2 registros de prueba (Etiqueta 'Prueba'/'Pruebas').
      3. Ejecutiva vacia o '0' -> 'Sin asignar (cuenta ACTHO)'.
      4. Corrige tipo/categoria de membresia y calcula el nivel 2027
         (Conectar / Crecer / Liderar / Persona Natural).
      5. Normaliza ciudad; si falta, usa la ciudad de facturacion.
      6. Unifica rangos de empleados ('1 - 50' = '1-50') y variantes de texto
         en sector, region, tamano, etc. Los vacios quedan como 'Sin dato'.
      7. Convierte fechas y descarta fechas de afiliacion en el futuro (errores de digitacion).
      8. Estado de membresia: marca 'es_vigente' y senala inconsistencias
         (vigente en el CRM pero con expiracion vencida hace mas de 60 dias).
      9. Comunidades: numero de personas por comunidad y n_comunidades.
     10. Empresas con varios registros: elige un registro principal (el vigente
         o el de expiracion mas reciente) y marca 'es_registro_principal'.
    `corte` es la fecha de referencia para decidir que esta vencido o en el futuro.
    """
    F = "CRM Zoho"
    df = pd.read_excel(ruta, dtype=object)
    df = renombrar(df, {**MAPA_CRM, **COMUNIDADES})

    # Tildes danadas
    antes = df.copy()
    df = df.map(arreglar_mojibake)
    n = int((antes.astype(object).fillna("§") != df.astype(object).fillna("§")).sum().sum())
    cal.log(F, "Tildes dañadas (Bogotﾃ｡, Estﾃ｡ndar...)", "Re-decodificación cp932 → UTF-8 en todas las celdas", n,
            "celdas corregidas")

    # Registros de prueba
    prueba = df["etiqueta"].map(lambda x: clave(x).startswith("prueba"))
    cal.log(F, "Registros de prueba", "Se excluyen los registros con Etiqueta 'Prueba/Pruebas'", prueba.sum(),
            ", ".join(df.loc[prueba, "id_empresa"].astype(str)))
    df = df[~prueba].copy()

    # Ejecutiva
    sin_kam = df["ejecutiva_kam"].map(lambda x: vacio(x) or str(x).strip() == "0")
    df.loc[sin_kam, "ejecutiva_kam"] = "Sin asignar (cuenta ACTHO)"
    cal.log(F, "Ejecutiva vacía o con valor '0'", "Se asigna 'Sin asignar (cuenta ACTHO)'", sin_kam.sum())
    df["ejecutiva_kam"] = df["ejecutiva_kam"].map(limpiar_texto)
    kam_raros = df["ejecutiva_kam"].map(df["ejecutiva_kam"].value_counts()) <= 1
    if kam_raros.any():
        cal.log(F, "Ejecutivas con un solo registro", "Se conservan; revisar si son cuentas reasignadas",
                kam_raros.sum(), ", ".join(sorted(df.loc[kam_raros, "ejecutiva_kam"].unique())))

    # Tipo y categoria de membresia
    hom = df.apply(lambda r: homologar_membresia(r["tipo_membresia_orig"], r["categoria_membresia_orig"]), axis=1)
    df["tipo_membresia"] = [h[0] for h in hom]
    df["categoria_membresia"] = [h[1] for h in hom]
    corr = pd.Series([h[2] for h in hom], index=df.index)
    vig = df["estado_membresia_orig"].isin(ESTADOS_VIGENTES)
    cal.log(F, "Tipo y categoría intercambiados (nombres de la oferta antigua)",
            "Se toma el tipo del nombre antiguo (Corporativa→Empresa, Personal→Persona Natural, Consultor/Vendor→"
            "Consultoras) y el nivel de su sufijo (Estándar/Premium)", corr.sum(),
            f"{int((corr & vig).sum())} de ellos con membresía vigente")
    variantes = df["categoria_membresia_orig"].map(clave).isin(["estandar colaborador", "corporativa estandar"]) | \
        (df["categoria_membresia_orig"].map(lambda x: isinstance(x, str) and x.strip() == "Estandar"))
    cal.log(F, "Categorías duplicadas (Estándar / Estandar / Estándar Colaborador)", "Se unifican en 'Estándar'",
            variantes.sum())
    df["nivel_2027"] = df["categoria_membresia"].map(NIVEL_2027)
    df.loc[df["tipo_membresia"] == "Persona Natural", "nivel_2027"] = NIVEL_2027["Personal"]
    df.loc[df["categoria_membresia"] == "Plus", "nivel_2027"] = "Sin homologar (Plus)"
    df["nivel_2027"] = df["nivel_2027"].fillna("Sin dato")
    df["tipo_membresia"] = df["tipo_membresia"].fillna("Sin dato")
    df["categoria_membresia"] = df["categoria_membresia"].fillna("Sin dato")

    # Ciudad
    ciudad_orig = df["ciudad"].copy()
    df["ciudad"] = df["ciudad"].map(normalizar_ciudad)
    cambio = ciudad_orig.map(limpiar_texto).notna() & (ciudad_orig.map(limpiar_texto) != df["ciudad"])
    cal.log(F, "Ciudades escritas de varias formas (Bogota/Bogotá/BOGOTÁ D.C.)", "Normalización a nombre canónico",
            cambio.sum())
    falta = df["ciudad"].isna() & df["ciudad_facturacion"].map(lambda x: not vacio(x))
    df.loc[falta, "ciudad"] = df.loc[falta, "ciudad_facturacion"].map(normalizar_ciudad)
    cal.log(F, "Ciudad vacía", "Se completa con la ciudad de facturación", falta.sum(),
            f"quedan {int(df['ciudad'].isna().sum())} sin ciudad")
    df["ciudad"] = df["ciudad"].fillna("Sin dato")

    # Empleados
    emp_orig = df["cantidad_empleados"].map(limpiar_texto)
    df["cantidad_empleados"] = emp_orig.map(lambda x: None if vacio(x) else re.sub(r"\s*-\s*", "-", x))
    cal.log(F, "Rangos de empleados con espacios distintos ('1 - 50' vs '1-50')", "Se quitan los espacios",
            (emp_orig.notna() & (emp_orig != df["cantidad_empleados"])).sum())

    # Variantes de texto en dimensiones
    for col in ["sector", "subsector", "tipo_empresa", "region", "departamento", "tamano_empresa",
                "tipo_compania", "independiente", "tipo_consultora"]:
        if col in df:
            orig = df[col].map(limpiar_texto)
            df[col] = unificar_variantes(df[col])
            n = int((orig.notna() & (orig != df[col])).sum())
            if n:
                cal.log(F, f"Variantes de escritura en '{col}'", "Se unifican por texto sin tildes/mayúsculas", n)
    cal.log(F, "Registros sin tipo de compañía", "Se marcan como 'Sin dato'", df["tipo_compania"].isna().sum())
    for col in ["sector", "tipo_compania", "tamano_empresa", "cantidad_empleados", "region", "tipo_empresa"]:
        df[col] = df[col].fillna("Sin dato")

    # Fechas
    for col in ["fecha_afiliacion", "fecha_expiracion", "miembro_desde", "ultima_actividad_crm"]:
        df[col] = df[col].map(parse_fecha)
    for col in ["fecha_afiliacion", "miembro_desde"]:
        futura = df[col] > corte
        if futura.any():
            cal.log(F, f"'{col}' en el futuro (error de digitación)", "Se deja vacía", futura.sum(),
                    ", ".join(df.loc[futura, col].dt.strftime("%Y-%m-%d")))
            df.loc[futura, col] = pd.NaT

    # Estado de la membresia
    df["estado_membresia"] = df["estado_membresia_orig"].map(limpiar_texto)
    sin_estado = df["estado_membresia"].isna()
    df.loc[sin_estado & (df["fecha_expiracion"] >= corte), "estado_membresia"] = "Sin estado (vigente por fecha)"
    df.loc[sin_estado & (df["fecha_expiracion"] < corte), "estado_membresia"] = "Sin estado (vencida por fecha)"
    df["estado_membresia"] = df["estado_membresia"].fillna("Sin dato")
    cal.log(F, "Registros sin estado de membresía",
            "Se infiere con la fecha de expiración; no se cuentan como afiliados activos", sin_estado.sum(),
            df.loc[sin_estado, "estado_membresia"].value_counts().to_dict().__str__())
    df["es_vigente"] = df["estado_membresia"].isin(ESTADOS_VIGENTES)
    inconsist = df["es_vigente"] & (df["fecha_expiracion"] < corte - pd.Timedelta(days=60))
    cal.log(F, "Membresía vigente con expiración vencida hace más de 60 días",
            "Se conserva el estado del CRM; se marca para revisión (columna alerta_estado)", inconsist.sum())
    df["alerta_estado"] = np.where(inconsist, "Vigente en CRM pero expiración vencida", None)

    # Comunidades
    for col in COMUNIDADES.values():
        if col in df:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0).astype(int)
    vacias = [c for c in COMUNIDADES.values() if c in df and df[c].sum() == 0]
    cal.log(F, "Columnas de comunidades vacías", "Se conservan con 0 (no hay información)", len(vacias),
            ", ".join(vacias))
    cols_com = [c for c in COMUNIDADES.values() if c in df]
    df["n_comunidades"] = (df[cols_com] > 0).sum(axis=1)
    df["vinculado_comunidades"] = df["vinculado_comunidades"].map(lambda x: str(x).lower() in ("true", "1", "si", "sí"))

    # Duplicados por empresa: elegir registro principal
    df["id_empresa"] = df["id_empresa"].map(lambda x: str(x).strip().upper() if not vacio(x) else None)
    df = df.sort_values(["id_empresa", "es_vigente", "fecha_expiracion", "ultima_actividad_crm"],
                        ascending=[True, False, False, False], na_position="last")
    df["registros_en_crm"] = df.groupby("id_empresa")["id_empresa"].transform("size")
    df["es_registro_principal"] = ~df.duplicated("id_empresa")
    dup = df["registros_en_crm"] > 1
    cal.log(F, "Empresa con varios registros en el CRM (equivalente a NIT repetido)",
            "Se conserva un registro principal por empresa: el vigente o el de expiración más reciente; "
            "el historial queda en crm_registros.csv", (~df["es_registro_principal"]).sum(),
            f"{df.loc[dup, 'id_empresa'].nunique()} empresas afectadas")
    return df.reset_index(drop=True)


# ----------------------------------------------------------------------------
# 2. Asistencia (participacion)
# ----------------------------------------------------------------------------
def formato_evento(nombre: str) -> str:
    """Deduce el formato del evento a partir de su nombre.

    'Webinar: ...' o 'Live: ...' -> Webinar; 'Foro ...' -> Foro; 'Taller' o
    'Sesiones de trabajo' -> Taller; Semana del Talento, HR Global Day y
    'De la norma a la estrategia' -> Evento grande; 'Conferencia' -> Conferencia;
    el resto (HR Detox, Leader Talks...) -> Experiencia.
    """
    k = clave(nombre)
    if k.startswith("webinar") or k.startswith("live"):
        return "Webinar"
    if "foro" in k:
        return "Foro"
    if "taller" in k or "sesiones de trabajo" in k:
        return "Taller"
    if "semana del talento" in k or "global day" in k or "de la norma a la estrategia" in k:
        return "Evento grande"
    if "conferencia" in k:
        return "Conferencia"
    return "Experiencia"


def leer_homologacion(xl: pd.ExcelFile, cal: Calidad) -> pd.DataFrame:
    """Construye la tabla de eventos (dim_evento) desde la hoja 'HOMOLOGACION OFERTA 2027'.

    Esa hoja, validada por ACTHO, dice para cada uno de los 34 eventos: en que
    hoja estan sus inscritos, su fecha, su linea 2027, su experiencia y su
    modalidad. Ademas:
      - Si el nombre trae un rango ('(17 al 20 de marzo)'), separa fecha_inicio y fecha_fin.
      - Calcula formato (Webinar, Foro...), ciudad del evento (si el nombre dice
        Bogota o Medellin) y mes.
      - Si la experiencia esta vacia, usa la linea.
    """
    hoja = next(s for s in xl.sheet_names if clave(s).startswith("homologacion"))
    raw = xl.parse(hoja, header=None, dtype=object)
    fila = next(i for i in range(len(raw)) if any(clave(x) == "hoja de origen" for x in raw.iloc[i]))
    h = raw.iloc[fila + 1:].copy()
    h.columns = [clave(x) for x in raw.iloc[fila]]
    h = h[h.iloc[:, 0].map(lambda x: isinstance(x, (int, float, np.integer, np.floating)) and not vacio(x))]
    ev = pd.DataFrame({
        "id_evento": h.iloc[:, 0].astype(int).values,
        "hoja_origen": h["hoja de origen"].map(lambda x: str(x).strip()).values,
        "fecha_inicio": h["fecha"].map(parse_fecha).values,
        "nombre_evento": h["nombre del evento"].map(limpiar_texto).values,
        "linea_2027": h["linea oferta 2027"].map(limpiar_texto).values,
        "experiencia": h["experiencia / detalle"].map(limpiar_texto).values,
        "modalidad": h["modalidad (inferida)"].map(limpiar_texto).values,
    })
    ev["experiencia"] = ev["experiencia"].fillna(ev["linea_2027"])
    ev["fecha_fin"] = ev["fecha_inicio"]
    for i, r in ev.iterrows():          # "(17 al 20 de marzo)", "(28 y 29 de julio)"
        m = re.search(r"\((\d{1,2}) (?:al|y) (\d{1,2}) de ([a-z]+)\)", clave(r["nombre_evento"]))
        if m:
            mes = MESES_ES.get(m.group(3)[:3])
            if mes:
                ev.at[i, "fecha_inicio"] = pd.Timestamp(r["fecha_inicio"].year, mes, int(m.group(1)))
                ev.at[i, "fecha_fin"] = pd.Timestamp(r["fecha_inicio"].year, mes, int(m.group(2)))
    ev["formato"] = ev["nombre_evento"].map(formato_evento)
    ev["ciudad_evento"] = ev["nombre_evento"].map(
        lambda n: "Medellín" if "medellin" in clave(n) else ("Bogotá" if "bogota" in clave(n) else None))
    ev["mes"] = ev["fecha_inicio"].dt.to_period("M").astype(str)
    cal.log("Asistencia", "Fechas en formatos mezclados (d/m, m/d, rangos en texto)",
            "Se usa la fecha homologada por ACTHO; los rangos se separan en fecha_inicio y fecha_fin",
            (ev["fecha_fin"] != ev["fecha_inicio"]).sum(), "eventos de varios días")
    return ev


def procesar_asistencia(ruta: Path, cal: Calidad):
    """Une las 34 hojas de evento en una sola tabla de asistencia (fact_asistencia).

    Cada hoja tiene un formato distinto (13 variantes), asi que en cada una:
      1. Busca la fila de encabezados (la que contiene 'ID_EMPRESA').
      2. Ubica cada columna por su NOMBRE, no por su posicion (la columna 6 a
         veces es cedula y a veces celular).
      3. Lee una fila por inscrito: empresa, persona, nivel de cargo, costo,
         autorizacion de datos y la columna sin titulo con codigos 1/2.
    Despues: valida el formato EMP-xxxx, asigna 'SIN-EMPRESA' a quien no tiene
    empresa, elimina inscripciones repetidas (misma persona, mismo evento) y
    agrega la fecha del evento.

    Al final compara con la hoja GENERAL para documentar cuantas asistencias
    dejaban por fuera sus formulas (GENERAL no se usa para calcular nada).
    Devuelve (dim_evento, fact_asistencia).
    """
    F = "Asistencia"
    xl = pd.ExcelFile(ruta)
    eventos = leer_homologacion(xl, cal)
    filas, formatos = [], set()
    for _, ev in eventos.iterrows():
        if ev["hoja_origen"] not in xl.sheet_names:
            cal.log(F, "Hoja de evento no encontrada", "Se omite", 0, ev["hoja_origen"])
            continue
        raw = xl.parse(ev["hoja_origen"], header=None, dtype=object)
        if raw.empty:
            cal.log(F, "Hoja de evento vacía", "El evento queda sin asistentes", 0,
                    f"{ev['hoja_origen']} (evento {ev['id_evento']})")
            continue
        fila = next(i for i in range(min(10, len(raw)))
                    if any("id_empresa" in clave(x) for x in raw.iloc[i]))
        hdr = [clave(x) for x in raw.iloc[fila]]
        formatos.add(tuple(hdr))
        col = {}
        for i, h in enumerate(hdr):
            if "id_empresa" in h:
                col["id_empresa"] = i
            elif "id_persona" in h:
                col["id_persona"] = i
            elif "nivel de cargo" in h:
                col["nivel_cargo"] = i
            elif h.startswith("costo"):
                col["costo"] = i
            elif any(p in h for p in ("autorizacion datos", "proteccion de datos", "tratamiento de datos")):
                col.setdefault("autoriza_datos", i)
            elif h.startswith("estado de registro"):
                col["registro_ubicacion"] = i
            elif h.startswith("ciudad"):
                col["ciudad"] = i
        d = raw.iloc[fila + 1:]
        for _, r in d.iterrows():
            emp, per = r.iloc[col["id_empresa"]], r.iloc[col["id_persona"]]
            if vacio(emp) and vacio(per):
                continue
            filas.append({
                "id_evento": ev["id_evento"],
                "id_empresa": str(emp).strip().upper() if not vacio(emp) else None,
                "id_persona": str(per).strip().upper() if not vacio(per) else None,
                "nivel_cargo": limpiar_texto(r.iloc[col["nivel_cargo"]]) if "nivel_cargo" in col else None,
                "costo": limpiar_texto(r.iloc[col["costo"]]) if "costo" in col else None,
                "autoriza_datos": si_no(r.iloc[col["autoriza_datos"]]) if "autoriza_datos" in col else None,
                "ciudad_asistente": normalizar_ciudad(r.iloc[col["ciudad"]]) if "ciudad" in col else None,
                "codigo_sin_titulo": a_numero(r.iloc[0]),
            })
    a = pd.DataFrame(filas)
    cal.log(F, "Cada hoja de evento tiene su propio formato",
            "Se detecta la fila de encabezado y cada columna por nombre, no por posición", len(formatos),
            f"{len(formatos)} formatos de encabezado distintos en {a['id_evento'].nunique()} hojas")
    cal.log(F, "Columna sin título con códigos 1 y 2", "Se conserva como 'codigo_sin_titulo' (significado por confirmar con ACTHO)",
            a["codigo_sin_titulo"].notna().sum())

    patron = re.compile(r"^EMP-\d{4}$")
    malos = a["id_empresa"].notna() & ~a["id_empresa"].map(lambda x: bool(patron.match(str(x))))
    cal.log(F, "Código de empresa con formato inválido", "Se revisan manualmente", malos.sum())
    sin_emp = a["id_empresa"].isna()
    a.loc[sin_emp, "id_empresa"] = "SIN-EMPRESA"
    cal.log(F, "Asistentes sin empresa", "Se asignan a 'SIN-EMPRESA'", sin_emp.sum())

    n0 = len(a)
    a = a.drop_duplicates(["id_evento", "id_persona"])
    cal.log(F, "Persona inscrita dos veces en el mismo evento", "Se deja una sola asistencia", n0 - len(a))
    a["nivel_cargo"] = a["nivel_cargo"].fillna("Sin dato")
    a = a.merge(eventos[["id_evento", "fecha_inicio"]].rename(columns={"fecha_inicio": "fecha_evento"}), on="id_evento")
    a.insert(0, "id_asistencia", range(1, len(a) + 1))

    # Validacion contra la hoja GENERAL
    hoja_gen = next((s for s in xl.sheet_names if clave(s).startswith("general")), None)
    if hoja_gen:
        g = xl.parse(hoja_gen, header=None, dtype=object)
        fila = next(i for i in range(len(g)) if any(clave(x).startswith("id_empresa (antes nit)") for x in g.iloc[i]))
        cols = [i for i, x in enumerate(g.iloc[fila]) if clave(x).startswith("asistencia")]
        cuerpo = g.iloc[fila + 1:]
        cuerpo = cuerpo[cuerpo.iloc[:, 0].map(lambda x: not vacio(x))]    # sin fila de totales
        ids = cuerpo.iloc[:, 0].astype(str).str.strip().str.upper().drop_duplicates()
        total_gen = int(cuerpo[cols].apply(pd.to_numeric, errors="coerce").sum().sum())
        total_real = int(a["id_empresa"].isin(set(ids)).sum())
        cal.log(F, "Fórmulas de la hoja GENERAL no cubren todos los inscritos",
                "Se cuentan las asistencias directamente en cada hoja de evento; GENERAL no se usa",
                total_real - total_gen,
                f"GENERAL reporta {total_gen} asistencias; contando en las hojas, las mismas {len(ids)} empresas suman {total_real}")
    return eventos, a


# ----------------------------------------------------------------------------
# 3. Encuestas (satisfaccion)
# ----------------------------------------------------------------------------
# Catalogo de temas: los de la pregunta 18 de la encuesta post-evento mas otros
# frecuentes en texto libre. Cada tema tiene un patron de palabras clave (sin
# tildes, en minuscula). Para afinar la clasificacion basta con agregar palabras aqui.
TEMAS = {
    "Legislación laboral y reforma laboral": r"reforma|legislac|normativ|\bley\b|juridic|derecho laboral|decreto|legal"
                                             r"|fuero|despid|horas extra|smlv|salario minimo|cambios laborales|contrat",
    "Nómina, compensación y beneficios": r"nomina|compensac|salari|beneficio|retencion en la fuente",
    "Inteligencia artificial aplicada a talento humano": r"inteligencia artificial|\bia\b|tecnolog|digital|automatiz",
    "Liderazgo y desarrollo de líderes": r"lideraz|\blider",
    "Cultura organizacional y gestión del cambio": r"cultura|\bcambio|transformacion|comunica|desaprender",
    "Bienestar y salud mental en el trabajo": r"bienestar|salud mental|felicidad|estres|psicosocial|presion"
                                              r"|conciliacion|vida y trabajo",
    "Acoso laboral y sexual": r"acoso",
    "Seguridad y salud en el trabajo (SST)": r"\bsst\b|seguridad y salud|sg-sst",
    "Atracción, selección y marca empleadora": r"seleccion|atraccion|reclutamiento|marca empleadora|perfiles de cargo",
    "Aprendizaje, formación y desarrollo": r"formacion|aprendizaje|capacitacion|competencias|habilidades"
                                           r"|plan de carrera|sucesion",
    "Experiencia del colaborador y retención": r"experiencia del colaborador|fideliza|rotacion|retencion del talento",
    "Gestión del desempeño": r"desempeno|evaluacion de",
    "Analítica de personas y datos en TH": r"analitica|people analytics|indicador|\bdatos\b|medicion",
    "Relaciones laborales y sindicales": r"sindica|negociacion colectiva|relaciones laborales",
    "Pensiones y seguridad social": r"pension|seguridad social",
    "Diversidad e inclusión": r"diversidad|inclusion|equidad|genero",
}
# Respuestas que no piden ningun tema y se descartan.
NO_INFORMATIVO = {"", ".", "-", "n/a", "na", "no", "si", "ninguno", "ninguna", "ok", "todos", "excelente", "nada",
                  "no aplica"}
# Comentarios de felicitacion ('Excelente espacio', 'Muy interesante'): no son temas.
ELOGIO = re.compile(r"^(excelente|buen|muy |gracias|me gusto|interesante|estoy de acuerdo|creo que)")


def clasificar_temas(texto) -> list[str]:
    """Clasifica una respuesta de texto libre en uno o varios temas del catalogo TEMAS.

    'Fueros de estabilidad laboral' -> ['Legislación laboral y reforma laboral'].
    Una respuesta puede caer en varios temas. Devuelve lista vacia si la
    respuesta no aporta nada ('.', 'Ninguno') o es solo un elogio; y
    ['Otro / sin clasificar'] si pide algo que no esta en el catalogo.
    """
    k = clave(texto)
    if k in NO_INFORMATIVO or len(k) < 3:
        return []
    temas = [t for t, p in TEMAS.items() if re.search(p, k)]
    if not temas and ELOGIO.match(k):
        return []                                   # es un comentario, no un tema pedido
    return temas or ["Otro / sin clasificar"]


def leer_respuestas(ruta: Path):
    """Lee la hoja 'Responses' de un exporte de encuesta.

    Busca la fila de encabezados (la que contiene 'Respuesta iniciada'), devuelve
    la lista de encabezados (las preguntas) y los datos con columnas numeradas
    0, 1, 2... Elimina las filas completamente vacias.
    """
    raw = pd.read_excel(ruta, sheet_name="Responses", header=None, dtype=object)
    fila = next(i for i in range(min(5, len(raw))) if any(clave(x) == "respuesta iniciada" for x in raw.iloc[i]))
    hdr = ["" if vacio(x) else str(x) for x in raw.iloc[fila]]
    datos = raw.iloc[fila + 1:].reset_index(drop=True)
    datos.columns = range(datos.shape[1])
    datos = datos[~datos.apply(lambda r: all(vacio(v) for v in r), axis=1)].reset_index(drop=True)
    return hdr, datos


def buscar(hdr, patron) -> list[int]:
    """Posiciones de TODAS las columnas cuyo encabezado cumple el patron.

    Ej.: buscar(hdr, r'^15\\. ') -> las columnas de la pregunta 15 (una por aspecto).
    Asi el script no depende de la posicion de las preguntas en el formulario.
    """
    return [i for i, h in enumerate(hdr) if re.search(patron, clave(h))]


def uno(hdr, patron):
    """Posicion de la PRIMERA columna que cumple el patron, o None si no existe."""
    idx = buscar(hdr, patron)
    return idx[0] if idx else None


def valor(r, i):
    """Valor de la columna i de la fila r; None si la columna no existe en el formulario.

    Evita que el script falle si un formulario futuro elimina una pregunta.
    """
    return None if i is None else r[i]


def nombre_aspecto(h: str) -> str:
    """Saca un nombre corto de aspecto a partir del texto de la pregunta.

    Encuesta post-evento: toma lo que esta entre corchetes, antes del guion:
      '15. Califica ... [Expositor(es) - Dominio del tema]' -> 'Expositor(es)'.
    Encuestas presencial/virtual: usa palabras clave de la pregunta:
      '¿Cómo calificarías la locación...?' -> 'Locación'.
    """
    m = re.search(r"\[(.+?)\]", h)
    if m:
        return m.group(1).split(" - ")[0].strip()
    k = clave(h)
    for p, n in [("locacion", "Locación"), ("plataforma", "Plataforma de conexión"),
                 ("convocatoria", "Convocatoria"), ("conferencis", "Conferencistas"),
                 ("relevante", "Relevancia de los temas")]:
        if p in k:
            return n
    return limpiar_texto(h)


def procesar_encuestas(rutas: dict, cal: Calidad):
    """Une las tres encuestas de eventos en un formato comun.

    Fuentes (cada una con preguntas distintas):
      - Post-evento (desde oct-2026): satisfaccion general 1-5, NPS 0-10,
        aspectos 1-5, comentarios y temas marcados (pregunta 18).
      - Eventos presenciales y eventos virtuales (2025-2026): 4 aspectos 1-5 y
        una pregunta abierta de temas.

    Devuelve tres tablas:
      - fact_encuesta: una fila por respuesta. 'satisfaccion_indice' usa la
        satisfaccion general si existe; si no, el promedio de los aspectos, para
        poder comparar las tres encuestas en una sola escala de 1 a 5.
      - fact_encuesta_aspecto: una fila por respuesta y aspecto calificado.
      - fact_tema_interes: una fila por respuesta y tema (marcado o clasificado
        desde texto libre con clasificar_temas()).
    Las respuestas sin empresa quedan como 'SIN-EMPRESA' y se separan por ano
    porque los formularios de 2025 se siguieron usando en 2026.
    """
    F = "Encuestas"
    resp, aspectos, temas = [], [], []

    # --- Encuesta post-evento (desde oct-2026, con NPS) ---
    hdr, d = leer_respuestas(rutas["enc_post"])
    c = {k: uno(hdr, p) for k, p in {
        "id": r"^id de respuesta", "fecha": r"^respuesta completada", "persona": r"^1\. nombre",
        "empresa": r"^4\. empresa", "cargo": r"^5\. cargo", "ciudad": r"^6\. ciudad", "afiliado": r"^7\. ",
        "interes": r"^8\. ", "modalidad": r"^12\. ", "sat": r"^13\. ", "nps": r"^14\. ", "gusto": r"^16\. ",
        "mejora": r"^17\. ", "novedades": r"^quiero recibir", "en_crm": r"^empresa_en_crm",
        "metodo": r"^metodo_asignacion"}.items()}
    asp_cols = [i for i in buscar(hdr, r"^15\. ") if "[" in hdr[i]]
    tema_cols = [i for i in buscar(hdr, r"^18\. ") if "[" in hdr[i]]
    tema_resumen = [i for i in buscar(hdr, r"^18\. ") if "[" not in hdr[i]]
    for _, r in d.iterrows():
        rid = str(r[c["id"]]).strip()
        califs = []
        for i in asp_cols:
            v = a_numero(r[i])
            if not np.isnan(v):
                califs.append(v)
                aspectos.append({"id_respuesta": rid, "aspecto": nombre_aspecto(hdr[i]), "calificacion": v,
                                 "modalidad_aspecto": "Virtual" if "virtual" in clave(hdr[i]) else "Presencial"})
        for i in tema_cols:
            v = limpiar_texto(r[i])
            if v:
                t = re.search(r"\[(.+?)\]", hdr[i]).group(1).strip()
                if clave(t).startswith("otro"):
                    t = "Otro: " + re.sub(r"^otro,?\s*¿?cu[aá]l\?\s*-\s*", "", v, flags=re.I)
                temas.append({"id_respuesta": rid, "tema": t, "origen": "Selección en encuesta", "texto": v})
        resp.append({
            "id_respuesta": rid, "fuente": "Post-evento (con NPS)", "fecha_respuesta": parse_fecha(r[c["fecha"]]),
            "id_persona": limpiar_texto(valor(r, c["persona"])), "id_empresa": limpiar_texto(valor(r, c["empresa"])),
            "nivel_cargo": limpiar_texto(valor(r, c["cargo"])), "ciudad": normalizar_ciudad(valor(r, c["ciudad"])),
            "afiliado_declarado": si_no(valor(r, c["afiliado"])) or (
                "No" if "no soy" in clave(valor(r, c["afiliado"])) else None),
            "interes_afiliarse": limpiar_texto(valor(r, c["interes"])),
            "modalidad": limpiar_texto(valor(r, c["modalidad"])),
            "satisfaccion_general": a_numero(valor(r, c["sat"])), "nps_puntaje": a_numero(valor(r, c["nps"])),
            "promedio_aspectos": np.mean(califs) if califs else np.nan,
            "comentario_positivo": limpiar_texto(valor(r, c["gusto"])),
            "comentario_mejora": limpiar_texto(valor(r, c["mejora"])),
            "temas_texto": limpiar_texto(r[tema_resumen[0]]) if tema_resumen else None,
            "acepta_novedades": si_no(valor(r, c["novedades"])),
            "empresa_en_crm_encuesta": limpiar_texto(valor(r, c["en_crm"])),
            "metodo_asignacion_empresa": limpiar_texto(valor(r, c["metodo"])),
        })

    # --- Encuestas presencial / virtual (2025-2026, escala 1-5) ---
    for k, fuente, modalidad in [("enc_pres", "Eventos presenciales", "Presencial"),
                                 ("enc_virt", "Eventos virtuales", "Virtual")]:
        hdr, d = leer_respuestas(rutas[k])
        c = {kk: uno(hdr, p) for kk, p in {
            "id": r"^id de respuesta", "fecha": r"^respuesta completada", "persona": r"^nombre completo",
            "empresa": r"^empresa \[", "ciudad": r"^ciudad", "temario": r"temarios",
            "novedades": r"recibir actualizaciones", "en_crm": r"^empresa_en_crm",
            "metodo": r"^metodo_asignacion"}.items()}
        asp_cols = buscar(hdr, r"calificarias|satisfecho|parecio la calidad|relevante")
        for _, r in d.iterrows():
            rid = str(r[c["id"]]).strip()
            califs = []
            for i in asp_cols:
                v = a_numero(r[i])
                if not np.isnan(v):
                    califs.append(v)
                    aspectos.append({"id_respuesta": rid, "aspecto": nombre_aspecto(hdr[i]), "calificacion": v,
                                     "modalidad_aspecto": modalidad})
            texto = limpiar_texto(valor(r, c["temario"]))
            for t in clasificar_temas(texto):
                temas.append({"id_respuesta": rid, "tema": t, "origen": "Texto libre (palabras clave)", "texto": texto})
            resp.append({
                "id_respuesta": rid, "fuente": fuente, "fecha_respuesta": parse_fecha(r[c["fecha"]]),
                "id_persona": limpiar_texto(valor(r, c["persona"])),
                "id_empresa": limpiar_texto(valor(r, c["empresa"])), "nivel_cargo": None,
                "ciudad": normalizar_ciudad(valor(r, c["ciudad"])), "afiliado_declarado": None,
                "interes_afiliarse": None, "modalidad": modalidad, "satisfaccion_general": np.nan,
                "nps_puntaje": np.nan, "promedio_aspectos": np.mean(califs) if califs else np.nan,
                "comentario_positivo": None, "comentario_mejora": None, "temas_texto": texto,
                "acepta_novedades": si_no(valor(r, c["novedades"])),
                "empresa_en_crm_encuesta": limpiar_texto(valor(r, c["en_crm"])),
                "metodo_asignacion_empresa": limpiar_texto(valor(r, c["metodo"])),
            })

    e = pd.DataFrame(resp)
    e["anio"] = e["fecha_respuesta"].dt.year
    e["satisfaccion_indice"] = e["satisfaccion_general"].fillna(e["promedio_aspectos"]).round(2)
    e["nps_categoria"] = e["nps_puntaje"].map(categoria_nps)
    e["nivel_cargo"] = e["nivel_cargo"].fillna("Sin dato")
    sin_emp = e["id_empresa"].isna()
    cal.log(F, "Encuestas sin identificador de empresa",
            "Se conservan con 'SIN-EMPRESA'; cuentan para satisfacción por evento pero no por afiliado",
            sin_emp.sum(), e.loc[sin_emp, "fuente"].value_counts().to_dict().__str__())
    e.loc[sin_emp, "id_empresa"] = "SIN-EMPRESA"
    nombre = e["metodo_asignacion_empresa"].map(clave).isin(["nombre de empresa", "dominio del correo"])
    cal.log(F, "Empresa asignada por nombre o dominio del correo (cruce no exacto)",
            "Se conserva el método en 'metodo_asignacion_empresa' para filtrar si se quiere solo cruce exacto",
            nombre.sum())
    cal.log(F, "Formularios 2025 reutilizados en 2026 con el mismo nombre",
            "Se separa por año de la respuesta (columna 'anio')", (e["anio"] == 2025).sum(), "respuestas de 2025")
    return e, pd.DataFrame(aspectos), pd.DataFrame(temas)


def inferir_eventos(enc: pd.DataFrame, eventos: pd.DataFrame, cal: Calidad) -> pd.DataFrame:
    """Adivina a que evento corresponde cada respuesta de encuesta (no lo dicen).

    Para cada respuesta:
      1. Candidatos: eventos que empezaron antes de la respuesta y terminaron
         hace como maximo VENTANA_ENCUESTA (7) dias.
      2. Filtra por modalidad compatible (encuesta presencial -> evento
         presencial o hibrido; virtual -> virtual o hibrido).
      3. Se queda con el evento mas reciente.
      4. Si hay empate (dos eventos el mismo dia, ej. 27-oct Medellin y Bogota),
         desempata con la ciudad de quien responde; si no se puede, lo marca ambiguo.
    Agrega id_evento, metodo_evento (como se decidio) y dias_desde_evento.
    Las respuestas de 2025 quedan sin evento porque solo hay eventos de 2026.
    """
    compatibles = {"Presencial": {"Presencial", "Híbrido"}, "Virtual": {"Virtual", "Híbrido"}}
    ids, metodos, dias = [], [], []
    for _, r in enc.iterrows():
        f = r["fecha_respuesta"]
        if pd.isna(f):
            ids.append(None); metodos.append("Sin fecha"); dias.append(np.nan)
            continue
        f = f.normalize()
        cand = eventos[(eventos["fecha_inicio"] <= f) &
                       (f <= eventos["fecha_fin"] + pd.Timedelta(days=VENTANA_ENCUESTA))]
        mod = compatibles.get(r["modalidad"])
        if mod:
            cand = cand[cand["modalidad"].isin(mod)]
        if cand.empty:
            ids.append(None); metodos.append("Sin evento en la ventana de fechas"); dias.append(np.nan)
            continue
        cand = cand[cand["fecha_fin"] == cand["fecha_fin"].max()]
        metodo = "Fecha"
        if len(cand) > 1:
            por_ciudad = cand[cand["ciudad_evento"] == r["ciudad"]]
            if len(por_ciudad) == 1:
                cand, metodo = por_ciudad, "Fecha + ciudad"
            else:
                metodo = "Fecha (ambiguo: varios eventos el mismo día)"
        ev = cand.iloc[0]
        ids.append(int(ev["id_evento"])); metodos.append(metodo)
        dias.append((f - ev["fecha_fin"]).days)
    enc = enc.copy()
    enc["id_evento"] = pd.array(ids, dtype="Int64")
    enc["metodo_evento"] = metodos
    enc["dias_desde_evento"] = dias
    sin = enc["id_evento"].isna() & (enc["anio"] == 2026)
    cal.log("Encuestas", "Las encuestas no dicen a qué evento corresponden",
            f"Se infiere el evento 2026 por fecha (hasta {VENTANA_ENCUESTA} días después) y modalidad; "
            "si hay empate se usa la ciudad", enc["id_evento"].notna().sum(),
            f"{int(sin.sum())} respuestas de 2026 sin evento identificable; "
            f"{int(enc['metodo_evento'].str.contains('ambiguo').sum())} ambiguas")
    return enc


def preparar_nps_actho(ruta: Path, cal: Calidad) -> pd.DataFrame:
    """Prepara fact_nps_actho desde la encuesta de relacion a 90 dias.

    Hoy la encuesta no tiene respuestas, asi que la tabla sale vacia pero con
    todas sus columnas (NPS de ACTHO, intencion de renovar, calificacion de la
    bienvenida y del acompanamiento...). Cuando lleguen respuestas, basta con
    reemplazar el Excel y correr el script: el tablero las muestra sin cambios.
    Limitacion: la encuesta pide el nombre de la empresa escrito a mano, no su
    codigo, por eso id_empresa queda vacio (va en recomendaciones de captura).
    """
    hdr, d = leer_respuestas(ruta)
    cols = ["id_respuesta", "fecha_respuesta", "nombre_empresa_texto", "id_empresa", "cargo", "nps_puntaje",
            "nps_categoria", "razon_calificacion", "expectativas_cumplidas", "calif_bienvenida",
            "calif_acompanamiento", "intencion_renovar", "quiere_contacto"]
    c = {k: uno(hdr, p) for k, p in {
        "id": r"^id de respuesta", "fecha": r"^respuesta completada", "empresa": r"^nombre de la empresa",
        "cargo": r"^cargo", "nps": r"^1\.1\.", "razon": r"^1\.2\.", "expect": r"^2\.2\.", "bienv": r"^5\.1\.",
        "acomp": r"^5\.2\.", "renovar": r"^6\.1\.", "contacto": r"^6\.2\."}.items()}
    filas = []
    for _, r in d.iterrows():
        nps = a_numero(valor(r, c["nps"]))
        filas.append({"id_respuesta": valor(r, c["id"]), "fecha_respuesta": parse_fecha(valor(r, c["fecha"])),
                      "nombre_empresa_texto": limpiar_texto(valor(r, c["empresa"])), "id_empresa": None,
                      "cargo": limpiar_texto(valor(r, c["cargo"])), "nps_puntaje": nps,
                      "nps_categoria": categoria_nps(nps), "razon_calificacion": limpiar_texto(valor(r, c["razon"])),
                      "expectativas_cumplidas": limpiar_texto(valor(r, c["expect"])),
                      "calif_bienvenida": a_numero(valor(r, c["bienv"])),
                      "calif_acompanamiento": a_numero(valor(r, c["acomp"])),
                      "intencion_renovar": a_numero(valor(r, c["renovar"])),
                      "quiere_contacto": limpiar_texto(valor(r, c["contacto"]))})
    cal.log("Encuesta 90 días", "Aún no se mide la satisfacción con ACTHO",
            "Se crea la tabla fact_nps_actho con su estructura; se llenará al correr el script con respuestas",
            len(filas), "la encuesta no pide NIT/código de empresa: se recomienda agregarlo")
    return pd.DataFrame(filas, columns=cols)


# ----------------------------------------------------------------------------
# 4. Union: dimensiones y vista 360 por empresa
# ----------------------------------------------------------------------------
def construir_dim_persona(asis: pd.DataFrame, enc: pd.DataFrame) -> pd.DataFrame:
    """Ficha de cada persona (tabla auxiliar, no entra al modelo de Power BI).

    Junta las personas de asistencia y de encuestas. Para cada una:
      - empresa principal: la que mas se repite en sus asistencias (o encuestas);
      - nivel de cargo: el mas reciente que no sea 'Sin dato';
      - numero de asistencias, primera y ultima asistencia, encuestas respondidas.
    """
    a = asis[asis["id_persona"].notna()].sort_values("fecha_evento")
    cargo = (a[a["nivel_cargo"] != "Sin dato"].groupby("id_persona")["nivel_cargo"].last())
    emp = a[a["id_empresa"] != "SIN-EMPRESA"].groupby("id_persona")["id_empresa"].agg(
        lambda s: s.value_counts().index[0])
    base = a.groupby("id_persona").agg(asistencias=("id_evento", "nunique"),
                                        primera_asistencia=("fecha_evento", "min"),
                                        ultima_asistencia=("fecha_evento", "max"))
    e = enc[enc["id_persona"].notna()]
    e_emp = e[e["id_empresa"] != "SIN-EMPRESA"].groupby("id_persona")["id_empresa"].agg(
        lambda s: s.value_counts().index[0])
    e_cargo = e[e["nivel_cargo"] != "Sin dato"].groupby("id_persona")["nivel_cargo"].last()
    ids = sorted(set(a["id_persona"]) | set(e["id_persona"]))
    p = pd.DataFrame(index=pd.Index(ids, name="id_persona"))
    p = p.join(base)
    p["id_empresa"] = emp.reindex(p.index).fillna(e_emp.reindex(p.index)).fillna("SIN-EMPRESA")
    p["nivel_cargo"] = cargo.reindex(p.index).fillna(e_cargo.reindex(p.index)).fillna("Sin dato")
    p["encuestas_respondidas"] = e.groupby("id_persona").size().reindex(p.index).fillna(0).astype(int)
    p["asistencias"] = p["asistencias"].fillna(0).astype(int)
    return p.reset_index()


def construir_dim_empresa(crm: pd.DataFrame, asis: pd.DataFrame, enc: pd.DataFrame) -> pd.DataFrame:
    """Lista unica de empresas: las del CRM y las que solo aparecen en eventos o encuestas.

    - Del CRM toma solo el registro principal de cada empresa (una fila por empresa).
    - Agrega las empresas que asistieron o respondieron encuestas pero no estan
      en el CRM: son los prospectos.
    - Clasifica cada una en 'segmento_relacion': Afiliado vigente, Ex afiliado /
      sin membresia vigente, o No afiliado (prospecto).
    - Rellena los campos vacios de los no afiliados ('No afiliado' / 'Sin dato')
      para que los filtros del tablero no muestren '(En blanco)'.
    """
    principal =crm[crm["es_registro_principal"]].copy()
    cols = ["id_empresa", "id_registro_crm", "registros_en_crm", "ejecutiva_kam", "estado_membresia", "es_vigente",
            "alerta_estado", "tipo_membresia", "categoria_membresia", "nivel_2027", "fecha_afiliacion",
            "miembro_desde", "fecha_expiracion", "tipo_compania", "tipo_empresa", "sector", "subsector",
            "cantidad_empleados", "tamano_empresa", "ciudad", "departamento", "region", "vinculado_comunidades",
            "n_comunidades", *[c for c in COMUNIDADES.values() if c in crm], "influenciador",
            "ultima_actividad_crm"]
    principal = principal[[c for c in cols if c in principal]]
    principal["en_crm"] = True
    otros = (set(asis["id_empresa"]) | set(enc["id_empresa"])) - set(principal["id_empresa"]) - {"SIN-EMPRESA"}
    extra = pd.DataFrame({"id_empresa": sorted(otros), "en_crm": False})
    dim = pd.concat([principal, extra], ignore_index=True)
    dim["segmento_relacion"] = np.select(
        [dim["es_vigente"].fillna(False).astype(bool), dim["en_crm"]],
        ["Afiliado vigente", "Ex afiliado / sin membresía vigente"], "No afiliado (prospecto)")
    for col in ["ejecutiva_kam", "estado_membresia", "tipo_membresia", "categoria_membresia", "nivel_2027",
                "tipo_compania", "tipo_empresa", "sector", "cantidad_empleados", "tamano_empresa", "ciudad", "region"]:
        dim[col] = dim[col].fillna("No afiliado" if col in ("estado_membresia", "nivel_2027") else "Sin dato")
    dim["es_vigente"] = dim["es_vigente"].fillna(False).astype(bool)
    return dim


def construir_empresa_360(dim: pd.DataFrame, asis: pd.DataFrame, enc: pd.DataFrame,
                          eventos: pd.DataFrame, corte: pd.Timestamp) -> pd.DataFrame:
    """Agrega a cada empresa sus indicadores; el resultado se guarda como dim_empresa.

    Todo se calcula a la fecha de corte:
      - Participacion: asistencias totales y de los ultimos 90 dias, eventos y
        personas distintas, ultima asistencia, dias sin asistir, lineas usadas,
        niveles de cargo que participan.
      - Satisfaccion: promedio y minimo de satisfaccion, NPS de la empresa,
        numero de promotores y detractores.
      - Vencimiento: dias para vencer y tramo (Vencida, 0-30, 31-60, 61-90,
        Mas de 90 dias), antiguedad.
      - Banderas seg_* (verdadero/falso) para los segmentos de comunicaciones:
        paga y no participa, vence en 90 dias, un solo contacto, nuevo afiliado,
        detractor, promotor, asistente no afiliado.
    Nota: en Power BI, los indicadores que deban cambiar con el filtro de periodo
    se calculan con medidas sobre las tablas fact; estos son una foto al corte.
    """
    v = dim.set_index("id_empresa")
    a = asis.merge(eventos[["id_evento", "linea_2027"]], on="id_evento")
    desde = corte - pd.Timedelta(days=VENTANA_TRIMESTRE)
    g = a.groupby("id_empresa")
    m = pd.DataFrame({
        "asistencias_total": g.size(),
        "eventos_distintos": g["id_evento"].nunique(),
        "personas_distintas": g["id_persona"].nunique(),
        "ultima_asistencia": g["fecha_evento"].max(),
        "lineas_usadas": g["linea_2027"].agg(lambda s: ", ".join(sorted(set(s.dropna())))),
        "niveles_cargo": g["nivel_cargo"].agg(lambda s: ", ".join(sorted(set(s) - {"Sin dato"}))),
    })
    rec = a[a["fecha_evento"] >= desde].groupby("id_empresa")
    m["asistencias_ult_90d"] = rec.size()
    m["personas_ult_90d"] = rec["id_persona"].nunique()
    v = v.join(m)
    e = enc[enc["id_empresa"] != "SIN-EMPRESA"].groupby("id_empresa")
    s = pd.DataFrame({
        "encuestas_respondidas": e.size(),
        "satisfaccion_promedio": e["satisfaccion_indice"].mean().round(2),
        "satisfaccion_minima": e["satisfaccion_indice"].min(),
        "nps_respuestas": e["nps_puntaje"].count(),
        "nps_empresa": e["nps_puntaje"].agg(calcular_nps),
        "promotores": e["nps_puntaje"].agg(lambda x: int((x >= 9).sum())),
        "detractores": e["nps_puntaje"].agg(lambda x: int((x <= 6).sum())),
        "ultima_encuesta": e["fecha_respuesta"].max(),
    })
    v = v.join(s)
    for col in ["asistencias_total", "eventos_distintos", "personas_distintas", "asistencias_ult_90d",
                "personas_ult_90d", "encuestas_respondidas", "nps_respuestas", "promotores", "detractores"]:
        v[col] = v[col].fillna(0).astype(int)
    v["dias_sin_asistir"] = (corte - v["ultima_asistencia"]).dt.days
    v["dias_para_vencer"] = (v["fecha_expiracion"] - corte).dt.days
    v["tramo_vencimiento"] = pd.cut(v["dias_para_vencer"], [-10**6, -1, 30, 60, 90, 10**6],
                                    labels=["Vencida", "0-30 días", "31-60 días", "61-90 días", "Más de 90 días"])
    v["tramo_vencimiento"] = v["tramo_vencimiento"].astype(object).where(v["dias_para_vencer"].notna(), "Sin fecha")
    v["antiguedad_dias"] = (corte - v["fecha_afiliacion"].fillna(v["miembro_desde"])).dt.days
    # Banderas para segmentos de comunicaciones
    vig = v["es_vigente"]
    v["seg_paga_no_participa"] = vig & (v["asistencias_ult_90d"] == 0)
    v["seg_vence_90d"] = vig & v["dias_para_vencer"].between(0, 90)
    v["seg_un_solo_contacto"] = vig & (v["personas_distintas"] == 1)
    v["seg_nuevo_afiliado"] = vig & (v["antiguedad_dias"] <= 90)
    # "Calificaron bajo": las calificaciones de ACTHO son muy altas (mediana 5), así que "bajo" es relativo:
    # alguna satisfacción por debajo de 4,5 de 5 o un detractor (NPS 0-6). Es la misma regla del tablero.
    v["seg_detractor"] = vig & ((v["detractores"] > 0) | (v["satisfaccion_minima"] < 4.5))
    v["seg_promotor"] = v["promotores"] > 0
    v["seg_asistente_no_afiliado"] = ~v["en_crm"].astype(bool) | (~vig & (v["asistencias_total"] > 0))
    v.insert(0, "fecha_corte", corte)
    return v.reset_index()


def construir_fact_membresia(crm: pd.DataFrame, cal: Calidad) -> pd.DataFrame:
    """Historial de membresias (fact_membresia): una fila por registro del CRM.

    A diferencia de dim_empresa, aqui se conservan TODOS los registros, incluidos
    los cancelados y los duplicados, porque se necesitan para ver como cambia la
    base mes a mes:
      - mes_alta: mes de la fecha de afiliacion.
      - es_retiro: estado Cancelado, Expirado o Inactivo.
      - fecha/mes_retiro_estimado: el CRM no guarda fecha de cancelacion, asi que
        se aproxima con la fecha de expiracion (si existe). La bitacora registra
        cuantos retiros quedan sin fecha.
    """
    cols = ["id_registro_crm", "id_empresa", "es_registro_principal", "ejecutiva_kam", "estado_membresia",
            "es_vigente", "tipo_membresia", "categoria_membresia", "nivel_2027", "fecha_afiliacion",
            "fecha_expiracion"]
    m = crm[cols].copy()
    m["mes_alta"] = m["fecha_afiliacion"].dt.to_period("M").astype(str).where(m["fecha_afiliacion"].notna(), None)
    retirado = m["estado_membresia"].isin(["Cancelado", "Expirado", "Inactivo"])
    m["es_retiro"] = retirado
    # El CRM no guarda fecha de cancelacion: se aproxima con la fecha de expiracion.
    m["fecha_retiro_estimada"] = m["fecha_expiracion"].where(retirado)
    m["mes_retiro_estimado"] = m["fecha_retiro_estimada"].dt.to_period("M").astype(str).where(
        m["fecha_retiro_estimada"].notna(), None)
    sin = retirado & m["fecha_expiracion"].isna()
    cal.log("CRM Zoho", "El CRM no registra la fecha de cancelación",
            "El retiro se fecha con la fecha de expiración; sin ella el retiro queda sin mes",
            sin.sum(), f"{int(retirado.sum())} retiros, {int(sin.sum())} sin ninguna fecha. "
            "Recomendación: registrar fecha y motivo de cancelación")
    cal.log("CRM Zoho", "Registros sin fecha de afiliación", "La alta queda sin mes",
            m["fecha_afiliacion"].isna().sum())
    return m


# ----------------------------------------------------------------------------
# 5. Modelo predictivo de riesgo de no renovacion
# ----------------------------------------------------------------------------
# Nombre legible de cada variable del modelo y como se explica cuando sube el riesgo.
VARIABLES_MODELO = {
    "asistencias": ("Asistencias en los 60 días previos (log)", "No asistió a eventos en los últimos 60 días"),
    "personas": ("Personas distintas que participaron en los 60 días previos (log)", "Pocas personas de la empresa participan"),
    "lineas": ("Líneas de la oferta usadas en los 60 días previos", "No usa las líneas de la oferta"),
    "asistencias_previas": ("Asistencias en 2026 antes de esa ventana (log)", "Poca participación a lo largo del año"),
    "respondio_encuesta": ("Respondió alguna encuesta en 2026", "No responde encuestas"),
    "en_comunidades": ("Participa en comunidades", "No está en ninguna comunidad"),
    "nivel_superior": ("Nivel Crecer o Liderar", "Nivel Crecer o Liderar (cuota más alta)"),
    "persona_natural": ("Membresía de persona natural", "Membresía de persona natural"),
    "consultora": ("Es consultora", "Tipo consultora"),
    "antiguedad": ("Años como afiliada (máx. 10)", "Poca antigüedad como afiliada"),
}
INICIO_VENTANA = pd.Timestamp("2026-01-01")
DIAS_VENTANA = 60   # comportamiento que se mira antes de la decision de renovar


def _sigmoide(z):
    return 1 / (1 + np.exp(-np.clip(z, -30, 30)))


def _ajustar_logistica(X, y, l2=1.0, iteraciones=50):
    """Regresion logistica con regularizacion L2, ajustada por Newton-Raphson (IRLS).

    X ya viene estandarizada y con una columna de unos (intercepto), que no se regulariza.
    """
    w = np.zeros(X.shape[1])
    pen = np.full(X.shape[1], l2)
    pen[0] = 0.0
    for _ in range(iteraciones):
        p = _sigmoide(X @ w)
        grad = X.T @ (p - y) + pen * w
        hess = (X * (p * (1 - p))[:, None]).T @ X + np.diag(pen)
        paso = np.linalg.solve(hess, grad)
        w -= paso
        if np.abs(paso).max() < 1e-8:
            break
    return w


def _auc(y, s):
    """Area bajo la curva ROC: probabilidad de que una empresa perdida tenga mas riesgo que una que se quedo."""
    pos, neg = s[y == 1], s[y == 0]
    if len(pos) == 0 or len(neg) == 0:
        return np.nan
    orden = pd.Series(np.concatenate([pos, neg])).rank().to_numpy()
    return (orden[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))


def _variables(ids, fin_ventana: dict, crm_principal: pd.DataFrame, asis: pd.DataFrame,
               enc: pd.DataFrame, eventos: pd.DataFrame, corte: pd.Timestamp) -> pd.DataFrame:
    """Calcula las variables de cada empresa en los DIAS_VENTANA dias anteriores a su fecha de
    decision (fin_ventana): la expiracion si se fue, una fecha emparejada o el corte si sigue.
    Todas las empresas se miden con una ventana del mismo largo, asi ninguna tiene menos
    tiempo para participar."""
    linea = eventos.set_index("id_evento")["linea_2027"]
    a = asis[asis["id_empresa"].isin(ids)].copy()
    a["fin"] = a["id_empresa"].map(fin_ventana)
    a["ini"] = a["fin"] - pd.Timedelta(days=DIAS_VENTANA)
    a["linea"] = a["id_evento"].map(linea)
    previas = a[(a["fecha_evento"] >= INICIO_VENTANA) & (a["fecha_evento"] < a["ini"])].groupby("id_empresa").size()
    a = a[(a["fecha_evento"] >= a["ini"]) & (a["fecha_evento"] <= a["fin"])]
    g = a.groupby("id_empresa")
    e = enc[enc["id_empresa"].isin(ids)].copy()
    e["fin"] = e["id_empresa"].map(fin_ventana)
    e = e[(e["fecha_respuesta"] >= INICIO_VENTANA) & (e["fecha_respuesta"] <= e["fin"] + pd.Timedelta(days=1))]
    info = crm_principal.set_index("id_empresa")

    df = pd.DataFrame(index=pd.Index(sorted(ids), name="id_empresa"))   # orden fijo: resultados reproducibles
    df["asistencias"] =np.log1p(g.size().reindex(df.index).fillna(0))
    df["personas"] = np.log1p(g["id_persona"].nunique().reindex(df.index).fillna(0))
    df["lineas"] = g["linea"].nunique().reindex(df.index).fillna(0)
    df["asistencias_previas"] = np.log1p(previas.reindex(df.index).fillna(0))
    df["respondio_encuesta"] = df.index.isin(e["id_empresa"]).astype(float)
    df["en_comunidades"] = (info["n_comunidades"].reindex(df.index).fillna(0) > 0).astype(float)
    df["nivel_superior"] = info["nivel_2027"].reindex(df.index).isin(["Crecer", "Liderar"]).astype(float)
    df["persona_natural"] = (info["tipo_membresia"].reindex(df.index) == "Persona Natural").astype(float)
    df["consultora"] = (info["tipo_membresia"].reindex(df.index) == "Consultoras").astype(float)
    ant = ((corte - info["fecha_afiliacion"].reindex(df.index)).dt.days / 365.25).clip(0, 10)
    df["antiguedad"] = ant.fillna(ant.median())
    return df[list(VARIABLES_MODELO)]


def entrenar_modelo_riesgo(crm: pd.DataFrame, asis: pd.DataFrame, enc: pd.DataFrame,
                           eventos: pd.DataFrame, corte: pd.Timestamp, cal: Calidad):
    """Entrena el modelo predictivo de riesgo de no renovacion y califica a los afiliados vigentes.

    - Ejemplos positivos: empresas que dejaron de ser afiliadas en 2026 (cancelado, expirado o
      inactivo) con al menos DIAS_VENTANA dias de 2026 antes de su expiracion, y que hoy no
      estan vigentes.
    - Ejemplos negativos: afiliados vigentes hoy. A cada uno se le asigna como "fecha de
      decision" una fecha de expiracion tomada al azar de las perdidas, para que ambos grupos
      se midan en las mismas epocas del año (la agenda de eventos cambia mucho por mes).
    - Variables: comportamiento en los 60 dias previos a la decision (asistencias, personas,
      lineas), participacion previa en 2026, encuestas, comunidades y caracteristicas de la
      membresia (nivel, tipo, antiguedad). No se usan campos vacios del CRM: estan mas vacios
      en las canceladas por como se capturaron, y el modelo aprenderia eso.
    - Para calificar a los vigentes se usan los 60 dias previos a la fecha de corte.
    - Validacion: 5 particiones estratificadas (AUC y captura del 20 % con mas riesgo).
    - Semaforo: Alto si la probabilidad es al menos el doble de la tasa base de perdida,
      Medio si supera la tasa base, Bajo en otro caso.
    Devuelve (calificacion por empresa vigente, reporte del modelo).
    """
    principal = crm[crm["es_registro_principal"]]
    vigentes = set(principal.loc[principal["es_vigente"], "id_empresa"])
    perdidas = crm[crm["estado_membresia"].isin(["Cancelado", "Expirado", "Inactivo"])
                   & (crm["fecha_expiracion"] >= INICIO_VENTANA + pd.Timedelta(days=DIAS_VENTANA))
                   & (crm["fecha_expiracion"] <= corte)
                   & ~crm["id_empresa"].isin(vigentes)]
    fin = perdidas.groupby("id_empresa")["fecha_expiracion"].max().to_dict()
    sorteo = np.random.default_rng(7).choice(np.array(list(fin.values()), dtype="datetime64[ns]"), size=len(vigentes))
    fin_entreno = {**fin, **{i: pd.Timestamp(f) for i, f in zip(sorted(vigentes), sorteo)}}
    info = pd.concat([principal, crm[crm["id_empresa"].isin(perdidas["id_empresa"])]]).drop_duplicates("id_empresa")

    X_df = _variables(set(fin_entreno), fin_entreno, info, asis, enc, eventos, corte)
    y = X_df.index.isin(set(perdidas["id_empresa"])).astype(float)
    media, desv = X_df.mean(), X_df.std(ddof=0).replace(0, 1)
    Z = ((X_df - media) / desv).to_numpy()
    X = np.column_stack([np.ones(len(Z)), Z])

    # Validacion cruzada estratificada (semilla fija para que el resultado sea reproducible)
    rng = np.random.default_rng(2026)
    pliegue = np.empty(len(y), dtype=int)
    for clase in (0, 1):
        idx = np.where(y == clase)[0]
        rng.shuffle(idx)
        pliegue[idx] = np.arange(len(idx)) % 5
    pred = np.zeros(len(y))
    for k in range(5):
        w_k = _ajustar_logistica(X[pliegue != k], y[pliegue != k])
        pred[pliegue == k] = _sigmoide(X[pliegue == k] @ w_k)
    auc = _auc(y, pred)
    top = pred >= np.quantile(pred, 0.8)
    captura_top20 = y[top].sum() / y.sum()

    w = _ajustar_logistica(X, y)
    tasa_base = y.mean()
    umbral_alto, umbral_medio = min(0.95, 2 * tasa_base), tasa_base

    # Calificacion de los vigentes con su comportamiento reciente (60 dias antes del corte),
    # mostrando los factores que mas suben su riesgo
    vig = _variables(vigentes, {i: corte for i in vigentes}, info, asis, enc, eventos, corte)
    Zv = ((vig - media) / desv).to_numpy()
    prob = _sigmoide(np.column_stack([np.ones(len(Zv)), Zv]) @ w)
    aporte = Zv * w[1:]
    nombres = list(VARIABLES_MODELO)
    factores = []
    # Un factor "sube el riesgo" cuando su aporte (coeficiente x valor estandarizado) es positivo:
    # por ejemplo, pocas asistencias (coeficiente negativo, valor bajo) o nivel Crecer (coeficiente positivo, valor 1).
    for fila in aporte:
        orden = np.argsort(-fila)
        factores.append(" · ".join(VARIABLES_MODELO[nombres[j]][1] for j in orden[:2] if fila[j] > 0.15) or "Sin factores de riesgo destacados")
    calif = pd.DataFrame({
        "id_empresa": vig.index,
        "prob_no_renovar": np.round(prob, 3),
        "riesgo_modelo": np.select([prob >= umbral_alto, prob >= umbral_medio], ["Alto", "Medio"], "Bajo"),
        "factores_modelo": factores,
    })

    reporte = {
        "modelo": "Regresión logística con regularización L2 (numpy, IRLS)",
        "objetivo": "Probabilidad de que un afiliado deje de renovar en el ciclo",
        "fecha_corte": str(corte.date()),
        "ejemplos": int(len(y)), "perdidas_2026": int(y.sum()), "vigentes": int(len(y) - y.sum()),
        "tasa_base": round(float(tasa_base), 3),
        "auc_validacion_cruzada": round(float(auc), 3),
        "captura_top20": round(float(captura_top20), 3),
        "umbral_alto": round(float(umbral_alto), 3), "umbral_medio": round(float(umbral_medio), 3),
        "variables": [
            {"variable": v, "descripcion": VARIABLES_MODELO[v][0], "coeficiente": round(float(w[i + 1]), 3),
             "razon_de_odds_por_desv": round(float(np.exp(w[i + 1])), 3), "media": round(float(media[v]), 3)}
            for i, v in enumerate(nombres)
        ],
        "intercepto": round(float(w[0]), 3),
        "limitaciones": [
            "Solo hay 2026 con asistencia: el modelo aprende de un año y de pocas pérdidas.",
            "El CRM no registra la fecha de cancelación; se usa la fecha de expiración como fin de la membresía.",
            "Mide asociación, no causa: sirve para priorizar a quién contactar, no para explicar por qué se van.",
        ],
    }
    cal.log("Modelo de riesgo", "Semáforo de riesgo basado en reglas fijas",
            "Se reemplaza por un modelo predictivo entrenado con las pérdidas de 2026 y validado con 5 particiones",
            len(y), f"AUC {auc:.2f}; el 20 % con más riesgo concentra el {captura_top20:.0%} de las pérdidas")
    return calif, reporte


# ----------------------------------------------------------------------------
# Principal
# ----------------------------------------------------------------------------
def guardar(df: pd.DataFrame, carpeta: Path, nombre: str):
    """Guarda una tabla como CSV y devuelve su numero de filas.

    Las fechas se escriben como AAAA-MM-DD (sin hora) para que Power BI y Looker
    las reconozcan como fecha. Se usa UTF-8 con BOM ('utf-8-sig') para que Excel
    muestre bien las tildes si alguien abre el CSV directamente.
    """
    df = df.copy()
    for c in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].dt.strftime("%Y-%m-%d").where(df[c].notna(), None)
    df.to_csv(carpeta / f"{nombre}.csv", index=False, encoding="utf-8-sig")
    return len(df)


def main():
    """Ejecuta todo el proceso de principio a fin.

    1. Lee los argumentos (--entrada, --salida, --fecha-corte) y verifica que
       existan los 6 archivos de entrada.
    2. Limpia cada fuente: CRM, asistencia, encuestas (con inferencia de evento)
       y encuesta de 90 dias.
    3. Une las fuentes: dim_empresa con indicadores, dim_persona, marca en
       asistencia y encuestas si la empresa es afiliada vigente, y arma el
       historial de membresias.
    4. Guarda las 8 tablas del modelo en la carpeta de salida y las auxiliares
       (calidad_datos, dim_persona) en salida/auxiliares/. Borra los CSV de
       versiones anteriores del script para no confundir.
    5. Imprime un resumen para verificar rapido que los numeros tienen sentido.
    """
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--entrada", type=Path, default=RAIZ / "informacion y datos")
    ap.add_argument("--salida", type=Path, default=RAIZ / "modelo_datos")
    ap.add_argument("--fecha-corte", default=date.today().isoformat(),
                    help="Fecha de referencia para vencimientos y 'últimos 90 días' (AAAA-MM-DD)")
    args = ap.parse_args()
    corte = pd.Timestamp(args.fecha_corte).normalize()
    rutas = {k: args.entrada / v for k, v in ARCHIVOS.items()}
    faltan = [str(p) for p in rutas.values() if not p.exists()]
    if faltan:
        sys.exit("No se encontraron estos archivos:\n  " + "\n  ".join(faltan))
    args.salida.mkdir(parents=True, exist_ok=True)
    cal = Calidad()

    print(f"Fecha de corte: {corte.date()}")
    print("1/5 CRM...")
    crm = procesar_crm(rutas["crm"], cal, corte)
    print("2/5 Asistencia...")
    eventos, asis = procesar_asistencia(rutas["asistencia"], cal)
    print("3/5 Encuestas...")
    enc, aspectos, temas = procesar_encuestas(rutas, cal)
    enc = inferir_eventos(enc, eventos, cal)
    nps90 = preparar_nps_actho(rutas["enc_90"], cal)
    print("4/5 Unión de fuentes...")
    dim_emp = construir_dim_empresa(crm, asis, enc)
    dim_per = construir_dim_persona(asis, enc)
    e360 = construir_empresa_360(dim_emp, asis, enc, eventos, corte)
    vig = set(dim_emp.loc[dim_emp["es_vigente"], "id_empresa"])
    asis["empresa_afiliada_vigente"] = asis["id_empresa"].isin(vig)
    enc["empresa_afiliada_vigente"] = enc["id_empresa"].isin(vig)
    temas = temas.merge(enc[["id_respuesta", "id_empresa", "id_persona", "fuente"]], on="id_respuesta", how="left")
    cruce = asis.loc[asis["id_empresa"] != "SIN-EMPRESA", "id_empresa"].isin(set(crm["id_empresa"])).mean()
    cal.log("Unión", "No hay un identificador común entre bases",
            "Llave única id_empresa (EMP-xxxx) e id_persona (P-xxxxx) en todas las tablas",
            len(dim_emp), f"{cruce:.0%} de las asistencias con empresa cruzan con el CRM; el resto son no afiliados")

    membresia = construir_fact_membresia(crm, cal)

    print("   Modelo predictivo de riesgo...")
    calif, reporte_modelo = entrenar_modelo_riesgo(crm, asis, enc, eventos, corte, cal)
    e360 = e360.drop(columns=[c for c in calif.columns if c != "id_empresa" and c in e360], errors="ignore")
    e360 = e360.merge(calif, on="id_empresa", how="left")

    print("5/5 Guardando...")
    # Modelo para Power BI: 8 tablas. Lo demas va a auxiliares/ (documentacion y auditoria).
    modelo = {
        "dim_empresa": e360, "dim_evento": eventos,
        "fact_membresia": membresia, "fact_asistencia": asis, "fact_encuesta": enc,
        "fact_encuesta_aspecto": aspectos, "fact_tema_interes": temas, "fact_nps_actho": nps90,
    }
    auxiliares = {"calidad_datos": cal.df(), "dim_persona": dim_per}
    aux = args.salida / "auxiliares"
    aux.mkdir(exist_ok=True)
    for viejo in ["empresa_360", "crm_registros", "dim_persona", "calidad_datos"]:   # salidas de versiones previas
        (args.salida / f"{viejo}.csv").unlink(missing_ok=True)
    for carpeta, tablas in [(args.salida, modelo), (aux, auxiliares)]:
        for nombre, df in tablas.items():
            n = guardar(df, carpeta, nombre)
            print(f"   {(carpeta.name + '/' + nombre + '.csv'):40s} {n:>6,d} filas")
    import json
    (aux / "modelo_riesgo.json").write_text(json.dumps(reporte_modelo, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"   {'auxiliares/modelo_riesgo.json':40s} AUC {reporte_modelo['auc_validacion_cruzada']}")

    # Diccionario de datos (entregable 5): se regenera con cada carga para que siempre corresponda a los datos.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import diccionario
    dic, tabs, faltan = diccionario.generar({**modelo, **auxiliares})
    guardar(dic, aux, "diccionario_datos")
    guardar(tabs, aux, "diccionario_tablas")
    print(f"   {'auxiliares/diccionario_datos.csv':40s} {len(dic):>6,d} columnas")
    if faltan:
        print("   Aviso: columnas sin descripción en el diccionario:", ", ".join(faltan))

    print("\nResumen")
    print(f"   Afiliados vigentes:            {len(vig):,d}")
    print(f"   Vigentes con asistencia (90d): {int((e360['es_vigente'] & (e360['asistencias_ult_90d'] > 0)).sum()):,d}")
    print(f"   Vencen en 90 días:             {int(e360['seg_vence_90d'].sum()):,d}")
    print(f"   Asistencias 2026:              {len(asis):,d}")
    print(f"   Respuestas de encuesta:        {len(enc):,d}  (NPS eventos: {calcular_nps(enc['nps_puntaje'])})")
    print(f"   Reglas de calidad registradas: {len(cal.filas)}")
    print(f"\nArchivos en: {args.salida}")


if __name__ == "__main__":
    # Si un Excel de entrada o un CSV de salida esta abierto, Windows lo bloquea:
    # en vez del error tecnico se muestra un mensaje claro.
    try:
        main()
    except PermissionError as err:
        sys.exit(f"\nNo se pudo abrir: {err.filename}\n"
                 "Probablemente está abierto en Excel (o el CSV de salida está abierto). "
                 "Ciérrelo y vuelva a correr el script.")
