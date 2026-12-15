'use strict';
// Respaldos: pasar los datos de la nube al computador (modo sin internet) y devolverlos después.
const { consulta, transaccion } = require('./bd');
const tiempoReal = require('./tiempo_real');
const { ErrorApi, escaparHtml, ahoraColombia } = require('./utilidades');

const COPROPIEDAD = process.env.NOMBRE_COPROPIEDAD || 'Trebolis Capellanía Centro Comercial';

const CONSULTAS = {
  locales: `SELECT id, numero, coeficiente::text AS coeficiente, propietario_nombre, propietario_cedula, apoderado_nombre,
              apoderado_cedula, apoderado_registrado_por, activo, actualizado_en FROM locales ORDER BY id`,
  asambleas: `SELECT id, nombre, to_char(fecha, 'YYYY-MM-DD') AS fecha, estado, abierta_en, cerrada_en, creado_en,
              orden_dia, punto_actual, presidente_nombre, presidente_cedula, secretario_nombre, secretario_cedula,
              convocatoria_hora, convocatoria_lugar
              FROM asambleas ORDER BY id`,
  asistencias: `SELECT id, asamblea_id, local_id, tipo, asistente_nombre, asistente_cedula, coeficiente::text AS coeficiente,
              registrado_por, hora_ingreso, hora_salida, salida_por, poder_revisado, poder_revisado_por, poder_revisado_en
              FROM asistencias ORDER BY id`,
  preguntas: `SELECT id, asamblea_id, numero, texto, opciones, estado, abierta_en, cerrada_en, creado_en,
              mayoria, duracion_segundos, cierra_en, cupos, presentes_locales, presentes_coeficiente::text AS presentes_coeficiente,
              practica
              FROM preguntas ORDER BY id`,
  votos: `SELECT id, pregunta_id, local_id, opcion, coeficiente::text AS coeficiente, tipo, votante_nombre, votante_cedula,
              registrado_por, hora, seleccion FROM votos ORDER BY id`,
};

// Tablas que se agregaron después: un respaldo viejo puede no traerlas.
const OPCIONALES = {
  quorum_historial: `SELECT id, asamblea_id, momento, evento, detalle, locales, coeficiente::text AS coeficiente,
              porcentaje::text AS porcentaje, hay_quorum FROM quorum_historial ORDER BY id`,
  intervenciones: `SELECT id, asamblea_id, local_id, locales_texto, nombre, tema, estado, pedida_en, inicio_en, fin_en, termina_en
              FROM intervenciones ORDER BY id`,
};

async function datosRespaldo() {
  const tablas = {};
  for (const [nombre, sql] of Object.entries({ ...CONSULTAS, ...OPCIONALES })) {
    const { rows } = await consulta(sql);
    tablas[nombre] = rows;
  }
  tablas.configuracion = (await consulta('SELECT clave, valor FROM configuracion ORDER BY clave')).rows;
  return { tipo: 'respaldo-asistencia-asamblea', version: 1, copropiedad: COPROPIEDAD, creado: new Date().toISOString(), tablas };
}

async function exportar() {
  const fecha = ahoraColombia().compacta;
  const datos = await datosRespaldo();
  return {
    __crudo: true,
    tipo: 'application/json; charset=utf-8',
    cabeceras: { 'Content-Disposition': `attachment; filename="respaldo-asamblea-${fecha}.json"` },
    cuerpo: JSON.stringify(datos),
  };
}

function validar(respaldo) {
  if (!respaldo || respaldo.tipo !== 'respaldo-asistencia-asamblea' || !respaldo.tablas) {
    throw new ErrorApi(400, 'Ese archivo no es un respaldo de la app de asamblea.');
  }
  for (const t of Object.keys(CONSULTAS)) {
    if (!Array.isArray(respaldo.tablas[t])) throw new ErrorApi(400, `Al respaldo le falta la tabla ${t}.`);
  }
}

