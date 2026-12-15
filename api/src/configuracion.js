'use strict';
// Ajustes de la asamblea que cambia la administradora (se guardan en la tabla configuracion).
const { consulta } = require('./bd');
const { ErrorApi } = require('./utilidades');

const VALORES_POR_DEFECTO = {
  exigir_pin: 'si', // pedir el PIN del local al ingresar
  max_locales_por_persona: '0', // 0 = sin límite de locales que puede representar una persona
};

async function leerConfiguracion() {
  const { rows } = await consulta('SELECT clave, valor FROM configuracion');
  const guardados = Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
  const c = { ...VALORES_POR_DEFECTO, ...guardados };
  return {
    exigir_pin: c.exigir_pin !== 'no',
    max_locales_por_persona: Math.max(0, parseInt(c.max_locales_por_persona, 10) || 0),
  };
}

async function guardar(clave, valor) {
  await consulta(
    'INSERT INTO configuracion (clave, valor) VALUES ($1, $2) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor',
    [clave, String(valor)]
  );
}

async function verConfiguracion() {
  return leerConfiguracion();
}

async function cambiarConfiguracion({ cuerpo }) {
  if (cuerpo.exigir_pin !== undefined) await guardar('exigir_pin', cuerpo.exigir_pin === false ? 'no' : 'si');
  if (cuerpo.max_locales_por_persona !== undefined) {
    const n = Number(cuerpo.max_locales_por_persona);
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new ErrorApi(400, 'El máximo de locales por persona debe ser un número entre 0 y 100.');
    await guardar('max_locales_por_persona', n);
  }
  return leerConfiguracion();
}

const rutasConfiguracion = [
  ['GET', '/api/admin/configuracion', verConfiguracion, 'admin'],
  ['PUT', '/api/admin/configuracion', cambiarConfiguracion, 'admin'],
];

module.exports = { leerConfiguracion, rutasConfiguracion };
