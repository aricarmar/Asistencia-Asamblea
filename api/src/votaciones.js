'use strict';
// Votaciones: logística escribe la pregunta, todos ven las opciones y cada local vota con su coeficiente.
const { consulta, transaccion } = require('./bd');
const { cifrarClave } = require('./token');
const tiempoReal = require('./tiempo_real');
const { ErrorApi, normalizarNombre, csvCampo, escaparHtml, fechaColombia, horaSql } = require('./utilidades');
const {
  asambleaAbierta, asambleaElegida, buscarLocalPorNumero, asistenciaDeLocal, localesDeSesion, calcularQuorum, lineasOrden,
} = require('./rutas');

const COPROPIEDAD = process.env.NOMBRE_COPROPIEDAD || 'Trebolis Capellanía Centro Comercial';
const ROLES_ASISTENTE = ['propietario', 'apoderado'];
const ROLES_GESTION = ['administradora', 'logistica'];
const OPCIONES_POR_DEFECTO = ['Sí', 'No', 'Abstención'];

const MAYORIAS = {
  simple: 'Mayoría simple: más del 50 % del coeficiente presente',
  calificada: 'Mayoría calificada: al menos el 70 % del coeficiente total',
  eleccion: 'Elección: gana la opción con más coeficiente',
};

const CAMPOS_PREGUNTA = `p.id, p.asamblea_id, p.numero, p.texto, p.opciones, p.estado, p.mayoria, p.duracion_segundos, p.cupos, p.practica,
  p.presentes_locales, p.presentes_coeficiente::float8 AS presentes_coeficiente,
  CASE WHEN p.estado = 'abierta' AND p.cierra_en IS NOT NULL
       THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM (p.cierra_en - now()))))::int END AS segundos_restantes,
  ${horaSql('p.abierta_en')} AS hora_apertura,
  ${horaSql('p.cerrada_en')} AS hora_cierre`;

const redondear = (n, d = 6) => Number(Number(n || 0).toFixed(d));
const MAX_CUPOS = 15;

// Texto de la regla; en elecciones de varios cargos dice cuántos quedan elegidos.
function reglaDe(mayoria, cupos) {
  if (mayoria === 'eleccion' && cupos > 1) return `Elección de ${cupos} cargos: quedan elegidos los ${cupos} con más coeficiente`;
  return MAYORIAS[mayoria];
}

// Cuántas personas se eligen (solo en elecciones; en las demás preguntas es 1).
function leerCupos(mayoria, valor, opciones) {
  if (mayoria !== 'eleccion') return 1;
  const n = valor === undefined || valor === null || valor === '' ? 1 : Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > MAX_CUPOS) throw new ErrorApi(400, `Se pueden elegir entre 1 y ${MAX_CUPOS} cargos.`);
  if (n > opciones.length) throw new ErrorApi(400, `Para elegir ${n} cargos se necesitan al menos ${n} candidatos.`);
  return n;
}

// Opciones que marcó el votante: una sola, o hasta «cupos» en una elección de varios cargos.
function leerSeleccion(p, cuerpo) {
  const cupos = p.cupos || 1;
  const crudas = Array.isArray(cuerpo.opciones) ? cuerpo.opciones : [cuerpo.opcion];
  const lista = [...new Set(crudas.map(Number))];
  if (!lista.length || lista.some((o) => !Number.isInteger(o) || o < 0 || o >= p.opciones.length)) {
    throw new ErrorApi(400, 'Elige una opción.');
  }
  if (lista.length > cupos) {
    throw new ErrorApi(400, cupos === 1 ? 'Elige solo una opción.' : `Puedes elegir máximo ${cupos} candidatos.`);
  }
  return lista;
}

const textoSeleccion = (p, lista) => lista.map((i) => p.opciones[i]).join(', ');
const seleccionDeVoto = (v) => (Array.isArray(v.seleccion) && v.seleccion.length ? v.seleccion : [v.opcion]);

// Al cerrar una votación se guarda quién estaba presente, para que el resultado no cambie si alguien se retira después.
const FOTO_PRESENTES = `presentes_locales = (SELECT COUNT(*) FROM asistencias a
    WHERE a.asamblea_id = preguntas.asamblea_id AND a.hora_salida IS NULL),
  presentes_coeficiente = (SELECT COALESCE(SUM(a.coeficiente), 0) FROM asistencias a
    WHERE a.asamblea_id = preguntas.asamblea_id AND a.hora_salida IS NULL)`;

function leerMayoria(valor) {
  const m = String(valor || 'simple').toLowerCase();
  if (!MAYORIAS[m]) throw new ErrorApi(400, 'Tipo de decisión no válido.');
  return m;
}

function leerDuracion(valor) {
  if (valor === null || valor === undefined || valor === '' || Number(valor) === 0) return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 15 || n > 3600) throw new ErrorApi(400, 'El tiempo debe estar entre 15 segundos y 60 minutos.');
  return n;
}

// Cierra solas las votaciones a las que se les acabó el tiempo.
async function cerrarVencidas() {
  const { rows } = await consulta(
    `UPDATE preguntas SET estado = 'cerrada', cerrada_en = now(), ${FOTO_PRESENTES}
     WHERE estado = 'abierta' AND cierra_en IS NOT NULL AND cierra_en <= now() RETURNING id`
  );
  rows.forEach((r) => tiempoReal.avisar('votacion', { pregunta_id: r.id, cerrada: true, por_tiempo: true }));
  return rows.length;
}

