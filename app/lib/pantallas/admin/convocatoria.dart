import 'package:flutter/material.dart';

import '../../modelos.dart';
import '../../servicios/api.dart';
import '../../util.dart';
import 'compartir.dart';

/// Convocatoria para imprimir o guardar como PDF: pide hora y lugar y abre la hoja lista.
Future<void> abrirConvocatoria(BuildContext context, Asamblea a, {VoidCallback? alGuardar}) async {
  final hora = TextEditingController(text: a.convocatoriaHora ?? '');
  final lugar = TextEditingController(text: a.convocatoriaLugar ?? '');
  final seguir = await showDialog<bool>(
    context: context,
    builder: (contexto) => AlertDialog(
      icon: Icon(Icons.campaign_outlined, color: Theme.of(contexto).colorScheme.primary, size: 34),
      title: const Text('Convocatoria'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Se arma una hoja con la fecha (${fechaBonita(a.fecha)}), la hora, el lugar, el orden del día, '
                'el código QR para entrar a la app y un modelo de poder para recortar. '
                'La puedes imprimir o guardar como PDF y enviarla por WhatsApp.',
                style: TextStyle(color: Theme.of(contexto).colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: hora,
                decoration: const InputDecoration(
                  labelText: 'Hora',
                  hintText: 'Ej: 7:00 p. m.',
                  prefixIcon: Icon(Icons.schedule),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: lugar,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  labelText: 'Lugar',
                  hintText: 'Ej: Plazoleta de comidas, primer piso',
                  prefixIcon: Icon(Icons.place_outlined),
                ),
              ),
              const SizedBox(height: 10),
              Text(
                'Si los dejas vacíos, salen líneas para escribirlos a mano. '
                'El orden del día se escribe en «Orden del día».',
                style: TextStyle(color: Theme.of(contexto).colorScheme.onSurfaceVariant, fontSize: 12.5),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
        FilledButton.icon(
          onPressed: () => Navigator.pop(contexto, true),
          icon: const Icon(Icons.print_outlined),
          label: const Text('Ver para imprimir'),
        ),
      ],
    ),
  );
  if (seguir != true || !context.mounted) return;
  try {
    await Api.i.put('/api/admin/asambleas/${a.id}/convocatoria', {'hora': hora.text.trim(), 'lugar': lugar.text.trim()});
    alGuardar?.call();
    final enlace = await enlaceParaEntrar();
    final base = Api.i.informe('/api/admin/informes/convocatoria', asambleaId: a.id);
    final url = base.replace(queryParameters: {...base.queryParameters, 'enlace': enlace});
    if (context.mounted) await abrirEnlace(context, url);
  } on ApiError catch (e) {
    if (context.mounted) mostrarMensaje(context, e.mensaje, error: true);
  }
}
