import 'package:flutter/material.dart';

import '../../servicios/api.dart';
import '../../servicios/tiempo_real.dart';
import '../../tema.dart';
import '../../util.dart';
import '../consulta_local.dart';
import '../salir.dart';
import '../../widgets/comunes.dart';
import 'asambleas_tab.dart';
import 'asistencia_tab.dart';
import 'claves.dart';
import 'compartir.dart';
import 'dignatarios.dart';
import 'palabra_tab.dart';
import 'proyeccion.dart';
import 'locales_tab.dart';
import 'quorum_tab.dart';
import 'revision.dart';
import 'votaciones_tab.dart';

/// Panel de la administradora y de logística.
class InicioAdminPantalla extends StatefulWidget {
  const InicioAdminPantalla({super.key});

  @override
  State<InicioAdminPantalla> createState() => _InicioAdminPantallaState();
}

class _Destino {
  final String clave;
  final String titulo;
  final IconData icono;
  final IconData iconoActivo;
  const _Destino(this.clave, this.titulo, this.icono, this.iconoActivo);
}

const _quorum = _Destino('quorum', 'Quórum', Icons.pie_chart_outline, Icons.pie_chart);
const _consultar = _Destino('consultar', 'Consultar', Icons.search, Icons.manage_search);
const _asistencia = _Destino('asistencia', 'Asistencia', Icons.fact_check_outlined, Icons.fact_check);
const _votaciones = _Destino('votaciones', 'Votaciones', Icons.how_to_vote_outlined, Icons.how_to_vote);
const _palabra = _Destino('palabra', 'Palabra', Icons.record_voice_over_outlined, Icons.record_voice_over);
const _locales = _Destino('locales', 'Locales', Icons.storefront_outlined, Icons.storefront);
const _asambleas = _Destino('asambleas', 'Asambleas', Icons.event_outlined, Icons.event);

class _InicioAdminPantallaState extends State<InicioAdminPantalla> {
  int _pestana = 0;
  late final List<_Destino> _destinos;
  final _andamio = GlobalKey<ScaffoldState>();

  @override
  void initState() {
    super.initState();
    TiempoReal.i.iniciar();
    _destinos = Api.i.esAdmin
        ? const [_quorum, _consultar, _asistencia, _votaciones, _palabra, _locales, _asambleas]
        : const [_quorum, _consultar, _asistencia, _votaciones, _palabra];
  }

  void _ir(String clave) {
    final i = _destinos.indexWhere((d) => d.clave == clave);
    if (i >= 0) setState(() => _pestana = i);
  }

  Widget _pagina(_Destino d) {
    switch (d.clave) {
      case 'quorum':
        return QuorumPestana(irAAsambleas: Api.i.esAdmin ? () => _ir('asambleas') : null);
      case 'consultar':
        return const ConsultaLocalPestana();
      case 'asistencia':
        return const AsistenciaPestana();
      case 'votaciones':
        return const VotacionesPestana();
      case 'palabra':
        return const PalabraGestionPestana();
      case 'locales':
        return const LocalesPestana();
      default:
        return const AsambleasPestana();
    }
  }

  Future<void> _cambiarClave() => cambiarMiClave(context);