function limpiarOpciones(lista) {
  const opciones = (Array.isArray(lista) && lista.length ? lista : OPCIONES_POR_DEFECTO)
    .map((o) => normalizarNombre(o))
    .filter(Boolean);
  const unicas = [...new Set(opciones.map((o) => o.toLowerCase()))];
  if (opciones.length < 2) throw new ErrorApi(400, 'La pregunta necesita al menos 2 opciones.');
  if (opciones.length > 10) throw new ErrorApi(400, 'Máximo 10 opciones por pregunta.');
  if (unicas.length !== opciones.length) throw new ErrorApi(400, 'Hay opciones repetidas.');
  if (opciones.some((o) => o.length > 120)) throw new ErrorApi(400, 'Cada opción puede tener máximo 120 letras.');
  return opciones;
}

async function buscarPregunta(id, bd = { query: consulta }) {
  const { rows } = await bd.query(`SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.id = $1`, [Number(id)]);
  if (!rows[0]) throw new ErrorApi(404, 'Esa pregunta no existe.');
  return rows[0];
}

// Resultados por coeficiente: votos, suma de coeficiente y porcentajes de cada opción.
async function calcularResultados(p, bd = { query: consulta }) {
  const cupos = p.cupos || 1;
  // Cada voto suma su coeficiente a cada opción que marcó (en elecciones de varios cargos pueden ser varias).
  const [votos, totalVotos, presentes, total] = await Promise.all([
    bd.query(
      `SELECT e.valor::int AS opcion, COUNT(*)::int AS votos, COALESCE(SUM(v.coeficiente), 0)::float8 AS coeficiente
       FROM votos v, jsonb_array_elements_text(COALESCE(v.seleccion, jsonb_build_array(v.opcion))) AS e(valor)
       WHERE v.pregunta_id = $1 GROUP BY 1`,
      [p.id]
    ),
    bd.query(
      'SELECT COUNT(*)::int AS locales, COALESCE(SUM(coeficiente), 0)::float8 AS coeficiente FROM votos WHERE pregunta_id = $1',
      [p.id]
    ),
    p.estado === 'cerrada' && p.presentes_locales !== null && p.presentes_locales !== undefined
      ? Promise.resolve({ rows: [{ locales: p.presentes_locales, coeficiente: Number(p.presentes_coeficiente) || 0 }] })
      : bd.query(
        `SELECT COUNT(*)::int AS locales, COALESCE(SUM(coeficiente), 0)::float8 AS coeficiente
         FROM asistencias WHERE asamblea_id = $1 AND hora_salida IS NULL`,
        [p.asamblea_id]
      ),
    bd.query('SELECT COALESCE(SUM(coeficiente), 0)::float8 AS coeficiente FROM locales WHERE activo'),
  ]);
  const porOpcion = new Map(votos.rows.map((v) => [v.opcion, v]));
  const coefPresente = presentes.rows[0].coeficiente;
  const coefTotal = total.rows[0].coeficiente;
  const votaron = totalVotos.rows[0];
  const opciones = p.opciones.map((texto, indice) => {
    const v = porOpcion.get(indice) || { votos: 0, coeficiente: 0 };
    return {
      indice,
      texto,
      votos: v.votos,
      coeficiente: redondear(v.coeficiente),
      porcentaje_presentes: coefPresente > 0 ? redondear((v.coeficiente / coefPresente) * 100, 2) : 0,
      porcentaje_votos: votaron.coeficiente > 0 ? redondear((v.coeficiente / votaron.coeficiente) * 100, 2) : 0,
      porcentaje_total: coefTotal > 0 ? redondear((v.coeficiente / coefTotal) * 100, 2) : 0,
    };
  });
  let ganadora = null;
  let empate = false;
  if (votaron.locales > 0) {
    const mayor = Math.max(...opciones.map((o) => o.coeficiente));
    const empatadas = opciones.filter((o) => o.coeficiente === mayor);
    if (empatadas.length === 1) ganadora = empatadas[0].indice;
    else empate = mayor > 0;
  }
  // Elegidos: los «cupos» con más coeficiente. Si hay empate en el último puesto, ese puesto queda sin definir.
  let ganadores = [];
  if (cupos === 1) {
    ganadores = ganadora === null ? [] : [ganadora];
  } else {
    const conVotos = opciones.filter((o) => o.coeficiente > 0).sort((a, b) => b.coeficiente - a.coeficiente);
    const siguiente = conVotos[cupos];
    const ultimo = conVotos[cupos - 1];
    if (siguiente && ultimo && Math.abs(siguiente.coeficiente - ultimo.coeficiente) < 1e-9) {
      empate = true;
      ganadores = conVotos.filter((o) => o.coeficiente - siguiente.coeficiente > 1e-9).map((o) => o.indice);
    } else {
      ganadores = conVotos.slice(0, cupos).map((o) => o.indice);
      empate = false;
    }
  }
  // La primera opción (normalmente «Sí») es la opción a favor.
  const mayoria = p.mayoria || 'simple';
  let aprobada = null;
  let porcentajeFavor = null;
  if (mayoria === 'simple' && opciones[0]) {
    porcentajeFavor = opciones[0].porcentaje_presentes;
    aprobada = coefPresente > 0 && opciones[0].coeficiente > coefPresente / 2;
  } else if (mayoria === 'calificada' && opciones[0]) {
    porcentajeFavor = opciones[0].porcentaje_total;
    aprobada = coefTotal > 0 && opciones[0].coeficiente >= coefTotal * 0.7 - 1e-9;
  }
  return {
    mayoria,
    regla: reglaDe(mayoria, cupos),
    cupos,
    ganadores,
    empate,
    aprobada,
    porcentaje_favor: porcentajeFavor,
    opciones,
    votaron_locales: votaron.locales,
    votaron_coeficiente: redondear(votaron.coeficiente),
    presentes_al_cierre: p.estado === 'cerrada' && p.presentes_locales !== null && p.presentes_locales !== undefined,
    presentes_locales: presentes.rows[0].locales,
    presentes_coeficiente: redondear(coefPresente),
    faltan_locales: Math.max(presentes.rows[0].locales - votaron.locales, 0),
    faltan_coeficiente: redondear(Math.max(coefPresente - votaron.coeficiente, 0)),
    coeficiente_total: redondear(coefTotal),
    ganadora,
  };
}

