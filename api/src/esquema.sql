-- Esquema de la base de datos: Asistencia a Asamblea
-- Se ejecuta automáticamente cada vez que arranca la API (es seguro repetirlo).

CREATE TABLE IF NOT EXISTS administradores (
  id            SERIAL PRIMARY KEY,
  usuario       VARCHAR(50)  NOT NULL UNIQUE,
  nombre        VARCHAR(120) NOT NULL,
  clave_hash    TEXT         NOT NULL,
  creado_en     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locales (
  id                        SERIAL PRIMARY KEY,
  numero                    VARCHAR(20)   NOT NULL UNIQUE,
  coeficiente               NUMERIC(10,6) NOT NULL CHECK (coeficiente >= 0),
  propietario_nombre        VARCHAR(150)  NOT NULL,
  propietario_cedula        VARCHAR(20)   NOT NULL,
  apoderado_nombre          VARCHAR(150),
  apoderado_cedula          VARCHAR(20),
  apoderado_registrado_por  VARCHAR(20)   CHECK (apoderado_registrado_por IN ('administradora', 'apoderado')),
  activo                    BOOLEAN       NOT NULL DEFAULT TRUE,
  actualizado_en            TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS asambleas (
  id          SERIAL PRIMARY KEY,
  nombre      VARCHAR(150) NOT NULL,
  fecha       DATE         NOT NULL DEFAULT CURRENT_DATE,
  estado      VARCHAR(10)  NOT NULL DEFAULT 'creada' CHECK (estado IN ('creada', 'abierta', 'cerrada')),
  abierta_en  TIMESTAMPTZ,
  cerrada_en  TIMESTAMPTZ,
  creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Solo puede haber una asamblea abierta a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS asambleas_una_abierta ON asambleas ((estado)) WHERE estado = 'abierta';

CREATE TABLE IF NOT EXISTS asistencias (
  id                SERIAL PRIMARY KEY,
  asamblea_id       INT           NOT NULL REFERENCES asambleas(id) ON DELETE CASCADE,
  local_id          INT           NOT NULL REFERENCES locales(id),
  tipo              VARCHAR(12)   NOT NULL CHECK (tipo IN ('propietario', 'apoderado')),
  asistente_nombre  VARCHAR(150)  NOT NULL,
  asistente_cedula  VARCHAR(20)   NOT NULL,
  coeficiente       NUMERIC(10,6) NOT NULL,
  registrado_por    VARCHAR(20)   NOT NULL DEFAULT 'asistente' CHECK (registrado_por IN ('asistente', 'administradora')),
  hora_ingreso      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  UNIQUE (asamblea_id, local_id)
);

CREATE INDEX IF NOT EXISTS asistencias_asamblea ON asistencias (asamblea_id);

-- Rol de cada cuenta: la administradora o la persona de logística (votaciones).
ALTER TABLE administradores ADD COLUMN IF NOT EXISTS rol VARCHAR(20) NOT NULL DEFAULT 'administradora';

-- Votaciones: preguntas de una asamblea y el voto de cada local.
CREATE TABLE IF NOT EXISTS preguntas (
  id          SERIAL PRIMARY KEY,
  asamblea_id INT          NOT NULL REFERENCES asambleas(id) ON DELETE CASCADE,
  numero      INT          NOT NULL,
  texto       TEXT         NOT NULL,
  opciones    JSONB        NOT NULL,
  estado      VARCHAR(10)  NOT NULL DEFAULT 'creada' CHECK (estado IN ('creada', 'abierta', 'cerrada')),
  abierta_en  TIMESTAMPTZ,
  cerrada_en  TIMESTAMPTZ,
  creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Solo una pregunta abierta a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS preguntas_una_abierta ON preguntas ((estado)) WHERE estado = 'abierta';

CREATE TABLE IF NOT EXISTS votos (
  id              SERIAL PRIMARY KEY,
  pregunta_id     INT           NOT NULL REFERENCES preguntas(id) ON DELETE CASCADE,
  local_id        INT           NOT NULL REFERENCES locales(id),
  opcion          INT           NOT NULL,
  coeficiente     NUMERIC(10,6) NOT NULL,
  tipo            VARCHAR(12)   NOT NULL,
  votante_nombre  VARCHAR(150)  NOT NULL,
  votante_cedula  VARCHAR(20)   NOT NULL,
  registrado_por  VARCHAR(20)   NOT NULL DEFAULT 'asistente',
  hora            TIMESTAMPTZ   NOT NULL DEFAULT now(),
  UNIQUE (pregunta_id, local_id)
);

CREATE INDEX IF NOT EXISTS votos_pregunta ON votos (pregunta_id);

-- El PIN por local se quitó: se borra la columna si existía.
ALTER TABLE locales DROP COLUMN IF EXISTS pin;

-- Orden del día de la asamblea (un punto por línea) y el punto que se está tratando.
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS orden_dia TEXT NOT NULL DEFAULT '';
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS punto_actual INT;

-- Tipo de decisión y temporizador de cada pregunta.
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS mayoria VARCHAR(12) NOT NULL DEFAULT 'simple';
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS duracion_segundos INT;
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS cierra_en TIMESTAMPTZ;

-- Ajustes que maneja la administradora.
CREATE TABLE IF NOT EXISTS configuracion (
  clave  VARCHAR(50) PRIMARY KEY,
  valor  TEXT        NOT NULL
);
DELETE FROM configuracion WHERE clave = 'exigir_pin';

-- Las fechas por defecto van en hora de Colombia.
ALTER TABLE asambleas ALTER COLUMN fecha SET DEFAULT ((now() AT TIME ZONE 'America/Bogota')::date);

-- Presidente y secretario de la asamblea (firman el acta).
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS presidente_nombre VARCHAR(150);
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS presidente_cedula VARCHAR(20);
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS secretario_nombre VARCHAR(150);
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS secretario_cedula VARCHAR(20);

-- «Me retiro»: hora de salida de cada local (si vuelve, se borra y queda presente otra vez).
ALTER TABLE asistencias ADD COLUMN IF NOT EXISTS hora_salida TIMESTAMPTZ;
ALTER TABLE asistencias ADD COLUMN IF NOT EXISTS salida_por VARCHAR(20);

-- Elección de varios cargos: cuántas personas se eligen y por quiénes votó cada local.
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS cupos INT NOT NULL DEFAULT 1;
ALTER TABLE votos ADD COLUMN IF NOT EXISTS seleccion JSONB;
-- Locales y coeficiente presentes en el momento en que se cerró la votación.
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS presentes_locales INT;
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS presentes_coeficiente NUMERIC(12,6);

-- Pedir la palabra: fila de intervenciones.
CREATE TABLE IF NOT EXISTS intervenciones (
  id            SERIAL PRIMARY KEY,
  asamblea_id   INT          NOT NULL REFERENCES asambleas(id) ON DELETE CASCADE,
  local_id      INT          NOT NULL REFERENCES locales(id),
  locales_texto VARCHAR(200) NOT NULL,
  nombre        VARCHAR(150) NOT NULL,
  tema          VARCHAR(200),
  estado        VARCHAR(12)  NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando', 'hablando', 'terminada', 'cancelada')),
  pedida_en     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  inicio_en     TIMESTAMPTZ,
  fin_en        TIMESTAMPTZ,
  termina_en    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS intervenciones_asamblea ON intervenciones (asamblea_id);
CREATE UNIQUE INDEX IF NOT EXISTS intervenciones_una_hablando ON intervenciones (asamblea_id) WHERE estado = 'hablando';

-- Revisión del poder escrito de cada apoderado (la marca logística).
ALTER TABLE asistencias ADD COLUMN IF NOT EXISTS poder_revisado BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE asistencias ADD COLUMN IF NOT EXISTS poder_revisado_por VARCHAR(20);
ALTER TABLE asistencias ADD COLUMN IF NOT EXISTS poder_revisado_en TIMESTAMPTZ;

-- Votación de práctica: no cuenta y no sale en el acta (se numeran con números negativos).
ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS practica BOOLEAN NOT NULL DEFAULT false;

-- Datos de la convocatoria impresa.
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS convocatoria_hora VARCHAR(60);
ALTER TABLE asambleas ADD COLUMN IF NOT EXISTS convocatoria_lugar VARCHAR(200);

-- Historia del quórum: cómo cambió durante la asamblea (apertura, votaciones, cuando se alcanzó o se perdió, cierre).
CREATE TABLE IF NOT EXISTS quorum_historial (
  id          SERIAL PRIMARY KEY,
  asamblea_id INT           NOT NULL REFERENCES asambleas(id) ON DELETE CASCADE,
  momento     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  evento      VARCHAR(30)   NOT NULL,
  detalle     VARCHAR(250),
  locales     INT           NOT NULL,
  coeficiente NUMERIC(12,6) NOT NULL,
  porcentaje  NUMERIC(8,4)  NOT NULL,
  hay_quorum  BOOLEAN       NOT NULL
);
CREATE INDEX IF NOT EXISTS quorum_historial_asamblea ON quorum_historial (asamblea_id, momento);