  /// Lista de revisión antes de la asamblea. Si se toca «Arreglar», lleva a la pantalla que toca.
  Future<void> _revision() async {
    final irA = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const RevisionPantalla()));
    if (!mounted || irA == null) return;
    switch (irA) {
      case 'logistica':
        _usuarioLogistica();
      case 'dignatarios':
        editarDignatariosActual(context);
      default:
        _ir(irA);
    }
  }

  /// La administradora crea la cuenta de logística o le cambia la contraseña.
  Future<void> _usuarioLogistica() async {
    Map<String, dynamic> datos;
    try {
      datos = await Api.i.get('/api/admin/logistica');
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
      return;
    }
    if (!mounted) return;
    final existe = datos['existe'] == true;
    final nombre = TextEditingController(text: '${datos['nombre'] ?? ''}'.isEmpty ? 'Logística' : '${datos['nombre']}');
    final clave = TextEditingController();
    final guardar = await showDialog<bool>(
      context: context,
      builder: (contexto) => AlertDialog(
        icon: Icon(Icons.support_agent, color: Theme.of(contexto).colorScheme.primary, size: 34),
        title: const Text('Usuario de logística'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                existe
                    ? 'Logística entra tocando «Logística» en la pantalla de inicio y escribiendo su contraseña. '
                        'Escribe una contraseña nueva solo si quieres cambiarla.'
                    : 'Crea la cuenta para la persona de logística. Entrará tocando «Logística» en la pantalla de inicio '
                        'y escribiendo esta contraseña.',
              ),
              const SizedBox(height: 14),
              const Padding(
                padding: EdgeInsets.only(left: 6, bottom: 6),
                child: Text('Nombre de quien hace la logística', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
              ),
              TextField(
                controller: nombre,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(hintText: 'Nombre completo', prefixIcon: Icon(Icons.person_outline)),
              ),
              const SizedBox(height: 16),
              CampoClave(
                controller: clave,
                titulo: existe ? 'Contraseña nueva (opcional)' : 'Contraseña',
                pista: existe ? 'Déjala vacía para no cambiarla' : 'Mínimo 6 letras o números',
                ayuda: 'Anótala y entrégasela a la persona de logística.',
                verAlInicio: true,
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(contexto, true), child: const Text('Guardar')),
        ],
      ),
    );
    if (guardar != true) return;
    try {
      await Api.i.put('/api/admin/logistica', {'nombre': nombre.text.trim(), 'clave': clave.text});
      if (mounted) {
        mostrarMensaje(
          context,
          clave.text.isEmpty ? 'Datos de logística guardados.' : 'Listo. Usuario: logistica · Contraseña: ${clave.text}',
        );
      }
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    }
  }

  Future<void> _cargarRespaldo() async {
    final ok = await confirmar(
      context,
      titulo: 'Cargar respaldo',
      mensaje: 'Se abrirá una página para escoger el archivo de respaldo (.json). '
          'Al cargarlo se reemplazan todos los locales, asambleas, asistencia y votaciones de este servidor.\n\n'
          'Úsalo para pasar los datos de la nube al computador antes de una asamblea sin internet, '
          'o para devolver los resultados a la nube después.',
      accion: 'Continuar',
    );
    if (ok && mounted) abrirEnlace(context, Api.i.informe('/api/admin/respaldo/importar'));
  }

  /// Ajustes: máximo de locales que una persona puede representar.
  Future<void> _configuracion() async {
    Map<String, dynamic> c;
    try {
      c = await Api.i.get('/api/admin/configuracion');
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
      return;
    }
    if (!mounted) return;
    final maximo = TextEditingController(text: '${c['max_locales_por_persona'] ?? 0}');
    final guardar = await showDialog<bool>(
      context: context,
      builder: (contexto) => StatefulBuilder(
        builder: (contexto, actualizar) => AlertDialog(
          title: const Text('Configuración'),
          content: SizedBox(
            width: 440,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: maximo,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Máximo de locales por persona (con poder)',
                    helperText: '0 = sin límite. Úsalo si el reglamento limita los poderes.',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(contexto, false), child: const Text('Cancelar')),
            FilledButton(onPressed: () => Navigator.pop(contexto, true), child: const Text('Guardar')),
          ],
        ),
      ),
    );
    if (guardar != true) return;
    try {
      await Api.i.put('/api/admin/configuracion', {
        'max_locales_por_persona': int.tryParse(maximo.text.trim()) ?? 0,
      });
      if (mounted) mostrarMensaje(context, 'Configuración guardada.');
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    }
  }

  void _opcion(String v) {
    switch (v) {
      case 'proyectar':
        Navigator.push(context, MaterialPageRoute(builder: (_) => const ProyeccionPantalla()));
        break;
      case 'configuracion':
        _configuracion();
        break;
      case 'dignatarios':
        editarDignatariosActual(context);
        break;
      case 'revision':
        _revision();
        break;
      case 'compartir':
        Navigator.push(context, MaterialPageRoute(builder: (_) => const CompartirPantalla()));
        break;
      case 'respaldo':
        abrirEnlace(context, Api.i.informe('/api/admin/respaldo'));
        break;
      case 'cargar':
        _cargarRespaldo();
        break;
      case 'logistica':
        _usuarioLogistica();
        break;
      case 'clave':
        _cambiarClave();
        break;
      case 'salir':
        cerrarSesion(context);
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final ancho = MediaQuery.sizeOf(context).width >= 900;
    final usarMenuLateral = !ancho && _destinos.length > 5;
    final cuerpo = IndexedStack(index: _pestana, children: [for (final d in _destinos) _pagina(d)]);
    final rolTexto = Api.i.esAdmin ? 'Administradora' : 'Logística';

    return Scaffold(
      key: _andamio,
      appBar: AppBar(
        titleSpacing: ancho ? 16 : null,
        title: Row(
          children: [
            if (ancho) ...[
              const LogoTrebolis(ancho: 52),
              const SizedBox(width: 12),
            ],
            Expanded(
              child: Text(
                ancho ? '$nombreCopropiedad · ${_destinos[_pestana].titulo}' : _destinos[_pestana].titulo,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          const BotonTema(),
          PopupMenuButton<String>(
            tooltip: 'Opciones',
            icon: const Icon(Icons.account_circle),
            onSelected: _opcion,
            itemBuilder: (_) => [
              PopupMenuItem(
                enabled: false,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(Api.i.nombre ?? rolTexto, style: const TextStyle(fontWeight: FontWeight.bold)),
                    Text(rolTexto, style: const TextStyle(fontSize: 12)),
                  ],
                ),
              ),
              const PopupMenuItem(
                value: 'proyectar',
                child: ListTile(leading: Icon(Icons.tv), title: Text('Pantalla para proyectar'), contentPadding: EdgeInsets.zero),
              ),
              if (Api.i.esAdmin)
                const PopupMenuItem(
                  value: 'revision',
                  child: ListTile(leading: Icon(Icons.fact_check_outlined), title: Text('Lista de revisión'), contentPadding: EdgeInsets.zero),
                ),
              const PopupMenuItem(
                value: 'dignatarios',
                child: ListTile(leading: Icon(Icons.gavel), title: Text('Presidente y secretario'), contentPadding: EdgeInsets.zero),
              ),
              const PopupMenuItem(
                value: 'compartir',
                child: ListTile(leading: Icon(Icons.qr_code_2), title: Text('Compartir la app'), contentPadding: EdgeInsets.zero),
              ),
              if (Api.i.esAdmin)
                const PopupMenuItem(
                  value: 'configuracion',
                  child: ListTile(leading: Icon(Icons.settings), title: Text('Configuración'), contentPadding: EdgeInsets.zero),
                ),
              if (Api.i.esAdmin)
                const PopupMenuItem(
                  value: 'logistica',
                  child: ListTile(leading: Icon(Icons.badge_outlined), title: Text('Usuario de logística'), contentPadding: EdgeInsets.zero),
                ),
              if (Api.i.esAdmin)
                const PopupMenuItem(
                  value: 'respaldo',
                  child: ListTile(leading: Icon(Icons.download), title: Text('Descargar respaldo'), contentPadding: EdgeInsets.zero),
                ),
              if (Api.i.esAdmin)
                const PopupMenuItem(
                  value: 'cargar',
                  child: ListTile(leading: Icon(Icons.upload), title: Text('Cargar respaldo'), contentPadding: EdgeInsets.zero),
                ),
              const PopupMenuItem(
                value: 'clave',
                child: ListTile(leading: Icon(Icons.lock_outline), title: Text('Cambiar contraseña'), contentPadding: EdgeInsets.zero),
              ),
              const PopupMenuItem(
                value: 'salir',
                child: ListTile(leading: Icon(Icons.logout), title: Text('Cerrar sesión'), contentPadding: EdgeInsets.zero),
              ),
            ],
          ),
        ],
      ),
      drawer: usarMenuLateral
          ? NavigationDrawer(
              selectedIndex: _pestana,
              onDestinationSelected: (i) {
                setState(() => _pestana = i);
                _andamio.currentState?.closeDrawer();
              },
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const LogoTrebolis(ancho: 130),
                      const SizedBox(height: 12),
                      Text(Api.i.nombre ?? rolTexto, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                      Text(rolTexto),
                    ],
                  ),
                ),
                const Divider(indent: 20, endIndent: 20),
                for (final d in _destinos)
                  NavigationDrawerDestination(
                    icon: Icon(d.icono),
                    selectedIcon: Icon(d.iconoActivo),
                    label: Text(d.titulo),
                  ),
              ],
            )
          : null,
      body: ancho
          ? Row(
              children: [
                NavigationRail(
                  selectedIndex: _pestana,
                  onDestinationSelected: (i) => setState(() => _pestana = i),
                  labelType: NavigationRailLabelType.all,
                  destinations: [
                    for (final d in _destinos)
                      NavigationRailDestination(icon: Icon(d.icono), selectedIcon: Icon(d.iconoActivo), label: Text(d.titulo)),
                  ],
                ),
                const VerticalDivider(width: 1),
                Expanded(child: cuerpo),
              ],
            )
          : cuerpo,
      bottomNavigationBar: ancho || usarMenuLateral
          ? null
          : NavigationBar(
              selectedIndex: _pestana,
              onDestinationSelected: (i) => setState(() => _pestana = i),
              destinations: [
                for (final d in _destinos)
                  NavigationDestination(icon: Icon(d.icono), selectedIcon: Icon(d.iconoActivo), label: d.titulo),
              ],
            ),
    );
  }
}
