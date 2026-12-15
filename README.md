# Asamblea · Trebolis Capellanía Centro Comercial

App para registrar la asistencia a la asamblea de **Trebolis Capellanía Centro Comercial** (locales **1 al 51**)
por **número de local**, con el **quórum por coeficiente** en tiempo real.
Funciona como **página web** y como **app de Android (APK)**, con **modo claro y oscuro** (botón de sol / luna).

Usa la misma tecnología del proyecto de parqueaderos:

| Parte | Tecnología | Dónde corre |
|---|---|---|
| App | Flutter (web y Android) | GitHub Pages (web) y el celular (APK) |
| API | Node.js + WebSocket | Render |
| Base de datos | PostgreSQL | Neon |

## Cómo funciona

**Propietario o apoderado**
1. Abre la app, toca **Propietario o apoderado** y escribe el **número de su local**.
2. Ve su local, su coeficiente y el propietario (con la cédula parcialmente oculta).
3. Elige **«Soy el propietario»** o **«Soy el apoderado»**. El apoderado escribe sus **nombres**, **apellidos** y **cédula**.
4. Si la asamblea está abierta, **su asistencia queda registrada al ingresar** y el quórum sube en todas las pantallas.
5. Tiene dos pestañas: **Mi asistencia** (su estado, el quórum y los datos de **su** local) y **Votación**.
   Cada propietario o apoderado **solo ve la información de su propio local**.

**Varios locales por persona**
- Quien representa varios locales entra con uno y toca **«Agregar otro local»** (escribe el número de cada uno).
- Vota **una sola vez** por todos y su voto suma los coeficientes.
- En *Configuración* Sandra puede poner un **máximo de locales por persona con poder** (0 = sin límite).

**Orden del día y pantalla para proyectar**
- Sandra escribe el orden del día en *Asambleas → Orden del día* (un punto por línea).
- Logística marca el punto que se está tratando en *Votaciones*; todos lo ven resaltado.
- Menú → **Pantalla para proyectar** (para el video beam): quórum en vivo, pregunta con cuenta regresiva y cuántos han votado,
  resultado con APROBADA / NO APROBADA, orden del día y QR para entrar. El ojo de arriba muestra u oculta los resultados en vivo.

**Votaciones**
1. La persona de **logística** escribe la pregunta y sus opciones (por defecto *Sí / No / Abstención*), elige el **tipo de decisión**
   y el **tiempo**, y toca **Abrir votación**.
   - *Mayoría simple*: aprobada si la primera opción (Sí) tiene más del 50 % del coeficiente presente.
   - *Mayoría calificada*: aprobada si la primera opción tiene al menos el 70 % del coeficiente total.
   - *Elección*: gana la opción con más coeficiente. Se puede elegir **varios cargos a la vez** (por ejemplo, 3 o 5 del
     consejo de administración): cada local marca hasta ese número de candidatos y quedan elegidos los que más coeficiente sumen.
   - Con tiempo (1, 2, 3, 5 o 10 min), la votación se cierra sola; logística puede dar **+1 min**.
2. En el celular de todos los asistentes se abre sola la pestaña **Votación** con las opciones y el aviso *«Tu voto vale X % (Local N)»*.
3. Cada local vota **una sola vez** y solo si registró asistencia. Logística puede registrar votos manuales y quitar un voto para corregir.
4. Logística ve los resultados **en vivo por coeficiente**; al **cerrar**, todos ven el resultado.
5. Las votaciones salen en el **acta** y en el **Excel de votaciones**.
6. Al cerrar una votación se guarda cuántos locales estaban presentes, así el resultado no cambia si alguien se retira después.

**Para las personas mayores: letra grande**
- En todas las pantallas hay un botón **A+** (junto al sol/luna): cada toque pasa la letra a *grande*, *muy grande* y otra vez a *normal*.
  Cada teléfono recuerda lo que eligió.

**«Me retiro»**
- En *Mi asistencia* el propietario o apoderado toca **Me retiro de la asamblea**: deja de contar para el quórum y no puede votar.
  Si vuelve, toca **Volver a ingresar**. Logística también puede marcar la salida (o el regreso) desde *Asistencia*.
