import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../modelos.dart';
import '../servicios/api.dart';
import '../servicios/tiempo_real.dart';
import '../tema.dart';
import '../util.dart';
import '../widgets/comunes.dart';
import 'salir.dart';
import 'votacion.dart';

/// Inicio del propietario o apoderado: "Mi asistencia" y "Locales".
class InicioAsistentePantalla extends StatefulWidget {
  const InicioAsistentePantalla({super.key});

  @override
  State<InicioAsistentePantalla> createState() => _InicioAsistentePantallaState();
}

class _InicioAsistentePantallaState extends State<InicioAsistentePantalla> {
  int _pestana = 0;
  StreamSubscription<String>? _suscripcion;
  int? _ultimaPreguntaAvisada;

  static const _titulos = ['Mi asistencia', 'Votación'];

  @override
  void initState() {
    super.initState();
    TiempoReal.i.iniciar();
    _suscripcion = TiempoReal.i.eventos.listen((evento) {
      if (evento == 'votacion' || evento == 'conectado') _revisarVotacion();
    });
    _revisarVotacion();
  }

  @override
  void dispose() {
    _suscripcion?.cancel();
    super.dispose();
  }

  /// Si logística abrió una pregunta nueva y este local no ha votado, se muestra la pestaña Votación.
  Future<void> _revisarVotacion() async {
    try {
      final r = await Api.i.get('/api/votacion/actual');
      final actual = VotacionActual.desde(r);
      final p = actual.pregunta;
      if (!mounted || p == null || actual.miVoto != null || p.id == _ultimaPreguntaAvisada) return;
      _ultimaPreguntaAvisada = p.id;
      setState(() => _pestana = 1);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(
          content: Text('¡Nueva votación! Pregunta ${p.numero}: ${p.texto}'),
          duration: const Duration(seconds: 5),
        ));
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_titulos[_pestana]),
        actions: [
          const BotonTema(),
          IconButton(
            tooltip: 'Cerrar sesión',
            icon: const Icon(Icons.logout),
            onPressed: () => cerrarSesion(context),
          ),
        ],
      ),
      body: IndexedStack(
        index: _pestana,
        children: const [
          MiAsistenciaPestana(),
          VotacionPestana(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _pestana,
        onDestinationSelected: (i) => setState(() => _pestana = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.how_to_reg_outlined), selectedIcon: Icon(Icons.how_to_reg), label: 'Mi asistencia'),
          NavigationDestination(icon: Icon(Icons.how_to_vote_outlined), selectedIcon: Icon(Icons.how_to_vote), label: 'Votación'),
        ],
      ),
    );
  }
}

class MiAsistenciaPestana extends StatefulWidget {
  const MiAsistenciaPestana({super.key});

  @override
  State<MiAsistenciaPestana> createState() => _MiAsistenciaPestanaState();
}

class _MiAsistenciaPestanaState extends State<MiAsistenciaPestana> with RefrescoEnVivo<MiAsistenciaPestana> {
  Map<String, dynamic>? _sesion;
  Quorum? _quorum;
  String? _error;
  bool _registrando = false;

  @override
  void initState() {
    super.initState();
    TiempoReal.i.iniciar();
    escucharEnVivo();
    _cargar();
  }

  @override
  void alCambiar() => _cargar();

