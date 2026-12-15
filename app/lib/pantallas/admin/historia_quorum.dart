import 'package:flutter/material.dart';

import '../../tema.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';

/// Un momento en la historia del quórum.
class MomentoQuorum {
  final String evento;
  final String titulo;
  final String? detalle;
  final String hora;
  final int locales;
  final double porcentaje;
  final bool hayQuorum;

  MomentoQuorum({
    required this.evento,
    required this.titulo,
    this.detalle,
    required this.hora,
    required this.locales,
    required this.porcentaje,
    required this.hayQuorum,
  });

  factory MomentoQuorum.desde(Map<String, dynamic> j) => MomentoQuorum(
        evento: '${j['evento'] ?? ''}',
        titulo: '${j['titulo'] ?? ''}',
        detalle: j['detalle'] == null ? null : '${j['detalle']}',
        hora: '${j['hora'] ?? ''}',
        locales: (j['locales'] as num?)?.toInt() ?? 0,
        porcentaje: (j['porcentaje'] as num?)?.toDouble() ?? 0,
        hayQuorum: j['hay_quorum'] == true,
      );

  IconData get icono => switch (evento) {
        'apertura' => Icons.play_circle_outline,
        'cierre' => Icons.stop_circle_outlined,
        'quorum_si' || 'quorum_recuperado' => Icons.verified,
        'quorum_no' => Icons.warning_amber_rounded,
        'votacion_abierta' => Icons.how_to_vote_outlined,
        'votacion_cerrada' => Icons.how_to_vote,
        _ => Icons.circle_outlined,
      };

  Color get color => switch (evento) {
        'quorum_si' || 'quorum_recuperado' => verdeOk,
        'quorum_no' => Colores.rojo,
        'apertura' || 'cierre' => Colores.verdeOscuro,
        _ => Colores.ambar,
      };
}

/// Línea de tiempo del quórum: cada momento con su hora, el porcentaje presente y una barra.
class HistoriaQuorum extends StatelessWidget {
  final List<MomentoQuorum> momentos;
  const HistoriaQuorum({super.key, required this.momentos});

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    final oscuro = Theme.of(context).brightness == Brightness.dark;
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.timeline, color: colores.primary),
                const SizedBox(width: 8),
                Text('Historia del quórum', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              'Se guarda sola y sale en el acta: sirve si alguien reclama que no había quórum.',
              style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5),
            ),
            const SizedBox(height: 12),
            if (momentos.isEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Text('Empieza cuando se abra la asamblea.', style: TextStyle(color: colores.onSurfaceVariant)),
              ),
            for (var i = 0; i < momentos.length; i++)
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // La línea que une los momentos
                    SizedBox(
                      width: 36,
                      child: Column(
                        children: [
                          Container(
                            width: 32,
                            height: 32,
                            decoration: BoxDecoration(color: momentos[i].color.withAlpha(oscuro ? 70 : 40), shape: BoxShape.circle),
                            child: Icon(momentos[i].icono, size: 18, color: momentos[i].color),
                          ),
                          if (i < momentos.length - 1)
                            Expanded(child: Container(width: 2, color: colores.outlineVariant)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(momentos[i].titulo, style: const TextStyle(fontWeight: FontWeight.w800)),
                                ),
                                Text(momentos[i].hora, style: TextStyle(color: colores.onSurfaceVariant, fontWeight: FontWeight.w600)),
                              ],
                            ),
                            if ((momentos[i].detalle ?? '').isNotEmpty)
                              Text(momentos[i].detalle!, style: TextStyle(color: colores.onSurfaceVariant, fontSize: 13)),
                            const SizedBox(height: 6),
                            Row(
                              children: [
                                Expanded(
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(20),
                                    child: LinearProgressIndicator(
                                      value: (momentos[i].porcentaje / 100).clamp(0.0, 1.0).toDouble(),
                                      minHeight: 8,
                                      color: momentos[i].hayQuorum ? verdeOk : Colores.ambar,
                                      backgroundColor: colores.surfaceContainerHighest,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Text(
                                  '${decimal(momentos[i].porcentaje, decimales: 2)} % · ${momentos[i].locales} loc.',
                                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
