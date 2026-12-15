'use strict';
// Pruebas de la API contra una base PostgreSQL real.
// Uso: DATABASE_URL=postgres://.../asistencia_prueba npm test
// Por seguridad, la base debe llamarse con la palabra "prueba" porque se borra al empezar.
const test = require('node:test');
const assert = require('node:assert/strict');

const url = process.env.DATABASE_URL || '';
if (!/prueba/i.test(new URL(url || 'postgres://x/x').pathname + (new URL(url || 'postgres://x/x').searchParams.get('dbname') || ''))) {
  throw new Error('Define DATABASE_URL apuntando a una base cuyo nombre contenga "prueba" (se borra al empezar).');
}
process.env.TOKEN_SECRETO = 'secreto-de-prueba';
process.env.NODE_ENV = 'test';
// Carpeta con una "app web" de prueba (modo sin internet).
const fs = require('fs');
const os = require('os');
const path = require('path');
const carpetaWeb = fs.mkdtempSync(path.join(os.tmpdir(), 'web-'));
fs.mkdirSync(path.join(carpetaWeb, 'assets'));
fs.writeFileSync(path.join(carpetaWeb, 'index.html'), '<!DOCTYPE html><title>App de prueba</title>');
fs.writeFileSync(path.join(carpetaWeb, 'main.dart.js'), 'console.log(1)');
fs.writeFileSync(path.join(carpetaWeb, 'canvaskit.wasm'), 'wasm');
process.env.CARPETA_WEB = carpetaWeb;
process.env.ADMIN_USUARIO = 'admin';
process.env.ADMIN_CLAVE = 'clave123';

const bd = require('../src/bd');
const { arrancar } = require('../src/servidor');
const tiempoReal = require('../src/tiempo_real');

let servidor;
let base;
let tokenAdmin;

async function pedir(metodo, ruta, { cuerpo, token } = {}) {
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const tipo = res.headers.get('content-type') || '';
  const datos = tipo.includes('json') ? await res.json() : await res.text();
  return { estado: res.status, datos, cabeceras: res.headers };
}

test.before(async () => {
  await bd.pool.query('DROP TABLE IF EXISTS quorum_historial, intervenciones, configuracion, votos, preguntas, asistencias, asambleas, locales, administradores CASCADE');
  servidor = await arrancar(0);
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(async () => {
  tiempoReal.cerrar();
  await new Promise((r) => servidor.close(r));
  await bd.pool.end();
});

test('una sola casilla: número de local o usuario del personal', async () => {
  const admin = await pedir('GET', '/api/publico/identificar/%20ADMIN%20');
  assert.equal(admin.estado, 200);
  assert.equal(admin.datos.tipo, 'personal');
  assert.equal(admin.datos.rol, 'administradora');
  const nada = await pedir('GET', '/api/publico/identificar/xyz');
  assert.equal(nada.estado, 404);
});

test('la API responde y la base está lista', async () => {
  const r = await pedir('GET', '/api/salud');
  assert.equal(r.estado, 200);
  assert.equal(r.datos.ok, true);
});

test('ingreso de la administradora', async () => {
  const mal = await pedir('POST', '/api/admin/ingreso', { cuerpo: { usuario: 'admin', clave: 'otra' } });
  assert.equal(mal.estado, 401);
  const bien = await pedir('POST', '/api/admin/ingreso', { cuerpo: { usuario: ' ADMIN ', clave: 'clave123' } });
  assert.equal(bien.estado, 200);
  assert.equal(bien.datos.rol, 'administradora');
  tokenAdmin = bien.datos.token;
});

test('rutas protegidas exigen sesión', async () => {
  assert.equal((await pedir('GET', '/api/quorum')).estado, 401);
  assert.equal((await pedir('GET', '/api/admin/locales', { token: 'basura.firma' })).estado, 401);
});

test('datos de ejemplo: 51 locales (1 a 51) que suman 100 de coeficiente', async () => {
  const r = await pedir('POST', '/api/admin/locales/ejemplo', { token: tokenAdmin });
  assert.equal(r.estado, 200);
  assert.equal(r.datos.creados, 51);
  const otra = await pedir('POST', '/api/admin/locales/ejemplo', { token: tokenAdmin });
  assert.equal(otra.estado, 409);
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.total_locales, 51);
  assert.equal(q.datos.coeficiente_total, 100);
  assert.equal(q.datos.asamblea, null);
});

test('importar locales pegados desde Excel', async () => {
  const texto = [
    'Local\tCoeficiente\tPropietario\tCédula\tApoderado\tCédula apoderado',
    'L-1\t1,25\tRosa Elena Prieto\t52.123.456\t\t',
    'l-2\t0,75\tTomás Quintero\t79123456\tLaura Quintero\t1020304050',
    '1\t3,5\tNuevo dueño del 1\t11223344',
    'L-3\tabc\tSin coeficiente\t123',
  ].join('\n');
  const r = await pedir('POST', '/api/admin/locales/importar', { token: tokenAdmin, cuerpo: { texto } });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.creados, 2);
  assert.equal(r.datos.actualizados, 1);
  assert.equal(r.datos.errores.length, 1);
  const l2 = await pedir('GET', '/api/locales/L-2', { token: tokenAdmin });
  assert.equal(l2.datos.local.coeficiente, 0.75);
  assert.equal(l2.datos.local.apoderado.nombre, 'Laura Quintero');
  assert.equal(l2.datos.local.apoderado.registrado_por, 'administradora');
  const l1 = await pedir('GET', '/api/locales/l-1', { token: tokenAdmin });
  assert.equal(l1.datos.local.propietario.cedula, '52123456');

  const repetidos = await pedir('POST', '/api/admin/locales/importar', {
    token: tokenAdmin, cuerpo: { texto: 'A\t1\tX\t123\nA\t2\tY\t456' },
  });
  assert.equal(repetidos.estado, 400);
});

test('consulta pública del local muestra la cédula oculta', async () => {
  const r = await pedir('GET', '/api/publico/local/%20l-2%20');
  assert.equal(r.estado, 200);
  assert.equal(r.datos.local.numero, 'L-2');
  assert.equal(r.datos.local.propietario.cedula, '****3456');
  // Antes de ingresar no se muestran los datos del apoderado.
  assert.equal(r.datos.local.apoderado, null);
  assert.equal(r.datos.local.tiene_apoderado, true);
  const no = await pedir('GET', '/api/publico/local/999');
  assert.equal(no.estado, 404);
  assert.match(no.datos.error, /no está registrado/);
});

let tokenPropietario101;

test('ingresar sin asamblea abierta no registra asistencia', async () => {
  const r = await pedir('POST', '/api/acceso', { cuerpo: { numero: '1', tipo: 'propietario' } });
  assert.equal(r.estado, 200);
  assert.equal(r.datos.rol, 'propietario');
  assert.equal(r.datos.asamblea, null);
  assert.equal(r.datos.asistencia_nueva, false);
  assert.equal(r.datos.local.asistencia, null);
  tokenPropietario101 = r.datos.token;
  const s = await pedir('GET', '/api/sesion', { token: tokenPropietario101 });
  assert.equal(s.datos.local.numero, '1');
  assert.equal((await pedir('POST', '/api/mi-asistencia', { token: tokenPropietario101 })).estado, 409);
  assert.equal((await pedir('GET', '/api/admin/locales', { token: tokenPropietario101 })).estado, 403);
});

let asambleaId;

test('crear y abrir asamblea; solo una abierta a la vez', async () => {
  const a = await pedir('POST', '/api/admin/asambleas', { token: tokenAdmin, cuerpo: { nombre: 'Asamblea ordinaria 2026', fecha: '2026-11-28' } });
  assert.equal(a.estado, 200);
  asambleaId = a.datos.asamblea.id;
  assert.equal(a.datos.asamblea.fecha, '2026-11-28');
  assert.equal(a.datos.asamblea.estado, 'creada');
  const b = await pedir('POST', '/api/admin/asambleas', { token: tokenAdmin, cuerpo: { nombre: 'Extraordinaria' } });
  assert.equal((await pedir('POST', `/api/admin/asambleas/${asambleaId}/abrir`, { token: tokenAdmin })).estado, 200);
  const choque = await pedir('POST', `/api/admin/asambleas/${b.datos.asamblea.id}/abrir`, { token: tokenAdmin });
  assert.equal(choque.estado, 409);
  assert.equal((await pedir('DELETE', `/api/admin/asambleas/${b.datos.asamblea.id}`, { token: tokenAdmin })).estado, 200);
});

test('tiempo real: avisa cuando alguien registra asistencia', async () => {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  const eventos = [];
  await new Promise((resolve, reject) => {
    ws.onmessage = (m) => { eventos.push(JSON.parse(m.data)); if (eventos.length === 1) resolve(); };
    ws.onerror = reject;
  });
  const r = await pedir('POST', '/api/mi-asistencia', { token: tokenPropietario101 });
  assert.equal(r.estado, 200);
  assert.equal(r.datos.asistencia_nueva, true);
  await new Promise((res) => setTimeout(res, 200));
  ws.close();
  assert.ok(eventos.some((e) => e.evento === 'asistencia'), JSON.stringify(eventos));
  const otra = await pedir('POST', '/api/mi-asistencia', { token: tokenPropietario101 });
  assert.equal(otra.datos.asistencia_nueva, false);
});