- El acta y el Excel muestran la hora de llegada y la de salida de cada local.

**Pedir la palabra**
- El propietario o apoderado va a la pestaña **Palabra** y toca **QUIERO INTERVENIR** (puede escribir el tema). Ve en qué puesto va.
- Logística, en su pestaña **Palabra**, ve la fila en orden de llegada, toca **Dar la palabra**, le puede dar **+1 minuto** y
  **Terminar intervención**. El tiempo por intervención se elige ahí (sin límite, 1, 2, 3, 5 o 10 minutos).
- A quien le dan la palabra se le abre la pestaña con **«¡ES TU TURNO!»** y la cuenta regresiva. La pantalla para proyectar
  muestra quién habla y quiénes siguen. Las intervenciones salen en el acta.

**Presidente y secretario**
- Al empezar, la administradora o logística escriben quién preside la asamblea y quién es el secretario
  (menú → *Presidente y secretario*, o en *Asambleas*). Sus nombres salen en el acta con espacio para firmar, junto a la administradora.

**Quién falta por votar**
- Con una votación abierta, logística toca **Faltan por votar (N)** y ve qué locales presentes no han votado, con su coeficiente.
  Desde ahí mismo puede **Registrar voto** (voto manual) a quien no tenga celular.

**Aviso con sonido y vibración**
- Cuando se abre una votación o le dan la palabra a alguien, el celular **suena y vibra** y se abre la pestaña correspondiente.
- Cada persona puede silenciar el sonido con la **campana** de arriba (sigue la vibración y el mensaje en pantalla).

**Revisar los poderes**
- En *Asistencia*, cada apoderado tiene un botón para marcar **Poder revisado ✓** cuando logística revisa el poder escrito.
- El acta tiene la columna *Poder* y el resumen *Poderes revisados X de Y*. Si se cambia el apoderado, hay que revisarlo de nuevo.

**Votación de práctica**
- Al crear una pregunta, activa **Votación de práctica**: sirve para que todos aprendan a votar al comenzar.
  No cuenta en la numeración, ni sale en el acta ni en el Excel.

**Convocatoria para imprimir**
- En *Asambleas* → **Convocatoria**: escribe la hora y el lugar y se abre una hoja con la fecha, el orden del día,
  el **código QR** para entrar a la app y un **modelo de poder** para recortar. Se imprime o se guarda como PDF para WhatsApp.

**Lista de revisión (antes de la asamblea)**
- Menú → **Lista de revisión** (solo la administradora). Revisa con ✓ / ⚠ / ✗: servidor, locales, que los coeficientes
  sumen 100 %, propietarios con cédula, usuario de logística, asamblea creada, orden del día, convocatoria, presidente y
  secretario, votación de práctica y preguntas preparadas. Cada punto pendiente tiene **Arreglar**, que lleva a la pantalla.
- Al abrirla **despierta el servidor**: Render (plan gratis) se duerme si nadie lo usa por 15 minutos y la primera vez tarda
  hasta un minuto. Ábrela unos minutos antes de empezar. La app también lo despierta sola al abrirse.

**Historia del quórum**
- Se guarda sola: cuándo se abrió la asamblea, cuándo se **alcanzó**, **perdió** o **recuperó** el quórum, cada votación
  abierta y cerrada, y el cierre, con la hora, los locales presentes y el porcentaje. Se ve en la pestaña *Quórum* y sale en el acta.

**Respaldo automático (modo sin internet)**
- Con el portátil como servidor, cada 5 minutos se guarda una copia en **Documentos → Respaldos Asamblea Trebolis**
  (solo si algo cambió; se conservan las 60 más recientes). Si el portátil se apaga, se carga la última con
  *Cargar respaldo*. En la lista de revisión se ve la hora del último y hay un botón **Guardar ahora**.

**Hora de Colombia**
- Todas las horas (llegada, salida, votos, intervenciones, apertura y cierre) se muestran en hora de Colombia y en formato
  de 12 horas (por ejemplo *3:45 p. m.*), aunque el servidor esté en otro país.

