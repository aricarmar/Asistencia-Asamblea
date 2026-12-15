import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../modelos.dart';
import '../../servicios/api.dart';
import '../../servicios/tiempo_real.dart';
import '../../tema.dart';
import '../../util.dart';
import '../../widgets/comunes.dart';
import 'compartir.dart';

/// Pantalla para el video beam: quórum en vivo, pregunta con cuenta regresiva, resultados,
/// orden del día y el código QR para entrar.
class ProyeccionPantalla extends StatefulWidget {
  const ProyeccionPantalla({super.key});

  @override
  State<ProyeccionPantalla> createState() => _ProyeccionPantallaState();
}

class _ProyeccionPantallaState extends State<ProyeccionPantalla> with RefrescoEnVivo<ProyeccionPantalla> {
  Map<String, dynamic>? _datos;
  String _enlace = '';
  bool _resultadosEnVivo = false;
  String? _error;

  static const _blanco = Colors.white;
  static const _suave = Color(0xCCFFFFFF);

  @override
  Set<String> get eventosQueEscucha =>
      const {'asistencia', 'asamblea', 'locales', 'votacion', 'voto', 'palabra', 'conectado'};

  @override
  void initState() {
    super.initState();
    escucharEnVivo();
    _cargar();
    enlaceParaEntrar().then((e) {
      if (mounted) setState(() => _enlace = e);
    });
  }

  @override
  void alCambiar() => _cargar();