test('el propietario queda presente al ingresar y el quórum sube', async () => {
  const r = await pedir('POST', '/api/acceso', { cuerpo: { numero: 'L-1', tipo: 'propietario' } });
  assert.equal(r.estado, 200);
  assert.equal(r.datos.asistencia_nueva, true);
  assert.equal(r.datos.local.asistencia.tipo, 'propietario');
  assert.equal(r.datos.local.asistencia.nombre, 'Rosa Elena Prieto');
  assert.match(r.datos.local.asistencia.hora, /^\d{1,2}:\d\d [ap]\. m\.$/); // hora de Colombia, formato 12 horas
  // Si alguien más entra con el mismo local, no se duplica.
  const dup = await pedir('POST', '/api/acceso', { cuerpo: { numero: 'L-1', tipo: 'apoderado', apoderado_nombre: 'Otra Persona', apoderado_cedula: '99887766' } });
  assert.equal(dup.datos.asistencia_nueva, false);
  assert.equal(dup.datos.local.asistencia.tipo, 'propietario');

  const q = await pedir('GET', '/api/quorum', { token: r.datos.token });
  assert.equal(q.datos.locales_presentes, 2);
  assert.equal(q.datos.coeficiente_presente, 4.75); // 1 (3,5) + L-1 (1,25)
  assert.ok(q.datos.coeficiente_total > 100);
  assert.equal(q.datos.porcentaje, Number(((4.75 / q.datos.coeficiente_total) * 100).toFixed(2)));
  assert.equal(q.datos.hay_quorum, false);
});

test('el apoderado se registra solo con nombre y cédula', async () => {
  const sinDatos = await pedir('POST', '/api/acceso', { cuerpo: { numero: '2', tipo: 'apoderado' } });
  assert.equal(sinDatos.estado, 400);
  const r = await pedir('POST', '/api/acceso', {
    cuerpo: { numero: '2', tipo: 'apoderado', apoderado_nombre: '  Julián   Pérez ', apoderado_cedula: '1.098.765.432' },
  });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.rol, 'apoderado');
  assert.equal(r.datos.local.asistencia.tipo, 'apoderado');
  assert.equal(r.datos.local.asistencia.nombre, 'Julián Pérez');
  const admin = await pedir('GET', '/api/locales/2', { token: tokenAdmin });
  assert.equal(admin.datos.local.apoderado.cedula, '1098765432');
  assert.equal(admin.datos.local.apoderado.registrado_por, 'apoderado');
  assert.equal(admin.datos.local.asistencia.cedula, '1098765432');
  // Un propietario no puede ver el local de otro, solo el suyo.
  const otro = await pedir('GET', '/api/locales/2', { token: tokenPropietario101 });
  assert.equal(otro.estado, 403);
  assert.match(otro.datos.error, /Solo puedes ver/);
  const propio = await pedir('GET', '/api/locales/1', { token: tokenPropietario101 });
  assert.equal(propio.estado, 200);
  // La pantalla de ingreso tampoco muestra quién registró la asistencia.
  const publico = await pedir('GET', '/api/publico/local/2');
  assert.equal(publico.datos.local.asistencia.tipo, 'apoderado');
  assert.equal(publico.datos.local.asistencia.nombre, undefined);
});

test('apoderado cargado por la administradora entra sin volver a escribir datos', async () => {
  const r = await pedir('POST', '/api/acceso', { cuerpo: { numero: 'L-2', tipo: 'apoderado' } });
  assert.equal(r.estado, 200);
  assert.equal(r.datos.nombre, 'Laura Quintero');
  assert.equal(r.datos.local.asistencia.nombre, 'Laura Quintero');
});

test('la administradora registra asistencia manual y corrige', async () => {
  const r = await pedir('POST', '/api/admin/asistencias', { token: tokenAdmin, cuerpo: { numero: '3', tipo: 'propietario' } });
  assert.equal(r.estado, 200);
  const dup = await pedir('POST', '/api/admin/asistencias', { token: tokenAdmin, cuerpo: { numero: '3', tipo: 'propietario' } });
  assert.equal(dup.estado, 409);
  assert.match(dup.datos.error, /ya está registrado/);
  const corregir = await pedir('POST', '/api/admin/asistencias', {
    token: tokenAdmin, cuerpo: { numero: '3', tipo: 'apoderado', nombre: 'Marta Gil', cedula: '43111222', reemplazar: true },
  });
  assert.equal(corregir.estado, 200);
  assert.equal(corregir.datos.asistencia.tipo, 'apoderado');
  assert.equal(corregir.datos.asistencia.registrado_por, 'administradora');

  const lista = await pedir('GET', '/api/admin/asistencias', { token: tokenAdmin });
  assert.equal(lista.datos.asistencias.length, 5);
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.propietarios, 2);
  assert.equal(q.datos.apoderados, 3);

  const borrar = await pedir('DELETE', `/api/admin/asistencias/${corregir.datos.asistencia.id}`, { token: tokenAdmin });
  assert.equal(borrar.estado, 200);
  const q2 = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q2.datos.locales_presentes, 4);
});

test('lista de locales con buscador y estado de asistencia', async () => {
  const todo = await pedir('GET', '/api/admin/locales', { token: tokenAdmin });
  assert.equal(todo.datos.locales.length, 53);
  assert.deepEqual(todo.datos.locales.slice(0, 3).map((l) => l.numero), ['1', 'L-1', '2']);
  const l101 = todo.datos.locales.find((l) => l.numero === '1');
  assert.equal(l101.coeficiente, 3.5);
  assert.equal(l101.asistencia.tipo, 'propietario');
  const l104 = todo.datos.locales.find((l) => l.numero === '4');
  assert.equal(l104.asistencia, null);
  assert.ok(l104.coeficiente > 0);
  const buscado = await pedir('GET', '/api/admin/locales?buscar=quintero', { token: tokenAdmin });
  assert.equal(buscado.datos.locales.length, 1);
});