async function presentarPregunta(p, conResultados, bd) {
  const base = {
    id: p.id,
    asamblea_id: p.asamblea_id,
    numero: p.numero,
    texto: p.texto,
    opciones: p.opciones,
    estado: p.estado,
    mayoria: p.mayoria || 'simple',
    regla: reglaDe(p.mayoria || 'simple', p.cupos || 1),
    cupos: p.cupos || 1,
    practica: Boolean(p.practica),
    duracion_segundos: p.duracion_segundos,
    segundos_restantes: p.segundos_restantes,
    hora_apertura: p.hora_apertura,
    hora_cierre: p.hora_cierre,
  };
  if (conResultados) base.resultados = await calcularResultados(p, bd);
  return base;
}

// ---------- Para todos (propietarios, apoderados y gestión) ----------

async function votacionActual({ sesion }) {
  await cerrarVencidas();
  const asamblea = await asambleaAbierta();
  const gestion = ROLES_GESTION.includes(sesion.rol);
  const respuesta = { asamblea, pregunta: null, ultima: null, puede_votar: false, motivo: null, mi_voto: null };
  if (!asamblea) {
    respuesta.motivo = 'No hay una asamblea abierta.';
    return respuesta;
  }
  const abierta = await consulta(`SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.estado = 'abierta' AND p.asamblea_id = $1`, [asamblea.id]);
  const cerrada = await consulta(
    `SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.estado = 'cerrada' AND p.asamblea_id = $1
     ORDER BY p.cerrada_en DESC NULLS LAST, p.id DESC LIMIT 1`,
    [asamblea.id]
  );
  if (abierta.rows[0]) respuesta.pregunta = await presentarPregunta(abierta.rows[0], gestion);
  if (cerrada.rows[0]) respuesta.ultima = await presentarPregunta(cerrada.rows[0], true);

  if (ROLES_ASISTENTE.includes(sesion.rol)) {
    // Cada local de la sesión: si está presente y si ya votó.
    const locales = [];
    for (const { id } of localesDeSesion(sesion)) {
      const { rows } = await consulta('SELECT id, numero, coeficiente::float8 AS coeficiente FROM locales WHERE id = $1 AND activo', [id]);
      if (!rows[0]) continue;
      const asistencia = await asistenciaDeLocal(asamblea.id, id);
      let voto = null;
      if (respuesta.pregunta) {
        const v = await consulta(
          `SELECT opcion, seleccion, ${horaSql('hora')} AS hora FROM votos WHERE pregunta_id = $1 AND local_id = $2`,
          [respuesta.pregunta.id, id]
        );
        voto = v.rows[0] || null;
      }
      locales.push({
        numero: rows[0].numero,
        coeficiente: rows[0].coeficiente,
        presente: Boolean(asistencia && !asistencia.salida),
        retirado: Boolean(asistencia && asistencia.salida),
        voto,
      });
    }
    const pendientes = locales.filter((l) => l.presente && !l.voto);
    const votados = locales.filter((l) => l.voto);
    respuesta.locales = locales;
    respuesta.local_numero = (pendientes.length ? pendientes : locales).map((l) => l.numero).join(', ') || null;
    respuesta.coeficiente = redondear((pendientes.length ? pendientes : locales.filter((l) => l.presente)).reduce((s, l) => s + l.coeficiente, 0));
    if (respuesta.pregunta) {
      if (pendientes.length) {
        respuesta.puede_votar = true;
      } else if (votados.length) {
        const sel = seleccionDeVoto(votados[0].voto);
        respuesta.mi_voto = {
          opcion: votados[0].voto.opcion, seleccion: sel, texto: textoSeleccion(respuesta.pregunta, sel), hora: votados[0].voto.hora,
        };
        respuesta.motivo = votados.length > 1 ? 'Tus locales ya votaron esta pregunta.' : 'Tu local ya votó esta pregunta.';
      } else if (locales.some((l) => l.retirado)) {
        respuesta.motivo = 'Te retiraste de la asamblea. Si volviste, toca «Volver a ingresar» en «Mi asistencia».';
      } else {
        respuesta.motivo = 'Para votar, primero registra tu asistencia en «Mi asistencia».';
      }
    } else {
      respuesta.motivo = 'No hay una votación abierta en este momento.';
    }
  }
  return respuesta;
}