async function importar({ cuerpo }) {
  if (String(cuerpo.confirmacion || '').trim().toUpperCase() !== 'BORRAR') {
    throw new ErrorApi(400, 'Para cargar el respaldo escribe BORRAR (se reemplazan todos los datos actuales).');
  }
  const r = cuerpo.respaldo;
  validar(r);
  const t = r.tablas;
  await transaccion(async (bd) => {
    await bd.query('DELETE FROM quorum_historial');
    await bd.query('DELETE FROM intervenciones');
    await bd.query('DELETE FROM votos');
    await bd.query('DELETE FROM preguntas');
    await bd.query('DELETE FROM asistencias');
    await bd.query('DELETE FROM asambleas');
    await bd.query('DELETE FROM locales');
    for (const l of t.locales) {
      await bd.query(
        `INSERT INTO locales (id, numero, coeficiente, propietario_nombre, propietario_cedula, apoderado_nombre, apoderado_cedula,
           apoderado_registrado_por, activo, actualizado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, now()))`,
        [l.id, l.numero, l.coeficiente, l.propietario_nombre, l.propietario_cedula, l.apoderado_nombre, l.apoderado_cedula,
          l.apoderado_registrado_por, l.activo !== false, l.actualizado_en]
      );
    }
    for (const a of t.asambleas) {
      await bd.query(
        `INSERT INTO asambleas (id, nombre, fecha, estado, abierta_en, cerrada_en, creado_en, orden_dia, punto_actual,
           presidente_nombre, presidente_cedula, secretario_nombre, secretario_cedula, convocatoria_hora, convocatoria_lugar)
         VALUES ($1, $2, $3::date, $4, $5::timestamptz, $6::timestamptz, COALESCE($7::timestamptz, now()), $8, $9, $10, $11, $12, $13,
           $14, $15)`,
        [a.id, a.nombre, a.fecha, a.estado, a.abierta_en, a.cerrada_en, a.creado_en, a.orden_dia || '',
          a.punto_actual === undefined ? null : a.punto_actual, a.presidente_nombre || null, a.presidente_cedula || null,
          a.secretario_nombre || null, a.secretario_cedula || null, a.convocatoria_hora || null, a.convocatoria_lugar || null]
      );
    }
    for (const a of t.asistencias) {
      await bd.query(
        `INSERT INTO asistencias (id, asamblea_id, local_id, tipo, asistente_nombre, asistente_cedula, coeficiente, registrado_por,
           hora_ingreso, hora_salida, salida_por, poder_revisado, poder_revisado_por, poder_revisado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11, $12, $13, $14::timestamptz)`,
        [a.id, a.asamblea_id, a.local_id, a.tipo, a.asistente_nombre, a.asistente_cedula, a.coeficiente, a.registrado_por,
          a.hora_ingreso, a.hora_salida || null, a.salida_por || null, a.poder_revisado === true,
          a.poder_revisado_por || null, a.poder_revisado_en || null]
      );
    }
    for (const p of t.preguntas) {
      await bd.query(
        `INSERT INTO preguntas (id, asamblea_id, numero, texto, opciones, estado, abierta_en, cerrada_en, creado_en,
           mayoria, duracion_segundos, cierra_en, cupos, presentes_locales, presentes_coeficiente, practica)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::timestamptz, $8::timestamptz, COALESCE($9::timestamptz, now()),
           $10, $11, $12::timestamptz, $13, $14, $15, $16)`,
        [p.id, p.asamblea_id, p.numero, p.texto, JSON.stringify(p.opciones), p.estado, p.abierta_en, p.cerrada_en, p.creado_en,
          p.mayoria || 'simple', p.duracion_segundos ?? null, p.cierra_en ?? null, p.cupos || 1,
          p.presentes_locales ?? null, p.presentes_coeficiente ?? null, p.practica === true]
      );
    }
    for (const v of t.votos) {
      await bd.query(
        `INSERT INTO votos (id, pregunta_id, local_id, opcion, coeficiente, tipo, votante_nombre, votante_cedula, registrado_por, hora,
           seleccion)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::jsonb)`,
        [v.id, v.pregunta_id, v.local_id, v.opcion, v.coeficiente, v.tipo, v.votante_nombre, v.votante_cedula, v.registrado_por, v.hora,
          v.seleccion ? JSON.stringify(v.seleccion) : null]
      );
    }
    for (const h of Array.isArray(t.quorum_historial) ? t.quorum_historial : []) {
      await bd.query(
        `INSERT INTO quorum_historial (id, asamblea_id, momento, evento, detalle, locales, coeficiente, porcentaje, hay_quorum)
         VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9)`,
        [h.id, h.asamblea_id, h.momento, h.evento, h.detalle, h.locales, h.coeficiente, h.porcentaje, h.hay_quorum === true]
      );
    }
    for (const i of Array.isArray(t.intervenciones) ? t.intervenciones : []) {
      await bd.query(
        `INSERT INTO intervenciones (id, asamblea_id, local_id, locales_texto, nombre, tema, estado, pedida_en, inicio_en, fin_en, termina_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz, $10::timestamptz, $11::timestamptz)`,
        [i.id, i.asamblea_id, i.local_id, i.locales_texto, i.nombre, i.tema, i.estado, i.pedida_en, i.inicio_en, i.fin_en, i.termina_en]
      );
    }
    if (Array.isArray(t.configuracion)) {
      await bd.query('DELETE FROM configuracion');
      for (const c of t.configuracion.filter((x) => x.clave !== 'exigir_pin')) {
        await bd.query('INSERT INTO configuracion (clave, valor) VALUES ($1, $2)', [c.clave, String(c.valor)]);
      }
    }
    // Los contadores de id siguen después del último número cargado.
    for (const tabla of ['locales', 'asambleas', 'asistencias', 'preguntas', 'votos', 'intervenciones', 'quorum_historial']) {
      await bd.query(
        `SELECT setval(pg_get_serial_sequence('${tabla}', 'id'), COALESCE((SELECT MAX(id) FROM ${tabla}), 0) + 1, false)`
      );
    }
  });
  ['locales', 'asamblea', 'asistencia', 'votacion', 'palabra'].forEach((e) => tiempoReal.avisar(e));
  return {
    ok: true,
    locales: t.locales.length,
    asambleas: t.asambleas.length,
    asistencias: t.asistencias.length,
    preguntas: t.preguntas.length,
    votos: t.votos.length,
  };
}

