import 'package:flutter/material.dart';

import '../../modelos.dart';
import '../../servicios/api.dart';
import '../../servicios/tiempo_real.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';
import 'registrar_asistencia.dart';

/// Lista de asistentes de la asamblea, con registro manual y descargas.
class AsistenciaPestana extends StatefulWidget {
  const AsistenciaPestana({super.key});

  @override
  State<AsistenciaPestana> createState() => _AsistenciaPestanaState();
}

class _AsistenciaPestanaState extends State<AsistenciaPestana> with RefrescoEnVivo<AsistenciaPestana> {
  Asamblea? _asamblea;
  List<Asistencia> _lista = [];
  String _filtro = '';
  bool _cargado = false;
  String? _error;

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
      final r = await Api.i.get('/api/admin/asistencias');
      if (!mounted) return;
      setState(() {
        _asamblea = Asamblea.desde(r['asamblea']);
        _lista = (r['asistencias'] as List? ?? const []).map((e) => Asistencia.desde(e)).whereType<Asistencia>().toList();
        _cargado = true;
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    }
  }

  Future<void> _registrar() async {
    final ok = await mostrarRegistrarAsistencia(context);
    if (ok) _cargar();
  }

  Future<void> _borrar(Asistencia a) async {
    final ok = await confirmar(
      context,
      titulo: 'Quitar asistencia',
      mensaje: '¿Quitar la asistencia del local ${a.numero} (${a.nombre})? El quórum bajará.',
      accion: 'Quitar',
      peligrosa: true,
    );
    if (!ok) return;
    try {
      await Api.i.delete('/api/admin/asistencias/${a.id}');
      if (mounted) mostrarMensaje(context, 'Asistencia quitada.');
      _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    }
  }

  /// Logística marca que revisó el poder escrito del apoderado (o lo desmarca).
  Future<void> _poder(Asistencia a) async {
    try {
      await Api.i.put('/api/admin/asistencias/${a.id}/poder', {'revisado': !a.poderRevisado});
      if (mounted) {
        mostrarMensaje(context, a.poderRevisado ? 'Poder del local ${a.numero} sin revisar.' : 'Poder del local ${a.numero} revisado ✓');
      }
      _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    }
  }

