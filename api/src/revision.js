'use strict';
// Lista de revisión antes de la asamblea: revisa que todo esté listo y, de paso, despierta el servidor.
const { consulta } = require('./bd');
const { fechaColombia } = require('./utilidades');

// Cada punto: estado 'ok' (listo), 'aviso' (conviene revisarlo) o 'falta' (hay que hacerlo).
// «ir_a» le dice a la app a qué pantalla llevar para arreglarlo.
function punto(clave, titulo, estado, detalle, irA = null) {
  return { clave, titulo, estado, detalle, ir_a: irA };
}

async function revisar() {
  const inicio = Date.now();
  const { asambleaElegida, calcularQuorum } = require('./rutas');
  const { estadoRespaldoAutomatico } = require('./respaldo');
  const puntos = [];

  // 1. Servidor y base de datos
  await consulta('SELECT 1');
  const msBase = Date.now() - inicio;
  puntos.push(punto('servidor', 'Servidor y base de datos', 'ok', `Responden bien (base de datos en ${msBase} ms).`));

  // 2. Locales y coeficientes
  const loc = (await consulta(
    `SELECT COUNT(*)::int AS total, COALESCE(SUM(coeficiente), 0)::float8 AS suma,
            COUNT(*) FILTER (WHERE COALESCE(trim(propietario_nombre), '') = '')::int AS sin_nombre,
            COUNT(*) FILTER (WHERE COALESCE(trim(propietario_cedula), '') = '')::int AS sin_cedula
     FROM locales WHERE activo`
  )).rows[0];
  const suma = Number(loc.suma.toFixed(4));
  if (loc.total === 0) {
    puntos.push(punto('locales', 'Locales', 'falta', 'No hay locales. Pega la lista desde Excel.', 'locales'));
  } else {
    puntos.push(punto(
      'locales', 'Locales', 'ok',
      `${loc.total} locales activos.`, 'locales'
    ));
    const cuadra = Math.abs(suma - 100) <= 0.01;
    puntos.push(punto(
      'coeficientes', 'Los coeficientes suman 100 %', cuadra ? 'ok' : 'falta',
      cuadra ? `Suman ${String(suma).replace('.', ',')} %.`
        : `Suman ${String(suma).replace('.', ',')} %. Deben sumar 100 % para que el quórum y las votaciones salgan bien.`,
      'locales'
    ));
    const incompletos = Math.max(loc.sin_nombre, loc.sin_cedula);
    puntos.push(punto(
      'propietarios', 'Propietarios con nombre y cédula', incompletos ? 'aviso' : 'ok',
      incompletos ? `${incompletos} ${incompletos === 1 ? 'local no tiene' : 'locales no tienen'} nombre o cédula del propietario.`
        : 'Todos los locales tienen propietario con cédula.',
      'locales'
    ));
  }

  // 3. Usuario de logística
  const logi = (await consulta("SELECT nombre FROM administradores WHERE rol = 'logistica' LIMIT 1")).rows[0];
  puntos.push(punto(
    'logistica', 'Usuario de logística', logi ? 'ok' : 'falta',
    logi ? `Creado para ${logi.nombre}.` : 'Créalo para que la persona de logística pueda registrar asistencia y votaciones.',
    'logistica'
  ));

  // 4. La asamblea
  const asamblea = await asambleaElegida(null);
  if (!asamblea || asamblea.estado === 'cerrada') {
    puntos.push(punto('asamblea', 'Asamblea creada', 'falta',
      asamblea ? `La última («${asamblea.nombre}») ya se cerró. Crea la próxima asamblea.` : 'Crea la asamblea con su fecha.',
      'asambleas'));
  } else {
    puntos.push(punto('asamblea', 'Asamblea creada', 'ok',
      `«${asamblea.nombre}» para el ${fechaColombia(asamblea.fecha)}${asamblea.estado === 'abierta' ? ' (ya está abierta)' : ''}.`,
      'asambleas'));
    const orden = String(asamblea.orden_dia || '').split('\n').map((l) => l.trim()).filter(Boolean);
    puntos.push(punto('orden', 'Orden del día', orden.length ? 'ok' : 'falta',
      orden.length ? `${orden.length} puntos.` : 'Escríbelo en Asambleas → Orden del día.', 'asambleas'));
    const conv = asamblea.convocatoria_hora && asamblea.convocatoria_lugar;
    puntos.push(punto('convocatoria', 'Convocatoria con hora y lugar', conv ? 'ok' : 'aviso',
      conv ? `${asamblea.convocatoria_hora} · ${asamblea.convocatoria_lugar}.` : 'Escribe la hora y el lugar en Asambleas → Convocatoria.',
      'asambleas'));
    const dign = asamblea.presidente_nombre && asamblea.secretario_nombre;
    puntos.push(punto('dignatarios', 'Presidente y secretario', dign ? 'ok' : 'aviso',
      dign ? `${asamblea.presidente_nombre} y ${asamblea.secretario_nombre}.`
        : 'Se eligen al empezar la asamblea. Escríbelos en el menú → Presidente y secretario.',
      'dignatarios'));
    const preg = (await consulta(
      `SELECT COUNT(*) FILTER (WHERE NOT practica)::int AS reales, COUNT(*) FILTER (WHERE practica)::int AS practica
       FROM preguntas WHERE asamblea_id = $1`,
      [asamblea.id]
    )).rows[0];
    puntos.push(punto('practica', 'Votación de práctica', preg.practica ? 'ok' : 'aviso',
      preg.practica ? 'Lista para que todos aprendan a votar.' : 'Crea una para empezar: así todos aprenden a votar.',
      'votaciones'));
    puntos.push(punto('preguntas', 'Preguntas preparadas', preg.reales ? 'ok' : 'aviso',
      preg.reales ? `${preg.reales} ${preg.reales === 1 ? 'pregunta lista' : 'preguntas listas'}.`
        : 'Puedes dejarlas escritas antes, para solo abrirlas el día de la asamblea.',
      'votaciones'));
    if (asamblea.estado === 'abierta') {
      const q = await calcularQuorum(asamblea);
      puntos.push(punto('quorum', 'Quórum', q.hay_quorum ? 'ok' : 'aviso',
        `${String(q.porcentaje).replace('.', ',')} % presente (${q.locales_presentes} de ${q.total_locales} locales).`, 'quorum'));
    }
  }

  // 5. Respaldo automático (solo en modo sin internet)
  const auto = await estadoRespaldoAutomatico();
  if (auto.modo_local) {
    puntos.push(punto('respaldo', 'Respaldo automático', auto.activo && !auto.error ? 'ok' : 'falta',
      auto.activo
        ? (auto.error ? `Falló el último: ${auto.error}` : `Cada ${auto.cada_minutos} min en ${auto.carpeta}${auto.ultimo ? ` · último a las ${auto.ultimo.hora}` : ''}.`)
        : 'No está activo.',
      null));
  }

  const listos = puntos.filter((p) => p.estado === 'ok').length;
  return {
    listos,
    total: puntos.length,
    faltan: puntos.filter((p) => p.estado === 'falta').length,
    avisos: puntos.filter((p) => p.estado === 'aviso').length,
    modo_local: auto.modo_local,
    ms_servidor: Date.now() - inicio,
    puntos,
  };
}

const rutasRevision = [['GET', '/api/admin/revision', revisar, 'admin']];

module.exports = { rutasRevision };
