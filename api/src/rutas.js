'use strict';
const { consulta, transaccion } = require('./bd');
const { firmar, compararClave, cifrarClave } = require('./token');
const tiempoReal = require('./tiempo_real');
const { leerConfiguracion } = require('./configuracion');
const {
  ErrorApi,
  normalizarNumero,
  normalizarCedula,
  normalizarNombre,
  ocultarCedula,
  leerDecimal,
  leerTablaLocales,
  csvCampo,
  escaparHtml,
  fechaColombia,
  ZONA,
  horaSql,
  ahoraColombia,
} = require('./utilidades');

const COPROPIEDAD = process.env.NOMBRE_COPROPIEDAD || 'Trebolis Capellanía Centro Comercial';
const ROLES_ASISTENTE = ['propietario', 'apoderado'];

const CAMPOS_LOCAL = `l.id, l.numero, l.coeficiente::float8 AS coeficiente, l.propietario_nombre, l.propietario_cedula,
  l.apoderado_nombre, l.apoderado_cedula, l.apoderado_registrado_por, l.activo`;

const CAMPOS_ASAMBLEA = `id, nombre, to_char(fecha, 'YYYY-MM-DD') AS fecha, estado,
  ${horaSql('abierta_en')} AS hora_apertura,
  ${horaSql('cerrada_en')} AS hora_cierre, orden_dia, punto_actual,
  presidente_nombre, presidente_cedula, secretario_nombre, secretario_cedula, convocatoria_hora, convocatoria_lugar`;

const CAMPOS_ASISTENCIA = `a.id, a.asamblea_id, a.local_id, a.tipo, a.asistente_nombre, a.asistente_cedula,
  a.coeficiente::float8 AS coeficiente, a.registrado_por, a.hora_ingreso,
  ${horaSql('a.hora_ingreso')} AS hora, a.hora_salida, ${horaSql('a.hora_salida')} AS salida, a.salida_por,
  a.poder_revisado, ${horaSql('a.poder_revisado_en')} AS poder_revisado_hora`;

const ORDEN_NATURAL = `NULLIF(regexp_replace(l.numero, '\\D', '', 'g'), '')::numeric NULLS LAST, l.numero`;

// ---------- Ayudas de presentación ----------

function presentarAsistencia(a, completo) {
  if (!a) return null;
  return {
    id: a.id,
    tipo: a.tipo,
    nombre: a.asistente_nombre,
    cedula: completo ? a.asistente_cedula : ocultarCedula(a.asistente_cedula),
    coeficiente: a.coeficiente,
    hora: a.hora,
    registrado_por: a.registrado_por,
    // Hora en que se retiró (null si sigue presente).
    salida: a.salida || null,
    presente: !a.salida,
    // Solo aplica a apoderados: logística revisó el poder escrito.
    poder_revisado: a.tipo === 'apoderado' ? Boolean(a.poder_revisado) : null,
    poder_revisado_hora: a.tipo === 'apoderado' && a.poder_revisado ? a.poder_revisado_hora || null : null,
  };
}

function presentarLocal(l, completo, asistencia = null) {
  const ced = (c) => (completo ? c : ocultarCedula(c));
  return {
    id: l.id,
    numero: l.numero,
    coeficiente: l.coeficiente,
    propietario: { nombre: l.propietario_nombre, cedula: ced(l.propietario_cedula) },
    apoderado: l.apoderado_nombre
      ? { nombre: l.apoderado_nombre, cedula: ced(l.apoderado_cedula), registrado_por: l.apoderado_registrado_por }
      : null,
    activo: l.activo,
    asistencia: presentarAsistencia(asistencia, completo),
  };
}

// ---------- Sesión de propietarios y apoderados (pueden tener varios locales) ----------

function localesDeSesion(sesion) {
  if (Array.isArray(sesion.locales) && sesion.locales.length) return sesion.locales;
  return sesion.local_id ? [{ id: sesion.local_id, tipo: sesion.rol }] : [];
}

function firmarSesion(rol, locales, nombre, cedula) {
  return firmar({ rol, local_id: locales[0].id, locales, nombre, cedula });
}

// Límite de locales que una misma persona puede representar como apoderada (0 = sin límite).
async function revisarLimitePoderes(bd, asamblea, localId, cedula, configuracion) {
  const maximo = configuracion.max_locales_por_persona;
  if (!maximo || !asamblea) return;
  const { rows } = await bd.query(
    `SELECT COUNT(*)::int AS total FROM asistencias
     WHERE asamblea_id = $1 AND tipo = 'apoderado' AND asistente_cedula = $2 AND local_id <> $3`,
    [asamblea.id, cedula, localId]
  );
  if (rows[0].total >= maximo) {
    throw new ErrorApi(409, `Una persona puede representar máximo ${maximo} ${maximo === 1 ? 'local' : 'locales'} como apoderada.`);
  }
}

// ---------- Consultas comunes ----------

async function asambleaAbierta(bd = { query: consulta }) {
  const { rows } = await bd.query(`SELECT ${CAMPOS_ASAMBLEA} FROM asambleas WHERE estado = 'abierta' LIMIT 1`);
  return rows[0] || null;
}

// La asamblea que se muestra: la indicada, la abierta o la más reciente.
async function asambleaElegida(id) {
  if (id) {
    const { rows } = await consulta(`SELECT ${CAMPOS_ASAMBLEA} FROM asambleas WHERE id = $1`, [Number(id)]);
    if (!rows[0]) throw new ErrorApi(404, 'Esa asamblea no existe.');
    return rows[0];
  }
  const abierta = await asambleaAbierta();
  if (abierta) return abierta;
  const { rows } = await consulta(`SELECT ${CAMPOS_ASAMBLEA} FROM asambleas ORDER BY fecha DESC, id DESC LIMIT 1`);
  return rows[0] || null;
}