  /// Marca que el local se fue (ya no cuenta para el quórum) o que volvió.
  Future<void> _salida(Asistencia a) async {
    final volvio = a.retirado;
    final ok = await confirmar(
      context,
      titulo: volvio ? 'Volvió a la asamblea' : 'Marcar salida',
      mensaje: volvio
          ? '¿El local ${a.numero} (${a.nombre}) volvió? Queda presente otra vez y puede votar.'
          : '¿El local ${a.numero} (${a.nombre}) se retiró? Deja de contar para el quórum y no puede votar.',
      accion: volvio ? 'Sí, volvió' : 'Marcar salida',
    );
    if (!ok) return;
    try {
      if (volvio) {
        await Api.i.delete('/api/admin/asistencias/${a.id}/salida');
      } else {
        await Api.i.post('/api/admin/asistencias/${a.id}/salida');
      }
      if (mounted) mostrarMensaje(context, volvio ? 'Local ${a.numero} presente otra vez.' : 'Salida del local ${a.numero} registrada.');
      _cargar();
    } on ApiError catch (e) {
      if (mounted) mostrarMensaje(context, e.mensaje, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_cargado && _error != null) return ErrorReintentar(mensaje: _error!, alReintentar: _cargar);
    if (!_cargado) return const Cargando();
    final asamblea = _asamblea;
    if (asamblea == null) {
      return const MensajeEstado(
        icono: Icons.event_outlined,
        titulo: 'Todavía no hay asambleas',
        detalle: 'Crea una en la pestaña Asambleas.',
      );
    }
    final colores = Theme.of(context).colorScheme;
    final f = _filtro.toLowerCase();
    final visibles = f.isEmpty
        ? _lista
        : _lista
            .where((a) =>
                (a.numero ?? '').toLowerCase().contains(f) ||
                a.nombre.toLowerCase().contains(f) ||
                a.cedula.contains(f))
            .toList();
    final presentes = _lista.where((a) => !a.retirado).toList();
    final retirados = _lista.length - presentes.length;
    final apoderados = _lista.where((a) => a.esApoderado).toList();
    final poderes = apoderados.where((a) => a.poderRevisado).length;
    final coeficiente = presentes.fold<double>(0, (s, a) => s + a.coeficiente);

    return Scaffold(
      floatingActionButton: asamblea.abierta
          ? FloatingActionButton.extended(
              onPressed: _registrar,
              icon: const Icon(Icons.person_add_alt_1),
              label: const Text('Registrar'),
            )
          : null,
      body: RefreshIndicator(
        onRefresh: _cargar,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
          children: [
            Contenedor(
              anchoMaximo: 900,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(asamblea.nombre, style: Theme.of(context).textTheme.titleLarge),
                  Text(
                    '${fechaBonita(asamblea.fecha)} · ${asamblea.estadoTexto} · '
                    '${presentes.length} locales presentes · ${decimal(coeficiente)} % del coeficiente'
                    '${retirados > 0 ? ' · $retirados se retiraron' : ''}'
                    '${apoderados.isNotEmpty ? ' · Poderes revisados: $poderes de ${apoderados.length}' : ''}',
                    style: TextStyle(color: colores.onSurfaceVariant),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () => abrirEnlace(
                          context,
                          Api.i.informe('/api/admin/informes/asistencia.csv', asambleaId: asamblea.id),
                        ),
                        icon: const Icon(Icons.table_view_outlined),
                        label: const Text('Descargar Excel'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => abrirEnlace(
                          context,
                          Api.i.informe('/api/admin/informes/acta', asambleaId: asamblea.id),
                        ),
                        icon: const Icon(Icons.print_outlined),
                        label: const Text('Acta para imprimir'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    decoration: const InputDecoration(
                      labelText: 'Buscar por local, nombre o cédula',
                      prefixIcon: Icon(Icons.search),
                    ),
                    onChanged: (v) => setState(() => _filtro = v.trim()),
                  ),
                  const SizedBox(height: 8),
                  if (_error != null) Aviso(icono: Icons.cloud_off, color: colores.error, texto: _error!),
                  if (visibles.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        _lista.isEmpty ? 'Nadie ha registrado asistencia todavía.' : 'Sin resultados.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: colores.onSurfaceVariant),
                      ),
                    ),
                  ...visibles.map(
                    (a) => Card(
                      child: Opacity(
                        opacity: a.retirado ? 0.6 : 1,
                        child: ListTile(
                          leading: CircleAvatar(
                            backgroundColor: a.retirado
                                ? colores.surfaceContainerHighest
                                : (a.esApoderado ? colores.tertiaryContainer : colores.primaryContainer),
                            child: Text(a.numero ?? '', style: const TextStyle(fontSize: 12)),
                          ),
                          title: Text(a.nombre),
                          subtitle: Text(
                            '${a.tipoTexto} · C.C. ${a.cedula}\n'
                            'Local ${a.numero} · Coef. ${decimal(a.coeficiente)} % · Llegó ${a.hora} · ${a.origenTexto}'
                            '${a.esApoderado ? (a.poderRevisado ? '\nPoder revisado ✓${a.poderRevisadoHora != null ? ' (${a.poderRevisadoHora})' : ''}' : '\nPoder sin revisar') : ''}'
                            '${a.retirado ? '\nSe retiró a las ${a.salida}' : ''}',
                          ),
                          isThreeLine: true,
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (a.esApoderado)
                                IconButton(
                                  tooltip: a.poderRevisado ? 'Poder revisado (tocar para desmarcar)' : 'Marcar poder revisado',
                                  icon: Icon(
                                    a.poderRevisado ? Icons.verified : Icons.description_outlined,
                                    color: a.poderRevisado ? verdeOk : ambar,
                                  ),
                                  onPressed: () => _poder(a),
                                ),
                              if (asamblea.abierta)
                                IconButton(
                                  tooltip: a.retirado ? 'Volvió (reingreso)' : 'Marcar salida',
                                  icon: Icon(a.retirado ? Icons.login : Icons.logout),
                                  onPressed: () => _salida(a),
                                ),
                              IconButton(
                                tooltip: 'Quitar',
                                icon: const Icon(Icons.delete_outline),
                                onPressed: () => _borrar(a),
                              ),
                            ],
                          ),
                        ),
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
