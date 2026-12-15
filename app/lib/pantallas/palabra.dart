import 'package:flutter/material.dart';

import '../modelos.dart';
import '../servicios/api.dart';
import '../servicios/tiempo_real.dart';
import '../tema.dart';
import '../util.dart';
import '../widgets/comunes.dart';

/// Pestaña «Pedir la palabra» del propietario o apoderado.
class PalabraPestana extends StatefulWidget {
  const PalabraPestana({super.key});

  @override
  State<PalabraPestana> createState() => _PalabraPestanaState();
}

class _PalabraPestanaState extends State<PalabraPestana> with RefrescoEnVivo<PalabraPestana> {
  EstadoPalabra? _estado;
  String? _error;
  bool _enviando = false;
  final _tema = TextEditingController();

  @override
  Set<String> get eventosQueEscucha => const {'palabra', 'asistencia', 'asamblea', 'conectado'};

  @override
  void initState() {
    super.initState();
    escucharEnVivo();
    _cargar();
  }

  @override
  void dispose() {
    _tema.dispose();
    super.dispose();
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

  Future<void> _pedir() async {
    setState(() => _enviando = true);
    try {
      await Api.i.post('/api/palabra', {'tema': _tema.text.trim()});
      _tema.clear();
      if (mounted) mostrarMensaje(context, 'Listo, quedaste en la fila. Te avisamos cuando sea tu turno.');
      await _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  Future<void> _cancelar() async {
    final ok = await confirmar(
      context,
      titulo: '¿Salir de la fila?',
      mensaje: 'Ya no vas a hablar. Si cambias de opinión, puedes volver a pedir la palabra, pero quedas de último.',
      accion: 'Salir de la fila',
      peligrosa: true,
    );
    if (!ok) return;
    setState(() => _enviando = true);
    try {
      await Api.i.delete('/api/palabra');
      await _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final e = _estado;
    if (e == null && _error != null) return ErrorReintentar(mensaje: _error!, alReintentar: _cargar);
    if (e == null) return const Cargando();
    final colores = Theme.of(context).colorScheme;
    final mia = e.mia;

    Widget principal;
    if (e.asamblea == null) {
      principal = const MensajeEstado(
        icono: Icons.record_voice_over_outlined,
        titulo: 'No hay una asamblea abierta',
        detalle: 'Cuando empiece la asamblea, aquí podrás pedir la palabra.',
      );
    } else if (mia != null && mia.posicion == 0) {
      // ¡Tiene la palabra!
      principal = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(Radios.tarjeta),
              gradient: const LinearGradient(colors: [Colores.verde, Colores.lima]),
            ),
            child: Column(
              children: [
                const Icon(Icons.mic, color: Colors.white, size: 56),
                const SizedBox(height: 8),
                const Text(
                  '¡ES TU TURNO!',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 4),
                const Text('Tienes la palabra', style: TextStyle(color: Colors.white, fontSize: 16)),
                if (mia.segundosRestantes != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(30)),
                    child: CuentaRegresiva(segundos: mia.segundosRestantes!, tamano: 24, color: Colores.verdeOscuro),
                  ),
                ],
              ],
            ),
          ),
        ],
      );
    } else if (mia != null) {
      final siguiente = mia.posicion == 1;
      principal = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Text('Estás en la fila', style: TextStyle(color: colores.onSurfaceVariant, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Text(
                    siguiente ? '¡Eres el siguiente!' : 'Puesto ${mia.posicion}',
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w900, color: colores.primary),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    siguiente
                        ? 'Prepárate: cuando termine quien está hablando, logística te da la palabra.'
                        : 'Antes de ti hay ${mia.posicion! - 1} ${mia.posicion == 2 ? 'persona' : 'personas'} esperando.',
                    textAlign: TextAlign.center,
                  ),
                  if ((mia.tema ?? '').isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text('Tema: ${mia.tema}', textAlign: TextAlign.center, style: TextStyle(color: colores.onSurfaceVariant)),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _enviando ? null : _cancelar,
            icon: const Icon(Icons.close),
            label: const Text('Ya no quiero hablar'),
          ),
        ],
      );
    } else if (!e.puedePedir) {
      principal = const Aviso(
        icono: Icons.info_outline,
        color: ambar,
        texto: 'Para pedir la palabra debes estar presente',
        detalle: 'Registra tu asistencia en «Mi asistencia» (o vuelve a ingresar si te retiraste).',
      );
    } else {
      principal = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '¿Quieres intervenir en la asamblea? Toca el botón y quedas en la fila. '
            'Logística te dará la palabra en orden de llegada.',
            style: TextStyle(color: colores.onSurfaceVariant),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _tema,
            maxLength: 200,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(
              labelText: 'Tema (opcional)',
              hintText: 'Ej: presupuesto, parqueaderos…',
              prefixIcon: Icon(Icons.subject),
            ),
          ),
          const SizedBox(height: 6),
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 64),
            child: FilledButton.icon(
              style: FilledButton.styleFrom(textStyle: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
              onPressed: _enviando ? null : _pedir,
              icon: const Icon(Icons.pan_tool_alt, size: 28),
              label: const Text('QUIERO INTERVENIR'),
            ),
          ),
          if (e.duracionSegundos > 0) ...[
            const SizedBox(height: 8),
            Text(
              'Cada intervención tiene ${minutosTexto(e.duracionSegundos)} minutos.',
              textAlign: TextAlign.center,
              style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5),
            ),
          ],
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
                principal,
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Aviso(icono: Icons.cloud_off, color: colores.error, texto: _error!),
                ],
                if (e.asamblea != null && !(mia != null && mia.posicion == 0)) ...[
                  const SizedBox(height: 16),
                  Card(
                    child: ListTile(
                      leading: Icon(e.actual != null ? Icons.mic : Icons.mic_off_outlined, color: colores.primary),
                      title: Text(e.actual != null ? 'Ahora habla: ${e.actual!.nombre}' : 'Nadie está hablando'),
                      subtitle: Text(
                        '${e.actual != null ? 'Local ${e.actual!.locales} · ' : ''}'
                        '${e.enFila} ${e.enFila == 1 ? 'persona' : 'personas'} en la fila',
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
