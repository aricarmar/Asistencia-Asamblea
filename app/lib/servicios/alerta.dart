import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Aviso con sonido y vibración cuando se abre una votación o le dan la palabra a alguien.
/// Cada teléfono puede apagar el sonido con el botón de la campana.
class ControladorAvisos extends ValueNotifier<bool> {
  ControladorAvisos() : super(true);

  static const _clave = 'avisos_con_sonido';
  AudioPlayer? _reproductor;

  Future<void> cargar() async {
    try {
      final p = await SharedPreferences.getInstance();
      value = p.getBool(_clave) ?? true;
    } catch (_) {}
  }

  Future<void> alternar() async {
    value = !value;
    try {
      final p = await SharedPreferences.getInstance();
      await p.setBool(_clave, value);
    } catch (_) {}
    if (value) await avisar();
  }

  /// Suena (si está activado) y vibra (en celulares). Si algo falla, no detiene la app.
  Future<void> avisar() async {
    _vibrar();
    if (!value) return;
    try {
      _reproductor ??= AudioPlayer();
      await _reproductor!.stop();
      await _reproductor!.play(AssetSource('sonidos/aviso.wav'), volume: 1.0);
    } catch (_) {
      try {
        await SystemSound.play(SystemSoundType.alert);
      } catch (_) {}
    }
  }

  Future<void> _vibrar() async {
    try {
      for (var i = 0; i < 3; i++) {
        await HapticFeedback.vibrate();
        await Future<void>.delayed(const Duration(milliseconds: 350));
      }
    } catch (_) {}
  }
}

final controladorAvisos = ControladorAvisos();

/// Botón de campana para activar o silenciar el sonido de los avisos.
class BotonAvisos extends StatelessWidget {
  const BotonAvisos({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<bool>(
      valueListenable: controladorAvisos,
      builder: (context, activo, _) => IconButton(
        tooltip: activo ? 'Silenciar avisos' : 'Activar sonido de avisos',
        icon: Icon(activo ? Icons.notifications_active_outlined : Icons.notifications_off_outlined),
        onPressed: () {
          controladorAvisos.alternar();
          ScaffoldMessenger.maybeOf(context)
            ?..hideCurrentSnackBar()
            ..showSnackBar(SnackBar(
              content: Text(controladorAvisos.value
                  ? 'Sonido de avisos activado: suena cuando abran una votación o te den la palabra.'
                  : 'Avisos sin sonido (solo vibración y mensaje en pantalla).'),
              duration: const Duration(seconds: 2),
            ));
        },
      ),
    );
  }
}
