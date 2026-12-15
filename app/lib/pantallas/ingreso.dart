import 'dart:async';

import 'package:flutter/material.dart';

import '../servicios/api.dart';
import '../tema.dart';
import '../util.dart';
import 'identificacion.dart';
import 'ingreso_admin.dart';

/// Primera pantalla: se elige quién entra (propietario o apoderado, administradora o logística).
/// Propietarios y apoderados escriben luego el número de su local.
class IngresoPantalla extends StatefulWidget {
  const IngresoPantalla({super.key});

  @override
  State<IngresoPantalla> createState() => _IngresoPantallaState();
}

class _IngresoPantallaState extends State<IngresoPantalla> {
  final _numero = TextEditingController();

  @override
  void initState() {
    super.initState();
    // Despierta el servidor apenas se abre la app (en el plan gratis de Render se duerme si nadie lo usa),
    // así cuando la persona termine de escribir ya está listo.
    Api.i.get('/api/salud').then((_) {}, onError: (_) {});
  }

  /// false = elegir quién entra; true = escribir el número del local.
  bool _esLocal = false;
  bool _cargando = false;
  bool _lento = false;
  Timer? _temporizador;
  String? _error;

  @override
  void dispose() {
    _temporizador?.cancel();
    _numero.dispose();
    super.dispose();
  }

  Future<void> _continuar() async {
    final numero = _numero.text.trim();
    if (numero.isEmpty) {
      setState(() => _error = 'Escribe el número de tu local.');
      return;
    }
    setState(() {
      _cargando = true;
      _lento = false;
      _error = null;
    });
    // Si en 4 segundos no responde, se avisa que el servidor está despertando.
    _temporizador = Timer(const Duration(seconds: 4), () {
      if (mounted && _cargando) setState(() => _lento = true);
    });
    try {
      final datos = await Api.i.get('/api/publico/local/${Uri.encodeComponent(numero)}');
      if (!mounted) return;
      _temporizador?.cancel();
      setState(() {
        _cargando = false;
        _lento = false;
      });
      await Navigator.push(context, MaterialPageRoute(builder: (_) => IdentificacionPantalla(datos: datos)));
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    } finally {
      _temporizador?.cancel();
      if (mounted) {
        setState(() {
          _cargando = false;
          _lento = false;
        });
      }
    }
  }

  void _entrarPersonal(String usuario, String rol) {
    Navigator.push(context, MaterialPageRoute(builder: (_) => IngresoAdminPantalla(usuario: usuario, rol: rol)));
  }

  void _volver() => setState(() {
        _esLocal = false;
        _error = null;
      });