test('informes: Excel (CSV) y acta para imprimir', async () => {
  const csv = await fetch(`${base}/api/admin/informes/asistencia.csv?token=${tokenAdmin}`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-disposition'), /asistencia-2026-11-28\.csv/);
  const texto = await csv.text();
  assert.ok(texto.includes('Local;Coeficiente;Propietario'));
  assert.ok(texto.includes('Fecha;28/11/2026'));
  assert.ok(texto.replace(/^\uFEFF/, '').startsWith('Trebolis Capellanía Centro Comercial'));
  assert.ok(texto.includes('L-1;1,25;Rosa Elena Prieto;52123456;Sí;Propietario'));
  const acta = await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`);
  const html = await acta.text();
  assert.ok(html.includes('Acta de asistencia – Asamblea ordinaria 2026'));
  assert.ok(html.includes('Julián Pérez'));
  const sinPermiso = await fetch(`${base}/api/admin/informes/acta?token=${tokenPropietario101}`);
  assert.equal(sinPermiso.status, 403);
});

test('editar y desactivar locales', async () => {
  const l = await pedir('GET', '/api/locales/4', { token: tokenAdmin });
  const id = l.datos.local.id;
  const e = await pedir('PUT', `/api/admin/locales/${id}`, {
    token: tokenAdmin,
    cuerpo: { numero: '4', coeficiente: '2,5', propietario_nombre: 'Dueña Nueva', propietario_cedula: '1.234.567', apoderado_nombre: '', apoderado_cedula: '' },
  });
  assert.equal(e.estado, 200, JSON.stringify(e.datos));
  assert.equal(e.datos.local.coeficiente, 2.5);
  assert.equal(e.datos.local.apoderado, null);
  const mitad = await pedir('PUT', `/api/admin/locales/${id}`, {
    token: tokenAdmin, cuerpo: { numero: '4', coeficiente: '2', propietario_nombre: 'X', propietario_cedula: '1', apoderado_nombre: 'Solo nombre' },
  });
  assert.equal(mitad.estado, 400);
  const choque = await pedir('PUT', `/api/admin/locales/${id}`, {
    token: tokenAdmin, cuerpo: { numero: '5', coeficiente: '2', propietario_nombre: 'X', propietario_cedula: '1' },
  });
  assert.equal(choque.estado, 409);
  assert.equal((await pedir('DELETE', `/api/admin/locales/${id}`, { token: tokenAdmin })).estado, 200);
  assert.equal((await pedir('GET', '/api/publico/local/4')).estado, 404);
  const crear = await pedir('POST', '/api/admin/locales', {
    token: tokenAdmin, cuerpo: { numero: '4', coeficiente: 1, propietario_nombre: 'Vuelve', propietario_cedula: '555666' },
  });
  assert.equal(crear.estado, 200);
  assert.equal(crear.datos.local.id, id);
  const yaExiste = await pedir('POST', '/api/admin/locales', {
    token: tokenAdmin, cuerpo: { numero: '4', coeficiente: 1, propietario_nombre: 'Vuelve', propietario_cedula: '555666' },
  });
  assert.equal(yaExiste.estado, 409);
});

test('cerrar la asamblea: quien entra después no queda registrado', async () => {
  assert.equal((await pedir('POST', `/api/admin/asambleas/${asambleaId}/cerrar`, { token: tokenAdmin })).estado, 200);
  const r = await pedir('POST', '/api/acceso', { cuerpo: { numero: '10', tipo: 'propietario' } });
  assert.equal(r.datos.asistencia_nueva, false);
  assert.equal(r.datos.asamblea, null);
  // El quórum sigue mostrando la última asamblea.
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.asamblea.estado, 'cerrada');
  assert.equal(q.datos.locales_presentes, 4);
  const lista = await pedir('GET', '/api/admin/asambleas', { token: tokenAdmin });
  assert.equal(lista.datos.asambleas[0].asistentes, 4);
  assert.equal((await pedir('DELETE', `/api/admin/asambleas/${asambleaId}`, { token: tokenAdmin })).estado, 409);
});

test('cambiar la contraseña de la administradora', async () => {
  const mal = await pedir('PUT', '/api/admin/clave', { token: tokenAdmin, cuerpo: { actual: 'x', nueva: 'nueva123' } });
  assert.equal(mal.estado, 400);
  const bien = await pedir('PUT', '/api/admin/clave', { token: tokenAdmin, cuerpo: { actual: 'clave123', nueva: 'nueva123' } });
  assert.equal(bien.estado, 200);
  const ingreso = await pedir('POST', '/api/admin/ingreso', { cuerpo: { usuario: 'admin', clave: 'nueva123' } });
  assert.equal(ingreso.estado, 200);
});

test('quitar el apoderado de un local', async () => {
  const l = await pedir('GET', '/api/locales/L-2', { token: tokenAdmin });
  assert.ok(l.datos.local.apoderado);
  const r = await pedir('DELETE', `/api/admin/locales/${l.datos.local.id}/apoderado`, { token: tokenAdmin });
  assert.equal(r.estado, 200);
  const despues = await pedir('GET', '/api/locales/L-2', { token: tokenAdmin });
  assert.equal(despues.datos.local.apoderado, null);
});

test('quitar un local con la asamblea abierta también quita su asistencia', async () => {
  const a = await pedir('POST', '/api/admin/asambleas', { token: tokenAdmin, cuerpo: { nombre: 'Prueba de borrado' } });
  const id = a.datos.asamblea.id;
  await pedir('POST', `/api/admin/asambleas/${id}/abrir`, { token: tokenAdmin });
  await pedir('POST', '/api/acceso', { cuerpo: { numero: '20', tipo: 'propietario' } });
  await pedir('POST', '/api/acceso', { cuerpo: { numero: '21', tipo: 'propietario' } });
  let q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.locales_presentes, 2);
  const l20 = await pedir('GET', '/api/locales/20', { token: tokenAdmin });
  await pedir('DELETE', `/api/admin/locales/${l20.datos.local.id}`, { token: tokenAdmin });
  q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.locales_presentes, 1);

  // Una asamblea abierta no se borra; cerrada y con asistentes, solo confirmando.
  assert.equal((await pedir('DELETE', `/api/admin/asambleas/${id}`, { token: tokenAdmin })).estado, 409);
  await pedir('POST', `/api/admin/asambleas/${id}/cerrar`, { token: tokenAdmin });
  const sinConfirmar = await pedir('DELETE', `/api/admin/asambleas/${id}`, { token: tokenAdmin });
  assert.equal(sinConfirmar.estado, 409);
  assert.match(sinConfirmar.datos.error, /BORRAR/);
  const borrada = await pedir('DELETE', `/api/admin/asambleas/${id}?forzar=si`, { token: tokenAdmin });
  assert.equal(borrada.estado, 200);
  assert.equal(borrada.datos.asistencias_borradas, 1);
});

test('borrar todos los locales y volver a cargar los de ejemplo', async () => {
  const mal = await pedir('POST', '/api/admin/locales/borrar-todos', { token: tokenAdmin, cuerpo: { confirmacion: 'si' } });
  assert.equal(mal.estado, 400);
  const bien = await pedir('POST', '/api/admin/locales/borrar-todos', { token: tokenAdmin, cuerpo: { confirmacion: 'borrar' } });
  assert.equal(bien.estado, 200);
  assert.ok(bien.datos.locales_quitados > 50);
  let q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.total_locales, 0);
  assert.equal((await pedir('GET', '/api/publico/local/1')).estado, 404);
  // Los de ejemplo se pueden cargar otra vez aunque los números ya existían.
  const ej = await pedir('POST', '/api/admin/locales/ejemplo', { token: tokenAdmin });
  assert.equal(ej.estado, 200);
  q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  assert.equal(q.datos.total_locales, 51);
  assert.equal(q.datos.coeficiente_total, 100);
});

// ---------------- Votaciones ----------------

let tokenLogistica;
let tokenVotante1;
let tokenVotante2;
let preguntaId;

test('la administradora tiene el nombre configurado', async () => {
  const s = await pedir('GET', '/api/sesion', { token: tokenAdmin });
  assert.equal(s.estado, 200);
  const r = await pedir('POST', '/api/admin/ingreso', { cuerpo: { usuario: 'admin', clave: 'nueva123' } });
  assert.equal(r.datos.nombre, 'Sandra Libey Martinez Real');
  assert.equal(r.datos.rol, 'administradora');
});

test('la administradora crea la cuenta de logística', async () => {
  const antes = await pedir('GET', '/api/admin/logistica', { token: tokenAdmin });
  assert.equal(antes.datos.existe, false);
  const sinClave = await pedir('PUT', '/api/admin/logistica', { token: tokenAdmin, cuerpo: { nombre: 'Equipo logístico' } });
  assert.equal(sinClave.estado, 400);
  const ok = await pedir('PUT', '/api/admin/logistica', { token: tokenAdmin, cuerpo: { nombre: 'Equipo logístico', clave: 'logi2026' } });
  assert.equal(ok.estado, 200);
  assert.equal(ok.datos.existe, true);
  const ingreso = await pedir('POST', '/api/admin/ingreso', { cuerpo: { usuario: 'logistica', clave: 'logi2026' } });
  assert.equal(ingreso.estado, 200);
  assert.equal(ingreso.datos.rol, 'logistica');
  tokenLogistica = ingreso.datos.token;
  // Logística no maneja locales ni asambleas, pero sí asistencia y votaciones.
  assert.equal((await pedir('GET', '/api/admin/locales', { token: tokenLogistica })).estado, 403);
  assert.equal((await pedir('POST', '/api/admin/asambleas', { token: tokenLogistica, cuerpo: { nombre: 'x' } })).estado, 403);
  assert.equal((await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).estado, 200);
  const consulta = await pedir('GET', '/api/locales/1', { token: tokenLogistica });
  assert.ok(!consulta.datos.local.propietario.cedula.includes('*'));
  const ident = await pedir('GET', '/api/publico/identificar/logistica');
  assert.equal(ident.datos.tipo, 'personal');
  assert.equal(ident.datos.rol, 'logistica');
  const local = await pedir('GET', '/api/publico/identificar/5');
  assert.equal(local.datos.tipo, 'local');
  assert.equal(local.datos.local.numero, '5');
});

test('no se pueden crear preguntas sin asamblea abierta', async () => {
  const r = await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: '¿Aprueba el presupuesto?' } });
  assert.equal(r.estado, 409);
});

test('logística crea y abre una pregunta; los asistentes la ven', async () => {
  const a = await pedir('POST', '/api/admin/asambleas', { token: tokenAdmin, cuerpo: { nombre: 'Asamblea con votaciones' } });
  await pedir('POST', `/api/admin/asambleas/${a.datos.asamblea.id}/abrir`, { token: tokenAdmin });
  const v1 = await pedir('POST', '/api/acceso', { cuerpo: { numero: '1', tipo: 'propietario' } });
  const v2 = await pedir('POST', '/api/acceso', { cuerpo: { numero: '2', tipo: 'apoderado', apoderado_nombre: 'Laura Gómez', apoderado_cedula: '52998877' } });
  tokenVotante1 = v1.datos.token;
  tokenVotante2 = v2.datos.token;

  const repetidas = await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: '¿Algo?', opciones: ['Sí', 'sí'] } });
  assert.equal(repetidas.estado, 400);
  const creada = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba el presupuesto 2027?' },
  });
  assert.equal(creada.estado, 200, JSON.stringify(creada.datos));
  assert.deepEqual(creada.datos.pregunta.opciones, ['Sí', 'No', 'Abstención']);
  assert.equal(creada.datos.pregunta.numero, 1);
  preguntaId = creada.datos.pregunta.id;

  const antes = await pedir('GET', '/api/votacion/actual', { token: tokenVotante1 });
  assert.equal(antes.datos.pregunta, null);

  const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
  const eventos = [];
  await new Promise((r) => { ws.onmessage = (m) => { eventos.push(JSON.parse(m.data)); r(); }; });
  const abierta = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/abrir`, { token: tokenLogistica });
  assert.equal(abierta.estado, 200);
  await new Promise((r) => setTimeout(r, 200));
  ws.close();
  assert.ok(eventos.some((e) => e.evento === 'votacion' && e.abierta === true));

  const ahora = await pedir('GET', '/api/votacion/actual', { token: tokenVotante1 });
  assert.equal(ahora.datos.pregunta.texto, '¿Aprueba el presupuesto 2027?');
  assert.equal(ahora.datos.puede_votar, true);
  assert.equal(ahora.datos.local_numero, '1');
  assert.ok(ahora.datos.coeficiente > 0);
  assert.equal(ahora.datos.pregunta.resultados, undefined); // el asistente no ve resultados en vivo

  // Solo una pregunta abierta a la vez
  const otra = await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: '¿Otra?', abrir: true } });
  assert.equal(otra.estado, 409);
});

test('cada local vota una vez con su coeficiente', async () => {
  const sinAsistencia = await pedir('POST', '/api/acceso', { cuerpo: { numero: '30', tipo: 'propietario' } });
  // Entró con asamblea abierta, así que quedó registrado y puede votar.
  assert.equal(sinAsistencia.datos.asistencia_nueva, true);

  const mala = await pedir('POST', '/api/votacion/votar', { token: tokenVotante1, cuerpo: { pregunta_id: preguntaId, opcion: 7 } });
  assert.equal(mala.estado, 400);
  const v1 = await pedir('POST', '/api/votacion/votar', { token: tokenVotante1, cuerpo: { pregunta_id: preguntaId, opcion: 0 } });
  assert.equal(v1.estado, 200);
  assert.equal(v1.datos.texto, 'Sí');
  const dos = await pedir('POST', '/api/votacion/votar', { token: tokenVotante1, cuerpo: { pregunta_id: preguntaId, opcion: 1 } });
  assert.equal(dos.estado, 409);
  const v2 = await pedir('POST', '/api/votacion/votar', { token: tokenVotante2, cuerpo: { pregunta_id: preguntaId, opcion: 1 } });
  assert.equal(v2.estado, 200);
  const yo = await pedir('GET', '/api/votacion/actual', { token: tokenVotante1 });
  assert.equal(yo.datos.puede_votar, false);
  assert.equal(yo.datos.mi_voto.opcion, 0);
  // La administradora no vota desde la app de asistente
  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenAdmin, cuerpo: { pregunta_id: preguntaId, opcion: 0 } })).estado, 403);
});