async function votar({ sesion, cuerpo }) {
  if (!ROLES_ASISTENTE.includes(sesion.rol)) throw new ErrorApi(403, 'Solo propietarios y apoderados votan desde aquí.');
  await cerrarVencidas();
  const resultado = await transaccion(async (bd) => {
    const p = await buscarPregunta(cuerpo.pregunta_id, bd);
    if (p.estado !== 'abierta') throw new ErrorApi(409, 'Esta votación ya se cerró.');
    const seleccion = leerSeleccion(p, cuerpo);
    const opcion = seleccion[0];
    const seleccionJson = (p.cupos || 1) > 1 ? JSON.stringify(seleccion) : null;
    // Un solo voto vale por todos los locales presentes de la sesión que aún no han votado.
    let coeficiente = 0;
    const numeros = [];
    let presentes = 0;
    for (const { id } of localesDeSesion(sesion)) {
      const asistencia = await asistenciaDeLocal(p.asamblea_id, id, bd);
      if (!asistencia || asistencia.salida) continue;
      presentes += 1;
      const insertado = await bd.query(
        `INSERT INTO votos (pregunta_id, local_id, opcion, coeficiente, tipo, votante_nombre, votante_cedula, registrado_por, seleccion)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'asistente', $8::jsonb)
         ON CONFLICT (pregunta_id, local_id) DO NOTHING RETURNING id`,
        [p.id, id, opcion, asistencia.coeficiente, asistencia.tipo, sesion.nombre, sesion.cedula, seleccionJson]
      );
      if (insertado.rows[0]) {
        coeficiente += asistencia.coeficiente;
        const { rows } = await bd.query('SELECT numero FROM locales WHERE id = $1', [id]);
        numeros.push(rows[0].numero);
      }
    }
    if (!presentes) throw new ErrorApi(409, 'Para votar, primero registra tu asistencia.');
    if (!numeros.length) throw new ErrorApi(409, presentes > 1 ? 'Tus locales ya votaron esta pregunta.' : 'Tu local ya votó esta pregunta.');
    return { p, seleccion, coeficiente: redondear(coeficiente), numeros };
  });
  tiempoReal.avisar('voto', { pregunta_id: resultado.p.id });
  return {
    ok: true,
    opcion: resultado.seleccion[0],
    seleccion: resultado.seleccion,
    texto: textoSeleccion(resultado.p, resultado.seleccion),
    coeficiente: resultado.coeficiente,
    locales: resultado.numeros,
  };
}

// ---------- Logística y administradora ----------

async function listarPreguntas({ consultaUrl }) {
  await cerrarVencidas();
  const asamblea = await asambleaElegida(consultaUrl.get('asamblea_id'));
  if (!asamblea) return { asamblea: null, preguntas: [] };
  const { rows } = await consulta(`SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.asamblea_id = $1 ORDER BY p.numero DESC`, [asamblea.id]);
  const preguntas = [];
  for (const p of rows) preguntas.push(await presentarPregunta(p, true));
  return { asamblea, preguntas, opciones_por_defecto: OPCIONES_POR_DEFECTO };
}

async function crearPregunta({ cuerpo }) {
  const texto = String(cuerpo.texto || '').trim();
  if (texto.length < 3) throw new ErrorApi(400, 'Escribe la pregunta.');
  if (texto.length > 1000) throw new ErrorApi(400, 'La pregunta es demasiado larga (máximo 1000 letras).');
  const opciones = limpiarOpciones(cuerpo.opciones);
  const mayoria = leerMayoria(cuerpo.mayoria);
  const cupos = leerCupos(mayoria, cuerpo.cupos, opciones);
  const duracion = leerDuracion(cuerpo.duracion_segundos);
  const asamblea = await asambleaAbierta();
  if (!asamblea) throw new ErrorApi(409, 'Primero la administradora debe abrir la asamblea.');
  if (cuerpo.abrir === true) {
    const otra = await consulta(`SELECT numero FROM preguntas WHERE estado = 'abierta'`);
    if (otra.rows[0]) throw new ErrorApi(409, `Ya está abierta la pregunta ${otra.rows[0].numero}. Ciérrala primero.`);
  }
  const { rows } = await consulta(
    `INSERT INTO preguntas (asamblea_id, numero, texto, opciones, mayoria, duracion_segundos, cupos, practica)
     VALUES ($1,
       CASE WHEN $7 THEN (SELECT LEAST(0, COALESCE(MIN(numero), 0)) - 1 FROM preguntas WHERE asamblea_id = $1)
            ELSE (SELECT COALESCE(MAX(numero), 0) + 1 FROM preguntas WHERE asamblea_id = $1 AND NOT practica) END,
       $2, $3::jsonb, $4, $5, $6, $7)
     RETURNING id`,
    [asamblea.id, texto, JSON.stringify(opciones), mayoria, duracion, cupos, cuerpo.practica === true]
  );
  const p = await buscarPregunta(rows[0].id);
  // Si se pide, se abre de una vez.
  if (cuerpo.abrir === true) return abrirPregunta({ parametros: { id: p.id } });
  tiempoReal.avisar('votacion');
  return { pregunta: await presentarPregunta(p, true) };
}