  Future<void> _configurarServidor() async {
    final campo = TextEditingController(text: Api.i.baseUrl);
    final guardar = await showDialog<bool>(
      context: context,
      builder: (contexto) => AlertDialog(
        title: const Text('Servidor'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Dirección del servidor. Normalmente no hay que cambiarla.\n\n'
              'Asamblea sin internet: conéctate al Wi-Fi de la asamblea y escribe la dirección que muestra '
              'el computador, por ejemplo http://192.168.1.10:3000',
            ),
            const SizedBox(height: 12),
            TextField(controller: campo, decoration: const InputDecoration(labelText: 'Dirección')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => campo.text = Api.urlPorDefecto.isEmpty ? Api.i.porDefecto : Api.urlPorDefecto, child: const Text('Restablecer')),
          TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(contexto, true), child: const Text('Guardar')),
        ],
      ),
    );
    if (guardar == true) {
      await Api.i.cambiarServidor(campo.text);
      if (mounted) mostrarMensaje(context, 'Servidor guardado.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final oscuro = Theme.of(context).brightness == Brightness.dark;
    final alto = MediaQuery.sizeOf(context).height;
    final anchoLogo = (alto * 0.30).clamp(170.0, 260.0);
    final compacto = alto < 720;

    return PopScope(
      canPop: !_esLocal,
      onPopInvokedWithResult: (salio, _) {
        if (!salio) _volver();
      },
      child: Scaffold(
      body: Container(
        decoration: fondoDegradado(context),
        child: SafeArea(
          child: Stack(
            children: [
              Center(
                child: ScrollConfiguration(
                  behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
                  child: SingleChildScrollView(
                    padding: EdgeInsets.symmetric(horizontal: 24, vertical: compacto ? 12 : 24),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 420),
                      child: Column(
                        children: [
                          LogoTrebolis(ancho: anchoLogo),
                          SizedBox(height: compacto ? 12 : 20),
                          const Text(
                            'BIENVENIDO',
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 28,
                              fontWeight: FontWeight.w900,
                              letterSpacing: 1,
                            ),
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Asamblea · $nombreCopropiedad $tipoCopropiedad',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.white70),
                          ),
                          SizedBox(height: compacto ? 18 : 26),
                          if (!_esLocal) ...[
                            const Text(
                              '¿Quién va a entrar?',
                              style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 14),
                            _OpcionRol(
                              icono: Icons.storefront,
                              titulo: 'Propietario o apoderado',
                              subtitulo: 'Entra con el número de tu local',
                              destacada: true,
                              alTocar: () => setState(() {
                                _esLocal = true;
                                _error = null;
                              }),
                            ),
                            _OpcionRol(
                              icono: Icons.admin_panel_settings_outlined,
                              titulo: 'Administradora',
                              subtitulo: 'Asambleas, locales e informes',
                              alTocar: () => _entrarPersonal('admin', 'administradora'),
                            ),
                            _OpcionRol(
                              icono: Icons.support_agent,
                              titulo: 'Logística',
                              subtitulo: 'Asistencia y votaciones',
                              alTocar: () => _entrarPersonal('logistica', 'logistica'),
                            ),
                          ] else ...[
                            _etiqueta('NÚMERO DE LOCAL'),
                            TextField(
                              controller: _numero,
                              autofocus: true,
                              textAlign: TextAlign.center,
                              keyboardType: TextInputType.text,
                              textCapitalization: TextCapitalization.characters,
                              textInputAction: TextInputAction.go,
                              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: 2),
                              decoration: const InputDecoration(
                                hintText: 'Ej: 12',
                                prefixIcon: Icon(Icons.storefront_outlined),
                              ),
                              onSubmitted: (_) {
                                if (!_cargando) _continuar();
                              },
                            ),
                            if (_error != null) ...[
                              const SizedBox(height: 12),
                              _caja(_error!, Colores.rojoSuave, Colores.rojo),
                            ],
                            SizedBox(height: compacto ? 14 : 18),
                            SizedBox(
                              width: double.infinity,
                              height: 52,
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                  // En modo oscuro el botón es verde para que no se pierda en el fondo.
                                  backgroundColor: oscuro ? ColoresOscuros.primario : Colors.black,
                                  foregroundColor: oscuro ? ColoresOscuros.pagina : Colors.white,
                                  shape: const StadiumBorder(),
                                ),
                                onPressed: _cargando ? null : _continuar,
                                child: _cargando
                                    ? const SizedBox(
                                        width: 22,
                                        height: 22,
                                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                      )
                                    : const Text(
                                        'INGRESAR',
                                        style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: 1),
                                      ),
                              ),
                            ),
                            if (_lento) ...[
                              const SizedBox(height: 12),
                              _caja(
                                'Conectando con el servidor… Si estuvo inactivo, puede tardar hasta un minuto en despertar.',
                                Colores.ambarSuave,
                                Colores.texto,
                              ),
                            ],
                            const SizedBox(height: 8),
                            TextButton.icon(
                              style: TextButton.styleFrom(foregroundColor: Colors.white),
                              onPressed: _volver,
                              icon: const Icon(Icons.arrow_back),
                              label: const Text('Volver'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                top: 4,
                right: 4,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const BotonTema(color: Colors.white),
                    IconButton(
                      tooltip: 'Servidor',
                      icon: const Icon(Icons.settings, color: Colors.white),
                      onPressed: _configurarServidor,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    ),
    );
  }

  Widget _etiqueta(String texto) => Align(
        alignment: Alignment.centerLeft,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 6, left: 4),
          child: Text(texto, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
        ),
      );

  Widget _caja(String texto, Color fondo, Color color) => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
        decoration: BoxDecoration(color: fondo, borderRadius: BorderRadius.circular(Radios.fila)),
        child: Text(texto, style: TextStyle(color: color)),
      );
}


/// Botón grande para elegir quién entra.
class _OpcionRol extends StatelessWidget {
  final IconData icono;
  final String titulo;
  final String subtitulo;
  final bool destacada;
  final VoidCallback alTocar;

  const _OpcionRol({
    required this.icono,
    required this.titulo,
    required this.subtitulo,
    required this.alTocar,
    this.destacada = false,
  });

  @override
  Widget build(BuildContext context) {
    final oscuro = Theme.of(context).brightness == Brightness.dark;
    final fondo = oscuro ? ColoresOscuros.tarjeta : Colors.white;
    final texto = oscuro ? Colors.white : Colores.texto;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: fondo,
        borderRadius: BorderRadius.circular(Radios.tarjeta),
        elevation: destacada ? 4 : 1,
        shadowColor: Colors.black38,
        child: InkWell(
          borderRadius: BorderRadius.circular(Radios.tarjeta),
          onTap: alTocar,
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 18, vertical: destacada ? 20 : 14),
            child: Row(
              children: [
                Container(
                  width: destacada ? 52 : 44,
                  height: destacada ? 52 : 44,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(colors: [Colores.verde, Colores.lima]),
                  ),
                  child: Icon(icono, color: Colors.white, size: destacada ? 28 : 24),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        titulo,
                        style: TextStyle(color: texto, fontSize: destacada ? 19 : 16, fontWeight: FontWeight.w800),
                      ),
                      Text(subtitulo, style: TextStyle(color: texto.withAlpha(170), fontSize: 13)),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right, color: texto.withAlpha(150)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