test('voto manual de logística y resultados por coeficiente', async () => {
  const sinAsistencia = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/votos`, {
    token: tokenLogistica, cuerpo: { numero: '40', opcion: 0 },
  });
  assert.equal(sinAsistencia.estado, 409);
  assert.match(sinAsistencia.datos.error, /no ha registrado asistencia/);
  const manual = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/votos`, {
    token: tokenLogistica, cuerpo: { numero: '30', opcion: 0 },
  });
  assert.equal(manual.estado, 200);
  const dup = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/votos`, { token: tokenLogistica, cuerpo: { numero: '30', opcion: 2 } });
  assert.equal(dup.estado, 409);
  const corregido = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/votos`, {
    token: tokenLogistica, cuerpo: { numero: '30', opcion: 2, reemplazar: true },
  });
  assert.equal(corregido.estado, 200);

  const coef = {};
  for (const n of ['1', '2', '30']) {
    const l = await pedir('GET', `/api/locales/${n}`, { token: tokenAdmin });
    coef[n] = l.datos.local.coeficiente;
  }
  const lista = await pedir('GET', '/api/gestion/preguntas', { token: tokenLogistica });
  assert.equal(lista.datos.preguntas.length, 1);
  const r = lista.datos.preguntas.find((p) => p.id === preguntaId).resultados;
  assert.equal(r.votaron_locales, 3);
  assert.equal(r.presentes_locales, 3);
  assert.equal(r.faltan_locales, 0);
  assert.equal(r.opciones[0].votos, 1);
  assert.equal(r.opciones[0].coeficiente, coef['1']);
  assert.equal(r.opciones[1].coeficiente, coef['2']);
  assert.equal(r.opciones[2].coeficiente, coef['30']);
  const presentes = coef['1'] + coef['2'] + coef['30'];
  assert.equal(r.opciones[0].porcentaje_presentes, Number(((coef['1'] / presentes) * 100).toFixed(2)));
  assert.equal(r.opciones[0].porcentaje_total, Number(coef['1'].toFixed(2)));

  const votos = await pedir('GET', `/api/gestion/preguntas/${preguntaId}/votos`, { token: tokenLogistica });
  assert.equal(votos.datos.votos.length, 3);
  const v30 = votos.datos.votos.find((v) => v.numero === '30');
  assert.equal(v30.opcion_texto, 'Abstención');
  assert.equal(v30.registrado_por, 'logistica');
  // Quitar un voto (corrección)
  const borrar = await pedir('DELETE', `/api/gestion/votos/${v30.id}`, { token: tokenLogistica });
  assert.equal(borrar.estado, 200);
  const despues = await pedir('GET', `/api/gestion/preguntas/${preguntaId}/votos`, { token: tokenLogistica });
  assert.equal(despues.datos.pregunta.resultados.faltan_locales, 1);
});

test('cerrar la votación: los asistentes ven el resultado', async () => {
  assert.equal((await pedir('DELETE', `/api/gestion/preguntas/${preguntaId}`, { token: tokenLogistica })).estado, 409);
  const cerrada = await pedir('POST', `/api/gestion/preguntas/${preguntaId}/cerrar`, { token: tokenLogistica });
  assert.equal(cerrada.estado, 200);
  const tarde = await pedir('POST', '/api/votacion/votar', { token: tokenVotante2, cuerpo: { pregunta_id: preguntaId, opcion: 0 } });
  assert.equal(tarde.estado, 409);
  const vista = await pedir('GET', '/api/votacion/actual', { token: tokenVotante1 });
  assert.equal(vista.datos.pregunta, null);
  assert.equal(vista.datos.ultima.id, preguntaId);
  assert.ok(vista.datos.ultima.resultados.opciones.length === 3);
  assert.ok([0, 1, null].includes(vista.datos.ultima.resultados.ganadora));

  // Editar solo antes de abrir
  assert.equal((await pedir('PUT', `/api/gestion/preguntas/${preguntaId}`, { token: tokenLogistica, cuerpo: { texto: 'x?' } })).estado, 409);
  const nueva = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Quién será el revisor fiscal?', opciones: ['Ana Ruiz', 'Pedro Díaz', 'En blanco'] },
  });
  assert.equal(nueva.datos.pregunta.numero, 2);
  const editada = await pedir('PUT', `/api/gestion/preguntas/${nueva.datos.pregunta.id}`, {
    token: tokenLogistica, cuerpo: { texto: '¿Quién será el revisor fiscal 2027?', opciones: ['Ana Ruiz', 'Pedro Díaz'] },
  });
  assert.equal(editada.estado, 200);
  assert.deepEqual(editada.datos.pregunta.opciones, ['Ana Ruiz', 'Pedro Díaz']);
  assert.equal((await pedir('DELETE', `/api/gestion/preguntas/${nueva.datos.pregunta.id}`, { token: tokenLogistica })).estado, 200);
});