async function editarPregunta({ parametros, cuerpo }) {
  const p = await buscarPregunta(parametros.id);
  if (p.estado !== 'creada') throw new ErrorApi(409, 'Solo se pueden editar preguntas que todavía no se han abierto.');
  const texto = String(cuerpo.texto || '').trim();
  if (texto.length < 3) throw new ErrorApi(400, 'Escribe la pregunta.');
  const opciones = limpiarOpciones(cuerpo.opciones);
  const mayoria = leerMayoria(cuerpo.mayoria ?? p.mayoria);
  const cupos = leerCupos(mayoria, cuerpo.cupos === undefined ? p.cupos : cuerpo.cupos, opciones);
  const duracion = cuerpo.duracion_segundos === undefined ? p.duracion_segundos : leerDuracion(cuerpo.duracion_segundos);
  await consulta(
    'UPDATE preguntas SET texto = $2, opciones = $3::jsonb, mayoria = $4, duracion_segundos = $5, cupos = $6 WHERE id = $1',
    [p.id, texto, JSON.stringify(opciones), mayoria, duracion, cupos]
  );
  tiempoReal.avisar('votacion');
  return { pregunta: await presentarPregunta(await buscarPregunta(p.id), true) };
}

async function abrirPregunta({ parametros }) {
  const p = await buscarPregunta(parametros.id);
  const asamblea = await asambleaAbierta();
  if (!asamblea || asamblea.id !== p.asamblea_id) throw new ErrorApi(409, 'La asamblea de esta pregunta no está abierta.');
  const otra = await consulta(`SELECT id, numero FROM preguntas WHERE estado = 'abierta' AND id <> $1`, [p.id]);
  if (otra.rows[0]) throw new ErrorApi(409, `Ya está abierta la pregunta ${otra.rows[0].numero}. Ciérrala primero.`);
  await consulta(
    `UPDATE preguntas SET estado = 'abierta', abierta_en = COALESCE(abierta_en, now()), cerrada_en = NULL,
       presentes_locales = NULL, presentes_coeficiente = NULL,
       cierra_en = CASE WHEN duracion_segundos IS NULL THEN NULL ELSE now() + duracion_segundos * interval '1 second' END
     WHERE id = $1`,
    [p.id]
  );
  tiempoReal.avisar('votacion', { pregunta_id: p.id, abierta: true });
  return { pregunta: await presentarPregunta(await buscarPregunta(p.id), true) };
}

