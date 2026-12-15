import 'package:flutter/material.dart';

import '../../modelos.dart';
import '../../servicios/api.dart';
import '../../util.dart';

/// Presidente y secretario de la asamblea: se eligen al empezar y salen en el acta para firmar.
/// Devuelve true si se guardaron.
Future<bool> editarDignatarios(BuildContext context, Asamblea a) async {
  final presidente = TextEditingController(text: a.presidenteNombre ?? '');
  final cedulaPresidente = TextEditingController(text: a.presidenteCedula ?? '');
  final secretario = TextEditingController(text: a.secretarioNombre ?? '');
  final cedulaSecretario = TextEditingController(text: a.secretarioCedula ?? '');
  final guardar = await showDialog<bool>(
    context: context,
    builder: (contexto) => AlertDialog(
      title: const Text('Presidente y secretario'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Escribe quiénes eligió la asamblea para presidirla y para llevar el acta. '
                'Sus nombres salen en el acta con espacio para la firma.',
                style: TextStyle(color: Theme.of(contexto).colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              const Text('Presidente de la asamblea', style: TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              TextField(
                controller: presidente,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Nombre completo', prefixIcon: Icon(Icons.gavel)),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: cedulaPresidente,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Cédula (opcional)', prefixIcon: Icon(Icons.badge_outlined)),
              ),
              const SizedBox(height: 18),
              const Text('Secretario de la asamblea', style: TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              TextField(
                controller: secretario,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Nombre completo', prefixIcon: Icon(Icons.edit_note)),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: cedulaSecretario,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Cédula (opcional)', prefixIcon: Icon(Icons.badge_outlined)),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
        FilledButton(onPressed: () => Navigator.pop(contexto, true), child: const Text('Guardar')),
      ],
    ),
  );
  if (guardar != true || !context.mounted) return false;
  try {
    await Api.i.put('/api/gestion/asambleas/${a.id}/dignatarios', {
      'presidente_nombre': presidente.text.trim(),
      'presidente_cedula': cedulaPresidente.text.trim(),
      'secretario_nombre': secretario.text.trim(),
      'secretario_cedula': cedulaSecretario.text.trim(),
    });
    if (context.mounted) mostrarMensaje(context, 'Presidente y secretario guardados.');
    return true;
  } on ApiError catch (e) {
    if (context.mounted) mostrarMensaje(context, e.mensaje, error: true);
    return false;
  }
}

/// Abre el diálogo para la asamblea abierta (o la más reciente).
Future<void> editarDignatariosActual(BuildContext context) async {
  try {
    final q = Quorum.desde(await Api.i.get('/api/quorum'));
    if (!context.mounted) return;
    if (q.asamblea == null) {
      mostrarMensaje(context, 'Todavía no hay asambleas.', error: true);
      return;
    }
    await editarDignatarios(context, q.asamblea!);
  } on ApiError catch (e) {
    if (context.mounted) mostrarMensaje(context, e.mensaje, error: true);
  }
}