test('informes de votaciones: Excel y acta', async () => {
  const csv = await fetch(`${base}/api/gestion/informes/votaciones.csv?token=${tokenLogistica}`);
  assert.equal(csv.status, 200);
  const texto = await csv.text();
  assert.ok(texto.includes('Pregunta 1;¿Aprueba el presupuesto 2027?'));
  assert.ok(texto.includes('Opción;Votos (locales);Coeficiente'));
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenLogistica}`)).text();
  assert.ok(acta.includes('<h2>Votaciones</h2>'));
  assert.ok(acta.includes('Sandra Libey Martinez Real'));
  // Con votos, borrar la pregunta exige confirmación
  const sin = await pedir('DELETE', `/api/gestion/preguntas/${preguntaId}`, { token: tokenLogistica });
  assert.equal(sin.estado, 409);
  assert.match(sin.datos.error, /BORRAR/);
});

// ---------------- Modo sin internet ----------------

test('el servidor entrega la app web y sigue respondiendo la API', async () => {
  const inicio = await fetch(base + '/');
  assert.equal(inicio.status, 200);
  assert.match(inicio.headers.get('content-type'), /text\/html/);
  assert.match(await inicio.text(), /App de prueba/);
  const js = await fetch(base + '/main.dart.js');
  assert.match(js.headers.get('content-type'), /javascript/);
  const wasm = await fetch(base + '/canvaskit.wasm');
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  const rutaApp = await fetch(base + '/consultar');
  assert.match(await rutaApp.text(), /App de prueba/);
  assert.equal((await fetch(base + '/no-existe.png')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
  const salud = await pedir('GET', '/api/salud');
  assert.equal(salud.datos.ok, true);
});

test('respaldo: se descarga y se vuelve a cargar igual', async () => {
  const descarga = await fetch(`${base}/api/admin/respaldo?token=${tokenAdmin}`);
  assert.equal(descarga.status, 200);
  assert.match(descarga.headers.get('content-disposition'), /respaldo-asamblea-/);
  const respaldo = await descarga.json();
  assert.equal(respaldo.tablas.locales.length > 50, true);
  assert.equal(respaldo.tablas.preguntas.length, 1);
  const votosAntes = respaldo.tablas.votos.length;
  assert.ok(votosAntes >= 2);

  // Cambios después del respaldo
  await pedir('POST', '/api/admin/locales', { token: tokenAdmin, cuerpo: { numero: '99', coeficiente: 1, propietario_nombre: 'Temporal', propietario_cedula: '123456' } });
  assert.equal((await pedir('GET', '/api/publico/local/99')).estado, 200);

  assert.equal((await pedir('POST', '/api/admin/respaldo/importar', { token: tokenLogistica, cuerpo: { respaldo, confirmacion: 'BORRAR' } })).estado, 403);
  assert.equal((await pedir('POST', '/api/admin/respaldo/importar', { token: tokenAdmin, cuerpo: { respaldo, confirmacion: 'no' } })).estado, 400);
  assert.equal((await pedir('POST', '/api/admin/respaldo/importar', { token: tokenAdmin, cuerpo: { respaldo: { x: 1 }, confirmacion: 'BORRAR' } })).estado, 400);
  const carga = await pedir('POST', '/api/admin/respaldo/importar', { token: tokenAdmin, cuerpo: { respaldo, confirmacion: 'BORRAR' } });
  assert.equal(carga.estado, 200, JSON.stringify(carga.datos));
  assert.equal(carga.datos.votos, votosAntes);
  assert.equal((await pedir('GET', '/api/publico/local/99')).estado, 404);

  // Todo sigue funcionando después de cargar el respaldo (los contadores de id quedaron bien).
  const nuevo = await pedir('POST', '/api/admin/locales', { token: tokenAdmin, cuerpo: { numero: '98', coeficiente: 1, propietario_nombre: 'Nuevo', propietario_cedula: '654321' } });
  assert.equal(nuevo.estado, 200, JSON.stringify(nuevo.datos));
  const lista = await pedir('GET', '/api/gestion/preguntas', { token: tokenLogistica });
  assert.equal(lista.datos.preguntas[0].texto, '¿Aprueba el presupuesto 2027?');
  assert.equal(lista.datos.preguntas[0].resultados.votaron_locales, votosAntes);
  const pagina = await fetch(`${base}/api/admin/respaldo/importar?token=${tokenAdmin}`);
  assert.match(await pagina.text(), /Cargar respaldo/);
});

// ---------------- PIN, varios locales, mayorías, tiempo, orden del día y proyección ----------------

let tokenVarios;
let preguntaVarios;

test('una persona agrega varios locales y vota una sola vez por todos', async () => {
  const entrada = await pedir('POST', '/api/acceso', { cuerpo: { numero: '9', tipo: 'propietario' } });
  assert.equal(entrada.estado, 200);
  tokenVarios = entrada.datos.token;
  const noExiste = await pedir('POST', '/api/acceso/agregar', { token: tokenVarios, cuerpo: { numero: '999', tipo: 'apoderado' } });
  assert.equal(noExiste.estado, 404);
  // Ya no se pide PIN
  const config = await pedir('GET', '/api/admin/configuracion', { token: tokenAdmin });
  assert.equal(config.datos.exigir_pin, undefined);
  const agregado = await pedir('POST', '/api/acceso/agregar', {
    token: tokenVarios, cuerpo: { numero: '10', tipo: 'apoderado' },
  });
  assert.equal(agregado.estado, 200, JSON.stringify(agregado.datos));
  tokenVarios = agregado.datos.token;
  const repetido = await pedir('POST', '/api/acceso/agregar', { token: tokenVarios, cuerpo: { numero: '9', tipo: 'propietario' } });
  assert.equal(repetido.estado, 409);

  const sesion = await pedir('GET', '/api/sesion', { token: tokenVarios });
  assert.deepEqual(sesion.datos.locales.map((l) => l.numero), ['9', '10']);
  const coef9 = sesion.datos.locales[0].coeficiente;
  const coef10 = sesion.datos.locales[1].coeficiente;
  assert.equal(sesion.datos.coeficiente_total, Number((coef9 + coef10).toFixed(6)));
  assert.ok(sesion.datos.locales.every((l) => l.asistencia));
  // El 10 quedó como apoderado a nombre del propietario del 9
  const l10 = await pedir('GET', '/api/locales/10', { token: tokenAdmin });
  assert.equal(l10.datos.local.asistencia.tipo, 'apoderado');
  assert.equal(l10.datos.local.asistencia.nombre, sesion.datos.nombre);
  // Puede ver sus dos locales pero no otros
  assert.equal((await pedir('GET', '/api/locales/10', { token: tokenVarios })).estado, 200);
  assert.equal((await pedir('GET', '/api/locales/11', { token: tokenVarios })).estado, 403);

  const creada = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba la pintura de fachada?', mayoria: 'simple', abrir: true },
  });
  assert.equal(creada.estado, 200, JSON.stringify(creada.datos));
  preguntaVarios = creada.datos.pregunta.id;
  const actual = await pedir('GET', '/api/votacion/actual', { token: tokenVarios });
  assert.equal(actual.datos.puede_votar, true);
  assert.equal(actual.datos.local_numero, '9, 10');
  assert.equal(actual.datos.coeficiente, Number((coef9 + coef10).toFixed(6)));
  const voto = await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: preguntaVarios, opcion: 0 } });
  assert.equal(voto.estado, 200);
  assert.deepEqual(voto.datos.locales, ['9', '10']);
  const otraVez = await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: preguntaVarios, opcion: 1 } });
  assert.equal(otraVez.estado, 409);
  assert.match(otraVez.datos.error, /Tus locales ya votaron/);
});

test('límite de locales que una persona puede representar como apoderada', async () => {
  await pedir('PUT', '/api/admin/configuracion', { token: tokenAdmin, cuerpo: { max_locales_por_persona: 1 } });
  const uno = await pedir('POST', '/api/acceso', {
    cuerpo: { numero: '11', tipo: 'apoderado', apoderado_nombre: 'Mario Gómez', apoderado_cedula: '77665544' },
  });
  assert.equal(uno.estado, 200, JSON.stringify(uno.datos));
  const dos = await pedir('POST', '/api/acceso/agregar', {
    token: uno.datos.token, cuerpo: { numero: '12', tipo: 'apoderado' },
  });
  assert.equal(dos.estado, 409);
  assert.match(dos.datos.error, /máximo 1 local/);
  await pedir('PUT', '/api/admin/configuracion', { token: tokenAdmin, cuerpo: { max_locales_por_persona: 0 } });
  const ahora = await pedir('POST', '/api/acceso/agregar', {
    token: uno.datos.token, cuerpo: { numero: '12', tipo: 'apoderado' },
  });
  assert.equal(ahora.estado, 200);
});

test('mayoría simple, calificada (70 %) y elección', async () => {
  const cerrada = await pedir('POST', `/api/gestion/preguntas/${preguntaVarios}/cerrar`, { token: tokenLogistica });
  const r = cerrada.datos.pregunta.resultados;
  assert.equal(r.mayoria, 'simple');
  assert.equal(r.aprobada, r.opciones[0].coeficiente > r.presentes_coeficiente / 2);
  assert.equal(r.porcentaje_favor, r.opciones[0].porcentaje_presentes);

  const calificada = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba reformar el reglamento?', mayoria: 'calificada', abrir: true },
  });
  const idCal = calificada.datos.pregunta.id;
  await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: idCal, opcion: 0 } });
  const rc = (await pedir('POST', `/api/gestion/preguntas/${idCal}/cerrar`, { token: tokenLogistica })).datos.pregunta.resultados;
  assert.equal(rc.mayoria, 'calificada');
  assert.equal(rc.aprobada, false); // dos locales no llegan al 70 % del total
  assert.match(rc.regla, /70 %/);

  const eleccion = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Quién preside?', opciones: ['Ana', 'Luis'], mayoria: 'eleccion' },
  });
  assert.equal(eleccion.datos.pregunta.resultados.aprobada, null);
  assert.equal((await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: '¿X?', mayoria: 'rara' } })).estado, 400);
  await pedir('DELETE', `/api/gestion/preguntas/${eleccion.datos.pregunta.id}`, { token: tokenLogistica });
});

test('temporizador: cuenta regresiva, +1 minuto y cierre automático', async () => {
  assert.equal((await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: '¿T?', duracion_segundos: 5 } })).estado, 400);
  const p = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba el horario nuevo?', duracion_segundos: 60, abrir: true },
  });
  assert.equal(p.estado, 200, JSON.stringify(p.datos));
  const id = p.datos.pregunta.id;
  assert.ok(p.datos.pregunta.segundos_restantes > 55 && p.datos.pregunta.segundos_restantes <= 60);
  const mas = await pedir('POST', `/api/gestion/preguntas/${id}/tiempo`, { token: tokenLogistica, cuerpo: { segundos: 60 } });
  assert.ok(mas.datos.pregunta.segundos_restantes > 115);
  const vista = await pedir('GET', '/api/votacion/actual', { token: tokenVarios });
  assert.ok(vista.datos.pregunta.segundos_restantes > 100);
  // Se acaba el tiempo
  await bd.pool.query("UPDATE preguntas SET cierra_en = now() - interval '1 second' WHERE id = $1", [id]);
  const tarde = await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: id, opcion: 0 } });
  assert.equal(tarde.estado, 409);
  const despues = await pedir('GET', '/api/votacion/actual', { token: tokenVarios });
  assert.equal(despues.datos.pregunta, null);
  assert.equal(despues.datos.ultima.id, id);
});

test('orden del día: la administradora lo escribe y logística marca el punto', async () => {
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  const id = q.datos.asamblea.id;
  const texto = '  Verificación del quórum \n\nLectura del acta anterior\nAprobación del presupuesto 2027\n';
  assert.equal((await pedir('PUT', `/api/admin/asambleas/${id}/orden`, { token: tokenLogistica, cuerpo: { orden_dia: texto } })).estado, 403);
  const o = await pedir('PUT', `/api/admin/asambleas/${id}/orden`, { token: tokenAdmin, cuerpo: { orden_dia: texto } });
  assert.equal(o.estado, 200);
  assert.equal(o.datos.asamblea.orden_dia, 'Verificación del quórum\nLectura del acta anterior\nAprobación del presupuesto 2027');
  assert.equal((await pedir('PUT', `/api/gestion/asambleas/${id}/punto`, { token: tokenLogistica, cuerpo: { punto: 9 } })).estado, 400);
  const punto = await pedir('PUT', `/api/gestion/asambleas/${id}/punto`, { token: tokenLogistica, cuerpo: { punto: 1 } });
  assert.equal(punto.datos.asamblea.punto_actual, 1);
  const s = await pedir('GET', '/api/sesion', { token: tokenVarios });
  assert.equal(s.datos.asamblea.punto_actual, 1);
});

test('pantalla para proyectar', async () => {
  assert.equal((await pedir('GET', '/api/gestion/proyeccion', { token: tokenVarios })).estado, 403);
  const p = await pedir('GET', '/api/gestion/proyeccion', { token: tokenLogistica });
  assert.equal(p.estado, 200);
  assert.ok(p.datos.quorum.locales_presentes > 0);
  assert.equal(p.datos.orden_dia.length, 3);
  assert.equal(p.datos.punto_actual, 1);
  assert.equal(p.datos.pregunta, null);
  assert.ok(p.datos.ultima.resultados);
});

test('informes con el resultado de la decisión', async () => {
  const pin = await pedir('GET', '/api/locales/7', { token: tokenAdmin });
  assert.equal(pin.datos.local.pin, undefined);
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('NO APROBADA') || acta.includes('APROBADA'));
  const csv = await (await fetch(`${base}/api/gestion/informes/votaciones.csv?token=${tokenAdmin}`)).text();
  assert.ok(csv.includes('Tipo de decisión'));
});


// ---------------- Presidente y secretario, pedir la palabra, elección de varios cargos y «Me retiro» ----------------

let token13;
let token14;

test('presidente y secretario de la asamblea salen en el acta', async () => {
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  const id = q.datos.asamblea.id;
  const cuerpo = {
    presidente_nombre: '  Rosa   Elena Díaz ', presidente_cedula: '51.222.333',
    secretario_nombre: 'Pedro Ruiz', secretario_cedula: '',
  };
  assert.equal((await pedir('PUT', `/api/gestion/asambleas/${id}/dignatarios`, { token: tokenVarios, cuerpo })).estado, 403);
  const r = await pedir('PUT', `/api/gestion/asambleas/${id}/dignatarios`, { token: tokenLogistica, cuerpo });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.asamblea.presidente_nombre, 'Rosa Elena Díaz');
  assert.equal(r.datos.asamblea.presidente_cedula, '51222333');
  assert.equal(r.datos.asamblea.secretario_nombre, 'Pedro Ruiz');
  assert.equal(r.datos.asamblea.secretario_cedula, null);
  const mal = await pedir('PUT', `/api/gestion/asambleas/${id}/dignatarios`, { token: tokenLogistica, cuerpo: { presidente_cedula: '123' } });
  assert.equal(mal.estado, 400);
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('Rosa Elena Díaz') && acta.includes('Presidente de la asamblea'));
  assert.ok(acta.includes('Secretario de la asamblea') && acta.includes('Pedro Ruiz'));
  assert.ok(acta.includes('hora de Colombia'));
  const csv = await (await fetch(`${base}/api/admin/informes/asistencia.csv?token=${tokenAdmin}`)).text();
  assert.ok(csv.includes('Presidente de la asamblea;Rosa Elena Díaz'));
});

test('pedir la palabra: fila, turno con tiempo, +1 minuto y terminar', async () => {
  token13 = (await pedir('POST', '/api/acceso', { cuerpo: { numero: '13', tipo: 'propietario' } })).datos.token;
  token14 = (await pedir('POST', '/api/acceso', { cuerpo: { numero: '14', tipo: 'propietario' } })).datos.token;
  assert.equal((await pedir('PUT', '/api/gestion/palabra/duracion', { token: tokenVarios, cuerpo: { duracion_segundos: 120 } })).estado, 403);
  const dur = await pedir('PUT', '/api/gestion/palabra/duracion', { token: tokenLogistica, cuerpo: { duracion_segundos: 120 } });
  assert.equal(dur.datos.duracion_segundos, 120);

  const pide = await pedir('POST', '/api/palabra', { token: tokenVarios, cuerpo: { tema: 'Presupuesto de pintura' } });
  assert.equal(pide.estado, 200, JSON.stringify(pide.datos));
  assert.equal((await pedir('POST', '/api/palabra', { token: tokenVarios, cuerpo: {} })).estado, 409);
  assert.equal((await pedir('POST', '/api/palabra', { token: token13, cuerpo: {} })).estado, 200);
  assert.equal((await pedir('POST', '/api/palabra', { token: token14, cuerpo: {} })).estado, 200);
  assert.equal((await pedir('POST', '/api/palabra', { token: tokenLogistica, cuerpo: {} })).estado, 403);

  const mia = await pedir('GET', '/api/palabra', { token: token13 });
  assert.equal(mia.datos.mia.posicion, 2);
  assert.equal(mia.datos.en_fila, 3);
  assert.equal(mia.datos.puede_pedir, true);
  assert.equal(mia.datos.fila, undefined); // los asistentes no ven la lista completa

  const g = await pedir('GET', '/api/palabra', { token: tokenLogistica });
  assert.equal(g.datos.fila.length, 3);
  assert.equal(g.datos.fila[0].locales, '9, 10');
  assert.equal(g.datos.fila[0].tema, 'Presupuesto de pintura');
  assert.match(g.datos.fila[0].hora_pedida, /[ap]\. m\.$/);
  const [primera, segunda, tercera] = g.datos.fila;

  assert.equal((await pedir('DELETE', `/api/gestion/palabra/${tercera.id}`, { token: tokenLogistica })).estado, 200);
  assert.equal((await pedir('POST', `/api/gestion/palabra/${primera.id}/turno`, { token: tokenVarios })).estado, 403);
  const turno = await pedir('POST', `/api/gestion/palabra/${primera.id}/turno`, { token: tokenLogistica });
  assert.equal(turno.estado, 200);
  assert.equal(turno.datos.intervencion.estado, 'hablando');
  assert.ok(turno.datos.intervencion.segundos_restantes > 110 && turno.datos.intervencion.segundos_restantes <= 120);
  const habla = await pedir('GET', '/api/palabra', { token: tokenVarios });
  assert.equal(habla.datos.mia.posicion, 0);
  assert.equal(habla.datos.actual.nombre, habla.datos.mia.nombre);
  const mas = await pedir('POST', `/api/gestion/palabra/${primera.id}/tiempo`, { token: tokenLogistica, cuerpo: { segundos: 60 } });
  assert.ok(mas.datos.intervencion.segundos_restantes > 170);
  const proy = await pedir('GET', '/api/gestion/proyeccion', { token: tokenLogistica });
  assert.equal(proy.datos.palabra.actual.id, primera.id);
  assert.equal(proy.datos.palabra.siguientes[0].id, segunda.id);

  // El 13 se arrepiente y sale de la fila
  assert.equal((await pedir('DELETE', '/api/palabra', { token: token13 })).estado, 200);
  assert.equal((await pedir('DELETE', '/api/palabra', { token: token13 })).estado, 409);
  assert.equal((await pedir('POST', `/api/gestion/palabra/${segunda.id}/turno`, { token: tokenLogistica })).estado, 409);
  assert.equal((await pedir('POST', `/api/gestion/palabra/${primera.id}/terminar`, { token: tokenLogistica })).estado, 200);
  const fin = await pedir('GET', '/api/palabra', { token: tokenLogistica });
  assert.equal(fin.datos.actual, null);
  assert.equal(fin.datos.fila.length, 0);
  assert.equal(fin.datos.terminadas.length, 1);
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('Intervenciones') && acta.includes('Presupuesto de pintura'));
});

test('elección de varios cargos: cada local marca hasta N y quedan elegidos los N con más coeficiente', async () => {
  const candidatos = ['Ana', 'Luis', 'Marta', 'Jorge', 'Sofía'];
  const muchos = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: 'Consejo', opciones: candidatos, mayoria: 'eleccion', cupos: 6 },
  });
  assert.equal(muchos.estado, 400);
  const simple = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Simple?', mayoria: 'simple', cupos: 3 },
  });
  assert.equal(simple.datos.pregunta.cupos, 1);
  await pedir('DELETE', `/api/gestion/preguntas/${simple.datos.pregunta.id}`, { token: tokenLogistica });

  const creada = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica,
    cuerpo: { texto: 'Elección del consejo de administración', opciones: candidatos, mayoria: 'eleccion', cupos: 3, abrir: true },
  });
  assert.equal(creada.estado, 200, JSON.stringify(creada.datos));
  const id = creada.datos.pregunta.id;
  assert.equal(creada.datos.pregunta.cupos, 3);
  assert.match(creada.datos.pregunta.regla, /3 cargos/);

  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: id, opciones: [0, 1, 2, 3] } })).estado, 400);
  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: id, opciones: [9] } })).estado, 400);
  const v1 = await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: id, opciones: [0, 1, 2] } });
  assert.equal(v1.estado, 200, JSON.stringify(v1.datos));
  assert.equal(v1.datos.texto, 'Ana, Luis, Marta');
  const v2 = await pedir('POST', '/api/votacion/votar', { token: token13, cuerpo: { pregunta_id: id, opciones: [1, 3, 1] } });
  assert.deepEqual(v2.datos.seleccion, [1, 3]);
  const manual = await pedir('POST', `/api/gestion/preguntas/${id}/votos`, { token: tokenLogistica, cuerpo: { numero: '14', opciones: [4] } });
  assert.equal(manual.estado, 200, JSON.stringify(manual.datos));
  assert.equal(manual.datos.texto, 'Sofía');

  const actual = await pedir('GET', '/api/votacion/actual', { token: tokenVarios });
  assert.deepEqual(actual.datos.mi_voto.seleccion, [0, 1, 2]);
  assert.equal(actual.datos.mi_voto.texto, 'Ana, Luis, Marta');

  const votos = await pedir('GET', `/api/gestion/preguntas/${id}/votos`, { token: tokenLogistica });
  assert.equal(votos.datos.votos.length, 4); // 9, 10, 13 y 14
  const r = (await pedir('POST', `/api/gestion/preguntas/${id}/cerrar`, { token: tokenLogistica })).datos.pregunta.resultados;
  assert.equal(r.votaron_locales, 4);
  assert.equal(r.opciones[1].votos, 3); // Luis: 9, 10 y 13
  assert.equal(r.opciones[3].votos, 1);
  assert.equal(r.cupos, 3);
  assert.ok(r.ganadores.includes(1));
  assert.ok(r.ganadores.length <= 3);
  const ordenados = [...r.opciones].sort((a, b) => b.coeficiente - a.coeficiente);
  if (!r.empate) assert.deepEqual([...r.ganadores].sort(), ordenados.slice(0, 3).map((o) => o.indice).sort());
  const csv = await (await fetch(`${base}/api/gestion/informes/votaciones.csv?token=${tokenAdmin}`)).text();
  assert.ok(csv.includes('Elegidos;'));
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('ELEGIDO'));
});

test('«Me retiro»: baja el quórum, no puede votar, el resultado cerrado no cambia y puede volver', async () => {
  const antes = (await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos;
  const sesion = (await pedir('GET', '/api/sesion', { token: tokenVarios })).datos;
  const coefVarios = sesion.coeficiente_total;

  // Votación cerrada antes del retiro: guarda quiénes estaban presentes
  const lista = await pedir('GET', '/api/gestion/preguntas', { token: tokenLogistica });
  const cerrada = lista.datos.preguntas.find((p) => p.estado === 'cerrada' && p.cupos === 3);
  assert.equal(cerrada.resultados.presentes_al_cierre, true);
  const presentesAlCierre = cerrada.resultados.presentes_locales;

  await pedir('POST', '/api/palabra', { token: tokenVarios, cuerpo: {} });
  const sale = await pedir('POST', '/api/mi-retiro', { token: tokenVarios });
  assert.equal(sale.estado, 200, JSON.stringify(sale.datos));
  assert.equal(sale.datos.locales, 2);
  assert.match(sale.datos.hora, /[ap]\. m\.$/);
  assert.equal((await pedir('POST', '/api/mi-retiro', { token: tokenVarios })).estado, 409);
  // Al retirarse sale de la fila para hablar
  assert.equal((await pedir('GET', '/api/palabra', { token: tokenLogistica })).datos.fila.length, 0);
  assert.equal((await pedir('GET', '/api/palabra', { token: tokenVarios })).datos.puede_pedir, false);

  const despues = (await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos;
  assert.equal(despues.locales_presentes, antes.locales_presentes - 2);
  assert.equal(despues.retirados, antes.retirados + 2);
  assert.equal(despues.registrados, antes.registrados);
  assert.ok(Math.abs(despues.coeficiente_presente - (antes.coeficiente_presente - coefVarios)) < 1e-6);

  const s = (await pedir('GET', '/api/sesion', { token: tokenVarios })).datos;
  assert.ok(s.locales[0].asistencia.salida);
  assert.equal(s.locales[0].asistencia.presente, false);

  // El resultado ya cerrado no cambia
  const lista2 = await pedir('GET', '/api/gestion/preguntas', { token: tokenLogistica });
  assert.equal(lista2.datos.preguntas.find((p) => p.id === cerrada.id).resultados.presentes_locales, presentesAlCierre);

  // No puede votar mientras esté retirado
  const nueva = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba el informe de gestión?', abrir: true },
  });
  const idNueva = nueva.datos.pregunta.id;
  const actual = (await pedir('GET', '/api/votacion/actual', { token: tokenVarios })).datos;
  assert.equal(actual.puede_votar, false);
  assert.match(actual.motivo, /retiraste/);
  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: idNueva, opcion: 0 } })).estado, 409);
  const manual = await pedir('POST', `/api/gestion/preguntas/${idNueva}/votos`, { token: tokenLogistica, cuerpo: { numero: '9', opcion: 0 } });
  assert.equal(manual.estado, 409);
  assert.match(manual.datos.error, /se retiró/);
  const abierta = (await pedir('GET', '/api/votacion/actual', { token: tokenLogistica })).datos.pregunta;
  assert.equal(abierta.resultados.presentes_locales, despues.locales_presentes);

  // Vuelve a ingresar: queda presente otra vez y puede votar
  const vuelve = await pedir('POST', '/api/mi-asistencia', { token: tokenVarios });
  assert.equal(vuelve.estado, 200);
  assert.equal(vuelve.datos.asistencia_nueva, true);
  assert.equal((await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos.locales_presentes, antes.locales_presentes);
  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: idNueva, opcion: 0 } })).estado, 200);
  await pedir('POST', `/api/gestion/preguntas/${idNueva}/cerrar`, { token: tokenLogistica });

  // Logística marca la salida de un local y la deshace
  const asis = (await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).datos.asistencias;
  const del13 = asis.find((a) => a.numero === '13');
  assert.equal((await pedir('POST', `/api/admin/asistencias/${del13.id}/salida`, { token: token13 })).estado, 403);
  assert.equal((await pedir('POST', `/api/admin/asistencias/${del13.id}/salida`, { token: tokenLogistica })).estado, 200);
  assert.equal((await pedir('POST', `/api/admin/asistencias/${del13.id}/salida`, { token: tokenLogistica })).estado, 409);
  const conSalida = (await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).datos.asistencias.find((a) => a.numero === '13');
  assert.match(conSalida.salida, /[ap]\. m\.$/);
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('Se retiraron') && acta.includes('<th>Salida</th>'));
  const csv = await (await fetch(`${base}/api/admin/informes/asistencia.csv?token=${tokenAdmin}`)).text();
  assert.ok(csv.includes('Hora de salida'));
  // Si llega de nuevo y lo registran, queda presente
  const reg = await pedir('POST', '/api/admin/asistencias', { token: tokenLogistica, cuerpo: { numero: '13', tipo: 'propietario' } });
  assert.equal(reg.estado, 200, JSON.stringify(reg.datos));
  assert.equal(reg.datos.reingreso, true);
  assert.equal(reg.datos.asistencia.salida, null);
  assert.equal((await pedir('POST', `/api/admin/asistencias/${del13.id}/salida`, { token: tokenLogistica })).estado, 200);
  assert.equal((await pedir('DELETE', `/api/admin/asistencias/${del13.id}/salida`, { token: tokenLogistica })).estado, 200);
  assert.equal((await pedir('DELETE', `/api/admin/asistencias/${del13.id}/salida`, { token: tokenLogistica })).estado, 409);
});

test('quién falta por votar: lista los presentes sin voto y se actualiza al votar', async () => {
  const creada = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Aprueba los estados financieros?', abrir: true },
  });
  const id = creada.datos.pregunta.id;
  assert.equal((await pedir('GET', `/api/gestion/preguntas/${id}/faltan`, { token: tokenVarios })).estado, 403);
  const antes = await pedir('GET', `/api/gestion/preguntas/${id}/faltan`, { token: tokenLogistica });
  assert.equal(antes.estado, 200);
  const q = (await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos;
  assert.equal(antes.datos.faltan.length, q.locales_presentes);
  assert.ok(antes.datos.faltan.some((f) => f.numero === '9'));
  assert.ok(Math.abs(antes.datos.coeficiente - q.coeficiente_presente) < 1e-6);
  await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: id, opcion: 0 } });
  const despues = await pedir('GET', `/api/gestion/preguntas/${id}/faltan`, { token: tokenLogistica });
  assert.equal(despues.datos.faltan.length, antes.datos.faltan.length - 2);
  assert.ok(!despues.datos.faltan.some((f) => f.numero === '9' || f.numero === '10'));
  await pedir('POST', `/api/gestion/preguntas/${id}/cerrar`, { token: tokenLogistica });
});

test('votación de práctica: no cuenta en la numeración, ni en el acta ni en el Excel', async () => {
  const antes = (await pedir('GET', '/api/gestion/preguntas', { token: tokenLogistica })).datos.preguntas;
  const mayor = Math.max(...antes.map((p) => p.numero));
  const practica = await pedir('POST', '/api/gestion/preguntas', {
    token: tokenLogistica, cuerpo: { texto: '¿Le gusta el café? (práctica)', practica: true, abrir: true },
  });
  assert.equal(practica.estado, 200, JSON.stringify(practica.datos));
  assert.equal(practica.datos.pregunta.practica, true);
  assert.ok(practica.datos.pregunta.numero < 0);
  const actual = (await pedir('GET', '/api/votacion/actual', { token: tokenVarios })).datos;
  assert.equal(actual.pregunta.practica, true);
  assert.equal((await pedir('POST', '/api/votacion/votar', { token: tokenVarios, cuerpo: { pregunta_id: practica.datos.pregunta.id, opcion: 0 } })).estado, 200);
  await pedir('POST', `/api/gestion/preguntas/${practica.datos.pregunta.id}/cerrar`, { token: tokenLogistica });
  const otra = await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: 'Otra de práctica', practica: true } });
  assert.equal(otra.datos.pregunta.numero, practica.datos.pregunta.numero - 1);
  await pedir('DELETE', `/api/gestion/preguntas/${otra.datos.pregunta.id}`, { token: tokenLogistica });
  const real = await pedir('POST', '/api/gestion/preguntas', { token: tokenLogistica, cuerpo: { texto: 'Pregunta de verdad' } });
  assert.equal(real.datos.pregunta.numero, mayor + 1);
  assert.equal(real.datos.pregunta.practica, false);
  await pedir('DELETE', `/api/gestion/preguntas/${real.datos.pregunta.id}`, { token: tokenLogistica });
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(!acta.includes('Le gusta el café'));
  const csv = await (await fetch(`${base}/api/gestion/informes/votaciones.csv?token=${tokenAdmin}`)).text();
  assert.ok(!csv.includes('Le gusta el café'));
});

test('revisar poderes: solo apoderados, se puede desmarcar, sale en acta y Excel; cambiar el apoderado lo reinicia', async () => {
  const lista = (await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).datos.asistencias;
  const apoderado = lista.find((a) => a.tipo === 'apoderado' && !a.salida);
  const propietario = lista.find((a) => a.tipo === 'propietario');
  assert.ok(apoderado, 'debe haber un apoderado');
  assert.equal(apoderado.poder_revisado, false);
  assert.equal(propietario.poder_revisado, null);
  assert.equal((await pedir('PUT', `/api/admin/asistencias/${propietario.id}/poder`, { token: tokenLogistica, cuerpo: { revisado: true } })).estado, 400);
  assert.equal((await pedir('PUT', `/api/admin/asistencias/${apoderado.id}/poder`, { token: tokenVarios, cuerpo: { revisado: true } })).estado, 403);
  const ok = await pedir('PUT', `/api/admin/asistencias/${apoderado.id}/poder`, { token: tokenLogistica, cuerpo: { revisado: true } });
  assert.equal(ok.estado, 200);
  let mismo = (await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).datos.asistencias.find((a) => a.id === apoderado.id);
  assert.equal(mismo.poder_revisado, true);
  assert.match(mismo.poder_revisado_hora, /[ap]\. m\.$/);
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('✓ Revisado') && acta.includes('Poderes revisados'));
  const csv = await (await fetch(`${base}/api/admin/informes/asistencia.csv?token=${tokenAdmin}`)).text();
  assert.ok(csv.includes('Poder revisado'));
  await pedir('PUT', `/api/admin/asistencias/${apoderado.id}/poder`, { token: tokenLogistica, cuerpo: { revisado: false } });
  mismo = (await pedir('GET', '/api/admin/asistencias', { token: tokenLogistica })).datos.asistencias.find((a) => a.id === apoderado.id);
  assert.equal(mismo.poder_revisado, false);
  // Si cambian el apoderado, hay que revisar el poder de nuevo
  await pedir('PUT', `/api/admin/asistencias/${apoderado.id}/poder`, { token: tokenLogistica, cuerpo: { revisado: true } });
  const cambio = await pedir('POST', '/api/admin/asistencias', {
    token: tokenLogistica,
    cuerpo: { numero: apoderado.numero, tipo: 'apoderado', nombre: 'Otra Persona', cedula: '99887766', reemplazar: true },
  });
  assert.equal(cambio.estado, 200, JSON.stringify(cambio.datos));
  assert.equal(cambio.datos.asistencia.poder_revisado, false);
});

test('convocatoria para imprimir: fecha larga, hora, lugar, orden del día, QR y modelo de poder', async () => {
  const q = await pedir('GET', '/api/quorum', { token: tokenAdmin });
  const id = q.datos.asamblea.id;
  assert.equal((await pedir('PUT', `/api/admin/asambleas/${id}/convocatoria`, { token: tokenLogistica, cuerpo: { hora: '7:00 p. m.' } })).estado, 403);
  const g = await pedir('PUT', `/api/admin/asambleas/${id}/convocatoria`, {
    token: tokenAdmin, cuerpo: { hora: '7:00 p. m.', lugar: 'Plazoleta de comidas' },
  });
  assert.equal(g.estado, 200);
  assert.equal(g.datos.asamblea.convocatoria_lugar, 'Plazoleta de comidas');
  const enlace = 'https://aricarmar.github.io/Asistencia-Asamblea/';
  const r = await fetch(`${base}/api/admin/informes/convocatoria?token=${tokenAdmin}&enlace=${encodeURIComponent(enlace)}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes('CONVOCATORIA') && html.includes('Plazoleta de comidas') && html.includes('7:00 p. m.'));
  assert.ok(html.includes('Modelo de poder') && html.includes('qrcode.min.js') && html.includes(enlace));
  assert.ok(html.includes('data:image/png;base64,'));
  assert.match(html, /(lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d+ de [a-z]+ de \d{4}/);
  const malo = await (await fetch(`${base}/api/admin/informes/convocatoria?token=${tokenAdmin}&enlace=${encodeURIComponent('javascript:alert(1)')}`)).text();
  assert.ok(!malo.includes('javascript:alert') && !malo.includes('qrcode.min.js'));
  const { fechaLarga } = require('../src/convocatoria');
  assert.equal(fechaLarga('2026-12-20'), 'domingo 20 de diciembre de 2026');
});

