'use strict';
// Pedir la palabra: los propietarios y apoderados se anotan en una fila y logística les da el turno.
const { consulta, transaccion } = require('./bd');
const tiempoReal = require('./tiempo_real');
const { ErrorApi, normalizarNombre, escaparHtml, horaSql } = require('./utilidades');
const { asambleaAbierta, asambleaElegida, asistenciaDeLocal, localesDeSesion } = require('./rutas');

const ROLES_ASISTENTE = ['propietario', 'apoderado'];
const ROLES_GESTION = ['administradora', 'logistica'];
const CLAVE_DURACION = 'duracion_intervencion';

const CAMPOS = `i.id, i.asamblea_id, i.local_id, i.locales_texto, i.nombre, i.tema, i.estado,
  ${horaSql('i.pedida_en')} AS hora_pedida, ${horaSql('i.inicio_en')} AS hora_inicio, ${horaSql('i.fin_en')} AS hora_fin,
  CASE WHEN i.estado = 'hablando' AND i.termina_en IS NOT NULL
       THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM (i.termina_en - now()))))::int END AS segundos_restantes,
  CASE WHEN i.inicio_en IS NOT NULL
       THEN CEIL(EXTRACT(EPOCH FROM (COALESCE(i.fin_en, now()) - i.inicio_en)))::int END AS segundos_hablados`;

function presentar(i) {
  if (!i) return null;
  return {
    id: i.id,
    locales: i.locales_texto,
    nombre: i.nombre,
    tema: i.tema,
    estado: i.estado,
    hora_pedida: i.hora_pedida,
    hora_inicio: i.hora_inicio,
    hora_fin: i.hora_fin,
    segundos_restantes: i.segundos_restantes,
    segundos_hablados: i.segundos_hablados,
  };
}

// Tiempo de cada intervención en segundos (0 = sin límite).
async function leerDuracion() {
  const { rows } = await consulta('SELECT valor FROM configuracion WHERE clave = $1', [CLAVE_DURACION]);
  const n = rows[0] ? parseInt(rows[0].valor, 10) : 180;
  return Number.isInteger(n) && n >= 0 ? n : 180;
}

async function estadoFila(asambleaId) {
  const [actual, fila] = await Promise.all([
    consulta(`SELECT ${CAMPOS} FROM intervenciones i WHERE i.asamblea_id = $1 AND i.estado = 'hablando'`, [asambleaId]),
    consulta(
      `SELECT ${CAMPOS} FROM intervenciones i WHERE i.asamblea_id = $1 AND i.estado = 'esperando' ORDER BY i.pedida_en, i.id`,
      [asambleaId]
    ),
  ]);
  return { actual: actual.rows[0] || null, fila: fila.rows };
}

// Resumen para la pantalla de proyección: quién habla y los próximos.
async function resumenPalabra(asambleaId) {
  if (!asambleaId) return { actual: null, siguientes: [], en_fila: 0 };
  const { actual, fila } = await estadoFila(asambleaId);
  return { actual: presentar(actual), siguientes: fila.slice(0, 3).map(presentar), en_fila: fila.length };
}

// ---------- Propietarios y apoderados ----------

async function verPalabra({ sesion }) {
  const asamblea = await asambleaAbierta();
  const duracion = await leerDuracion();
  if (!asamblea) return { asamblea: null, duracion_segundos: duracion, actual: null, fila: [], mia: null, en_fila: 0 };
  const { actual, fila } = await estadoFila(asamblea.id);
  const respuesta = {
    asamblea,
    duracion_segundos: duracion,
    actual: presentar(actual),
    en_fila: fila.length,
    mia: null,
  };
  if (ROLES_GESTION.includes(sesion.rol)) {
    respuesta.fila = fila.map(presentar);
    const hechas = await consulta(
      `SELECT ${CAMPOS} FROM intervenciones i WHERE i.asamblea_id = $1 AND i.estado = 'terminada' ORDER BY i.inicio_en DESC, i.id DESC`,
      [asamblea.id]
    );
    respuesta.terminadas = hechas.rows.map(presentar);
  } else {
    const ids = localesDeSesion(sesion).map((l) => l.id);
    if (actual && ids.includes(actual.local_id)) {
      respuesta.mia = { ...presentar(actual), posicion: 0 };
    } else {
      const posicion = fila.findIndex((i) => ids.includes(i.local_id));
      if (posicion >= 0) respuesta.mia = { ...presentar(fila[posicion]), posicion: posicion + 1 };
    }
    // ¿Puede pedir la palabra? Solo si alguno de sus locales está presente.
    let presente = false;
    for (const id of ids) {
      const a = await asistenciaDeLocal(asamblea.id, id);
      if (a && !a.salida) presente = true;
    }
    respuesta.puede_pedir = presente;
  }
  return respuesta;
}

