import 'package:flutter/material.dart';

import '../../servicios/api.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';

/// Diálogo para que la administradora o logística cambien su propia contraseña.
Future<void> cambiarMiClave(BuildContext context) async {
  final cambiada = await showDialog<bool>(context: context, builder: (_) => const _DialogoClave());
  if (cambiada == true && context.mounted) mostrarMensaje(context, 'Contraseña cambiada. Úsala la próxima vez que entres.');
}

class _DialogoClave extends StatefulWidget {
  const _DialogoClave();

  @override
  State<_DialogoClave> createState() => _DialogoClaveState();
}

class _DialogoClaveState extends State<_DialogoClave> {
  final _actual = TextEditingController();
  final _nueva = TextEditingController();
  final _repetir = TextEditingController();
  String? _error;
  bool _guardando = false;

  @override
  void dispose() {
    _actual.dispose();
    _nueva.dispose();
    _repetir.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final nueva = _nueva.text;
    String? error;
    if (_actual.text.isEmpty) {
      error = 'Escribe tu contraseña actual.';
    } else if (nueva.length < 6) {
      error = 'La contraseña nueva debe tener al menos 6 letras o números.';
    } else if (nueva != _repetir.text) {
      error = 'La contraseña nueva y la repetida no son iguales.';
    } else if (nueva == _actual.text) {
      error = 'La contraseña nueva es igual a la actual.';
    }
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      await Api.i.put('/api/admin/clave', {'actual': _actual.text, 'nueva': nueva});
      if (mounted) Navigator.pop(context, true);
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.mensaje;
          _guardando = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    final largo = _nueva.text.length;
    return AlertDialog(
      icon: Icon(Icons.key_rounded, color: colores.primary, size: 34),
      title: const Text('Cambiar contraseña'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              CampoClave(
                controller: _actual,
                titulo: 'Contraseña actual',
                pista: 'La que usas hoy para entrar',
                autofocus: true,
                accion: TextInputAction.next,
              ),
              const SizedBox(height: 16),
              CampoClave(
                controller: _nueva,
                titulo: 'Contraseña nueva',
                pista: 'Mínimo 6 letras o números',
                ayuda: largo == 0
                    ? 'Usa algo fácil de recordar para ti, pero difícil de adivinar.'
                    : largo < 6
                        ? 'Faltan ${6 - largo} ${6 - largo == 1 ? 'carácter' : 'caracteres'}.'
                        : '✓ Largo suficiente.',
                accion: TextInputAction.next,
                alCambiar: (_) => setState(() {}),
              ),
              const SizedBox(height: 16),
              CampoClave(
                controller: _repetir,
                titulo: 'Repite la contraseña nueva',
                pista: 'Escríbela otra vez',
                accion: TextInputAction.done,
                alEnviar: (_) {
                  if (!_guardando) _guardar();
                },
              ),
              if (_error != null) ...[
                const SizedBox(height: 14),
                Aviso(icono: Icons.error_outline, color: colores.error, texto: _error!),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _guardando ? null : () => Navigator.pop(context, false), child: const Text('Cancelar')),
        FilledButton.icon(
          onPressed: _guardando ? null : _guardar,
          icon: _guardando
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
              : const Icon(Icons.check),
          label: const Text('Guardar'),
        ),
      ],
    );
  }
}