**Administradora: Sandra Libey Martinez Real** (usuario `admin`)
La pantalla de inicio tiene **tres botones**: *Propietario o apoderado* (escribe el número de su local),
*Administradora* y *Logística* (cada una escribe solo su contraseña).
- **Quórum:** porcentaje de coeficiente presente, locales presentes, propietarios, apoderados y últimos en llegar.
- **Consultar:** escribe un número de local y ve propietario y apoderado con cédula completa; puede registrar la asistencia o editar el local.
- **Asistencia:** lista de asistentes, registro manual, quitar registros, **descargar Excel** y **acta para imprimir o guardar como PDF**.
- **Locales:** crear, editar, quitar y **pegar la lista completa desde Excel** (usa `plantillas/plantilla-locales.xlsx`, que ya trae los locales 1 al 51).
- **Asambleas:** crear, abrir y cerrar. Solo puede haber una abierta a la vez.

**Logística** (toca *Logística* en la pantalla de inicio; la cuenta la crea la administradora en su menú → *Usuario de logística*): ve Quórum, Consultar, Asistencia, Votaciones y Palabra.

Hay quórum cuando el coeficiente presente supera el 50 %.

## Base de datos (tablas en español)

| Tabla | Para qué |
|---|---|
| `locales` | número, coeficiente, propietario y cédula, apoderado y cédula |
| `asambleas` | nombre, fecha, estado (creada, abierta, cerrada), orden del día, presidente y secretario |
| `asistencias` | quién asistió por cada local, como propietario o apoderado, hora de llegada y hora de salida |
| `administradores` | cuentas de la administradora y de logística (contraseña cifrada) |
| `preguntas` | preguntas de cada asamblea con sus opciones y estado (sin abrir, abierta, cerrada) |
| `votos` | el voto de cada local en cada pregunta, con su coeficiente (en elecciones de varios cargos, todos los que marcó) |
| `intervenciones` | la fila para pedir la palabra: quién, tema, hora y cuánto habló |
| `configuracion` | ajustes: máximo de locales por persona y tiempo por intervención |

Las tablas se crean solas cuando arranca la API (`api/src/esquema.sql`).

---

## Publicarla (una sola vez)

### 1. Subir el código a GitHub
1. Crea un repositorio **público** llamado `Asistencia-Asamblea` (GitHub Pages gratis solo funciona en repositorios públicos).
2. Sube todo el contenido de esta carpeta a la rama `main`.

### 2. Base de datos en Neon
1. Entra a https://neon.tech → **New project** → nombre `asistencia-asamblea`, región **US East (Ohio)**.
2. Copia la **Connection string** (empieza por `postgresql://`).

### 3. API en Render
1. Entra a https://render.com → **New** → **Blueprint** → elige el repositorio.
2. Render lee `render.yaml` y pide dos valores:
   - `DATABASE_URL`: la cadena de conexión de Neon.
   - `ADMIN_CLAVE`: la contraseña inicial de la administradora (el usuario es `admin`).
3. Al terminar, copia la dirección del servicio, por ejemplo `https://asistencia-asamblea-api.onrender.com`.
4. Pruébala abriendo `https://TU-DIRECCION.onrender.com/api/salud`. Debe decir `"ok": true`.

### 4. Página web con GitHub Actions
1. En GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**
   - Nombre: `API_URL`
   - Valor: la dirección de Render (sin `/` al final).
2. **Settings → Pages → Source: GitHub Actions**.
3. **Actions → Probar y publicar (web) → Run workflow**.
4. Cuando termine en verde (unos 5 minutos): **Página web:** `https://TU-USUARIO.github.io/Asistencia-Asamblea/`

Cada vez que subas cambios a `main`, se prueban las 3 partes (pruebas de la API, compilar web, publicar) y la página se publica sola.
El **APK** y la **app de Windows** se compilan en tu PC (siguiente sección).

---

## Compilar en tu PC (app de Windows y APK)