  Future<void> _cargar() async {
    try {
      final r = await Api.i.get('/api/gestion/proyeccion');
      if (mounted) {
        setState(() {
          _datos = r;
          _error = null;
        });
      }
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _datos;
    return Scaffold(
      backgroundColor: Colores.verdeOscuro,
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0B3A22), Colores.verde, Color(0xFF6FA82F)],
          ),
        ),
        child: SafeArea(
          child: d == null
              ? Center(
                  child: _error != null
                      ? Text(_error!, style: const TextStyle(color: _blanco, fontSize: 20))
                      : const CircularProgressIndicator(color: _blanco),
                )
              : LayoutBuilder(
                  builder: (context, c) {
                    final ancho = c.maxWidth >= 900;
                    final compacto = c.maxHeight < 820;
                    final izquierda = _columnaIzquierda(d, ancho, compacto);
                    final derecha = _columnaDerecha(d, ancho);
                    return Stack(
                      children: [
                        Padding(
                          padding: const EdgeInsets.fromLTRB(28, 20, 28, 20),
                          child: ancho
                              ? Row(
                                  crossAxisAlignment: CrossAxisAlignment.stretch,
                                  children: [
                                    SizedBox(width: c.maxWidth * 0.32, child: izquierda),
                                    const SizedBox(width: 28),
                                    Expanded(child: derecha),
                                  ],
                                )
                              : ListView(children: [izquierda, const SizedBox(height: 20), derecha]),
                        ),
                        Positioned(
                          top: 4,
                          right: 4,
                          child: Row(
                            children: [
                              IconButton(
                                tooltip: _resultadosEnVivo ? 'Ocultar resultados mientras votan' : 'Mostrar resultados en vivo',
                                icon: Icon(_resultadosEnVivo ? Icons.visibility : Icons.visibility_off, color: _suave),
                                onPressed: () => setState(() => _resultadosEnVivo = !_resultadosEnVivo),
                              ),
                              IconButton(
                                tooltip: 'Salir',
                                icon: const Icon(Icons.close, color: _suave),
                                onPressed: () => Navigator.maybePop(context),
                              ),
                            ],
                          ),
                        ),
                      ],
                    );
                  },
                ),
        ),
      ),
    );
  }

  Widget _columnaIzquierda(Map<String, dynamic> d, bool ancho, bool compacto) {
    final q = Quorum.desde(Map<String, dynamic>.from(d['quorum'] as Map));
    final asamblea = q.asamblea;
    final valor = (q.porcentaje / 100).clamp(0.0, 1.0).toDouble();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.center,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Column(
          children: [
            LogoTrebolis(ancho: compacto ? 110 : 170),
            const SizedBox(height: 10),
            Text(
              asamblea?.nombre ?? nombreCopropiedad,
              textAlign: TextAlign.center,
              style: const TextStyle(color: _blanco, fontSize: 22, fontWeight: FontWeight.w800),
            ),
          ],
        ),
        const SizedBox(height: 16),
        SizedBox(
          width: compacto ? 160 : 200,
          height: compacto ? 160 : 200,
          child: Stack(
            fit: StackFit.expand,
            children: [
              CircularProgressIndicator(
                value: valor,
                strokeWidth: 16,
                backgroundColor: const Color(0x33FFFFFF),
                color: q.hayQuorum ? _blanco : Colores.ambar,
              ),
              Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('${decimal(q.porcentaje, decimales: 2)} %',
                        style: const TextStyle(color: _blanco, fontSize: 36, fontWeight: FontWeight.w900)),
                    const Text('QUÓRUM', style: TextStyle(color: _suave, fontWeight: FontWeight.w800, letterSpacing: 2)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        Text(
          q.hayQuorum ? 'Hay quórum' : 'Aún no hay quórum',
          style: const TextStyle(color: _blanco, fontSize: 20, fontWeight: FontWeight.w800),
        ),
        Text('${q.localesPresentes} de ${q.totalLocales} locales presentes',
            style: const TextStyle(color: _suave, fontSize: 16)),
        const SizedBox(height: 16),
        if (_enlace.isNotEmpty)
          Column(
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: _blanco, borderRadius: BorderRadius.circular(Radios.fila)),
                child: QrImageView(data: _enlace, version: QrVersions.auto, size: compacto ? 120 : 170, backgroundColor: _blanco),
              ),
              const SizedBox(height: 6),
              const Text('Escanea para entrar', style: TextStyle(color: _blanco, fontWeight: FontWeight.w800)),
              Text(_enlace, textAlign: TextAlign.center, style: const TextStyle(color: _suave, fontSize: 12)),
            ],
          ),
      ],
    );
  }

  Widget _columnaDerecha(Map<String, dynamic> d, bool ancho) {
    final abierta = Pregunta.desde(d['pregunta']);
    final ultima = Pregunta.desde(d['ultima']);
    final orden = (d['orden_dia'] as List? ?? const []).map((e) => '$e').toList();
    final punto = d['punto_actual'] == null ? null : (d['punto_actual'] as num).toInt();
    final palabra = d['palabra'] is Map ? Map<String, dynamic>.from(d['palabra'] as Map) : null;
    final habla = Intervencion.desde(palabra?['actual']);
    final siguientes = (palabra?['siguientes'] as List? ?? const []).map(Intervencion.desde).whereType<Intervencion>().toList();

    Widget contenido;
    if (abierta != null) {
      contenido = _preguntaAbierta(abierta);
    } else if (ultima != null && ultima.resultados != null) {
      contenido = _resultado(ultima);
    } else {
      contenido = const Center(
        child: Text(
          'Bienvenidos a la asamblea',
          textAlign: TextAlign.center,
          style: TextStyle(color: _blanco, fontSize: 40, fontWeight: FontWeight.w900),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // En pantalla ancha el panel ocupa el espacio que queda; en celular va dentro de una lista.
        if (ancho) Expanded(child: _panel(contenido)) else _panel(contenido),
        if (habla != null || siguientes.isNotEmpty) ...[
          const SizedBox(height: 16),
          _panel(_palabra(habla, siguientes)),
        ],
        if (orden.isNotEmpty) ...[
          const SizedBox(height: 16),
          _panel(_ordenDia(orden, punto)),
        ],
      ],
    );
  }

  /// Quién tiene la palabra y quiénes siguen.
  Widget _palabra(Intervencion? habla, List<Intervencion> siguientes) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Icon(habla != null ? Icons.mic : Icons.mic_none, color: _blanco, size: 34),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(habla != null ? 'TIENE LA PALABRA' : 'PIDIERON LA PALABRA',
                      style: const TextStyle(color: _suave, fontWeight: FontWeight.w900, letterSpacing: 2)),
                  if (habla != null)
                    Text('${habla.nombre} · Local ${habla.locales}',
                        style: const TextStyle(color: _blanco, fontSize: 26, fontWeight: FontWeight.w900)),
                ],
              ),
            ),
            if (habla?.segundosRestantes != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                decoration: BoxDecoration(color: _blanco, borderRadius: BorderRadius.circular(30)),
                child: CuentaRegresiva(segundos: habla!.segundosRestantes!, tamano: 26, color: Colores.verdeOscuro),
              ),
          ],
        ),
        if (siguientes.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            'Siguen: ${siguientes.map((i) => '${i.nombre} (${i.locales})').join(' · ')}',
            style: const TextStyle(color: _suave, fontSize: 17, fontWeight: FontWeight.w600),
          ),
        ],
      ],
    );
  }

  Widget _panel(Widget hijo) => Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: const Color(0x26FFFFFF),
          borderRadius: BorderRadius.circular(Radios.tarjeta),
          border: Border.all(color: const Color(0x33FFFFFF)),
        ),
        child: hijo,
      );

  Widget _preguntaAbierta(Pregunta p) {
    final r = p.resultados;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                decoration: BoxDecoration(color: Colores.rojo, borderRadius: BorderRadius.circular(20)),
                child: const Text('VOTACIÓN ABIERTA', style: TextStyle(color: _blanco, fontWeight: FontWeight.w900)),
              ),
              const SizedBox(width: 12),
              Text('Pregunta ${p.numero}', style: const TextStyle(color: _suave, fontSize: 18, fontWeight: FontWeight.w700)),
              const Spacer(),
              if (p.segundosRestantes != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  decoration: BoxDecoration(color: _blanco, borderRadius: BorderRadius.circular(30)),
                  child: CuentaRegresiva(segundos: p.segundosRestantes!, tamano: 30, color: Colores.verdeOscuro),
                ),
            ],
          ),
          const SizedBox(height: 16),
          Text(p.texto, style: const TextStyle(color: _blanco, fontSize: 38, fontWeight: FontWeight.w900, height: 1.15)),
          if (p.regla.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(p.regla, style: const TextStyle(color: _suave, fontSize: 18)),
          ],
          const SizedBox(height: 22),
          if (_resultadosEnVivo && r != null)
            _barrasGrandes(r)
          else
            Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                for (var i = 0; i < p.opciones.length; i++)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
                    decoration: BoxDecoration(color: colorOpcion(i), borderRadius: BorderRadius.circular(40)),
                    child: Text(p.opciones[i], style: const TextStyle(color: _blanco, fontSize: 26, fontWeight: FontWeight.w800)),
                  ),
              ],
            ),
          if (r != null) ...[
            const SizedBox(height: 24),
            Text(
              'Han votado ${r.votaronLocales} de ${r.presentesLocales} locales presentes',
              style: const TextStyle(color: _blanco, fontSize: 22, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: LinearProgressIndicator(
                value: r.presentesLocales == 0 ? 0 : r.votaronLocales / r.presentesLocales,
                minHeight: 16,
                color: _blanco,
                backgroundColor: const Color(0x33FFFFFF),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _resultado(Pregunta p) {
    final r = p.resultados!;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Resultado · Pregunta ${p.numero}', style: const TextStyle(color: _suave, fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Text(p.texto, style: const TextStyle(color: _blanco, fontSize: 32, fontWeight: FontWeight.w900, height: 1.15)),
          const SizedBox(height: 16),
          if (r.aprobada != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              decoration: BoxDecoration(
                color: r.aprobada! ? _blanco : Colores.rojo,
                borderRadius: BorderRadius.circular(Radios.fila),
              ),
              child: Row(
                children: [
                  Icon(r.aprobada! ? Icons.verified : Icons.cancel, color: r.aprobada! ? Colores.verde : _blanco, size: 40),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      r.aprobada! ? 'APROBADA' : 'NO APROBADA',
                      style: TextStyle(
                        color: r.aprobada! ? Colores.verde : _blanco,
                        fontSize: 34,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          if (r.esEleccion)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              decoration: BoxDecoration(color: _blanco, borderRadius: BorderRadius.circular(Radios.fila)),
              child: Row(
                children: [
                  const Icon(Icons.how_to_reg, color: Colores.verde, size: 40),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      r.ganadores.isEmpty
                          ? 'EMPATE: SIN DEFINIR'
                          : '${r.cupos > 1 ? 'ELEGIDOS' : 'ELEGIDO'}: '
                              '${r.ganadores.map((i) => r.opciones.where((o) => o.indice == i).map((o) => o.texto).join()).join(', ')}',
                      style: const TextStyle(color: Colores.verde, fontSize: 30, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
            ),
          if (r.regla.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(r.empate ? '${r.regla} · Hay empate en el último puesto' : r.regla,
                style: const TextStyle(color: _suave, fontSize: 16)),
          ],
          const SizedBox(height: 20),
          _barrasGrandes(r),
        ],
      ),
    );
  }

  Widget _barrasGrandes(Resultados r) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final o in r.opciones) ...[
          Row(
            children: [
              if (r.esEleccion ? r.ganadores.contains(o.indice) : r.ganadora == o.indice) ...[
                const Icon(Icons.emoji_events, color: Colores.ambar, size: 28),
                const SizedBox(width: 6),
              ],
              Expanded(
                child: Text(o.texto, style: const TextStyle(color: _blanco, fontSize: 24, fontWeight: FontWeight.w800)),
              ),
              Text('${decimal(o.porcentajePresentes, decimales: 2)} %',
                  style: const TextStyle(color: _blanco, fontSize: 26, fontWeight: FontWeight.w900)),
            ],
          ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(20),
            child: LinearProgressIndicator(
              value: (o.porcentajePresentes / 100).clamp(0.0, 1.0).toDouble(),
              minHeight: 22,
              color: colorOpcion(o.indice),
              backgroundColor: const Color(0x33FFFFFF),
            ),
          ),
          const SizedBox(height: 4),
          Text('${o.votos} ${o.votos == 1 ? 'voto' : 'votos'} · coeficiente ${decimal(o.coeficiente)} %',
              style: const TextStyle(color: _suave, fontSize: 15)),
          const SizedBox(height: 14),
        ],
      ],
    );
  }

  Widget _ordenDia(List<String> orden, int? punto) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('ORDEN DEL DÍA', style: TextStyle(color: _suave, fontWeight: FontWeight.w900, letterSpacing: 2)),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (var i = 0; i < orden.length; i++)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(
                  color: i == punto ? _blanco : const Color(0x1FFFFFFF),
                  borderRadius: BorderRadius.circular(30),
                ),
                child: Text(
                  '${i + 1}. ${orden[i]}',
                  style: TextStyle(
                    color: i == punto ? Colores.verdeOscuro : _blanco,
                    fontWeight: i == punto ? FontWeight.w900 : FontWeight.w500,
                    fontSize: i == punto ? 18 : 15,
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}
