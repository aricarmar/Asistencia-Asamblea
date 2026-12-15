double _decimal(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
int _entero(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
String? _texto(dynamic v) => v?.toString();

class Persona {
  final String nombre;
  final String cedula;
  final String? registradoPor;

  Persona({required this.nombre, required this.cedula, this.registradoPor});

  static Persona? desde(dynamic j) {
    if (j is! Map) return null;
    return Persona(
      nombre: _texto(j['nombre']) ?? '',
      cedula: _texto(j['cedula']) ?? '',
      registradoPor: _texto(j['registrado_por']),
    );
  }
}

class Asistencia {
  final int id;
  final String tipo;
  final String nombre;
  final String cedula;
  final double coeficiente;
  final String hora;
  final String registradoPor;
  final String? numero;

  /// Hora en que se retiró («Me retiro»); null si sigue en la asamblea.
  final String? salida;

  /// Solo apoderados: logística revisó el poder escrito (y a qué hora).
  final bool poderRevisado;
  final String? poderRevisadoHora;

  Asistencia({
    required this.id,
    required this.tipo,
    required this.nombre,
    required this.cedula,
    required this.coeficiente,
    required this.hora,
    required this.registradoPor,
    this.numero,
    this.salida,
    this.poderRevisado = false,
    this.poderRevisadoHora,
  });

  bool get retirado => salida != null;
  bool get esApoderado => tipo == 'apoderado';
  String get tipoTexto => esApoderado ? 'Apoderado' : 'Propietario';
  String get origenTexto => registradoPor == 'administradora' ? 'Administradora' : 'App';

  static Asistencia? desde(dynamic j) {
    if (j is! Map) return null;
    return Asistencia(
      id: _entero(j['id']),
      tipo: _texto(j['tipo']) ?? 'propietario',
      nombre: _texto(j['nombre']) ?? '',
      cedula: _texto(j['cedula']) ?? '',
      coeficiente: _decimal(j['coeficiente']),
      hora: _texto(j['hora']) ?? '',
      registradoPor: _texto(j['registrado_por']) ?? 'asistente',
      numero: _texto(j['numero']),
      salida: _texto(j['salida']),
      poderRevisado: j['poder_revisado'] == true,
      poderRevisadoHora: _texto(j['poder_revisado_hora']),
    );
  }
}

class Local {
  final int id;
  final String numero;
  final double coeficiente;
  final Persona propietario;
  final Persona? apoderado;
  final bool activo;
  final Asistencia? asistencia;

  Local({
    required this.id,
    required this.numero,
    required this.coeficiente,
    required this.propietario,
    required this.apoderado,
    required this.activo,
    required this.asistencia,
  });

  /// Registró asistencia y no se ha retirado.
  bool get presente => asistencia != null && !asistencia!.retirado;
  bool get retirado => asistencia?.retirado == true;

  factory Local.desde(Map<String, dynamic> j) => Local(
        id: _entero(j['id']),
        numero: _texto(j['numero']) ?? '',
        coeficiente: _decimal(j['coeficiente']),
        propietario: Persona.desde(j['propietario']) ?? Persona(nombre: '', cedula: ''),
        apoderado: Persona.desde(j['apoderado']),
        activo: j['activo'] != false,
        asistencia: Asistencia.desde(j['asistencia']),
      );
}

class Asamblea {
  final int id;
  final String nombre;
  final String fecha;
  final String estado;
  final String? horaApertura;
  final String? horaCierre;
  final int asistentes;
  final List<String> ordenDia;
  final int? puntoActual;
  final String? presidenteNombre;
  final String? presidenteCedula;
  final String? secretarioNombre;
  final String? secretarioCedula;
  final String? convocatoriaHora;
  final String? convocatoriaLugar;

  Asamblea({
    required this.id,
    required this.nombre,
    required this.fecha,
    required this.estado,
    this.horaApertura,
    this.horaCierre,
    this.asistentes = 0,
    this.ordenDia = const [],
    this.puntoActual,
    this.presidenteNombre,
    this.presidenteCedula,
    this.secretarioNombre,
    this.secretarioCedula,
    this.convocatoriaHora,
    this.convocatoriaLugar,
  });

  bool get abierta => estado == 'abierta';
  bool get cerrada => estado == 'cerrada';
  String get estadoTexto => abierta ? 'Abierta' : (cerrada ? 'Cerrada' : 'Sin abrir');

  static Asamblea? desde(dynamic j) {
    if (j is! Map) return null;
    return Asamblea(
      id: _entero(j['id']),
      nombre: _texto(j['nombre']) ?? '',
      fecha: _texto(j['fecha']) ?? '',
      estado: _texto(j['estado']) ?? 'creada',
      horaApertura: _texto(j['hora_apertura']),
      horaCierre: _texto(j['hora_cierre']),
      asistentes: _entero(j['asistentes']),
      ordenDia: (_texto(j['orden_dia']) ?? '').split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).toList(),
      puntoActual: j['punto_actual'] == null ? null : _entero(j['punto_actual']),
      presidenteNombre: _texto(j['presidente_nombre']),
      presidenteCedula: _texto(j['presidente_cedula']),
      secretarioNombre: _texto(j['secretario_nombre']),
      secretarioCedula: _texto(j['secretario_cedula']),
      convocatoriaHora: _texto(j['convocatoria_hora']),
      convocatoriaLugar: _texto(j['convocatoria_lugar']),
    );
  }
}

class Quorum {
  final Asamblea? asamblea;
  final int totalLocales;
  final double coeficienteTotal;
  final int localesPresentes;
  final int propietarios;
  final int apoderados;
  final double coeficientePresente;
  final double porcentaje;
  final bool hayQuorum;
  final int retirados;

  Quorum({
    required this.asamblea,
    required this.totalLocales,
    required this.coeficienteTotal,
    required this.localesPresentes,
    required this.propietarios,
    required this.apoderados,
    required this.coeficientePresente,
    required this.porcentaje,
    required this.hayQuorum,
    this.retirados = 0,
  });

  factory Quorum.desde(Map<String, dynamic> j) => Quorum(
        asamblea: Asamblea.desde(j['asamblea']),
        totalLocales: _entero(j['total_locales']),
        coeficienteTotal: _decimal(j['coeficiente_total']),
        localesPresentes: _entero(j['locales_presentes']),
        propietarios: _entero(j['propietarios']),
        apoderados: _entero(j['apoderados']),
        coeficientePresente: _decimal(j['coeficiente_presente']),
        porcentaje: _decimal(j['porcentaje']),
        hayQuorum: j['hay_quorum'] == true,
        retirados: _entero(j['retirados']),
      );
}

class ResultadoOpcion {
  final int indice;
  final String texto;
  final int votos;
  final double coeficiente;
  final double porcentajePresentes;
  final double porcentajeVotos;
  final double porcentajeTotal;

  ResultadoOpcion({
    required this.indice,
    required this.texto,
    required this.votos,
    required this.coeficiente,
    required this.porcentajePresentes,
    required this.porcentajeVotos,
    required this.porcentajeTotal,
  });

  factory ResultadoOpcion.desde(Map j) => ResultadoOpcion(
        indice: _entero(j['indice']),
        texto: _texto(j['texto']) ?? '',
        votos: _entero(j['votos']),
        coeficiente: _decimal(j['coeficiente']),
        porcentajePresentes: _decimal(j['porcentaje_presentes']),
        porcentajeVotos: _decimal(j['porcentaje_votos']),
        porcentajeTotal: _decimal(j['porcentaje_total']),
      );
}

class Resultados {
  final String mayoria;
  final String regla;

  /// true = aprobada, false = no aprobada, null = elección (no aplica).
  final bool? aprobada;
  final double? porcentajeFavor;
  final List<ResultadoOpcion> opciones;
  final int votaronLocales;
  final double votaronCoeficiente;
  final int presentesLocales;
  final double presentesCoeficiente;
  final int faltanLocales;
  final double faltanCoeficiente;
  final int? ganadora;

  /// Elegidos (en elecciones). En una de varios cargos pueden ser varios.
  final List<int> ganadores;
  final int cupos;
  final bool empate;

  bool get esEleccion => mayoria == 'eleccion';

  Resultados({
    this.mayoria = 'simple',
    this.regla = '',
    this.aprobada,
    this.porcentajeFavor,
    required this.opciones,
    required this.votaronLocales,
    required this.votaronCoeficiente,
    required this.presentesLocales,
    required this.presentesCoeficiente,
    required this.faltanLocales,
    required this.faltanCoeficiente,
    required this.ganadora,
    this.ganadores = const [],
    this.cupos = 1,
    this.empate = false,
  });

  static Resultados? desde(dynamic j) {
    if (j is! Map) return null;
    return Resultados(
      mayoria: _texto(j['mayoria']) ?? 'simple',
      regla: _texto(j['regla']) ?? '',
      aprobada: j['aprobada'] is bool ? j['aprobada'] as bool : null,
      porcentajeFavor: j['porcentaje_favor'] == null ? null : _decimal(j['porcentaje_favor']),
      opciones: (j['opciones'] as List? ?? const []).whereType<Map>().map(ResultadoOpcion.desde).toList(),
      votaronLocales: _entero(j['votaron_locales']),
      votaronCoeficiente: _decimal(j['votaron_coeficiente']),
      presentesLocales: _entero(j['presentes_locales']),
      presentesCoeficiente: _decimal(j['presentes_coeficiente']),
      faltanLocales: _entero(j['faltan_locales']),
      faltanCoeficiente: _decimal(j['faltan_coeficiente']),
      ganadora: j['ganadora'] == null ? null : _entero(j['ganadora']),
      ganadores: (j['ganadores'] as List? ?? const []).map(_entero).toList(),
      cupos: j['cupos'] == null ? 1 : _entero(j['cupos']),
      empate: j['empate'] == true,
    );
  }
}

class Pregunta {
  final int id;
  final int numero;
  final String texto;
  final List<String> opciones;
  final String estado;
  final String? horaApertura;
  final String? horaCierre;
  final Resultados? resultados;
  final String mayoria;
  final String regla;
  final int? duracionSegundos;

  /// Cuántas personas se eligen (elección de varios cargos). En las demás preguntas es 1.
  final int cupos;

  /// Votación de práctica: no cuenta y no sale en el acta.
  final bool practica;

  /// Segundos que le quedan a la votación abierta (null si no tiene tiempo).
  final int? segundosRestantes;

  Pregunta({
    required this.id,
    required this.numero,
    required this.texto,
    required this.opciones,
    required this.estado,
    this.horaApertura,
    this.horaCierre,
    this.resultados,
    this.mayoria = 'simple',
    this.regla = '',
    this.duracionSegundos,
    this.segundosRestantes,
    this.cupos = 1,
    this.practica = false,
  });

  bool get variosCargos => cupos > 1;

  /// «Pregunta 3», o «Práctica» si es una votación de práctica (no cuenta).
  String get etiqueta => practica ? 'Práctica' : 'Pregunta $numero';
  bool get abierta => estado == 'abierta';
  bool get cerrada => estado == 'cerrada';
  bool get sinAbrir => estado == 'creada';
  String get estadoTexto => abierta ? 'Votación abierta' : (cerrada ? 'Cerrada' : 'Sin abrir');

  static Pregunta? desde(dynamic j) {
    if (j is! Map) return null;
    return Pregunta(
      id: _entero(j['id']),
      numero: _entero(j['numero']),
      texto: _texto(j['texto']) ?? '',
      opciones: (j['opciones'] as List? ?? const []).map((e) => '$e').toList(),
      estado: _texto(j['estado']) ?? 'creada',
      horaApertura: _texto(j['hora_apertura']),
      horaCierre: _texto(j['hora_cierre']),
      resultados: Resultados.desde(j['resultados']),
      mayoria: _texto(j['mayoria']) ?? 'simple',
      regla: _texto(j['regla']) ?? '',
      duracionSegundos: j['duracion_segundos'] == null ? null : _entero(j['duracion_segundos']),
      segundosRestantes: j['segundos_restantes'] == null ? null : _entero(j['segundos_restantes']),
      cupos: j['cupos'] == null ? 1 : _entero(j['cupos']),
      practica: j['practica'] == true,
    );
  }
}

/// Lo que ve un propietario o apoderado en la pestaña Votación.
class VotacionActual {
  final Asamblea? asamblea;
  final Pregunta? pregunta;
  final Pregunta? ultima;
  final bool puedeVotar;
  final String? motivo;
  final int? miVoto;

  /// Todas las opciones que marcó (elección de varios cargos) y su texto.
  final List<int> miSeleccion;
  final String? textoMiVoto;
  final String? horaMiVoto;
  final String? localNumero;
  final double coeficiente;

  VotacionActual({
    required this.asamblea,
    required this.pregunta,
    required this.ultima,
    required this.puedeVotar,
    required this.motivo,
    required this.miVoto,
    this.miSeleccion = const [],
    this.textoMiVoto,
    required this.horaMiVoto,
    required this.localNumero,
    required this.coeficiente,
  });

  factory VotacionActual.desde(Map<String, dynamic> j) {
    final voto = j['mi_voto'];
    return VotacionActual(
      asamblea: Asamblea.desde(j['asamblea']),
      pregunta: Pregunta.desde(j['pregunta']),
      ultima: Pregunta.desde(j['ultima']),
      puedeVotar: j['puede_votar'] == true,
      motivo: _texto(j['motivo']),
      miVoto: voto is Map ? _entero(voto['opcion']) : null,
      miSeleccion: voto is Map && voto['seleccion'] is List ? (voto['seleccion'] as List).map(_entero).toList() : const [],
      textoMiVoto: voto is Map ? _texto(voto['texto']) : null,
      horaMiVoto: voto is Map ? _texto(voto['hora']) : null,
      localNumero: _texto(j['local_numero']),
      coeficiente: _decimal(j['coeficiente']),
    );
  }
}

/// Una persona en la fila para hablar (pedir la palabra).
class Intervencion {
  final int id;
  final String locales;
  final String nombre;
  final String? tema;
  final String estado;
  final String? horaPedida;
  final String? horaInicio;
  final int? segundosRestantes;
  final int? segundosHablados;

  /// Solo para «mi» intervención: 0 = tengo la palabra, 1 = soy el siguiente, etc.
  final int? posicion;

  Intervencion({
    required this.id,
    required this.locales,
    required this.nombre,
    this.tema,
    required this.estado,
    this.horaPedida,
    this.horaInicio,
    this.segundosRestantes,
    this.segundosHablados,
    this.posicion,
  });

  bool get hablando => estado == 'hablando';

  static Intervencion? desde(dynamic j) {
    if (j is! Map) return null;
    return Intervencion(
      id: _entero(j['id']),
      locales: _texto(j['locales']) ?? '',
      nombre: _texto(j['nombre']) ?? '',
      tema: _texto(j['tema']),
      estado: _texto(j['estado']) ?? 'esperando',
      horaPedida: _texto(j['hora_pedida']),
      horaInicio: _texto(j['hora_inicio']),
      segundosRestantes: j['segundos_restantes'] == null ? null : _entero(j['segundos_restantes']),
      segundosHablados: j['segundos_hablados'] == null ? null : _entero(j['segundos_hablados']),
      posicion: j['posicion'] == null ? null : _entero(j['posicion']),
    );
  }
}

/// Estado de la fila para hablar.
class EstadoPalabra {
  final Asamblea? asamblea;
  final int duracionSegundos;
  final Intervencion? actual;
  final List<Intervencion> fila;
  final List<Intervencion> terminadas;
  final Intervencion? mia;
  final int enFila;
  final bool puedePedir;

  EstadoPalabra({
    required this.asamblea,
    required this.duracionSegundos,
    required this.actual,
    required this.fila,
    required this.terminadas,
    required this.mia,
    required this.enFila,
    required this.puedePedir,
  });

  static List<Intervencion> _lista(dynamic l) =>
      (l as List? ?? const []).map(Intervencion.desde).whereType<Intervencion>().toList();

  factory EstadoPalabra.desde(Map<String, dynamic> j) => EstadoPalabra(
        asamblea: Asamblea.desde(j['asamblea']),
        duracionSegundos: _entero(j['duracion_segundos']),
        actual: Intervencion.desde(j['actual']),
        fila: _lista(j['fila']),
        terminadas: _lista(j['terminadas']),
        mia: Intervencion.desde(j['mia']),
        enFila: _entero(j['en_fila']),
        puedePedir: j['puede_pedir'] == true,
      );
}