test('historia del quórum: apertura, votaciones, cuándo se alcanzó y se perdió, y sale en el acta', async () => {
  const historial = require('../src/historial');
  await historial.terminar();
  const q = (await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos;
  assert.equal((await pedir('GET', '/api/gestion/quorum/historia', { token: tokenVarios })).estado, 403);
  let h = (await pedir('GET', '/api/gestion/quorum/historia', { token: tokenLogistica })).datos;
  // Las votaciones de las pruebas anteriores quedaron registradas (las de práctica no)
  assert.ok(h.eventos.some((e) => e.evento === 'votacion_abierta' && /Pregunta \d+:/.test(e.detalle)));
  assert.ok(h.eventos.some((e) => e.evento === 'votacion_cerrada'));
  assert.ok(!h.eventos.some((e) => (e.detalle || '').includes('práctica')));
  assert.match(h.eventos[0].hora, /[ap]\. m\.$/);
  // Cerrar y volver a abrir la asamblea deja «cierre» y «apertura»
  await pedir('POST', `/api/admin/asambleas/${q.asamblea.id}/cerrar`, { token: tokenAdmin });
  await pedir('POST', `/api/admin/asambleas/${q.asamblea.id}/abrir`, { token: tokenAdmin });
  await historial.terminar();
  h = (await pedir('GET', '/api/gestion/quorum/historia', { token: tokenLogistica })).datos;
  const eventos = h.eventos.map((e) => e.evento);
  assert.ok(eventos.includes('cierre') && eventos.includes('apertura'));
  const ultimaApertura = h.eventos.filter((e) => e.evento === 'apertura').pop();
  assert.equal(ultimaApertura.locales, q.locales_presentes);
  assert.equal(ultimaApertura.titulo, 'Se abrió la asamblea');
  // Cambios de quórum: si no lo había, al llegar a más del 50 % se registra «Se alcanzó el quórum»
  const yaHabia = h.eventos.some((e) => e.evento === 'quorum_si');
  assert.equal(yaHabia, h.eventos.some((e) => e.hay_quorum));
  const acta = await (await fetch(`${base}/api/admin/informes/acta?token=${tokenAdmin}`)).text();
  assert.ok(acta.includes('Historia del quórum') && acta.includes('Se abrió la asamblea'));
});

test('historia del quórum: registra cuando se alcanza, se pierde y se recupera', async () => {
  const historial = require('../src/historial');
  // Asamblea nueva solo para esta prueba, con locales de coeficiente conocido
  const q0 = (await pedir('GET', '/api/quorum', { token: tokenAdmin })).datos;
  await pedir('POST', `/api/admin/asambleas/${q0.asamblea.id}/cerrar`, { token: tokenAdmin });
  const nueva = await pedir('POST', '/api/admin/asambleas', { token: tokenAdmin, cuerpo: { nombre: 'Prueba de quórum', fecha: '2026-12-20' } });
  const id = nueva.datos.asamblea.id;
  await pedir('POST', `/api/admin/asambleas/${id}/abrir`, { token: tokenAdmin });
  await historial.terminar();
  const locales = (await pedir('GET', '/api/admin/locales', { token: tokenAdmin })).datos.locales
    .filter((l) => l.activo !== false).sort((a, b) => b.coeficiente - a.coeficiente);
  const total = locales.reduce((s, l) => s + l.coeficiente, 0);
  // Registra locales hasta pasar el 50 %
  const registrados = [];
  let suma = 0;
  for (const l of locales) {
    const r = await pedir('POST', '/api/admin/asistencias', { token: tokenLogistica, cuerpo: { numero: l.numero, tipo: 'propietario' } });
    assert.equal(r.estado, 200, JSON.stringify(r.datos));
    registrados.push(r.datos.asistencia);
    suma += l.coeficiente;
    if (suma / total > 0.5) break;
  }
  await historial.terminar();
  let h = (await pedir('GET', `/api/gestion/quorum/historia?asamblea_id=${id}`, { token: tokenLogistica })).datos;
  assert.deepEqual(h.eventos.map((e) => e.evento), ['apertura', 'quorum_si']);
  assert.equal(h.eventos[1].hay_quorum, true);
  // El último en llegar se retira: se pierde el quórum
  const ultimo = registrados[registrados.length - 1];
  await pedir('POST', `/api/admin/asistencias/${ultimo.id}/salida`, { token: tokenLogistica });
  await historial.terminar();
  h = (await pedir('GET', `/api/gestion/quorum/historia?asamblea_id=${id}`, { token: tokenLogistica })).datos;
  assert.equal(h.eventos[h.eventos.length - 1].evento, 'quorum_no');
  assert.equal(h.eventos[h.eventos.length - 1].titulo, 'Se perdió el quórum');
  // Vuelve: se recupera
  await pedir('DELETE', `/api/admin/asistencias/${ultimo.id}/salida`, { token: tokenLogistica });
  await historial.terminar();
  h = (await pedir('GET', `/api/gestion/quorum/historia?asamblea_id=${id}`, { token: tokenLogistica })).datos;
  assert.equal(h.eventos[h.eventos.length - 1].evento, 'quorum_recuperado');
  // Se deja todo como estaba para las pruebas siguientes
  await pedir('POST', `/api/admin/asambleas/${id}/cerrar`, { token: tokenAdmin });
  await pedir('DELETE', `/api/admin/asambleas/${id}?forzar=si`, { token: tokenAdmin });
  await pedir('POST', `/api/admin/asambleas/${q0.asamblea.id}/abrir`, { token: tokenAdmin });
  await historial.terminar();
});

test('lista de revisión: dice qué está listo, qué falta y lleva a la pantalla para arreglarlo', async () => {
  assert.equal((await pedir('GET', '/api/admin/revision', { token: tokenLogistica })).estado, 403);
  const r = await pedir('GET', '/api/admin/revision', { token: tokenAdmin });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  const p = Object.fromEntries(r.datos.puntos.map((x) => [x.clave, x]));
  assert.equal(p.servidor.estado, 'ok');
  assert.equal(p.locales.estado, 'ok');
  assert.equal(p.logistica.estado, 'ok');
  assert.equal(p.asamblea.estado, 'ok');
  assert.equal(p.dignatarios.estado, 'ok');
  assert.equal(p.practica.estado, 'ok');
  assert.equal(p.convocatoria.estado, 'ok');
  assert.ok(['ok', 'falta'].includes(p.coeficientes.estado));
  assert.equal(p.coeficientes.ir_a, 'locales');
  assert.ok(p.quorum, 'con la asamblea abierta muestra el quórum');
  assert.equal(r.datos.listos, r.datos.puntos.filter((x) => x.estado === 'ok').length);
  assert.equal(r.datos.total, r.datos.puntos.length);
  assert.equal(typeof r.datos.modo_local, 'boolean');
  assert.equal(Boolean(p.respaldo), r.datos.modo_local); // solo en modo sin internet
});

test('respaldo automático: guarda una copia solo si algo cambió y conserva las más recientes', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { guardarRespaldoAutomatico } = require('../src/respaldo');
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'respaldos-'));
  const primero = await guardarRespaldoAutomatico(carpeta);
  assert.match(primero, /^respaldo-asamblea-\d{8}-\d{4}\.json$/);
  const datos = JSON.parse(fs.readFileSync(path.join(carpeta, primero), 'utf8'));
  assert.equal(datos.tipo, 'respaldo-asistencia-asamblea');
  assert.ok(Array.isArray(datos.tablas.quorum_historial));
  assert.equal(await guardarRespaldoAutomatico(carpeta), null); // nada cambió
  assert.ok(await guardarRespaldoAutomatico(carpeta, { forzar: true }));
  const estado = await pedir('GET', '/api/admin/respaldo/automatico', { token: tokenAdmin });
  assert.equal(estado.datos.activo, false);
  assert.equal((await pedir('POST', '/api/admin/respaldo/automatico', { token: tokenAdmin })).estado, 409);
  assert.equal((await pedir('GET', '/api/admin/respaldo/automatico', { token: tokenLogistica })).estado, 403);
  fs.rmSync(carpeta, { recursive: true, force: true });
});

test('el respaldo incluye intervenciones, retiros y elecciones', async () => {
  const r = await fetch(`${base}/api/admin/respaldo?token=${tokenAdmin}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /respaldo-asamblea-\d{8}-\d{4}\.json/);
  const datos = await r.json();
  assert.ok(datos.tablas.intervenciones.length >= 3);
  assert.ok(datos.tablas.votos.some((v) => Array.isArray(v.seleccion)));
  assert.ok(datos.tablas.asambleas.some((a) => a.presidente_nombre === 'Rosa Elena Díaz'));
  const carga = await pedir('POST', '/api/admin/respaldo/importar', { token: tokenAdmin, cuerpo: { confirmacion: 'BORRAR', respaldo: datos } });
  assert.equal(carga.estado, 200, JSON.stringify(carga.datos));
  const otra = await (await fetch(`${base}/api/admin/respaldo?token=${tokenAdmin}`)).json();
  assert.deepEqual(otra.tablas.intervenciones, datos.tablas.intervenciones);
  assert.deepEqual(otra.tablas.votos, datos.tablas.votos);
  assert.deepEqual(otra.tablas.asistencias, datos.tablas.asistencias);
});