async function buscarLocalPorNumero(numero, bd = { query: consulta }) {
  const n = normalizarNumero(numero);
  if (!n) throw new ErrorApi(400, 'Escribe el número del local.');
  const { rows } = await bd.query(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.numero = $1 AND l.activo`, [n]);
  if (!rows[0]) throw new ErrorApi(404, `El local ${n} no está registrado. Revisa el número o habla con la administradora.`);
  return rows[0];
}

async function asistenciaDeLocal(asambleaId, localId, bd = { query: consulta }) {
  if (!asambleaId) return null;
  const { rows } = await bd.query(
    `SELECT ${CAMPOS_ASISTENCIA} FROM asistencias a WHERE a.asamblea_id = $1 AND a.local_id = $2`,
    [asambleaId, localId]
  );
  return rows[0] || null;
}

// Registra la asistencia de un local. Si ya estaba registrado devuelve el registro existente.
async function registrarAsistencia(bd, { asamblea, local, tipo, nombre, cedula, registradoPor, reemplazar = false }) {
  const insertado = await bd.query(
    `INSERT INTO asistencias (asamblea_id, local_id, tipo, asistente_nombre, asistente_cedula, coeficiente, registrado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (asamblea_id, local_id) DO NOTHING
     RETURNING id`,
    [asamblea.id, local.id, tipo, nombre, cedula, local.coeficiente, registradoPor]
  );
  if (insertado.rows[0]) {
    return { nueva: true, asistencia: await asistenciaDeLocal(asamblea.id, local.id, bd) };
  }
  if (reemplazar) {
    await bd.query(
      `UPDATE asistencias SET tipo = $3, asistente_nombre = $4, asistente_cedula = $5, registrado_por = $6,
         hora_salida = NULL, salida_por = NULL, poder_revisado = false, poder_revisado_por = NULL, poder_revisado_en = NULL
       WHERE asamblea_id = $1 AND local_id = $2`,
      [asamblea.id, local.id, tipo, nombre, cedula, registradoPor]
    );
    return { nueva: true, asistencia: await asistenciaDeLocal(asamblea.id, local.id, bd) };
  }
  // Si se había retirado y vuelve a entrar, queda presente otra vez (conserva la hora de llegada).
  const reingreso = await bd.query(
    `UPDATE asistencias SET hora_salida = NULL, salida_por = NULL
     WHERE asamblea_id = $1 AND local_id = $2 AND hora_salida IS NOT NULL RETURNING id`,
    [asamblea.id, local.id]
  );
  if (reingreso.rows[0]) {
    return { nueva: true, reingreso: true, asistencia: await asistenciaDeLocal(asamblea.id, local.id, bd) };
  }
  return { nueva: false, asistencia: await asistenciaDeLocal(asamblea.id, local.id, bd) };
}

async function calcularQuorum(asamblea) {
  const totales = await consulta(
    'SELECT COUNT(*)::int AS locales, COALESCE(SUM(coeficiente), 0)::float8 AS coeficiente FROM locales WHERE activo'
  );
  let presentes = { locales: 0, coeficiente: 0, propietarios: 0, apoderados: 0, retirados: 0, registrados: 0 };
  if (asamblea) {
    // Solo cuentan los que siguen en la asamblea (los que se retiraron no suman).
    const { rows } = await consulta(
      `SELECT COUNT(*) FILTER (WHERE hora_salida IS NULL)::int AS locales,
              COALESCE(SUM(coeficiente) FILTER (WHERE hora_salida IS NULL), 0)::float8 AS coeficiente,
              COUNT(*) FILTER (WHERE tipo = 'propietario' AND hora_salida IS NULL)::int AS propietarios,
              COUNT(*) FILTER (WHERE tipo = 'apoderado' AND hora_salida IS NULL)::int AS apoderados,
              COUNT(*) FILTER (WHERE hora_salida IS NOT NULL)::int AS retirados,
              COUNT(*)::int AS registrados
       FROM asistencias WHERE asamblea_id = $1`,
      [asamblea.id]
    );
    presentes = rows[0];
  }
  const total = totales.rows[0];
  const porcentaje = total.coeficiente > 0 ? (presentes.coeficiente / total.coeficiente) * 100 : 0;
  return {
    asamblea,
    total_locales: total.locales,
    coeficiente_total: Number(total.coeficiente.toFixed(6)),
    locales_presentes: presentes.locales,
    propietarios: presentes.propietarios,
    apoderados: presentes.apoderados,
    retirados: presentes.retirados,
    registrados: presentes.registrados,
    coeficiente_presente: Number(presentes.coeficiente.toFixed(6)),
    porcentaje: Number(porcentaje.toFixed(2)),
    hay_quorum: porcentaje > 50,
  };
}

function exigirTexto(valor, mensaje) {
  const t = normalizarNombre(valor);
  if (!t) throw new ErrorApi(400, mensaje);
  return t;
}

// Datos de la persona que asiste por el local.
function personaQueAsiste(local, tipo, nombre, cedula) {
  if (!ROLES_ASISTENTE.includes(tipo)) throw new ErrorApi(400, 'Indica si asistes como propietario o como apoderado.');
  if (tipo === 'propietario') {
    return { nombre: local.propietario_nombre, cedula: local.propietario_cedula, apoderadoNuevo: false };
  }
  const n = normalizarNombre(nombre);
  const c = normalizarCedula(cedula);
  if (n || c) {
    if (!n) throw new ErrorApi(400, 'Escribe el nombre completo del apoderado.');
    if (c.length < 5) throw new ErrorApi(400, 'Escribe la cédula del apoderado (solo números).');
    return { nombre: n, cedula: c, apoderadoNuevo: n !== local.apoderado_nombre || c !== local.apoderado_cedula };
  }
  if (local.apoderado_nombre && local.apoderado_cedula) {
    return { nombre: local.apoderado_nombre, cedula: local.apoderado_cedula, apoderadoNuevo: false };
  }
  throw new ErrorApi(400, 'Escribe el nombre y la cédula del apoderado.');
}

async function guardarApoderado(bd, localId, nombre, cedula, registradoPor) {
  await bd.query(
    `UPDATE locales SET apoderado_nombre = $2, apoderado_cedula = $3, apoderado_registrado_por = $4, actualizado_en = now()
     WHERE id = $1`,
    [localId, nombre, cedula, registradoPor]
  );
}

// ---------- Rutas públicas (sin iniciar sesión) ----------

async function salud() {
  await consulta('SELECT 1');
  return { ok: true, servicio: 'asistencia-asamblea', hora: new Date().toISOString() };
}

// Paso 1 del ingreso: muestra a quién pertenece el local (con la cédula oculta).
// Antes de iniciar sesión solo se muestra lo mínimo para confirmar el local:
// sin datos del apoderado y sin el nombre de quien registró la asistencia.
function presentarLocalPublico(local, asistencia) {
  return {
    id: local.id,
    numero: local.numero,
    coeficiente: local.coeficiente,
    propietario: { nombre: local.propietario_nombre, cedula: ocultarCedula(local.propietario_cedula) },
    apoderado: null,
    tiene_apoderado: Boolean(local.apoderado_nombre),
    activo: local.activo,
    asistencia: asistencia
      ? { id: asistencia.id, tipo: asistencia.tipo, hora: asistencia.hora, salida: asistencia.salida || null }
      : null,
  };
}

async function consultarLocalPublico({ parametros }) {
  const local = await buscarLocalPorNumero(parametros.numero);
  const asamblea = await asambleaAbierta();
  const asistencia = asamblea ? await asistenciaDeLocal(asamblea.id, local.id) : null;
  return { local: presentarLocalPublico(local, asistencia), asamblea };
}

// (Versiones anteriores de la app) Una sola casilla de ingreso: si lo escrito es el usuario de la administradora o de logística,
// la app pide la contraseña; si no, se busca como número de local.
async function identificar({ parametros }) {
  const texto = String(parametros.texto || '').trim().toLowerCase();
  if (texto) {
    const { rows } = await consulta('SELECT usuario, rol FROM administradores WHERE usuario = $1', [texto]);
    if (rows[0]) return { tipo: 'personal', usuario: rows[0].usuario, rol: rows[0].rol === 'logistica' ? 'logistica' : 'administradora' };
  }
  const datos = await consultarLocalPublico({ parametros: { numero: parametros.texto } });
  return { tipo: 'local', ...datos };
}

// Paso 2 del ingreso: el propietario o el apoderado entra y queda registrado.
async function ingresarConLocal({ cuerpo }) {
  const tipo = String(cuerpo.tipo || '').toLowerCase();
  const configuracion = await leerConfiguracion();
  const resultado = await transaccion(async (bd) => {
    const local = await buscarLocalPorNumero(cuerpo.numero, bd);
    const persona = personaQueAsiste(local, tipo, cuerpo.apoderado_nombre, cuerpo.apoderado_cedula);
    if (tipo === 'apoderado') await revisarLimitePoderes(bd, await asambleaAbierta(bd), local.id, persona.cedula, configuracion);
    if (tipo === 'apoderado' && persona.apoderadoNuevo) {
      await guardarApoderado(bd, local.id, persona.nombre, persona.cedula, 'apoderado');
      local.apoderado_nombre = persona.nombre;
      local.apoderado_cedula = persona.cedula;
      local.apoderado_registrado_por = 'apoderado';
    }
    const asamblea = await asambleaAbierta(bd);
    let registro = { nueva: false, asistencia: null };
    if (asamblea) {
      registro = await registrarAsistencia(bd, {
        asamblea, local, tipo, nombre: persona.nombre, cedula: persona.cedula, registradoPor: 'asistente',
      });
    }
    return { local, persona, asamblea, registro };
  });

  const { local, persona, asamblea, registro } = resultado;
  if (registro.nueva) tiempoReal.avisar('asistencia', { local: local.numero });
  const token = firmarSesion(tipo, [{ id: local.id, tipo }], persona.nombre, persona.cedula);
  const presentado = presentarLocal(local, false, registro.asistencia);
  return {
    token,
    rol: tipo,
    nombre: persona.nombre,
    local: presentado,
    locales: [presentado],
    asamblea,
    asistencia_nueva: registro.nueva,
  };
}

// Quien representa varios locales los agrega a su sesión y vota una sola vez por todos.
async function agregarLocal({ sesion, cuerpo }) {
  if (!ROLES_ASISTENTE.includes(sesion.rol)) throw new ErrorApi(403, 'Esta opción es para propietarios y apoderados.');
  const tipo = String(cuerpo.tipo || '').toLowerCase();
  if (!ROLES_ASISTENTE.includes(tipo)) throw new ErrorApi(400, 'Indica si eres el propietario o el apoderado de ese local.');
  const actuales = localesDeSesion(sesion);
  if (actuales.length >= 30) throw new ErrorApi(409, 'Ya tienes el máximo de locales en tu sesión.');
  const configuracion = await leerConfiguracion();
  const buscado = await buscarLocalPorNumero(cuerpo.numero);
  if (actuales.some((l) => l.id === buscado.id)) throw new ErrorApi(409, `El local ${buscado.numero} ya está en tu sesión.`);

  const resultado = await transaccion(async (bd) => {
    const local = await buscarLocalPorNumero(cuerpo.numero, bd);
    let nombre = local.propietario_nombre;
    let cedula = local.propietario_cedula;
    const asamblea = await asambleaAbierta(bd);
    if (tipo === 'apoderado') {
      nombre = sesion.nombre;
      cedula = sesion.cedula;
      await revisarLimitePoderes(bd, asamblea, local.id, cedula, configuracion);
      if (local.apoderado_nombre !== nombre || local.apoderado_cedula !== cedula) {
        await guardarApoderado(bd, local.id, nombre, cedula, 'apoderado');
      }
    }
    let registro = { nueva: false, asistencia: null };
    if (asamblea) {
      registro = await registrarAsistencia(bd, { asamblea, local, tipo, nombre, cedula, registradoPor: 'asistente' });
    }
    return { local, registro };
  });
  if (resultado.registro.nueva) tiempoReal.avisar('asistencia', { local: resultado.local.numero });
  const locales = [...actuales, { id: resultado.local.id, tipo }];
  return {
    token: firmarSesion(sesion.rol, locales, sesion.nombre, sesion.cedula),
    rol: sesion.rol,
    nombre: sesion.nombre,
    local: presentarLocal(resultado.local, false, resultado.registro.asistencia),
    asistencia_nueva: resultado.registro.nueva,
  };
}

async function ingresarAdministradora({ cuerpo }) {
  const usuario = String(cuerpo.usuario || '').trim().toLowerCase();
  const { rows } = await consulta('SELECT id, usuario, nombre, clave_hash, rol FROM administradores WHERE usuario = $1', [usuario]);
  const admin = rows[0];
  if (!admin || !compararClave(cuerpo.clave || '', admin.clave_hash)) {
    throw new ErrorApi(401, 'Usuario o contraseña incorrectos.');
  }
  const rol = admin.rol === 'logistica' ? 'logistica' : 'administradora';
  const token = firmar({ rol, admin_id: admin.id, nombre: admin.nombre });
  return { token, rol, nombre: admin.nombre, usuario: admin.usuario };
}

// ---------- Rutas con sesión (cualquier rol) ----------

async function miSesion({ sesion }) {
  if (sesion.rol === 'administradora' || sesion.rol === 'logistica') {
    return { rol: sesion.rol, nombre: sesion.nombre, asamblea: await asambleaAbierta() };
  }
  const ids = localesDeSesion(sesion).map((l) => l.id);
  const { rows } = await consulta(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.id = ANY($1::int[]) AND l.activo`, [ids]);
  if (!rows.length) throw new ErrorApi(401, 'Tu local ya no está registrado. Vuelve a ingresar.');
  const ordenados = ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean);
  const asamblea = await asambleaAbierta();
  const locales = [];
  for (const l of ordenados) {
    const asistencia = asamblea ? await asistenciaDeLocal(asamblea.id, l.id) : null;
    locales.push(presentarLocal(l, false, asistencia));
  }
  return {
    rol: sesion.rol,
    nombre: sesion.nombre,
    cedula: ocultarCedula(sesion.cedula),
    local: locales[0],
    locales,
    coeficiente_total: Number(locales.reduce((s, l) => s + l.coeficiente, 0).toFixed(6)),
    asamblea,
  };
}

