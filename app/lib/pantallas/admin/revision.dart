import 'package:flutter/material.dart';

import '../../servicios/api.dart';
import '../../tema.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';

/// Un punto de la lista de revisión.
class PuntoRevision {
  final String clave;
  final String titulo;
  final String estado; // ok, aviso, falta
  final String detalle;
  final String? irA;

  PuntoRevision({required this.clave, required this.titulo, required this.estado, required this.detalle, this.irA});

  factory PuntoRevision.desde(Map<String, dynamic> j) => PuntoRevision(
        clave: '${j['clave'] ?? ''}',
        titulo: '${j['titulo'] ?? ''}',
        estado: '${j['estado'] ?? 'aviso'}',
        detalle: '${j['detalle'] ?? ''}',
        irA: j['ir_a'] == null ? null : '${j['ir_a']}',
      );
}

/// Lista de revisión antes de la asamblea (solo la administradora).
/// Al abrirla se despierta el servidor de Render, que en el plan gratis se duerme si nadie lo usa.
/// Devuelve, al cerrarse, a qué pantalla ir para arreglar algo (locales, asambleas, votaciones, logistica, dignatarios, quorum).
class RevisionPantalla extends StatefulWidget {
  const RevisionPantalla({super.key});

  @override
  State<RevisionPantalla> createState() => _RevisionPantallaState();
}

class _RevisionPantallaState extends State<RevisionPantalla> {
  List<PuntoRevision> _puntos = [];
  int _listos = 0;
  bool _cargando = true;
  bool _guardando = false;
  String? _error;

  /// Cuánto tardó en responder el servidor (si estaba dormido, tarda más).
  Duration? _demora;

  @override
  void initState() {
    super.initState();
    _cargar();
  }

