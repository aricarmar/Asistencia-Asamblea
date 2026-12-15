import 'package:flutter/material.dart';

import '../../modelos.dart';
import '../../servicios/api.dart';
import '../../servicios/tiempo_real.dart';
import '../../tema.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';

/// Pestaña «Palabra» de logística y la administradora: fila de personas que quieren hablar.
class PalabraGestionPestana extends StatefulWidget {
  const PalabraGestionPestana({super.key});

  @override
  State<PalabraGestionPestana> createState() => _PalabraGestionPestanaState();
}

class _PalabraGestionPestanaState extends State<PalabraGestionPestana> with RefrescoEnVivo<PalabraGestionPestana> {
  EstadoPalabra? _estado;
  String? _error;
  bool _ocupado = false;

  static const _tiempos = <int, String>{
    0: 'Sin límite',
    60: '1 minuto',
    120: '2 minutos',
    180: '3 minutos',
    300: '5 minutos',
    600: '10 minutos',
  };

  @override
  Set<String> get eventosQueEscucha => const {'palabra', 'asamblea', 'conectado'};

  @override
  void initState() {
    super.initState();
    escucharEnVivo();
    _cargar();
  }

  @override
  void alCambiar() => _cargar();

  Future<void> _cargar() async {
    try {
      final r = await Api.i.get('/api/palabra');
      if (!mounted) return;
      setState(() {
        _estado = EstadoPalabra.desde(r);
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    }
  }

  Future<void> _accion(Future<dynamic> Function() llamada, [String? mensaje]) async {
    setState(() => _ocupado = true);
    try {
      await llamada();
      if (mounted && mensaje != null) mostrarMensaje(context, mensaje);
      await _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
      await _cargar();
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  Future<void> _darTurno(Intervencion i) async {
    final e = _estado!;
    if (e.actual != null) {
      final ok = await confirmar(
        context,
        titulo: 'Dar la palabra',
        mensaje: 'Termina la intervención de ${e.actual!.nombre} y le da la palabra a ${i.nombre} (local ${i.locales}).',
        accion: 'Dar la palabra',
      );
      if (!ok) return;
    }
    await _accion(() => Api.i.post('/api/gestion/palabra/${i.id}/turno'), 'Ahora habla ${i.nombre}.');
  }

  Future<void> _quitar(Intervencion i) async {
    final ok = await confirmar(
      context,
      titulo: 'Quitar de la fila',
      mensaje: '¿Quitar a ${i.nombre} (local ${i.locales}) de la fila?',
      accion: 'Quitar',
      peligrosa: true,
    );
    if (ok) await _accion(() => Api.i.delete('/api/gestion/palabra/${i.id}'));
  }

  @override
  Widget build(BuildContext context) {
    final e = _estado;
    if (e == null && _error != null) return ErrorReintentar(mensaje: _error!, alReintentar: _cargar);
    if (e == null) return const Cargando();
    final colores = Theme.of(context).colorScheme;
    final tiempo = _tiempos.containsKey(e.duracionSegundos) ? e.duracionSegundos : null;

    return RefreshIndicator(
      onRefresh: _cargar,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Contenedor(
            anchoMaximo: 760,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Aviso(icono: Icons.cloud_off, color: colores.error, texto: _error!),
                  const SizedBox(height: 12),
                ],
                if (e.asamblea == null)
                  const MensajeEstado(
                    icono: Icons.record_voice_over_outlined,
                    titulo: 'No hay una asamblea abierta',
                    detalle: 'Cuando se abra la asamblea, aquí aparecen quienes piden la palabra.',
                  )
                else ...[
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                      child: Row(
                        children: [
                          const Icon(Icons.timer_outlined),
                          const SizedBox(width: 10),
                          const Expanded(child: Text('Tiempo por intervención', style: TextStyle(fontWeight: FontWeight.w700))),
                          DropdownButton<int>(
                            value: tiempo,
                            hint: Text(minutosTexto(e.duracionSegundos)),
                            underline: const SizedBox.shrink(),
                            items: [
                              for (final t in _tiempos.entries) DropdownMenuItem(value: t.key, child: Text(t.value)),
                            ],
                            onChanged: _ocupado
                                ? null
                                : (v) {
                                    if (v == null) return;
                                    _accion(
                                      () => Api.i.put('/api/gestion/palabra/duracion', {'duracion_segundos': v}),
                                      'Tiempo por intervención: ${_tiempos[v]}.',
                                    );
                                  },
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  _hablando(e, colores),
                  const SizedBox(height: 20),
                  Text(
                    'En la fila (${e.fila.length})',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 8),
                  if (e.fila.isEmpty)
                    Text(
                      'Nadie ha pedido la palabra. Los propietarios la piden desde la pestaña «Palabra» de su app.',
                      style: TextStyle(color: colores.onSurfaceVariant),
                    ),
                  for (var n = 0; n < e.fila.length; n++) _filaPersona(e.fila[n], n, colores),
                  if (e.terminadas.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    Text(
                      'Ya hablaron (${e.terminadas.length})',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 4),
                    for (final i in e.terminadas)
                      ListTile(
                        dense: true,
                        leading: const Icon(Icons.check),
                        title: Text('${i.nombre} · Local ${i.locales}'),
                        subtitle: Text([
                          if (i.horaInicio != null) 'A las ${i.horaInicio}',
                          if (i.segundosHablados != null) 'habló ${minutosTexto(i.segundosHablados!)}',
                          if ((i.tema ?? '').isNotEmpty) i.tema!,
                        ].join(' · ')),
                      ),
                  ],
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _hablando(EstadoPalabra e, ColorScheme colores) {
    final a = e.actual;
    if (a == null) {
      return Card(
        child: ListTile(
          leading: Icon(Icons.mic_off_outlined, color: colores.onSurfaceVariant),
          title: const Text('Nadie tiene la palabra'),
          subtitle: Text(e.fila.isEmpty ? 'La fila está vacía.' : 'Toca «Dar la palabra» en la primera persona de la fila.'),
        ),
      );
    }
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: const BoxDecoration(gradient: LinearGradient(colors: [Colores.verde, Colores.lima])),
            child: Row(
              children: [
                const Icon(Icons.mic, color: Colors.white, size: 36),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('HABLANDO AHORA', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w800, fontSize: 12)),
                      Text(a.nombre, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900)),
                      Text(
                        'Local ${a.locales}${a.horaInicio != null ? ' · desde las ${a.horaInicio}' : ''}',
                        style: const TextStyle(color: Colors.white),
                      ),
                      if ((a.tema ?? '').isNotEmpty) Text('Tema: ${a.tema}', style: const TextStyle(color: Colors.white)),
                    ],
                  ),
                ),
                if (a.segundosRestantes != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(30)),
                    child: CuentaRegresiva(segundos: a.segundosRestantes!, tamano: 18, color: Colores.verdeOscuro),
                  ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (a.segundosRestantes != null)
                  OutlinedButton.icon(
                    onPressed: _ocupado
                        ? null
                        : () => _accion(() => Api.i.post('/api/gestion/palabra/${a.id}/tiempo', {'segundos': 60}), '+1 minuto.'),
                    icon: const Icon(Icons.more_time),
                    label: const Text('+1 minuto'),
                  ),
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: colores.error),
                  onPressed: _ocupado ? null : () => _accion(() => Api.i.post('/api/gestion/palabra/${a.id}/terminar')),
                  icon: const Icon(Icons.stop),
                  label: const Text('Terminar intervención'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _filaPersona(Intervencion i, int n, ColorScheme colores) {
    final primera = n == 0;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            CircleAvatar(
              backgroundColor: primera ? Colores.verde : colores.surfaceContainerHighest,
              foregroundColor: primera ? Colors.white : colores.onSurface,
              child: Text('${n + 1}', style: const TextStyle(fontWeight: FontWeight.w900)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(i.nombre, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  Text(
                    'Local ${i.locales}${i.horaPedida != null ? ' · pidió a las ${i.horaPedida}' : ''}',
                    style: TextStyle(color: colores.onSurfaceVariant),
                  ),
                  if ((i.tema ?? '').isNotEmpty) Text('Tema: ${i.tema}'),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                FilledButton.icon(
                  onPressed: _ocupado ? null : () => _darTurno(i),
                  icon: const Icon(Icons.mic),
                  label: const Text('Dar la palabra'),
                ),
                TextButton(
                  style: TextButton.styleFrom(foregroundColor: colores.error),
                  onPressed: _ocupado ? null : () => _quitar(i),
                  child: const Text('Quitar'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