  Future<void> _cargar() async {
    try {
      final respuestas = await Future.wait([Api.i.get('/api/sesion'), Api.i.get('/api/quorum')]);
      if (!mounted) return;
      setState(() {
        _sesion = respuestas[0];
        _quorum = Quorum.desde(respuestas[1]);
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    }
  }

  Future<void> _registrar() async {
    setState(() => _registrando = true);
    try {
      final r = await Api.i.post('/api/mi-asistencia');
      if (!mounted) return;
      mostrarMensaje(
        context,
        r['asistencia_nueva'] == true ? '¡Listo! Tu asistencia quedó registrada.' : 'Este local ya tenía la asistencia registrada.',
      );
      await _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    } finally {
      if (mounted) setState(() => _registrando = false);
    }
  }

  Future<void> _agregarLocal() async {
    final ok = await showDialog<bool>(context: context, builder: (_) => const _DialogoAgregarLocal());
    if (ok == true) await _cargar();
  }

  @override
  Widget build(BuildContext context) {
    if (_sesion == null && _error != null) {
      return ErrorReintentar(mensaje: _error!, alReintentar: _cargar);
    }
    if (_sesion == null) return const Cargando();

    final lista = (_sesion!['locales'] as List?) ?? [_sesion!['local']];
    final locales = lista.whereType<Map>().map((e) => Local.desde(Map<String, dynamic>.from(e))).toList();
    final asamblea = Asamblea.desde(_sesion!['asamblea']);
    final rol = _sesion!['rol'] == 'apoderado' ? 'Apoderado' : 'Propietario';
    final colores = Theme.of(context).colorScheme;
    final coeficienteTotal = locales.fold<double>(0, (s, l) => s + l.coeficiente);
    final faltan = locales.where((l) => !l.presente).toList();
    final numeros = locales.map((l) => l.numero).join(', ');
    final varios = locales.length > 1;

    Widget estado;
    if (asamblea == null) {
      estado = const Aviso(
        icono: Icons.hourglass_empty,
        color: ambar,
        texto: 'Todavía no hay una asamblea abierta',
        detalle: 'Cuando la administradora la abra, aquí aparecerá el botón para registrar tu asistencia.',
      );
    } else if (faltan.isEmpty) {
      final a = locales.first.asistencia;
      estado = Aviso(
        icono: Icons.check_circle,
        color: verdeOk,
        texto: varios ? 'Asistencia registrada en tus ${locales.length} locales' : 'Asistencia registrada a las ${a?.hora ?? ''}',
        detalle: asamblea.nombre,
      );
    } else {
      estado = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Aviso(
            icono: Icons.event_available,
            color: ambar,
            texto: 'La asamblea está abierta',
            detalle: '${asamblea.nombre}. Toca el botón para registrar tu asistencia.',
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: _registrando ? null : _registrar,
            icon: const Icon(Icons.how_to_reg),
            label: const Text('Registrar mi asistencia'),
          ),
        ],
      );
    }

    return RefreshIndicator(
      onRefresh: _cargar,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Contenedor(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(Radios.tarjeta),
                    gradient: const LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [Colores.verde, Colores.lima],
                    ),
                  ),
                  child: Row(
                    children: [
                      const LogoTrebolis(ancho: 84),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Hola, ${_sesion!['nombre'] ?? ''}',
                              style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '$rol · ${varios ? 'Locales' : 'Local'} $numeros\n'
                              'Coeficiente${varios ? ' total' : ''} ${decimal(coeficienteTotal)} %',
                              style: const TextStyle(color: Colors.white),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                estado,
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Aviso(icono: Icons.cloud_off, color: colores.error, texto: _error!),
                ],
                if (asamblea != null && asamblea.ordenDia.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  TarjetaOrdenDia(puntos: asamblea.ordenDia, actual: asamblea.puntoActual),
                ],
                const SizedBox(height: 12),
                if (_quorum != null) TarjetaQuorum(quorum: _quorum!),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: Text(varios ? 'Mis locales' : 'Mi local',
                          style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                    ),
                    TextButton.icon(
                      onPressed: _agregarLocal,
                      icon: const Icon(Icons.add_business_outlined),
                      label: const Text('Agregar otro local'),
                    ),
                  ],
                ),
                Text(
                  '¿Representas otro local (como propietario o con poder)? Agrégalo con su PIN y votas una sola vez por todos.',
                  style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5),
                ),
                const SizedBox(height: 6),
                for (final l in locales) ...[
                  TarjetaLocal(local: l, mostrarAsistencia: asamblea != null),
                  const SizedBox(height: 4),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Agregar a la sesión otro local que la persona representa (con su PIN).
class _DialogoAgregarLocal extends StatefulWidget {
  const _DialogoAgregarLocal();

  @override
  State<_DialogoAgregarLocal> createState() => _DialogoAgregarLocalState();
}

class _DialogoAgregarLocalState extends State<_DialogoAgregarLocal> {
  final _numero = TextEditingController();
  final _pin = TextEditingController();
  Map<String, dynamic>? _encontrado;
  String _tipo = 'apoderado';
  bool _ocupado = false;
  String? _error;

  @override
  void dispose() {
    _numero.dispose();
    _pin.dispose();
    super.dispose();
  }

  bool get _exigePin => _encontrado?['exigir_pin'] == true;

  Future<void> _buscar() async {
    final n = _numero.text.trim();
    if (n.isEmpty) {
      setState(() => _error = 'Escribe el número del local.');
      return;
    }
    setState(() {
      _ocupado = true;
      _error = null;
    });
    try {
      final r = await Api.i.get('/api/publico/local/${Uri.encodeComponent(n)}');
      if (mounted) setState(() => _encontrado = r);
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _encontrado = null;
          _error = e.mensaje;
        });
      }
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  Future<void> _agregar() async {
    final encontrado = _encontrado;
    if (encontrado == null) {
      await _buscar();
      return;
    }
    if (_exigePin && _pin.text.trim().length < 4) {
      setState(() => _error = 'Escribe el PIN de 4 dígitos de ese local.');
      return;
    }
    setState(() {
      _ocupado = true;
      _error = null;
    });
    try {
      final local = Map<String, dynamic>.from(encontrado['local'] as Map);
      final r = await Api.i.post('/api/acceso/agregar', {
        'numero': local['numero'],
        'tipo': _tipo,
        if (_exigePin) 'pin': _pin.text.trim(),
      });
      await Api.i.guardarSesion(r);
      if (!mounted) return;
      final mensajero = ScaffoldMessenger.of(context);
      Navigator.pop(context, true);
      mensajero.showSnackBar(SnackBar(content: Text('Local ${local['numero']} agregado.')));
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final encontrado = _encontrado;
    final local = encontrado == null ? null : Local.desde(Map<String, dynamic>.from(encontrado['local'] as Map));
    return AlertDialog(
      title: const Text('Agregar otro local'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _numero,
                      autofocus: true,
                      textCapitalization: TextCapitalization.characters,
                      decoration: const InputDecoration(labelText: 'Número de local'),
                      onChanged: (_) {
                        if (_encontrado != null) setState(() => _encontrado = null);
                      },
                      onSubmitted: (_) => _buscar(),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filledTonal(onPressed: _ocupado ? null : _buscar, icon: const Icon(Icons.search)),
                ],
              ),
              if (local != null) ...[
                const SizedBox(height: 12),
                Text('Local ${local.numero} · Coeficiente ${decimal(local.coeficiente)} %',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
                Text('Propietario: ${local.propietario.nombre}'),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'propietario', label: Text('Soy el propietario')),
                    ButtonSegment(value: 'apoderado', label: Text('Tengo el poder')),
                  ],
                  selected: {_tipo},
                  onSelectionChanged: (v) => setState(() => _tipo = v.first),
                ),
                if (_exigePin) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: _pin,
                    keyboardType: TextInputType.number,
                    obscureText: true,
                    maxLength: 6,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: InputDecoration(
                      labelText: 'PIN del local ${local.numero}',
                      counterText: '',
                      prefixIcon: const Icon(Icons.pin_outlined),
                    ),
                    onSubmitted: (_) => _agregar(),
                  ),
                ],
              ],
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancelar')),
        FilledButton(onPressed: _ocupado ? null : _agregar, child: Text(local == null ? 'Buscar' : 'Agregar')),
      ],
    );
  }
}
