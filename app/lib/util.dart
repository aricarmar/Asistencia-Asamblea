import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

/// 0.8523 -> "0,8523"; 3.5 -> "3,5"; 12.0 -> "12"
String decimal(num? valor, {int decimales = 4}) {
  if (valor == null) return '';
  var t = valor.toStringAsFixed(decimales);
  if (t.contains('.')) {
    t = t.replaceAll(RegExp(r'0+$'), '');
    if (t.endsWith('.')) t = t.substring(0, t.length - 1);
  }
  return t.replaceAll('.', ',');
}

/// Fecha y hora de Colombia (UTC-5, sin horario de verano), aunque el equipo tenga otra zona.
DateTime ahoraColombia() => DateTime.now().toUtc().subtract(const Duration(hours: 5));

/// Segundos -> "2:05"
String minutosTexto(int segundos) {
  final s = segundos < 0 ? 0 : segundos;
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

/// "2026-11-28" -> "28/11/2026"
String fechaBonita(String fecha) {
  final p = fecha.split('-');
  if (p.length != 3) return fecha;
  return '${p[2]}/${p[1]}/${p[0]}';
}

void mostrarMensaje(BuildContext context, String mensaje, {bool error = false}) {
  final colores = Theme.of(context).colorScheme;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Text(mensaje),
      backgroundColor: error ? colores.error : null,
      behavior: SnackBarBehavior.floating,
    ));
}

Future<bool> confirmar(
  BuildContext context, {
  required String titulo,
  required String mensaje,
  String accion = 'Aceptar',
  bool peligrosa = false,
}) async {
  final respuesta = await showDialog<bool>(
    context: context,
    builder: (contexto) => AlertDialog(
      title: Text(titulo),
      content: Text(mensaje),
      actions: [
        TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
        FilledButton(
          style: peligrosa ? FilledButton.styleFrom(backgroundColor: Theme.of(contexto).colorScheme.error) : null,
          onPressed: () => Navigator.pop(contexto, true),
          child: Text(accion),
        ),
      ],
    ),
  );
  return respuesta == true;
}

Future<void> abrirEnlace(BuildContext context, Uri enlace) async {
  final ok = await launchUrl(enlace, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    mostrarMensaje(context, 'No se pudo abrir el enlace.', error: true);
  }
}

/// Confirmación fuerte: hay que escribir una palabra (por ejemplo BORRAR) para continuar.
Future<bool> confirmarEscribiendo(
  BuildContext context, {
  required String titulo,
  required String mensaje,
  String palabra = 'BORRAR',
  String accion = 'Borrar',
}) async {
  final campo = TextEditingController();
  final respuesta = await showDialog<bool>(
    context: context,
    builder: (contexto) => StatefulBuilder(
      builder: (contexto, actualizar) {
        final ok = campo.text.trim().toUpperCase() == palabra;
        final colores = Theme.of(contexto).colorScheme;
        return AlertDialog(
          icon: Icon(Icons.warning_amber_rounded, color: colores.error, size: 40),
          title: Text(titulo),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(mensaje),
              const SizedBox(height: 14),
              Text('Para confirmar, escribe $palabra:', style: const TextStyle(fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              TextField(
                controller: campo,
                autofocus: true,
                textCapitalization: TextCapitalization.characters,
                decoration: InputDecoration(hintText: palabra),
                onChanged: (_) => actualizar(() {}),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: colores.error, foregroundColor: colores.onError),
              onPressed: ok ? () => Navigator.pop(contexto, true) : null,
              child: Text(accion),
            ),
          ],
        );
      },
    ),
  );
  return respuesta == true;
}