  Future<void> _cargar() async {
    setState(() {
      _cargando = true;
      _error = null;
    });
    final reloj = Stopwatch()..start();
    try {
      final r = await Api.i.get('/api/admin/revision');
      reloj.stop();
      if (!mounted) return;
      setState(() {
        _puntos = (r['puntos'] as List? ?? const [])
            .map((e) => PuntoRevision.desde(Map<String, dynamic>.from(e as Map)))
            .toList();
        _listos = (r['listos'] as num?)?.toInt() ?? 0;
        _demora = reloj.elapsed;
        _cargando = false;
      });
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.mensaje;
          _cargando = false;
        });
      }
    }
  }

  Future<void> _respaldoAhora() async {
    setState(() => _guardando = true);
    try {
      final r = await Api.i.post('/api/admin/respaldo/automatico');
      if (mounted) mostrarMensaje(context, 'Respaldo guardado: ${r['archivo']}');
      await _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  String get _textoServidor {
    final d = _demora;
    if (d == null) return '';
    final s = d.inMilliseconds / 1000;
    final seg = decimal(s, decimales: 1);
    return s > 8 ? 'El servidor estaba dormido y ya despertó (tardó $seg s).' : 'El servidor está despierto: respondió en $seg s.';
  }

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    final total = _puntos.length;
    final faltan = _puntos.where((p) => p.estado == 'falta').length;
    final avisos = _puntos.where((p) => p.estado == 'aviso').length;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Lista de revisión'),
        actions: [
          IconButton(tooltip: 'Revisar otra vez', onPressed: _cargando ? null : _cargar, icon: const Icon(Icons.refresh)),
          const BotonTema(),
        ],
      ),
      body: _cargando && _puntos.isEmpty
          ? const Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Cargando(),
                SizedBox(height: 14),
                Text('Despertando el servidor y revisando todo…', textAlign: TextAlign.center),
                SizedBox(height: 4),
                Text('Si estaba dormido puede tardar hasta un minuto.', textAlign: TextAlign.center),
              ],
            )
          : _error != null && _puntos.isEmpty
              ? ErrorReintentar(mensaje: _error!, alReintentar: _cargar)
              : RefreshIndicator(
                  onRefresh: _cargar,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      Contenedor(
                        anchoMaximo: 760,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _encabezado(total, faltan, avisos),
                            const SizedBox(height: 16),
                            Row(
                              children: [
                                Expanded(
                                  child: TarjetaEstadistica(
                                    icono: Icons.check_circle,
                                    color: verdeOk,
                                    valor: '$_listos',
                                    etiqueta: 'Listos',
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: TarjetaEstadistica(
                                    icono: Icons.error_outline,
                                    color: Colores.ambar,
                                    valor: '$avisos',
                                    etiqueta: 'Por revisar',
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: TarjetaEstadistica(
                                    icono: Icons.cancel_outlined,
                                    color: Colores.rojo,
                                    valor: '$faltan',
                                    etiqueta: 'Faltan',
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 18),
                            for (final p in _ordenados) _tarjetaPunto(p, colores),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }

  /// Primero lo que falta, luego lo que conviene revisar, al final lo listo.
  List<PuntoRevision> get _ordenados {
    int peso(String e) => e == 'falta' ? 0 : (e == 'aviso' ? 1 : 2);
    final lista = [..._puntos];
    lista.sort((a, b) => peso(a.estado).compareTo(peso(b.estado)));
    return lista;
  }

  Widget _encabezado(int total, int faltan, int avisos) {
    final valor = total == 0 ? 0.0 : _listos / total;
    final todoListo = faltan == 0;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(Radios.tarjeta),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Colores.verdeOscuro, Colores.verde, Colores.lima],
        ),
        boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 16, offset: Offset(0, 6))],
      ),
      child: Row(
        children: [
          SizedBox(
            width: 96,
            height: 96,
            child: Stack(
              fit: StackFit.expand,
              children: [
                CircularProgressIndicator(
                  value: valor,
                  strokeWidth: 10,
                  backgroundColor: const Color(0x33FFFFFF),
                  color: Colors.white,
                ),
                Center(
                  child: Text(
                    '$_listos/$total',
                    style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  todoListo ? (avisos == 0 ? '¡Todo listo!' : 'Casi todo listo') : 'Faltan cosas por hacer',
                  style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 4),
                Text(
                  todoListo
                      ? (avisos == 0
                          ? 'La asamblea está preparada.'
                          : 'Revisa ${avisos == 1 ? 'el punto amarillo' : 'los $avisos puntos amarillos'} cuando puedas.')
                      : 'Arregla ${faltan == 1 ? 'el punto rojo' : 'los $faltan puntos rojos'} antes de la asamblea.',
                  style: const TextStyle(color: Colors.white),
                ),
                if (_textoServidor.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      const Icon(Icons.cloud_done_outlined, color: Colors.white, size: 18),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(_textoServidor, style: const TextStyle(color: Colors.white, fontSize: 12.5)),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _tarjetaPunto(PuntoRevision p, ColorScheme colores) {
    final (Color color, IconData icono) = switch (p.estado) {
      'ok' => (verdeOk, Icons.check_rounded),
      'falta' => (Colores.rojo, Icons.close_rounded),
      _ => (Colores.ambar, Icons.priority_high_rounded),
    };
    final accion = p.clave == 'respaldo'
        ? TextButton(onPressed: _guardando ? null : _respaldoAhora, child: const Text('Guardar ahora'))
        : (p.irA != null && p.estado != 'ok')
            ? FilledButton.tonal(onPressed: () => Navigator.pop(context, p.irA), child: const Text('Arreglar'))
            : null;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: color.withAlpha(40), shape: BoxShape.circle),
                child: Icon(icono, color: color),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(p.titulo, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                    const SizedBox(height: 2),
                    Text(p.detalle, style: TextStyle(color: colores.onSurfaceVariant)),
                  ],
                ),
              ),
              if (accion != null) ...[const SizedBox(width: 8), accion],
            ],
          ),
        ),
      ),
    );
  }
}