async function cerrarPregunta({ parametros }) {
  const { rowCount } = await consulta(
    `UPDATE preguntas SET estado = 'cerrada', cerrada_en = now(), ${FOTO_PRESENTES} WHERE id = $1 AND estado = 'abierta'`,
    [Number(parametros.id)]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa votación no está abierta.');
  tiempoReal.avisar('votacion', { pregunta_id: Number(parametros.id), cerrada: true });
  return { pregunta: await presentarPregunta(await buscarPregunta(parametros.id), true) };
}

// Logística le da más tiempo a la votación abierta (por ejemplo +1 minuto).
async function agregarTiempo({ parametros, cuerpo }) {
  const segundos = Number(cuerpo.segundos || 60);
  if (!Number.isInteger(segundos) || segundos < 10 || segundos > 1800) throw new ErrorApi(400, 'Tiempo no válido.');
  await cerrarVencidas();
  const { rowCount } = await consulta(
    `UPDATE preguntas SET cierra_en = GREATEST(COALESCE(cierra_en, now()), now()) + $2 * interval '1 second'
     WHERE id = $1 AND estado = 'abierta'`,
    [Number(parametros.id), segundos]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa votación no está abierta.');
  tiempoReal.avisar('votacion', { pregunta_id: Number(parametros.id), tiempo: true });
  return { pregunta: await presentarPregunta(await buscarPregunta(parametros.id), true) };
}

// Pantalla para proyectar en la asamblea (video beam).
async function proyeccion() {
  await cerrarVencidas();
  const asamblea = await asambleaElegida();
  const quorum = await calcularQuorum(asamblea);
  const datos = { asamblea, quorum, orden_dia: [], punto_actual: null, pregunta: null, ultima: null, palabra: null };
  if (!asamblea) return datos;
  datos.palabra = await require('./palabra').resumenPalabra(asamblea.estado === 'abierta' ? asamblea.id : null);
  datos.orden_dia = lineasOrden(asamblea.orden_dia);
  datos.punto_actual = asamblea.punto_actual;
  const abierta = await consulta(`SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.estado = 'abierta' AND p.asamblea_id = $1`, [asamblea.id]);
  const cerrada = await consulta(
    `SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.estado = 'cerrada' AND p.asamblea_id = $1
     ORDER BY p.cerrada_en DESC NULLS LAST, p.id DESC LIMIT 1`,
    [asamblea.id]
  );
  if (abierta.rows[0]) datos.pregunta = await presentarPregunta(abierta.rows[0], true);
  if (cerrada.rows[0]) datos.ultima = await presentarPregunta(cerrada.rows[0], true);
  return datos;
}

async function borrarPregunta({ parametros, consultaUrl }) {
  const p = await buscarPregunta(parametros.id);
  if (p.estado === 'abierta') throw new ErrorApi(409, 'Primero cierra la votación y luego bórrala.');
  const { rows } = await consulta('SELECT COUNT(*)::int AS votos FROM votos WHERE pregunta_id = $1', [p.id]);
  if (rows[0].votos > 0 && consultaUrl.get('forzar') !== 'si') {
    throw new ErrorApi(409, `Esta pregunta tiene ${rows[0].votos} votos. Confirma escribiendo BORRAR.`);
  }
  await consulta('DELETE FROM preguntas WHERE id = $1', [p.id]);
  tiempoReal.avisar('votacion');
  return { ok: true, votos_borrados: rows[0].votos };
}

// Locales presentes que todavía no han votado esta pregunta (para avisarles o registrarles el voto manual).
async function faltanPorVotar({ parametros }) {
  const p = await buscarPregunta(parametros.id);
  const { rows } = await consulta(
    `SELECT l.numero, a.tipo, a.asistente_nombre AS nombre, a.coeficiente::float8 AS coeficiente
     FROM asistencias a JOIN locales l ON l.id = a.local_id
     WHERE a.asamblea_id = $1 AND a.hora_salida IS NULL
       AND NOT EXISTS (SELECT 1 FROM votos v WHERE v.pregunta_id = $2 AND v.local_id = a.local_id)
     ORDER BY length(l.numero), l.numero`,
    [p.asamblea_id, p.id]
  );
  return {
    pregunta_id: p.id,
    faltan: rows,
    coeficiente: redondear(rows.reduce((s, r) => s + r.coeficiente, 0)),
  };
}

async function listarVotos({ parametros }) {
  const p = await buscarPregunta(parametros.id);
  const { rows } = await consulta(
    `SELECT v.id, l.numero, v.opcion, v.seleccion, v.coeficiente::float8 AS coeficiente, v.tipo, v.votante_nombre, v.votante_cedula,
            v.registrado_por, ${horaSql('v.hora')} AS hora
     FROM votos v JOIN locales l ON l.id = v.local_id
     WHERE v.pregunta_id = $1
     ORDER BY NULLIF(regexp_replace(l.numero, '\\D', '', 'g'), '')::numeric NULLS LAST, l.numero`,
    [p.id]
  );
  return {
    pregunta: await presentarPregunta(p, true),
    votos: rows.map((v) => ({ ...v, seleccion: seleccionDeVoto(v), opcion_texto: textoSeleccion(p, seleccionDeVoto(v)) })),
  };
}

// Voto de alguien que no tiene celular (lo registra logística o la administradora).
async function votoManual({ parametros, cuerpo, sesion }) {
  await cerrarVencidas();
  const resultado = await transaccion(async (bd) => {
    const p = await buscarPregunta(parametros.id, bd);
    if (p.estado !== 'abierta') throw new ErrorApi(409, 'Esta votación no está abierta.');
    const seleccion = leerSeleccion(p, cuerpo);
    const opcion = seleccion[0];
    const seleccionJson = (p.cupos || 1) > 1 ? JSON.stringify(seleccion) : null;
    const local = await buscarLocalPorNumero(cuerpo.numero, bd);
    const asistencia = await asistenciaDeLocal(p.asamblea_id, local.id, bd);
    if (!asistencia) throw new ErrorApi(409, `El local ${local.numero} no ha registrado asistencia. Regístrala primero.`);
    if (asistencia.salida) {
      throw new ErrorApi(409, `El local ${local.numero} se retiró a las ${asistencia.salida}. Si volvió, márcale el reingreso en Asistencia.`);
    }
    const valores = [p.id, local.id, opcion, asistencia.coeficiente, asistencia.tipo, asistencia.asistente_nombre,
      asistencia.asistente_cedula, sesion.rol, seleccionJson];
    const insertado = await bd.query(
      `INSERT INTO votos (pregunta_id, local_id, opcion, coeficiente, tipo, votante_nombre, votante_cedula, registrado_por, seleccion)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (pregunta_id, local_id) DO NOTHING RETURNING id`,
      valores
    );
    if (!insertado.rows[0]) {
      if (cuerpo.reemplazar !== true) {
        const { rows } = await bd.query('SELECT opcion, seleccion FROM votos WHERE pregunta_id = $1 AND local_id = $2', [p.id, local.id]);
        throw new ErrorApi(409, `El local ${local.numero} ya votó «${textoSeleccion(p, seleccionDeVoto(rows[0]))}».`);
      }
      await bd.query(
        'UPDATE votos SET opcion = $3, registrado_por = $4, seleccion = $5::jsonb, hora = now() WHERE pregunta_id = $1 AND local_id = $2',
        [p.id, local.id, opcion, sesion.rol, seleccionJson]
      );
    }
    return { p, local, seleccion };
  });
  tiempoReal.avisar('voto', { pregunta_id: resultado.p.id });
  return { ok: true, numero: resultado.local.numero, texto: textoSeleccion(resultado.p, resultado.seleccion) };
}

async function borrarVoto({ parametros }) {
  const { rows } = await consulta('DELETE FROM votos WHERE id = $1 RETURNING pregunta_id', [Number(parametros.id)]);
  if (!rows[0]) throw new ErrorApi(404, 'Ese voto no existe.');
  tiempoReal.avisar('voto', { pregunta_id: rows[0].pregunta_id });
  return { ok: true };
}

// ---------- Informes ----------

async function datosVotaciones(asambleaId) {
  const asamblea = await asambleaElegida(asambleaId);
  if (!asamblea) throw new ErrorApi(404, 'Todavía no hay asambleas.');
  // Las votaciones de práctica no cuentan: no salen en el acta ni en el Excel.
  const { rows } = await consulta(
    `SELECT ${CAMPOS_PREGUNTA} FROM preguntas p WHERE p.asamblea_id = $1 AND NOT p.practica ORDER BY p.numero`,
    [asamblea.id]
  );
  const preguntas = [];
  for (const p of rows) preguntas.push(await presentarPregunta(p, true));
  return { asamblea, preguntas };
}

async function exportarVotacionesCsv({ consultaUrl }) {
  const { asamblea, preguntas } = await datosVotaciones(consultaUrl.get('asamblea_id'));
  const dec = (n) => String(n ?? '').replace('.', ',');
  const linea = (campos) => campos.map(csvCampo).join(';');
  const lineas = [linea([COPROPIEDAD]), linea(['Asamblea', asamblea.nombre]), linea(['Fecha', fechaColombia(asamblea.fecha)]), ''];
  for (const p of preguntas) {
    const r = p.resultados;
    lineas.push(linea([`Pregunta ${p.numero}`, p.texto]));
    lineas.push(linea(['Estado', p.estado === 'cerrada' ? 'Cerrada' : p.estado === 'abierta' ? 'Abierta' : 'Sin abrir']));
    lineas.push(linea(['Tipo de decisión', r.regla]));
    if (r.aprobada !== null) lineas.push(linea(['Resultado', r.aprobada ? 'APROBADA' : 'NO APROBADA']));
    if (r.mayoria === 'eleccion') {
      lineas.push(linea([r.cupos > 1 ? 'Elegidos' : 'Elegido', r.ganadores.map((i) => p.opciones[i]).join(', ') || 'Sin definir']));
      if (r.empate) lineas.push(linea(['Empate', 'Hay empate: se debe definir el último puesto']));
    }
    lineas.push(linea([r.cupos > 1 ? 'Candidato' : 'Opción', 'Votos (locales)', 'Coeficiente', '% de los presentes', '% de los votos', '% del total']));
    r.opciones.forEach((o) => lineas.push(linea([o.texto, o.votos, dec(o.coeficiente), dec(o.porcentaje_presentes), dec(o.porcentaje_votos), dec(o.porcentaje_total)])));
    lineas.push(linea(['No votaron (presentes)', r.faltan_locales, dec(r.faltan_coeficiente)]));
    lineas.push('');
    const detalle = await listarVotos({ parametros: { id: p.id } });
    lineas.push(linea(['Local', 'Coeficiente', 'Votó', 'Asiste como', 'Nombre', 'Cédula', 'Hora', 'Registrado por']));
    detalle.votos.forEach((v) => lineas.push(linea([v.numero, dec(v.coeficiente), v.opcion_texto,
      v.tipo === 'apoderado' ? 'Apoderado' : 'Propietario', v.votante_nombre, v.votante_cedula, v.hora,
      v.registrado_por === 'asistente' ? 'App' : v.registrado_por === 'logistica' ? 'Logística' : 'Administradora'])));
    lineas.push('');
  }
  return {
    __crudo: true,
    tipo: 'text/csv; charset=utf-8',
    cabeceras: { 'Content-Disposition': `attachment; filename="votaciones-${asamblea.fecha}.csv"` },
    cuerpo: '﻿' + lineas.join('\r\n'),
  };
}

// Sección de votaciones para el acta (HTML).
async function htmlVotaciones(asambleaId) {
  const { preguntas } = await datosVotaciones(asambleaId);
  if (!preguntas.length) return '';
  const e = escaparHtml;
  const d = (n) => e(String(n).replace('.', ','));
  const bloques = preguntas.map((p) => {
    const r = p.resultados;
    const filas = r.opciones.map((o) => `<tr${r.ganadores.includes(o.indice) ? ' class="gana"' : ''}><td>${e(o.texto)}${r.mayoria === 'eleccion' && r.ganadores.includes(o.indice) ? ' ✓ <b>ELEGIDO</b>' : ''}</td><td class="n">${o.votos}</td>
      <td class="n">${d(o.coeficiente)}</td><td class="n">${d(o.porcentaje_presentes)} %</td><td class="n">${d(o.porcentaje_total)} %</td></tr>`).join('');
    const decision = r.aprobada === null ? '' : `<div class="${r.aprobada ? 'si' : 'no'}">${r.aprobada ? 'APROBADA' : 'NO APROBADA'}
      <span>(${e(r.regla)}; a favor: ${d(r.porcentaje_favor)} %)</span></div>`;
    const eleccion = r.mayoria !== 'eleccion' ? '' : `<div class="${r.ganadores.length ? 'si' : 'no'}">${r.cupos > 1 ? 'Elegidos' : 'Elegido'}: ${e(r.ganadores.map((i) => p.opciones[i]).join(', ') || 'sin definir')}
      <span>(${e(r.regla)})</span></div>${r.empate ? '<div class="no">Hay empate: se debe definir el último puesto</div>' : ''}`;
    return `<h3>Pregunta ${p.numero}: ${e(p.texto)}</h3>${decision}${eleccion}
      <div class="sub">${p.estado === 'cerrada' ? `Votación cerrada a las ${e(p.hora_cierre || '')}` : p.estado === 'abierta' ? 'Votación abierta' : 'Sin abrir'}
      · Votaron ${r.votaron_locales} de ${r.presentes_locales} locales presentes${r.cupos > 1 ? ` · cada local podía marcar hasta ${r.cupos}` : ''}</div>
      <table><thead><tr><th>${r.cupos > 1 ? 'Candidato' : 'Opción'}</th><th>Votos</th><th>Coeficiente</th><th>% de los presentes</th><th>% del total</th></tr></thead>
      <tbody>${filas}<tr><td>No votaron</td><td class="n">${r.faltan_locales}</td><td class="n">${d(r.faltan_coeficiente)}</td><td></td><td></td></tr></tbody></table>`;
  }).join('');
  return `<h2>Votaciones</h2>${bloques}`;
}

// ---------- Cuenta de logística (la crea la administradora) ----------

async function verLogistica() {
  const { rows } = await consulta("SELECT usuario, nombre FROM administradores WHERE rol = 'logistica' ORDER BY id LIMIT 1");
  return { existe: Boolean(rows[0]), usuario: rows[0] ? rows[0].usuario : 'logistica', nombre: rows[0] ? rows[0].nombre : '' };
}

async function guardarLogistica({ cuerpo }) {
  const nombre = normalizarNombre(cuerpo.nombre) || 'Logística';
  const clave = String(cuerpo.clave || '');
  const { rows } = await consulta("SELECT id FROM administradores WHERE rol = 'logistica' ORDER BY id LIMIT 1");
  if (clave && clave.length < 6) throw new ErrorApi(400, 'La contraseña debe tener al menos 6 caracteres.');
  if (!rows[0]) {
    if (!clave) throw new ErrorApi(400, 'Escribe una contraseña para la cuenta de logística.');
    const choque = await consulta("SELECT id FROM administradores WHERE usuario = 'logistica'");
    if (choque.rows[0]) throw new ErrorApi(409, 'Ya existe un usuario llamado logistica.');
    await consulta(
      "INSERT INTO administradores (usuario, nombre, clave_hash, rol) VALUES ('logistica', $1, $2, 'logistica')",
      [nombre, cifrarClave(clave)]
    );
  } else if (clave) {
    await consulta('UPDATE administradores SET nombre = $2, clave_hash = $3 WHERE id = $1', [rows[0].id, nombre, cifrarClave(clave)]);
  } else {
    await consulta('UPDATE administradores SET nombre = $2 WHERE id = $1', [rows[0].id, nombre]);
  }
  return verLogistica();
}

// acceso: 'sesion' = cualquiera con sesión, 'gestion' = administradora o logística, 'admin' = solo administradora
const rutasVotacion = [
  ['GET', '/api/votacion/actual', votacionActual, 'sesion'],
  ['POST', '/api/votacion/votar', votar, 'sesion'],

  ['GET', '/api/gestion/preguntas', listarPreguntas, 'gestion'],
  ['POST', '/api/gestion/preguntas', crearPregunta, 'gestion'],
  ['PUT', '/api/gestion/preguntas/:id', editarPregunta, 'gestion'],
  ['POST', '/api/gestion/preguntas/:id/abrir', abrirPregunta, 'gestion'],
  ['POST', '/api/gestion/preguntas/:id/cerrar', cerrarPregunta, 'gestion'],
  ['POST', '/api/gestion/preguntas/:id/tiempo', agregarTiempo, 'gestion'],
  ['GET', '/api/gestion/proyeccion', proyeccion, 'gestion'],
  ['DELETE', '/api/gestion/preguntas/:id', borrarPregunta, 'gestion'],
  ['GET', '/api/gestion/preguntas/:id/votos', listarVotos, 'gestion'],
  ['GET', '/api/gestion/preguntas/:id/faltan', faltanPorVotar, 'gestion'],
  ['POST', '/api/gestion/preguntas/:id/votos', votoManual, 'gestion'],
  ['DELETE', '/api/gestion/votos/:id', borrarVoto, 'gestion'],
  ['GET', '/api/gestion/informes/votaciones.csv', exportarVotacionesCsv, 'gestion'],

  ['GET', '/api/admin/logistica', verLogistica, 'admin'],
  ['PUT', '/api/admin/logistica', guardarLogistica, 'admin'],
];

module.exports = { rutasVotacion, htmlVotaciones, cerrarVencidas, ROLES_GESTION };