Doble clic en **`compilar-en-mi-pc.bat`** (necesita Flutter, Android Studio y Visual Studio con C++, igual que el proyecto de parqueaderos).
Al terminar, en el **Escritorio** quedan:
- el acceso directo **Asamblea Trebolis** (app de Windows);
- la carpeta **Asamblea Trebolis** con **`asamblea-trebolis.apk`**, para enviar por WhatsApp como *Documento*.

## Probar en el PC

**API** (con PostgreSQL instalado):
```powershell
cd api
npm install
$env:DATABASE_URL="postgres://postgres:TU_CLAVE@localhost:5432/asistencia_asamblea"
npm start
```
Crea antes la base `asistencia_asamblea` en pgAdmin. Usuario `admin`, contraseña `admin123` (si no definiste `ADMIN_CLAVE`).

**App** (la primera vez crea las carpetas de Android y web que faltan):
```powershell
cd app
flutter create --platforms=android,web --org co.asamblea --project-name asistencia_asamblea .
flutter pub get
flutter run -d chrome --dart-define=API_URL=http://localhost:3000
```
Para el celular: `flutter build apk --release --no-tree-shake-icons --dart-define=API_URL=https://TU-DIRECCION.onrender.com`.
El servidor también se puede cambiar desde el engranaje de la pantalla de ingreso.

**Pruebas de la API** (borran la base indicada, por eso su nombre debe contener «prueba»):
```powershell
$env:DATABASE_URL="postgres://postgres:TU_CLAVE@localhost:5432/asistencia_prueba"
npm test
```

---

## Asamblea sin internet (modo local)

Para cuando en el lugar no haya internet o muchas personas no tengan datos. El **computador** de la asamblea hace de
servidor y todos se conectan a una **red Wi-Fi del lugar** (un router o un celular compartiendo red, aunque no tenga datos).
Las personas entran desde el **navegador del celular** escaneando el código QR, sin instalar nada.

**En casa, con internet (una sola vez y cada vez que actualices la app):**
1. Doble clic en `modo-local/1-preparar-modo-local.bat`. Necesita Node.js y Flutter instalados.
2. En la app en la nube, menú de Sandra → **Descargar respaldo** (guarda el archivo `.json`).

**El día de la asamblea (sin internet):**
1. Conecta el computador al Wi-Fi de la asamblea.
2. Doble clic en `modo-local/2-iniciar-modo-local.bat`. Escribe la contraseña de PostgreSQL (la de pgAdmin) y una contraseña para la administradora.
   Si Windows pregunta por el Firewall, marca redes privadas y públicas y dale **Permitir**
   (o ejecuta `3-abrir-puerto-firewall.bat` como administrador).
3. En el computador abre `http://localhost:3000`, entra como administradora y en el menú → **Cargar respaldo** (el `.json` de casa).
4. Menú → **Compartir la app**: muestra el **código QR** con la dirección del computador (por ejemplo `http://192.168.1.10:3000`).
   Proyéctalo o imprímelo: la gente se conecta al Wi-Fi y lo escanea.
5. Al terminar, menú → **Descargar respaldo**. Ya con internet, entra a la app en la nube → **Cargar respaldo**
   para que los resultados queden también en línea.

Quien no tenga celular: **logística** registra su asistencia y su voto a mano.

## El día de la asamblea
1. **Abre la app 2 minutos antes.** El plan gratis de Render se duerme tras 15 minutos sin uso y el primer ingreso tarda cerca de un minuto.
2. En **Asambleas**, crea la asamblea y toca **Abrir** cuando empiece el registro.
3. Menú → **Compartir la app**: código QR, enlace y mensaje listo para WhatsApp. El APK se envía por WhatsApp como documento
   (`asamblea-trebolis.apk`). Cada persona escribe su número de local y queda registrada.
4. Sigue el quórum en la pestaña **Quórum**.
5. Al terminar, toca **Cerrar** y descarga el **Excel** o el **acta**.

## Notas
- Los propietarios y apoderados ven las cédulas de otros locales con los últimos 4 dígitos; la administradora las ve completas.
- Si un local ya registró asistencia, otra persona no puede registrarlo de nuevo; la administradora puede corregirlo.
- El APK se firma con la llave de prueba de tu PC. Si una versión nueva no se instala encima, desinstala la anterior.
