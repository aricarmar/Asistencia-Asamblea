'use strict';
// Convocatoria lista para imprimir (o guardar como PDF y enviar por WhatsApp):
// fecha, hora, lugar, orden del día, código QR para entrar a la app y modelo de poder.
const { consulta } = require('./bd');
const { ErrorApi, escaparHtml, ahoraColombia } = require('./utilidades');
const { asambleaElegida, lineasOrden } = require('./rutas');
const LOGO = require('./logo');

const COPROPIEDAD = process.env.NOMBRE_COPROPIEDAD || 'Trebolis Capellanía Centro Comercial';
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre',
  'noviembre', 'diciembre'];

// "2026-12-20" -> "domingo 20 de diciembre de 2026"
function fechaLarga(fecha) {
  const texto = fecha instanceof Date ? fecha.toISOString().slice(0, 10) : String(fecha || '').slice(0, 10);
  const [a, m, d] = texto.split('-').map(Number);
  if (!a || !m || !d) return texto;
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS[dia]} ${d} de ${MESES[m - 1]} de ${a}`;
}

async function convocatoriaHtml({ consultaUrl }) {
  const asamblea = await asambleaElegida(consultaUrl.get('asamblea_id'));
  if (!asamblea) throw new ErrorApi(404, 'Todavía no hay asambleas.');
  const e = escaparHtml;
  const crudo = String(consultaUrl.get('enlace') || '').trim();
  const enlace = /^https?:\/\/[^\s"'<>]+$/.test(crudo) ? crudo : '';
  const admin = await consulta("SELECT nombre FROM administradores WHERE rol = 'administradora' ORDER BY id LIMIT 1");
  const nombreAdmin = admin.rows[0] ? admin.rows[0].nombre : '';
  const orden = lineasOrden(asamblea.orden_dia);
  const fecha = fechaLarga(asamblea.fecha);
  const generado = ahoraColombia();
  const raya = '<span class="raya"></span>';

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Convocatoria · ${e(asamblea.nombre)}</title>
<style>
  @page{size:letter;margin:16mm}
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;color:#1b1b1b;margin:0;background:#eef2ea}
  .hoja{max-width:820px;margin:20px auto;background:#fff;padding:34px 42px;border-radius:14px;box-shadow:0 2px 14px #0002}
  header{display:flex;align-items:center;gap:18px;border-bottom:4px solid #2e7d32;padding-bottom:14px}
  header img{width:96px}
  header .c{font-size:13px;color:#555;text-transform:uppercase;letter-spacing:1px}
  h1{margin:4px 0 0;font-size:30px;color:#1b5e20;letter-spacing:2px}
  h2{font-size:17px;color:#1b5e20;margin:22px 0 8px;text-transform:uppercase;letter-spacing:1px}
  p{line-height:1.5;margin:8px 0}
  .datos{display:flex;gap:12px;flex-wrap:wrap;margin:14px 0}
  .datos div{flex:1;min-width:180px;border:2px solid #8bc34a;border-radius:12px;padding:10px 14px}
  .datos span{display:block;font-size:12px;color:#555;text-transform:uppercase;letter-spacing:1px}
  .datos b{font-size:18px}
  ol li{margin:4px 0;line-height:1.4}
  .entrar{display:flex;gap:22px;align-items:center;border:2px dashed #8bc34a;border-radius:14px;padding:14px 18px;margin-top:8px}
  #qr{min-width:150px;min-height:150px}
  .enlace{font-weight:bold;word-break:break-all;color:#1b5e20}
  .firma{margin-top:46px;width:300px;text-align:center;font-weight:bold}
  .firma .linea{border-top:1px solid #333;margin-bottom:6px}
  .firma span{font-weight:normal;font-size:13px;color:#555}
  .corte{margin:34px 0 18px;border-top:2px dashed #999;text-align:center;font-size:12px;color:#777}
  .corte span{background:#fff;position:relative;top:-9px;padding:0 10px}
  .poder p{line-height:2.1}
  .raya{display:inline-block;border-bottom:1px solid #333;min-width:180px;height:1em}
  .raya.c{min-width:110px}
  .pie{margin-top:22px;font-size:11px;color:#888}
  .botones{max-width:820px;margin:16px auto 0;text-align:right}
  button{background:#2e7d32;color:#fff;border:0;border-radius:30px;padding:12px 26px;font-size:16px;font-weight:bold;cursor:pointer}
  @media print{body{background:#fff}.hoja{box-shadow:none;margin:0;padding:0;max-width:none}.botones{display:none}
    .poder{break-inside:avoid}}
</style></head><body>
<div class="botones"><button onclick="window.print()">Imprimir o guardar como PDF</button></div>
<div class="hoja">
<header>
  <img src="${LOGO}" alt="">
  <div><div class="c">${e(COPROPIEDAD)}</div><h1>CONVOCATORIA</h1><div>${e(asamblea.nombre)}</div></div>
</header>

<p>La administración de <b>${e(COPROPIEDAD)}</b> convoca a todos los propietarios a la
<b>${e(asamblea.nombre)}</b>, que se realizará:</p>
<div class="datos">
  <div><span>Fecha</span><b>${e(fecha)}</b></div>
  <div><span>Hora</span><b>${asamblea.convocatoria_hora ? e(asamblea.convocatoria_hora) : raya}</b></div>
  <div><span>Lugar</span><b>${asamblea.convocatoria_lugar ? e(asamblea.convocatoria_lugar) : raya}</b></div>
</div>

${orden.length ? `<h2>Orden del día</h2><ol>${orden.map((o) => `<li>${e(o)}</li>`).join('')}</ol>` : ''}

<h2>Cómo registrar su asistencia y votar</h2>
<div class="entrar">
  ${enlace ? '<div id="qr"></div>' : ''}
  <div>
    <p>1. ${enlace ? 'Escanee el código con la cámara del celular o abra este enlace:' : 'Abra la app de la asamblea.'}</p>
    ${enlace ? `<p class="enlace">${e(enlace)}</p>` : ''}
    <p>2. Toque <b>«Propietario o apoderado»</b> y escriba el <b>número de su local</b>.</p>
    <p>3. Al entrar queda registrada su asistencia. Allí mismo vota y puede pedir la palabra.</p>
    <p>Si no tiene celular o internet, en la entrada le registramos la asistencia y el voto.</p>
  </div>
</div>

<h2>Si no puede asistir</h2>
<p>Puede hacerse representar por otra persona con un <b>poder escrito</b> (modelo al final de esta hoja).
El apoderado debe presentar el poder firmado y su cédula al llegar.</p>

<div class="firma"><div class="linea"></div>${e(nombreAdmin)}<br><span>Administradora · ${e(COPROPIEDAD)}</span></div>

<div class="corte"><span>✂ Recorte aquí</span></div>
<div class="poder">
  <h2>Modelo de poder</h2>
  <p>Yo, ${raya}, identificado(a) con cédula ${raya.replace('raya', 'raya c')},
  propietario(a) del local N.° ${raya.replace('raya', 'raya c')} de ${e(COPROPIEDAD)}, otorgo poder a
  ${raya}, identificado(a) con cédula ${raya.replace('raya', 'raya c')}, para que me represente con voz y voto en la
  <b>${e(asamblea.nombre)}</b> del ${e(fecha)}.</p>
  <p>Firma del propietario: ${raya} &nbsp; Firma del apoderado: ${raya}</p>
</div>
<div class="pie">Generado el ${e(generado.fecha)} a las ${e(generado.hora)} (hora de Colombia).</div>
</div>
${enlace ? `<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>
  try { new QRCode(document.getElementById('qr'), { text: ${JSON.stringify(enlace)}, width: 150, height: 150 }); }
  catch (e) { document.getElementById('qr').style.display = 'none'; }
</script>` : ''}
</body></html>`;
  return { __crudo: true, tipo: 'text/html; charset=utf-8', cuerpo: html };
}

module.exports = { convocatoriaHtml, fechaLarga };