// Página sencilla para escoger el archivo de respaldo y cargarlo (se abre en el navegador).
async function paginaImportar({ consultaUrl }) {
  const token = escaparHtml(consultaUrl.get('token') || '');
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Cargar respaldo</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;background:#F3F6EF;margin:0;padding:24px;color:#1C2620}
  .caja{max-width:560px;margin:auto;background:#fff;border-radius:24px;padding:24px;box-shadow:0 4px 18px #0001}
  h1{color:#2F7D32;font-size:22px;margin-top:0} .aviso{background:#FFF1D6;border-radius:16px;padding:12px 16px;margin:14px 0}
  input[type=text]{width:100%;box-sizing:border-box;padding:12px 16px;border-radius:30px;border:1px solid #ccc;font-size:16px}
  button{background:#2F7D32;color:#fff;border:0;border-radius:30px;padding:14px 22px;font-size:16px;font-weight:bold;cursor:pointer;width:100%}
  button:disabled{background:#9bb59c} #resultado{margin-top:16px;white-space:pre-line} .ok{color:#2F7D32} .error{color:#D93A3A}
</style></head><body><div class="caja">
<h1>Cargar respaldo</h1>
<div>${escaparHtml(COPROPIEDAD)}</div>
<div class="aviso"><b>Atención:</b> se reemplazan TODOS los datos de este servidor (locales, asambleas, asistencia y votaciones)
por los del archivo. Las cuentas de usuario no cambian.</div>
<p><b>1.</b> Escoge el archivo de respaldo (.json):</p>
<p><input id="archivo" type="file" accept=".json,application/json"></p>
<p><b>2.</b> Para confirmar, escribe BORRAR:</p>
<p><input id="confirmacion" type="text" placeholder="BORRAR"></p>
<button id="boton">Cargar respaldo</button>
<div id="resultado"></div>
</div>
<script>
const token = ${JSON.stringify(token)};
document.getElementById('boton').onclick = async () => {
  const salida = document.getElementById('resultado');
  const archivo = document.getElementById('archivo').files[0];
  if (!archivo) { salida.className = 'error'; salida.textContent = 'Escoge el archivo de respaldo.'; return; }
  let respaldo;
  try { respaldo = JSON.parse(await archivo.text()); } catch (e) { salida.className = 'error'; salida.textContent = 'El archivo no es válido.'; return; }
  const boton = document.getElementById('boton'); boton.disabled = true; salida.className = ''; salida.textContent = 'Cargando…';
  try {
    const r = await fetch('/api/admin/respaldo/importar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ respaldo, confirmacion: document.getElementById('confirmacion').value }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'No se pudo cargar.');
    salida.className = 'ok';
    salida.textContent = '¡Listo! Se cargaron ' + d.locales + ' locales, ' + d.asambleas + ' asambleas, ' + d.asistencias + ' asistencias, '
      + d.preguntas + ' preguntas y ' + d.votos + ' votos.\\nYa puedes cerrar esta pestaña.';
  } catch (e) { salida.className = 'error'; salida.textContent = e.message; }
  boton.disabled = false;
};
</script></body></html>`;
  return { __crudo: true, tipo: 'text/html; charset=utf-8', cuerpo: html };
}

// ---------- Respaldo automático (modo sin internet) ----------
// Si el portátil que hace de servidor se apaga o se daña, queda una copia reciente en Documentos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX_ARCHIVOS = 60;
const auto = { activo: false, carpeta: null, minutos: 5, ultimo: null, ultimaHuella: null, error: null };

function esModoLocal() {
  const carpeta = path.resolve(process.env.CARPETA_WEB || path.join(__dirname, '..', 'publico'));
  return !process.env.RENDER && fs.existsSync(path.join(carpeta, 'index.html'));
}

function carpetaRespaldos() {
  return path.resolve(process.env.CARPETA_RESPALDOS || path.join(os.homedir(), 'Documents', 'Respaldos Asamblea Trebolis'));
}

// Guarda una copia solo si algo cambió desde la anterior. Devuelve el nombre del archivo o null.
async function guardarRespaldoAutomatico(carpeta = auto.carpeta || carpetaRespaldos(), { forzar = false } = {}) {
  const datos = await datosRespaldo();
  const huella = crypto.createHash('sha256').update(JSON.stringify(datos.tablas)).digest('hex');
  if (!forzar && huella === auto.ultimaHuella) return null;
  fs.mkdirSync(carpeta, { recursive: true });
  const nombre = `respaldo-asamblea-${ahoraColombia().compacta}.json`;
  fs.writeFileSync(path.join(carpeta, nombre), JSON.stringify(datos));
  auto.ultimaHuella = huella;
  auto.ultimo = { archivo: nombre, hora: ahoraColombia().hora };
  // Conserva solo los más recientes.
  const archivos = fs.readdirSync(carpeta).filter((f) => /^respaldo-asamblea-.*\.json$/.test(f)).sort();
  for (const viejo of archivos.slice(0, Math.max(0, archivos.length - MAX_ARCHIVOS))) {
    try { fs.unlinkSync(path.join(carpeta, viejo)); } catch (_) { /* si no se puede borrar, se deja */ }
  }
  return nombre;
}

function iniciarRespaldoAutomatico() {
  if (!esModoLocal() || process.env.NODE_ENV === 'test' || process.env.RESPALDO_AUTOMATICO === 'no') return null;
  auto.activo = true;
  auto.carpeta = carpetaRespaldos();
  auto.minutos = Math.max(1, Number(process.env.RESPALDO_MINUTOS || 5));
  const tarea = () => guardarRespaldoAutomatico().then(() => { auto.error = null; }).catch((err) => {
    auto.error = err.message;
    console.error('No se pudo guardar el respaldo automático:', err.message);
  });
  console.log(`Respaldo automático cada ${auto.minutos} minutos en: ${auto.carpeta}`);
  tarea();
  const intervalo = setInterval(tarea, auto.minutos * 60 * 1000);
  intervalo.unref();
  return intervalo;
}

function contarRespaldos(carpeta) {
  try {
    return fs.readdirSync(carpeta).filter((f) => /^respaldo-asamblea-.*\.json$/.test(f)).length;
  } catch (_) {
    return 0;
  }
}

async function estadoRespaldoAutomatico() {
  return {
    activo: auto.activo,
    modo_local: esModoLocal(),
    carpeta: auto.carpeta,
    cada_minutos: auto.minutos,
    ultimo: auto.ultimo,
    archivos: auto.carpeta ? contarRespaldos(auto.carpeta) : 0,
    error: auto.error,
  };
}

async function respaldoAhora() {
  if (!auto.activo) throw new ErrorApi(409, 'El respaldo automático solo funciona en el modo sin internet.');
  const archivo = await guardarRespaldoAutomatico(auto.carpeta, { forzar: true });
  return { ok: true, archivo, carpeta: auto.carpeta };
}

// Para el código QR: ¿está en modo sin internet? ¿cuál es la dirección del computador en el Wi-Fi?
async function red() {
  const carpeta = path.resolve(process.env.CARPETA_WEB || path.join(__dirname, '..', 'publico'));
  const modoLocal = !process.env.RENDER && fs.existsSync(path.join(carpeta, 'index.html'));
  const puerto = Number(process.env.PORT || 3000);
  const direcciones = [];
  if (modoLocal) {
    for (const interfaces of Object.values(os.networkInterfaces())) {
      for (const i of interfaces || []) {
        if (i.family === 'IPv4' && !i.internal) direcciones.push(`http://${i.address}:${puerto}/`);
      }
    }
  }
  return { modo_local: modoLocal, direcciones };
}

const rutasRespaldo = [
  ['GET', '/api/red', red, null],
  ['GET', '/api/admin/respaldo', exportar, 'admin'],
  ['GET', '/api/admin/respaldo/importar', paginaImportar, 'admin'],
  ['POST', '/api/admin/respaldo/importar', importar, 'admin'],
  ['GET', '/api/admin/respaldo/automatico', estadoRespaldoAutomatico, 'admin'],
  ['POST', '/api/admin/respaldo/automatico', respaldoAhora, 'admin'],
];

module.exports = {
  rutasRespaldo, iniciarRespaldoAutomatico, guardarRespaldoAutomatico, estadoRespaldoAutomatico, esModoLocal, datosRespaldo,
};