// Para quien ingresó antes de que la administradora abriera la asamblea.
async function registrarMiAsistencia({ sesion }) {
  if (!ROLES_ASISTENTE.includes(sesion.rol)) throw new ErrorApi(403, 'Esta opción es para propietarios y apoderados.');
  const registros = await transaccion(async (bd) => {
    const asamblea = await asambleaAbierta(bd);
    if (!asamblea) throw new ErrorApi(409, 'Todavía no hay una asamblea abierta. Espera a que la administradora la abra.');
    const lista = [];
    for (const { id, tipo } of localesDeSesion(sesion)) {
      const { rows } = await bd.query(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.id = $1 AND l.activo`, [id]);
      if (!rows[0]) continue;
      const propio = tipo === 'propietario';
      lista.push(await registrarAsistencia(bd, {
        asamblea, local: rows[0], tipo,
        nombre: propio ? rows[0].propietario_nombre : sesion.nombre,
        cedula: propio ? rows[0].propietario_cedula : sesion.cedula,
        registradoPor: 'asistente',
      }));
    }
    if (!lista.length) throw new ErrorApi(401, 'Tu local ya no está registrado. Vuelve a ingresar.');
    return lista;
  });
  const nuevas = registros.filter((r) => r.nueva).length;
  if (nuevas) tiempoReal.avisar('asistencia');
  return { asistencia_nueva: nuevas > 0, nuevas, asistencia: presentarAsistencia(registros[0].asistencia, false) };
}

async function verQuorum({ consultaUrl }) {
  return calcularQuorum(await asambleaElegida(consultaUrl.get('asamblea_id')));
}

// Pestaña "Locales": digita el número y ve propietario o apoderado con su cédula.
async function buscarLocal({ parametros, sesion, consultaUrl }) {
  const completo = sesion.rol === 'administradora' || sesion.rol === 'logistica';
  const local = await buscarLocalPorNumero(parametros.numero);
  // Cada propietario o apoderado solo puede ver su propio local.
  if (!completo && !localesDeSesion(sesion).some((l) => l.id === local.id)) {
    throw new ErrorApi(403, 'Solo puedes ver la información de tu local.');
  }
  const asamblea = await asambleaElegida(consultaUrl.get('asamblea_id'));
  const asistencia = asamblea ? await asistenciaDeLocal(asamblea.id, local.id) : null;
  return { local: presentarLocal(local, completo, asistencia), asamblea };
}

// ---------- Rutas de la administradora: locales ----------

function datosLocal(cuerpo) {
  const coeficiente = leerDecimal(cuerpo.coeficiente);
  if (Number.isNaN(coeficiente) || coeficiente < 0) throw new ErrorApi(400, 'El coeficiente debe ser un número, por ejemplo 0,8523.');
  const apoderadoNombre = normalizarNombre(cuerpo.apoderado_nombre) || null;
  const apoderadoCedula = normalizarCedula(cuerpo.apoderado_cedula) || null;
  if (Boolean(apoderadoNombre) !== Boolean(apoderadoCedula)) {
    throw new ErrorApi(400, 'Para el apoderado escribe el nombre y la cédula, o deja los dos vacíos.');
  }
  const numero = normalizarNumero(cuerpo.numero);
  if (!numero) throw new ErrorApi(400, 'Escribe el número del local.');
  const propietarioCedula = normalizarCedula(cuerpo.propietario_cedula);
  if (!propietarioCedula) throw new ErrorApi(400, 'Escribe la cédula del propietario.');
  return {
    numero,
    coeficiente,
    propietario_nombre: exigirTexto(cuerpo.propietario_nombre, 'Escribe el nombre del propietario.'),
    propietario_cedula: propietarioCedula,
    apoderado_nombre: apoderadoNombre,
    apoderado_cedula: apoderadoCedula,
  };
}

async function listarLocales({ consultaUrl }) {
  const buscar = String(consultaUrl.get('buscar') || '').trim();
  const inactivos = consultaUrl.get('inactivos') === 'si';
  const asamblea = await asambleaElegida(consultaUrl.get('asamblea_id'));
  const parametros = [asamblea ? asamblea.id : 0];
  let filtro = inactivos ? 'TRUE' : 'l.activo';
  if (buscar) {
    parametros.push(`%${buscar}%`);
    filtro += ` AND (l.numero ILIKE $2 OR l.propietario_nombre ILIKE $2 OR l.propietario_cedula ILIKE $2
                     OR l.apoderado_nombre ILIKE $2 OR l.apoderado_cedula ILIKE $2)`;
  }
  const { rows } = await consulta(
    `SELECT ${CAMPOS_LOCAL}, a.id AS asistencia_id, a.tipo, a.asistente_nombre, a.asistente_cedula,
            a.coeficiente::float8 AS asistencia_coeficiente, a.registrado_por,
            ${horaSql('a.hora_ingreso')} AS hora, ${horaSql('a.hora_salida')} AS salida
     FROM locales l
     LEFT JOIN asistencias a ON a.local_id = l.id AND a.asamblea_id = $1
     WHERE ${filtro}
     ORDER BY ${ORDEN_NATURAL}`,
    parametros
  );
  const locales = rows.map((r) => {
    const asistencia = r.asistencia_id
      ? { ...r, id: r.asistencia_id, coeficiente: r.asistencia_coeficiente }
      : null;
    return presentarLocal(r, true, asistencia);
  });
  return { asamblea, locales };
}

async function crearLocal({ cuerpo }) {
  const d = datosLocal(cuerpo);
  const existente = await consulta('SELECT id, activo FROM locales WHERE numero = $1', [d.numero]);
  if (existente.rows[0] && existente.rows[0].activo) throw new ErrorApi(409, `El local ${d.numero} ya existe.`);
  const valores = [d.numero, d.coeficiente, d.propietario_nombre, d.propietario_cedula, d.apoderado_nombre, d.apoderado_cedula,
    d.apoderado_nombre ? 'administradora' : null];
  const { rows } = await consulta(
    `INSERT INTO locales (numero, coeficiente, propietario_nombre, propietario_cedula, apoderado_nombre, apoderado_cedula, apoderado_registrado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (numero) DO UPDATE SET coeficiente = EXCLUDED.coeficiente, propietario_nombre = EXCLUDED.propietario_nombre,
       propietario_cedula = EXCLUDED.propietario_cedula, apoderado_nombre = EXCLUDED.apoderado_nombre,
       apoderado_cedula = EXCLUDED.apoderado_cedula, apoderado_registrado_por = EXCLUDED.apoderado_registrado_por,
       activo = TRUE, actualizado_en = now()
     RETURNING id`,
    valores
  );
  tiempoReal.avisar('locales');
  const { rows: l } = await consulta(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.id = $1`, [rows[0].id]);
  return { local: presentarLocal(l[0], true) };
}

async function editarLocal({ parametros, cuerpo }) {
  const id = Number(parametros.id);
  const d = datosLocal(cuerpo);
  const { rows: actual } = await consulta(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.id = $1`, [id]);
  if (!actual[0]) throw new ErrorApi(404, 'Ese local no existe.');
  const choque = await consulta('SELECT id FROM locales WHERE numero = $1 AND id <> $2', [d.numero, id]);
  if (choque.rows[0]) throw new ErrorApi(409, `Ya hay otro local con el número ${d.numero}.`);
  const apoderadoCambio = d.apoderado_nombre !== actual[0].apoderado_nombre || d.apoderado_cedula !== actual[0].apoderado_cedula;
  const registradoPor = !d.apoderado_nombre ? null : apoderadoCambio ? 'administradora' : actual[0].apoderado_registrado_por;
  await consulta(
    `UPDATE locales SET numero = $2, coeficiente = $3, propietario_nombre = $4, propietario_cedula = $5,
       apoderado_nombre = $6, apoderado_cedula = $7, apoderado_registrado_por = $8, activo = TRUE, actualizado_en = now()
     WHERE id = $1`,
    [id, d.numero, d.coeficiente, d.propietario_nombre, d.propietario_cedula, d.apoderado_nombre, d.apoderado_cedula, registradoPor]
  );
  tiempoReal.avisar('locales');
  const { rows } = await consulta(`SELECT ${CAMPOS_LOCAL} FROM locales l WHERE l.id = $1`, [id]);
  return { local: presentarLocal(rows[0], true) };
}

// Un local quitado deja de contar: también se quita su asistencia de la asamblea abierta.
async function quitarAsistenciasDeInactivos(bd) {
  const r = await bd.query(
    `DELETE FROM asistencias a USING asambleas s, locales l
     WHERE a.asamblea_id = s.id AND s.estado = 'abierta' AND a.local_id = l.id AND NOT l.activo`
  );
  return r.rowCount || 0;
}

async function desactivarLocal({ parametros }) {
  const quitadas = await transaccion(async (bd) => {
    const { rowCount } = await bd.query(
      'UPDATE locales SET activo = FALSE, actualizado_en = now() WHERE id = $1 AND activo',
      [Number(parametros.id)]
    );
    if (!rowCount) throw new ErrorApi(404, 'Ese local no existe.');
    return quitarAsistenciasDeInactivos(bd);
  });
  tiempoReal.avisar('locales');
  if (quitadas) tiempoReal.avisar('asistencia');
  return { ok: true };
}

// Vaciar la lista (por ejemplo, para quitar los datos de ejemplo antes de cargar los reales).
async function borrarTodosLosLocales({ cuerpo }) {
  if (String(cuerpo.confirmacion || '').trim().toUpperCase() !== 'BORRAR') {
    throw new ErrorApi(400, 'Para borrar todos los locales escribe BORRAR.');
  }
  const resultado = await transaccion(async (bd) => {
    const r = await bd.query('UPDATE locales SET activo = FALSE, actualizado_en = now() WHERE activo');
    const quitadas = await quitarAsistenciasDeInactivos(bd);
    return { locales: r.rowCount || 0, asistencias: quitadas };
  });
  tiempoReal.avisar('locales');
  tiempoReal.avisar('asistencia');
  return { ok: true, locales_quitados: resultado.locales, asistencias_quitadas: resultado.asistencias };
}

async function quitarApoderado({ parametros }) {
  const { rowCount } = await consulta(
    `UPDATE locales SET apoderado_nombre = NULL, apoderado_cedula = NULL, apoderado_registrado_por = NULL, actualizado_en = now()
     WHERE id = $1 AND activo`,
    [Number(parametros.id)]
  );
  if (!rowCount) throw new ErrorApi(404, 'Ese local no existe.');
  tiempoReal.avisar('locales');
  return { ok: true };
}

// Pegar desde Excel: número | coeficiente | propietario | cédula | apoderado | cédula apoderado
async function importarLocales({ cuerpo }) {
  const { filas, errores } = leerTablaLocales(cuerpo.texto);
  if (!filas.length) {
    throw new ErrorApi(400, errores[0] || 'No encontré locales. Copia desde Excel las columnas: número, coeficiente, propietario, cédula.');
  }
  const repetidos = filas.map((f) => f.numero).filter((n, i, t) => t.indexOf(n) !== i);
  if (repetidos.length) throw new ErrorApi(400, `Hay locales repetidos en la lista: ${[...new Set(repetidos)].join(', ')}.`);

  const resumen = await transaccion(async (bd) => {
    let creados = 0;
    let actualizados = 0;
    for (const f of filas) {
      const { rows } = await bd.query(
        `INSERT INTO locales (numero, coeficiente, propietario_nombre, propietario_cedula, apoderado_nombre, apoderado_cedula, apoderado_registrado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (numero) DO UPDATE SET coeficiente = EXCLUDED.coeficiente, propietario_nombre = EXCLUDED.propietario_nombre,
           propietario_cedula = EXCLUDED.propietario_cedula,
           apoderado_nombre = COALESCE(EXCLUDED.apoderado_nombre, locales.apoderado_nombre),
           apoderado_cedula = COALESCE(EXCLUDED.apoderado_cedula, locales.apoderado_cedula),
           apoderado_registrado_por = CASE WHEN EXCLUDED.apoderado_nombre IS NULL THEN locales.apoderado_registrado_por ELSE 'administradora' END,
           activo = TRUE, actualizado_en = now()
         RETURNING (xmax = 0) AS creado`,
        [f.numero, f.coeficiente, f.propietario_nombre, f.propietario_cedula, f.apoderado_nombre, f.apoderado_cedula,
          f.apoderado_nombre ? 'administradora' : null]
      );
      if (rows[0].creado) creados += 1;
      else actualizados += 1;
    }
    let desactivados = 0;
    if (cuerpo.reemplazar === true) {
      const r = await bd.query('UPDATE locales SET activo = FALSE WHERE activo AND NOT (numero = ANY($1::text[]))', [filas.map((f) => f.numero)]);
      desactivados = r.rowCount;
      await quitarAsistenciasDeInactivos(bd);
    }
    return { creados, actualizados, desactivados };
  });
  tiempoReal.avisar('locales');
  const total = filas.reduce((s, f) => s + f.coeficiente, 0);
  return { ...resumen, errores, suma_coeficientes: Number(total.toFixed(6)) };
}

// Datos de prueba para ensayar la app (solo si no hay locales): locales 1 a 51.
const TOTAL_LOCALES_EJEMPLO = 51;

async function cargarEjemplo() {
  const { rows } = await consulta('SELECT COUNT(*)::int AS total FROM locales WHERE activo');
  if (rows[0].total > 0) throw new ErrorApi(409, 'Ya hay locales registrados. Los datos de ejemplo solo se cargan con la lista vacía.');
  const nombres = ['María Fernanda', 'Carlos Andrés', 'Luz Marina', 'Jorge Enrique', 'Ana Lucía', 'Pedro Pablo', 'Diana Carolina',
    'Andrés Felipe', 'Claudia Patricia', 'Juan Camilo', 'Sandra Milena', 'Óscar Iván', 'Paola Andrea', 'Luis Alberto', 'Gloria Inés',
    'Héctor Fabio', 'Natalia', 'Ricardo', 'Yolanda', 'Fernando'];
  const apellidos = ['López', 'Gómez', 'Rodríguez', 'Martínez', 'Herrera', 'Castro', 'Ruiz', 'Torres', 'Díaz', 'Rojas', 'Vargas',
    'Moreno', 'Jiménez', 'Ramírez', 'Suárez', 'Ortiz', 'Ospina', 'Mejía', 'Cárdenas', 'Salazar', 'Peña', 'Ríos', 'Restrepo'];
  const areas = Array.from({ length: TOTAL_LOCALES_EJEMPLO }, (_, i) => 20 + ((i * 37) % 45));
  const sumaAreas = areas.reduce((s, a) => s + a, 0);
  const coeficientes = areas.map((a) => Number(((a / sumaAreas) * 100).toFixed(4)));
  const ajuste = Number((100 - coeficientes.reduce((s, c) => s + c, 0)).toFixed(4));
  coeficientes[0] = Number((coeficientes[0] + ajuste).toFixed(4));
  await transaccion(async (bd) => {
    for (let i = 0; i < TOTAL_LOCALES_EJEMPLO; i += 1) {
      const numero = String(i + 1);
      const nombre = `${nombres[i % nombres.length]} ${apellidos[(i * 7) % apellidos.length]}`;
      const cedula = String(10203040 + i * 1234567);
      const conApoderado = i % 7 === 3;
      await bd.query(
        `INSERT INTO locales (numero, coeficiente, propietario_nombre, propietario_cedula, apoderado_nombre, apoderado_cedula, apoderado_registrado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (numero) DO UPDATE SET coeficiente = EXCLUDED.coeficiente, propietario_nombre = EXCLUDED.propietario_nombre,
           propietario_cedula = EXCLUDED.propietario_cedula, apoderado_nombre = EXCLUDED.apoderado_nombre,
           apoderado_cedula = EXCLUDED.apoderado_cedula, apoderado_registrado_por = EXCLUDED.apoderado_registrado_por,
           activo = TRUE, actualizado_en = now()`,
        [numero, coeficientes[i], nombre, cedula,
          conApoderado ? 'Apoderado de ejemplo ' + numero : null,
          conApoderado ? String(80000000 + i * 4321) : null,
          conApoderado ? 'administradora' : null]
      );
    }
  });
  tiempoReal.avisar('locales');
  return { creados: TOTAL_LOCALES_EJEMPLO };
}

// ---------- Rutas de la administradora: asambleas ----------

async function listarAsambleas() {
  const { rows } = await consulta(
    `SELECT ${CAMPOS_ASAMBLEA},
            (SELECT COUNT(*)::int FROM asistencias a WHERE a.asamblea_id = asambleas.id) AS asistentes
     FROM asambleas ORDER BY fecha DESC, id DESC`
  );
  return { asambleas: rows };
}

async function crearAsamblea({ cuerpo }) {
  const nombre = exigirTexto(cuerpo.nombre, 'Escribe el nombre de la asamblea, por ejemplo "Asamblea ordinaria 2026".');
  const fecha = cuerpo.fecha && /^\d{4}-\d{2}-\d{2}$/.test(cuerpo.fecha) ? cuerpo.fecha : null;
  const { rows } = await consulta(
    `INSERT INTO asambleas (nombre, fecha) VALUES ($1, COALESCE($2::date, (now() AT TIME ZONE '${ZONA}')::date)) RETURNING id`,
    [nombre, fecha]
  );
  return { asamblea: await asambleaElegida(rows[0].id) };
}

async function abrirAsamblea({ parametros }) {
  const id = Number(parametros.id);
  const abierta = await asambleaAbierta();
  if (abierta && abierta.id !== id) throw new ErrorApi(409, `Ya está abierta "${abierta.nombre}". Ciérrala primero.`);
  const { rowCount } = await consulta(
    `UPDATE asambleas SET estado = 'abierta', abierta_en = COALESCE(abierta_en, now()), cerrada_en = NULL WHERE id = $1`,
    [id]
  );
  if (!rowCount) throw new ErrorApi(404, 'Esa asamblea no existe.');
  tiempoReal.avisar('asamblea', { asamblea_id: id, abierta: true });
  return { asamblea: await asambleaElegida(id) };
}

async function cerrarAsamblea({ parametros }) {
  const id = Number(parametros.id);
  const { rowCount } = await consulta(
    `UPDATE asambleas SET estado = 'cerrada', cerrada_en = now() WHERE id = $1 AND estado = 'abierta'`,
    [id]
  );
  if (!rowCount) throw new ErrorApi(409, 'Esa asamblea no está abierta.');
  tiempoReal.avisar('asamblea', { asamblea_id: id, cerrada: true });
  return { asamblea: await asambleaElegida(id) };
}

async function borrarAsamblea({ parametros, consultaUrl }) {
  const id = Number(parametros.id);
  const { rows } = await consulta(
    `SELECT estado, (SELECT COUNT(*)::int FROM asistencias WHERE asamblea_id = $1) AS asistentes FROM asambleas WHERE id = $1`,
    [id]
  );
  if (!rows[0]) throw new ErrorApi(404, 'Esa asamblea no existe.');
  if (rows[0].estado === 'abierta') throw new ErrorApi(409, 'Primero cierra la asamblea y luego bórrala.');
  if (rows[0].asistentes > 0 && consultaUrl.get('forzar') !== 'si') {
    throw new ErrorApi(409, `Esta asamblea tiene ${rows[0].asistentes} asistentes. Confirma escribiendo BORRAR.`);
  }
  await consulta('DELETE FROM asambleas WHERE id = $1', [id]);
  tiempoReal.avisar('asamblea');
  return { ok: true, asistencias_borradas: rows[0].asistentes };
}

// ---------- Rutas de la administradora: asistencia ----------

async function listarAsistencias({ consultaUrl }) {
  const asamblea = await asambleaElegida(consultaUrl.get('asamblea_id'));
  if (!asamblea) return { asamblea: null, asistencias: [] };
  const { rows } = await consulta(
    `SELECT ${CAMPOS_ASISTENCIA}, l.numero
     FROM asistencias a JOIN locales l ON l.id = a.local_id
     WHERE a.asamblea_id = $1 ORDER BY a.hora_ingreso DESC`,
    [asamblea.id]
  );
  return {
    asamblea,
    asistencias: rows.map((r) => ({ ...presentarAsistencia(r, true), numero: r.numero })),
  };
}

async function registrarAsistenciaAdmin({ cuerpo }) {
  const tipo = String(cuerpo.tipo || '').toLowerCase();
  const resultado = await transaccion(async (bd) => {
    const asamblea = await asambleaAbierta(bd);
    if (!asamblea) throw new ErrorApi(409, 'Primero abre una asamblea en la pestaña Asambleas.');
    const local = await buscarLocalPorNumero(cuerpo.numero, bd);
    const persona = personaQueAsiste(local, tipo, cuerpo.nombre, cuerpo.cedula);
    if (tipo === 'apoderado' && persona.apoderadoNuevo) {
      await guardarApoderado(bd, local.id, persona.nombre, persona.cedula, 'administradora');
    }
    const registro = await registrarAsistencia(bd, {
      asamblea, local, tipo, nombre: persona.nombre, cedula: persona.cedula,
      registradoPor: 'administradora', reemplazar: cuerpo.reemplazar === true,
    });
    return { local, registro };
  });
  const { local, registro } = resultado;
  if (!registro.nueva && !registro.reingreso) {
    const a = registro.asistencia;
    throw new ErrorApi(409, `El local ${local.numero} ya está registrado a las ${a.hora} (${a.tipo}: ${a.asistente_nombre}).`);
  }
  tiempoReal.avisar('asistencia', { local: local.numero });
  return { asistencia: { ...presentarAsistencia(registro.asistencia, true), numero: local.numero }, reingreso: Boolean(registro.reingreso) };
}

async function borrarAsistencia({ parametros }) {
  const { rowCount } = await consulta('DELETE FROM asistencias WHERE id = $1', [Number(parametros.id)]);
  if (!rowCount) throw new ErrorApi(404, 'Ese registro de asistencia no existe.');
  tiempoReal.avisar('asistencia');
  return { ok: true };
}

// «Me retiro»: el propietario o apoderado sale de la asamblea (todos los locales de su sesión).
async function retirarme({ sesion }) {
  if (!ROLES_ASISTENTE.includes(sesion.rol)) throw new ErrorApi(403, 'Esta opción es para propietarios y apoderados.');
  const asamblea = await asambleaAbierta();
  if (!asamblea) throw new ErrorApi(409, 'No hay una asamblea abierta.');
  const ids = localesDeSesion(sesion).map((l) => l.id);
  const { rows } = await consulta(
    `UPDATE asistencias SET hora_salida = now(), salida_por = 'asistente'
     WHERE asamblea_id = $1 AND local_id = ANY($2::int[]) AND hora_salida IS NULL RETURNING id`,
    [asamblea.id, ids]
  );
  if (!rows.length) throw new ErrorApi(409, 'No tienes asistencia activa en esta asamblea.');
  // Si estaba en la fila para hablar, sale de la fila.
  await consulta(
    `UPDATE intervenciones SET estado = 'cancelada', fin_en = now()
     WHERE asamblea_id = $1 AND local_id = ANY($2::int[]) AND estado = 'esperando'`,
    [asamblea.id, ids]
  );
  tiempoReal.avisar('asistencia');
  tiempoReal.avisar('palabra');
  const hora = await consulta(`SELECT ${horaSql('now()')} AS hora`);
  return { ok: true, locales: rows.length, hora: hora.rows[0].hora };
}

// Logística o la administradora marcan la salida de un local (o la deshacen si vuelve).
async function marcarSalida({ parametros }) {
  const { rows } = await consulta(
    `UPDATE asistencias SET hora_salida = now(), salida_por = 'logistica' WHERE id = $1 AND hora_salida IS NULL RETURNING id`,
    [Number(parametros.id)]
  );
  if (!rows[0]) throw new ErrorApi(409, 'Ese registro no existe o ya tiene salida.');
  tiempoReal.avisar('asistencia');
  return { ok: true };
}

async function deshacerSalida({ parametros }) {
  const { rows } = await consulta(
    'UPDATE asistencias SET hora_salida = NULL, salida_por = NULL WHERE id = $1 AND hora_salida IS NOT NULL RETURNING id',
    [Number(parametros.id)]
  );
  if (!rows[0]) throw new ErrorApi(409, 'Ese local no tiene salida marcada.');
  tiempoReal.avisar('asistencia');
  return { ok: true };
}

// Logística marca que revisó (o no) el poder escrito de un apoderado.
async function marcarPoder({ parametros, cuerpo, sesion }) {
  const revisado = cuerpo.revisado !== false;
  const { rows } = await consulta('SELECT tipo FROM asistencias WHERE id = $1', [Number(parametros.id)]);
  if (!rows[0]) throw new ErrorApi(404, 'Ese registro de asistencia no existe.');
  if (rows[0].tipo !== 'apoderado') throw new ErrorApi(400, 'Solo los apoderados traen poder.');
  await consulta(
    `UPDATE asistencias SET poder_revisado = $2, poder_revisado_por = CASE WHEN $2 THEN $3 END,
       poder_revisado_en = CASE WHEN $2 THEN now() END
     WHERE id = $1`,
    [Number(parametros.id), revisado, sesion.rol]
  );
  tiempoReal.avisar('asistencia');
  return { ok: true, poder_revisado: revisado };
}

// Hora y lugar de la convocatoria impresa.
async function guardarConvocatoria({ parametros, cuerpo }) {
  const hora = String(cuerpo.hora || '').trim().slice(0, 60) || null;
  const lugar = String(cuerpo.lugar || '').trim().slice(0, 200) || null;
  const { rowCount } = await consulta(
    'UPDATE asambleas SET convocatoria_hora = $2, convocatoria_lugar = $3 WHERE id = $1',
    [Number(parametros.id), hora, lugar]
  );
  if (!rowCount) throw new ErrorApi(404, 'Esa asamblea no existe.');
  return { asamblea: await asambleaElegida(Number(parametros.id)) };
}

// Presidente y secretario de la asamblea (salen en el acta para firmar).
async function guardarDignatarios({ parametros, cuerpo }) {
  const id = Number(parametros.id);
  const limpiar = (n, c, cargo) => {
    const nombre = normalizarNombre(n) || null;
    const cedula = normalizarCedula(c) || null;
    if (cedula && !nombre) throw new ErrorApi(400, `Escribe el nombre del ${cargo}.`);
    if (nombre && nombre.length > 150) throw new ErrorApi(400, `El nombre del ${cargo} es demasiado largo.`);
    return [nombre, cedula];
  };
  const [pn, pc] = limpiar(cuerpo.presidente_nombre, cuerpo.presidente_cedula, 'presidente');
  const [sn, sc] = limpiar(cuerpo.secretario_nombre, cuerpo.secretario_cedula, 'secretario');
  const { rowCount } = await consulta(
    `UPDATE asambleas SET presidente_nombre = $2, presidente_cedula = $3, secretario_nombre = $4, secretario_cedula = $5
     WHERE id = $1`,
    [id, pn, pc, sn, sc]
  );
  if (!rowCount) throw new ErrorApi(404, 'Esa asamblea no existe.');
  tiempoReal.avisar('asamblea');
  return { asamblea: await asambleaElegida(id) };
}

async function datosInforme(asambleaId) {
  const asamblea = await asambleaElegida(asambleaId);
  if (!asamblea) throw new ErrorApi(404, 'Todavía no hay asambleas.');
  const quorum = await calcularQuorum(asamblea);
  const { rows } = await consulta(
    `SELECT l.numero, l.coeficiente::float8 AS coeficiente_local, l.propietario_nombre, l.propietario_cedula,
            ${CAMPOS_ASISTENCIA}
     FROM locales l
     LEFT JOIN asistencias a ON a.local_id = l.id AND a.asamblea_id = $1
     WHERE l.activo OR a.id IS NOT NULL
     ORDER BY ${ORDEN_NATURAL}`,
    [asamblea.id]
  );
  return { asamblea, quorum, filas: rows };
}

// Archivo que se abre en Excel (separado por punto y coma, con tildes correctas).
async function exportarCsv({ consultaUrl }) {
  const { asamblea, quorum, filas } = await datosInforme(consultaUrl.get('asamblea_id'));
  const dec = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
  const tipoTexto = (t) => (t === 'apoderado' ? 'Apoderado' : t === 'propietario' ? 'Propietario' : '');
  const lineas = [
    [COPROPIEDAD].map(csvCampo).join(';'),
    ['Asamblea', asamblea.nombre].map(csvCampo).join(';'),
    ['Fecha', fechaColombia(asamblea.fecha)].map(csvCampo).join(';'),
    ['Presidente de la asamblea', asamblea.presidente_nombre || ''].map(csvCampo).join(';'),
    ['Secretario de la asamblea', asamblea.secretario_nombre || ''].map(csvCampo).join(';'),
    ['Quórum actual (%)', dec(quorum.porcentaje)].map(csvCampo).join(';'),
    ['Generado', `${ahoraColombia().fecha} ${ahoraColombia().hora} (hora de Colombia)`].map(csvCampo).join(';'),
    '',
    ['Local', 'Coeficiente', 'Propietario', 'Cédula propietario', 'Asistió', 'Asiste como', 'Nombre de quien asiste',
      'Cédula de quien asiste', 'Hora de llegada', 'Hora de salida', 'Poder revisado', 'Registrado por'].map(csvCampo).join(';'),
    ...filas.map((f) => [
      f.numero, dec(f.coeficiente_local), f.propietario_nombre, f.propietario_cedula,
      f.id ? 'Sí' : 'No', tipoTexto(f.tipo), f.asistente_nombre || '', f.asistente_cedula || '', f.hora || '', f.salida || '',
      f.tipo === 'apoderado' ? (f.poder_revisado ? 'Sí' : 'No') : '',
      f.registrado_por === 'administradora' ? 'Administradora' : f.registrado_por ? 'App' : '',
    ].map(csvCampo).join(';')),
  ];
  const nombreArchivo = `asistencia-${asamblea.fecha}.csv`;
  return {
    __crudo: true,
    tipo: 'text/csv; charset=utf-8',
    cabeceras: { 'Content-Disposition': `attachment; filename="${nombreArchivo}"` },
    cuerpo: '﻿' + lineas.join('\r\n'),
  };
}

// Acta de asistencia lista para imprimir o guardar como PDF desde el navegador.
async function actaHtml({ consultaUrl }) {
  const { asamblea, quorum, filas } = await datosInforme(consultaUrl.get('asamblea_id'));
  const votacionesHtml = await require('./votaciones').htmlVotaciones(asamblea.id);
  const intervencionesHtml = await require('./palabra').htmlIntervenciones(asamblea.id);
  const historiaHtml = await require('./historial').htmlHistoria(asamblea.id);
  const generado = ahoraColombia();
  const admin = await consulta("SELECT nombre FROM administradores WHERE rol = 'administradora' ORDER BY id LIMIT 1");
  const nombreAdmin = admin.rows[0] ? admin.rows[0].nombre : '';
  const e = escaparHtml;
  const asistentes = filas.filter((f) => f.id);
  const filasHtml = asistentes.map((f, i) => `
      <tr><td>${i + 1}</td><td>${e(f.numero)}</td><td class="n">${e(String(f.coeficiente).replace('.', ','))}</td>
      <td>${e(f.tipo === 'apoderado' ? 'Apoderado' : 'Propietario')}</td><td>${e(f.asistente_nombre)}</td>
      <td>${e(f.asistente_cedula)}</td><td>${e(f.hora)}</td><td>${e(f.salida || '')}</td>
      <td>${f.tipo === 'apoderado' ? (f.poder_revisado ? '✓ Revisado' : 'Sin revisar') : ''}</td><td class="firma"></td></tr>`).join('');
  const apoderados = filas.filter((f) => f.tipo === 'apoderado');
  const poderesRevisados = apoderados.filter((f) => f.poder_revisado).length;
  const firma = (nombre, cedula, cargo) => `<div class="firma-admin"><div class="linea"></div>${nombre ? e(nombre) : '&nbsp;'}<br>
    <span>${cedula ? `C.C. ${e(cedula)} · ` : ''}${e(cargo)}</span></div>`;
  const firmas = `<div class="firmas">
    ${firma(asamblea.presidente_nombre, asamblea.presidente_cedula, 'Presidente de la asamblea')}
    ${firma(asamblea.secretario_nombre, asamblea.secretario_cedula, 'Secretario de la asamblea')}
    ${firma(nombreAdmin, null, `Administradora · ${COPROPIEDAD}`)}
  </div>`;
  const dignatarios = asamblea.presidente_nombre || asamblea.secretario_nombre
    ? `<div class="sub">${asamblea.presidente_nombre ? `Presidente: <b>${e(asamblea.presidente_nombre)}</b>` : ''}${asamblea.presidente_nombre && asamblea.secretario_nombre ? ' · ' : ''}${asamblea.secretario_nombre ? `Secretario: <b>${e(asamblea.secretario_nombre)}</b>` : ''}</div>`
    : '';
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Acta de asistencia – ${e(asamblea.nombre)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;margin:24px;color:#1b1b1b}
  .marca{color:#2F7D32;font-weight:bold;font-size:14px;letter-spacing:.5px;text-transform:uppercase;margin-bottom:4px}
  h1{font-size:20px;margin:0 0 4px} .sub{color:#555;margin-bottom:16px}
  .res{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px}
  .res div{border:1px solid #ccc;border-radius:8px;padding:8px 12px}
  .res b{display:block;font-size:18px}
  table{border-collapse:collapse;width:100%;font-size:12px}
  th,td{border:1px solid #bbb;padding:5px 6px;text-align:left} th{background:#E6F4D7}
  td.n{text-align:right} td.firma{width:140px}
  .boton{margin-bottom:16px;padding:8px 14px;font-size:14px;cursor:pointer}
  h2{font-size:18px;margin:28px 0 8px;color:#2F7D32} h3{font-size:15px;margin:18px 0 4px}
  tr.gana td{font-weight:bold;background:#F1F8E9}
  .si,.no{display:inline-block;margin:4px 0 8px;padding:4px 12px;border-radius:12px;font-weight:bold}
  .si{background:#E6F4D7;color:#2F7D32} .no{background:#FDE2E2;color:#D93A3A} .si span,.no span{font-weight:normal;color:#555;font-size:12px}
  .firmas{display:flex;flex-wrap:wrap;gap:28px 40px;margin-top:20px}
  .firma-admin{margin-top:50px;width:280px;text-align:center;font-weight:bold}
  .pie{margin-top:30px;color:#777;font-size:11px}
  .firma-admin .linea{border-top:1px solid #333;margin-bottom:6px} .firma-admin span{font-weight:normal;color:#555;font-size:12px}
  @media print{.boton{display:none} body{margin:10mm}}
</style></head><body>
<button class="boton" onclick="window.print()">Imprimir o guardar como PDF</button>
<div class="marca">${e(COPROPIEDAD)}</div>
<h1>Acta de asistencia – ${e(asamblea.nombre)}</h1>
<div class="sub">Fecha: ${e(fechaColombia(asamblea.fecha))}${asamblea.hora_apertura ? ` · Apertura: ${e(asamblea.hora_apertura)}` : ''}${asamblea.hora_cierre ? ` · Cierre: ${e(asamblea.hora_cierre)}` : ''} · Hora de Colombia</div>
${dignatarios}
<div class="res">
  <div>Quórum<b>${e(String(quorum.porcentaje).replace('.', ','))} %</b></div>
  <div>Locales presentes<b>${quorum.locales_presentes} de ${quorum.total_locales}</b></div>
  <div>Asistieron en total<b>${quorum.registrados}</b></div>
  <div>Se retiraron<b>${quorum.retirados}</b></div>
  <div>Poderes revisados<b>${poderesRevisados} de ${apoderados.length}</b></div>
  <div>Propietarios<b>${quorum.propietarios}</b></div>
  <div>Apoderados<b>${quorum.apoderados}</b></div>
  <div>Estado<b>${quorum.hay_quorum ? 'Hay quórum' : 'Sin quórum'}</b></div>
</div>
<table><thead><tr><th>#</th><th>Local</th><th>Coeficiente</th><th>Asiste como</th><th>Nombre</th><th>Cédula</th><th>Llegada</th><th>Salida</th><th>Poder</th><th>Firma</th></tr></thead>
<tbody>${filasHtml || '<tr><td colspan="10">Sin asistentes registrados.</td></tr>'}</tbody></table>
${historiaHtml}
${votacionesHtml}
${intervencionesHtml}
${firmas}
<div class="pie">Acta generada el ${e(generado.fecha)} a las ${e(generado.hora)} (hora de Colombia).</div>
</body></html>`;
  return { __crudo: true, tipo: 'text/html; charset=utf-8', cuerpo: html };
}

// ---------- Orden del día ----------

function lineasOrden(texto) {
  return String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

async function editarOrdenDia({ parametros, cuerpo }) {
  const id = Number(parametros.id);
  const lineas = lineasOrden(cuerpo.orden_dia);
  if (lineas.length > 60) throw new ErrorApi(400, 'El orden del día puede tener máximo 60 puntos.');
  if (lineas.some((l) => l.length > 300)) throw new ErrorApi(400, 'Cada punto puede tener máximo 300 letras.');
  const { rowCount } = await consulta(
    `UPDATE asambleas SET orden_dia = $2,
       punto_actual = CASE WHEN punto_actual IS NOT NULL AND punto_actual >= $3 THEN NULL ELSE punto_actual END
     WHERE id = $1`,
    [id, lineas.join('\n'), lineas.length]
  );
  if (!rowCount) throw new ErrorApi(404, 'Esa asamblea no existe.');
  tiempoReal.avisar('asamblea');
  return { asamblea: await asambleaElegida(id) };
}

async function cambiarPunto({ parametros, cuerpo }) {
  const id = Number(parametros.id);
  const a = await asambleaElegida(id);
  const total = lineasOrden(a.orden_dia).length;
  let punto = cuerpo.punto === null || cuerpo.punto === undefined ? null : Number(cuerpo.punto);
  if (punto !== null && (!Number.isInteger(punto) || punto < 0 || punto >= total)) throw new ErrorApi(400, 'Ese punto no está en el orden del día.');
  await consulta('UPDATE asambleas SET punto_actual = $2 WHERE id = $1', [id, punto]);
  tiempoReal.avisar('asamblea');
  return { asamblea: await asambleaElegida(id) };
}

async function cambiarClave({ sesion, cuerpo }) {
  const { rows } = await consulta('SELECT clave_hash FROM administradores WHERE id = $1', [sesion.admin_id]);
  if (!rows[0] || !compararClave(cuerpo.actual || '', rows[0].clave_hash)) throw new ErrorApi(400, 'La contraseña actual no es correcta.');
  const nueva = String(cuerpo.nueva || '');
  if (nueva.length < 6) throw new ErrorApi(400, 'La nueva contraseña debe tener al menos 6 caracteres.');
  await consulta('UPDATE administradores SET clave_hash = $2 WHERE id = $1', [sesion.admin_id, cifrarClave(nueva)]);
  return { ok: true };
}

// ---------- Tabla de rutas ----------
// acceso: null = pública, 'sesion' = cualquier rol, 'gestion' = administradora o logística, 'admin' = solo administradora

const rutas = [
  ['GET', '/api/salud', salud, null],
  ['GET', '/api/publico/local/:numero', consultarLocalPublico, null],
  ['GET', '/api/publico/identificar/:texto', identificar, null],
  ['POST', '/api/acceso', ingresarConLocal, null],
  ['POST', '/api/acceso/agregar', agregarLocal, 'sesion'],
  ['POST', '/api/admin/ingreso', ingresarAdministradora, null],

  ['GET', '/api/sesion', miSesion, 'sesion'],
  ['POST', '/api/mi-asistencia', registrarMiAsistencia, 'sesion'],
  ['POST', '/api/mi-retiro', retirarme, 'sesion'],
  ['GET', '/api/quorum', verQuorum, 'sesion'],
  ['GET', '/api/locales/:numero', buscarLocal, 'sesion'],

  ['GET', '/api/admin/locales', listarLocales, 'admin'],
  ['POST', '/api/admin/locales', crearLocal, 'admin'],
  ['POST', '/api/admin/locales/importar', importarLocales, 'admin'],
  ['POST', '/api/admin/locales/ejemplo', cargarEjemplo, 'admin'],
  ['POST', '/api/admin/locales/borrar-todos', borrarTodosLosLocales, 'admin'],
  ['DELETE', '/api/admin/locales/:id/apoderado', quitarApoderado, 'admin'],
  ['PUT', '/api/admin/asambleas/:id/orden', editarOrdenDia, 'admin'],
  ['PUT', '/api/gestion/asambleas/:id/punto', cambiarPunto, 'gestion'],
  ['PUT', '/api/admin/locales/:id', editarLocal, 'admin'],
  ['DELETE', '/api/admin/locales/:id', desactivarLocal, 'admin'],

  ['GET', '/api/admin/asambleas', listarAsambleas, 'gestion'],
  ['POST', '/api/admin/asambleas', crearAsamblea, 'admin'],
  ['POST', '/api/admin/asambleas/:id/abrir', abrirAsamblea, 'admin'],
  ['POST', '/api/admin/asambleas/:id/cerrar', cerrarAsamblea, 'admin'],
  ['DELETE', '/api/admin/asambleas/:id', borrarAsamblea, 'admin'],

  ['GET', '/api/admin/asistencias', listarAsistencias, 'gestion'],
  ['POST', '/api/admin/asistencias', registrarAsistenciaAdmin, 'gestion'],
  ['DELETE', '/api/admin/asistencias/:id', borrarAsistencia, 'gestion'],
  ['POST', '/api/admin/asistencias/:id/salida', marcarSalida, 'gestion'],
  ['PUT', '/api/admin/asistencias/:id/poder', marcarPoder, 'gestion'],
  ['PUT', '/api/admin/asambleas/:id/convocatoria', guardarConvocatoria, 'admin'],
  ['DELETE', '/api/admin/asistencias/:id/salida', deshacerSalida, 'gestion'],
  ['PUT', '/api/gestion/asambleas/:id/dignatarios', guardarDignatarios, 'gestion'],
  ['GET', '/api/admin/informes/asistencia.csv', exportarCsv, 'gestion'],
  ['GET', '/api/admin/informes/acta', actaHtml, 'gestion'],
  ['GET', '/api/admin/informes/convocatoria', (args) => require('./convocatoria').convocatoriaHtml(args), 'gestion'],

  ['PUT', '/api/admin/clave', cambiarClave, 'gestion'],
];

module.exports = {
  rutas, asambleaAbierta, asambleaElegida, buscarLocalPorNumero, asistenciaDeLocal, localesDeSesion, calcularQuorum, lineasOrden,
};
