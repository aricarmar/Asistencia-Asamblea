'use strict';
// Historia del quórum: se guarda una foto del quórum en los momentos importantes de la asamblea,
// para que el acta muestre cómo cambió (y nadie pueda decir después que no había quórum).
const { consulta } = require('./bd');
const tiempoReal = require('./tiempo_real');
const { ErrorApi, escaparHtml, horaSql } = require('./utilidades');

const TITULOS = {
  apertura: 'Se abrió la asamblea',
  quorum_si: 'Se alcanzó el quórum',
  quorum_recuperado: 'Se recuperó el quórum',
  quorum_no: 'Se perdió el quórum',
  votacion_abierta: 'Se abrió una votación',
  votacion_cerrada: 'Se cerró una votación',
  cierre: 'Se cerró la asamblea',
};

// Las fotos se guardan una tras otra, en orden, para no mezclarse.
let cola = Promise.resolve();
function enCola(tarea) {
  cola = cola.then(tarea).catch((err) => {
    if (process.env.NODE_ENV !== 'test') console.error('Historia del quórum:', err.message);
  });
  return cola;
}

async function foto(asambleaId, evento, detalle = null) {
  const { asambleaElegida, calcularQuorum } = require('./rutas');
  const asamblea = await asambleaElegida(asambleaId);
  if (!asamblea) return;
  const q = await calcularQuorum(asamblea);
  await consulta(
    `INSERT INTO quorum_historial (asamblea_id, evento, detalle, locales, coeficiente, porcentaje, hay_quorum)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [asamblea.id, evento, detalle ? String(detalle).slice(0, 250) : null, q.locales_presentes, q.coeficiente_presente,
      q.porcentaje, q.hay_quorum]
  );
  tiempoReal.avisar('quorum_historia', { asamblea_id: asamblea.id });
}

// Cuando cambia la asistencia: ¿se alcanzó, se perdió o se recuperó el quórum?
async function revisarCambioDeQuorum() {
  const { asambleaAbierta, calcularQuorum } = require('./rutas');
  const asamblea = await asambleaAbierta();
  if (!asamblea) return;
  const q = await calcularQuorum(asamblea);
  const { rows } = await consulta(
    `SELECT evento FROM quorum_historial WHERE asamblea_id = $1 AND evento IN ('quorum_si', 'quorum_recuperado', 'quorum_no')
     ORDER BY momento DESC, id DESC LIMIT 1`,
    [asamblea.id]
  );
  const ultimo = rows[0] ? rows[0].evento : null;
  if (q.hay_quorum && ultimo === null) await foto(asamblea.id, 'quorum_si');
  else if (q.hay_quorum && ultimo === 'quorum_no') await foto(asamblea.id, 'quorum_recuperado');
  else if (!q.hay_quorum && (ultimo === 'quorum_si' || ultimo === 'quorum_recuperado')) await foto(asamblea.id, 'quorum_no');
}

async function alAviso(evento, datos) {
  if (evento === 'asistencia' || evento === 'locales') return revisarCambioDeQuorum();
  if (evento === 'asamblea' && datos.abierta) {
    await foto(datos.asamblea_id, 'apertura');
    return revisarCambioDeQuorum();
  }
  if (evento === 'asamblea' && datos.cerrada) return foto(datos.asamblea_id, 'cierre');
  if (evento === 'votacion' && (datos.abierta || datos.cerrada) && datos.pregunta_id) {
    const { rows } = await consulta('SELECT asamblea_id, numero, texto, practica FROM preguntas WHERE id = $1', [datos.pregunta_id]);
    const p = rows[0];
    if (!p || p.practica) return;
    return foto(p.asamblea_id, datos.abierta ? 'votacion_abierta' : 'votacion_cerrada', `Pregunta ${p.numero}: ${p.texto}`);
  }
}

function iniciar() {
  tiempoReal.escuchar((evento, datos) => {
    if (['asistencia', 'locales', 'asamblea', 'votacion'].includes(evento)) enCola(() => alAviso(evento, datos));
  });
}

// Espera a que se guarden las fotos pendientes (para las pruebas).
const terminar = () => cola;

async function leerHistoria(asambleaId) {
  const { asambleaElegida } = require('./rutas');
  const asamblea = await asambleaElegida(asambleaId);
  if (!asamblea) throw new ErrorApi(404, 'Todavía no hay asambleas.');
  const { rows } = await consulta(
    `SELECT id, evento, detalle, ${horaSql('momento')} AS hora, locales, coeficiente::float8 AS coeficiente,
            porcentaje::float8 AS porcentaje, hay_quorum
     FROM quorum_historial WHERE asamblea_id = $1 ORDER BY momento, id`,
    [asamblea.id]
  );
  return { asamblea, eventos: rows.map((r) => ({ ...r, titulo: TITULOS[r.evento] || r.evento })) };
}

async function verHistoria({ consultaUrl }) {
  return leerHistoria(consultaUrl.get('asamblea_id'));
}

async function htmlHistoria(asambleaId) {
  const { eventos } = await leerHistoria(asambleaId);
  if (!eventos.length) return '';
  const e = escaparHtml;
  const d = (n) => e(String(n).replace('.', ','));
  const filas = eventos.map((h) => `<tr><td>${e(h.hora)}</td><td>${e(h.titulo)}${h.detalle ? `<br><span>${e(h.detalle)}</span>` : ''}</td>
    <td class="n">${h.locales}</td><td class="n">${d(h.porcentaje)} %</td><td>${h.hay_quorum ? 'Sí' : 'No'}</td></tr>`).join('');
  return `<h2>Historia del quórum</h2>
<table><thead><tr><th>Hora</th><th>Momento</th><th>Locales presentes</th><th>Coeficiente presente</th><th>Quórum</th></tr></thead>
<tbody>${filas}</tbody></table>`;
}

const rutasHistorial = [['GET', '/api/gestion/quorum/historia', verHistoria, 'gestion']];

module.exports = { iniciar, terminar, rutasHistorial, htmlHistoria, leerHistoria };