async function pedirPalabra({ sesion, cuerpo }) {
  if (!ROLES_ASISTENTE.includes(sesion.rol)) throw new ErrorApi(403, 'Esta opción es para propietarios y apoderados.');
  const tema = normalizarNombre(cuerpo.tema) || null;
  if (tema && tema.length > 200) throw new ErrorApi(400, 'El tema puede tener máximo 200 letras.');
  const resultado = await transaccion(async (bd) => {
    const asamblea = await asambleaAbierta(bd);
    if (!asamblea) throw new ErrorApi(409, 'No hay una asamblea abierta.');
    const presentes = [];
    for (const { id } of localesDeSesion(sesion)) {
      const a = await asistenciaDeLocal(asamblea.id, id, bd);
      if (a && !a.salida) presentes.push(id);
    }
    if (!presentes.length) throw new ErrorApi(409, 'Para pedir la palabra, primero registra tu asistencia.');
    const ya = await bd.query(
      `SELECT estado FROM intervenciones WHERE asamblea_id = $1 AND local_id = ANY($2::int[]) AND estado IN ('esperando', 'hablando')`,
      [asamblea.id, presentes]
    );
    if (ya.rows[0]) {
      throw new ErrorApi(409, ya.rows[0].estado === 'hablando' ? 'Ya tienes la palabra.' : 'Ya estás en la fila para hablar.');
    }
    const numeros = await bd.query(
      'SELECT numero FROM locales WHERE id = ANY($1::int[]) ORDER BY array_position($1::int[], id)',
      [presentes]
    );
    const textoLocales = numeros.rows.map((r) => r.numero).join(', ').slice(0, 200);
    const { rows } = await bd.query(
      `INSERT INTO intervenciones (asamblea_id, local_id, locales_texto, nombre, tema) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [asamblea.id, presentes[0], textoLocales, sesion.nombre, tema]
    );
    return rows[0].id;
  });
  tiempoReal.avisar('palabra');
  return { ok: true, id: resultado };
}

async function cancelarMiPalabra({ sesion }) {
  const asamblea = await asambleaAbierta();
  if (!asamblea) throw new ErrorApi(409, 'No hay una asamblea abierta.');
  const ids = localesDeSesion(sesion).map((l) => l.id);
  const { rowCount } = await consulta(
    `UPDATE intervenciones SET estado = 'cancelada', fin_en = now()
     WHERE asamblea_id = $1 AND local_id = ANY($2::int[]) AND estado = 'esperando'`,
    [asamblea.id, ids]
  );
  if (!rowCount) throw new ErrorApi(409, 'No estás en la fila para hablar.');
  tiempoReal.avisar('palabra');
  return { ok: true };
}

// ---------- Logística y administradora ----------

async function buscar(id, bd = { query: consulta }) {
  const { rows } = await bd.query(`SELECT ${CAMPOS} FROM intervenciones i WHERE i.id = $1`, [Number(id)]);
  if (!rows[0]) throw new ErrorApi(404, 'Esa intervención no existe.');
  return rows[0];
}

// Da la palabra: termina a quien estaba hablando y empieza el turno de esta persona.
async function darTurno({ parametros }) {
  const duracion = await leerDuracion();
  await transaccion(async (bd) => {
    const i = await buscar(parametros.id, bd);
    if (i.estado !== 'esperando') throw new ErrorApi(409, 'Esa persona ya no está en la fila.');
    await bd.query(
      `UPDATE intervenciones SET estado = 'terminada', fin_en = now() WHERE asamblea_id = $1 AND estado = 'hablando'`,
      [i.asamblea_id]
    );
    await bd.query(
      `UPDATE intervenciones SET estado = 'hablando', inicio_en = now(),
         termina_en = CASE WHEN $2::int > 0 THEN now() + $2::int * interval '1 second' END
       WHERE id = $1`,
      [i.id, duracion]
    );
  });
  tiempoReal.avisar('palabra');
  return { intervencion: presentar(await buscar(parametros.id)) };
}

async function terminarTurno({ parametros }) {
  const { rowCount } = await consulta(
    `UPDATE intervenciones SET estado = 'terminada', fin_en = now() WHERE id = $1 AND estado = 'hablando'`,
    [Number(parametros.id)]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa persona no tiene la palabra.');
  tiempoReal.avisar('palabra');
  return { ok: true };
}

async function masTiempo({ parametros, cuerpo }) {
  const segundos = Number(cuerpo.segundos || 60);
  if (!Number.isInteger(segundos) || segundos < 10 || segundos > 1800) throw new ErrorApi(400, 'Tiempo no válido.');
  const { rowCount } = await consulta(
    `UPDATE intervenciones SET termina_en = GREATEST(COALESCE(termina_en, now()), now()) + $2 * interval '1 second'
     WHERE id = $1 AND estado = 'hablando'`,
    [Number(parametros.id), segundos]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa persona no tiene la palabra.');
  tiempoReal.avisar('palabra');
  return { intervencion: presentar(await buscar(parametros.id)) };
}

async function quitarDeFila({ parametros }) {
  const { rowCount } = await consulta(
    `UPDATE intervenciones SET estado = 'cancelada', fin_en = now() WHERE id = $1 AND estado = 'esperando'`,
    [Number(parametros.id)]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa persona ya no está en la fila.');
  tiempoReal.avisar('palabra');
  return { ok: true };
}

async function cambiarDuracion({ cuerpo }) {
  const n = Number(cuerpo.duracion_segundos);
  if (!Number.isInteger(n) || n < 0 || n > 3600) throw new ErrorApi(400, 'El tiempo debe estar entre 0 (sin límite) y 60 minutos.');
  await consulta(
    'INSERT INTO configuracion (clave, valor) VALUES ($1, $2) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor',
    [CLAVE_DURACION, String(n)]
  );
  tiempoReal.avisar('palabra');
  return { duracion_segundos: n };
}

// ---------- Acta ----------

async function htmlIntervenciones(asambleaId) {
  const asamblea = await asambleaElegida(asambleaId);
  if (!asamblea) return '';
  const { rows } = await consulta(
    `SELECT ${CAMPOS} FROM intervenciones i WHERE i.asamblea_id = $1 AND i.estado IN ('hablando', 'terminada')
     ORDER BY i.inicio_en, i.id`,
    [asamblea.id]
  );
  if (!rows.length) return '';
  const e = escaparHtml;
  const minutos = (s) => {
    if (s === null || s === undefined) return '';
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  };
  const filas = rows.map((i, n) => `<tr><td>${n + 1}</td><td>${e(i.locales_texto)}</td><td>${e(i.nombre)}</td>
    <td>${e(i.tema || '')}</td><td>${e(i.hora_inicio || '')}</td><td class="n">${minutos(i.segundos_hablados)}</td></tr>`).join('');
  return `<h2>Intervenciones</h2>
<table><thead><tr><th>#</th><th>Local</th><th>Nombre</th><th>Tema</th><th>Hora</th><th>Duración</th></tr></thead>
<tbody>${filas}</tbody></table>`;
}

const rutasPalabra = [
  ['GET', '/api/palabra', verPalabra, 'sesion'],
  ['POST', '/api/palabra', pedirPalabra, 'sesion'],
  ['DELETE', '/api/palabra', cancelarMiPalabra, 'sesion'],
  ['POST', '/api/gestion/palabra/:id/turno', darTurno, 'gestion'],
  ['POST', '/api/gestion/palabra/:id/terminar', terminarTurno, 'gestion'],
  ['POST', '/api/gestion/palabra/:id/tiempo', masTiempo, 'gestion'],
  ['DELETE', '/api/gestion/palabra/:id', quitarDeFila, 'gestion'],
  ['PUT', '/api/gestion/palabra/duracion', cambiarDuracion, 'gestion'],
];

module.exports = { rutasPalabra, htmlIntervenciones, resumenPalabra };
