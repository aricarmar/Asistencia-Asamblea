import 'dart:async';

import 'package:flutter/material.dart';

import '../modelos.dart';
import '../tema.dart';
import '../util.dart';

/// Centra el contenido y limita el ancho en pantallas grandes (web).
class Contenedor extends StatelessWidget {
  final Widget child;
  final double anchoMaximo;
  const Contenedor({super.key, required this.child, this.anchoMaximo = 640});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(constraints: BoxConstraints(maxWidth: anchoMaximo), child: child),
    );
  }
}

class Cargando extends StatelessWidget {
  final String texto;
  const Cargando({super.key, this.texto = 'Cargando...'});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 16),
          Text(texto),
        ],
      ),
    );
  }
}

class MensajeEstado extends StatelessWidget {
  final IconData icono;
  final String titulo;
  final String? detalle;
  final String? textoBoton;
  final VoidCallback? alPresionar;
  final bool error;

  const MensajeEstado({
    super.key,
    required this.icono,
    required this.titulo,
    this.detalle,
    this.textoBoton,
    this.alPresionar,
    this.error = false,
  });

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icono, size: 56, color: error ? colores.error : colores.primary),
            const SizedBox(height: 12),
            Text(titulo, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
            if (detalle != null) ...[
              const SizedBox(height: 6),
              Text(detalle!, textAlign: TextAlign.center, style: TextStyle(color: colores.onSurfaceVariant)),
            ],
            if (textoBoton != null && alPresionar != null) ...[
              const SizedBox(height: 16),
              FilledButton.tonal(onPressed: alPresionar, child: Text(textoBoton!)),
            ],
          ],
        ),
      ),
    );
  }
}

class ErrorReintentar extends StatelessWidget {
  final String mensaje;
  final VoidCallback alReintentar;
  const ErrorReintentar({super.key, required this.mensaje, required this.alReintentar});

  @override
  Widget build(BuildContext context) {
    return MensajeEstado(
      icono: Icons.cloud_off_outlined,
      titulo: 'No se pudo cargar',
      detalle: mensaje,
      textoBoton: 'Reintentar',
      alPresionar: alReintentar,
      error: true,
    );
  }
}

/// Aviso de color (verde = bien, ámbar = atención, rojo = error).
class Aviso extends StatelessWidget {
  final IconData icono;
  final String texto;
  final String? detalle;
  final Color color;
  const Aviso({super.key, required this.icono, required this.texto, this.detalle, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color.withAlpha(28),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withAlpha(90)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icono, color: color),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(texto, style: const TextStyle(fontWeight: FontWeight.w600)),
                if (detalle != null) ...[
                  const SizedBox(height: 4),
                  Text(detalle!),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

const Color verdeOk = Color(0xFF43A047);
const Color ambar = Colores.ambar;

/// Opción grande para tocar (en vez de botones de radio pequeños).
class OpcionSeleccion extends StatelessWidget {
  final IconData icono;
  final String titulo;
  final String? subtitulo;
  final bool seleccionada;
  final VoidCallback alTocar;

  /// true = casilla para marcar varias (en vez de círculo de una sola opción).
  final bool casilla;

  const OpcionSeleccion({
    super.key,
    required this.icono,
    required this.titulo,
    this.subtitulo,
    required this.seleccionada,
    required this.alTocar,
    this.casilla = false,
  });

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: seleccionada ? colores.primaryContainer : colores.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: alTocar,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: seleccionada ? colores.primary : Colors.transparent, width: 2),
            ),
            child: Row(
              children: [
                Icon(icono, color: seleccionada ? colores.primary : colores.onSurfaceVariant),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(titulo, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16)),
                      if (subtitulo != null) Text(subtitulo!, style: TextStyle(color: colores.onSurfaceVariant)),
                    ],
                  ),
                ),
                Icon(
                  casilla
                      ? (seleccionada ? Icons.check_box : Icons.check_box_outline_blank)
                      : (seleccionada ? Icons.radio_button_checked : Icons.radio_button_unchecked),
                  color: seleccionada ? colores.primary : colores.outline,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Fila "Etiqueta: valor" dentro de las tarjetas.
class Dato extends StatelessWidget {
  final String etiqueta;
  final String valor;
  final IconData? icono;
  const Dato({super.key, required this.etiqueta, required this.valor, this.icono});

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (icono != null) ...[
            Icon(icono, size: 20, color: colores.primary),
            const SizedBox(width: 10),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(etiqueta, style: TextStyle(fontSize: 12, color: colores.onSurfaceVariant)),
                Text(valor, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Tarjeta con los datos de un local: coeficiente, propietario y apoderado con cédula.
class TarjetaLocal extends StatelessWidget {
  final Local local;
  final bool mostrarAsistencia;
  final List<Widget> acciones;

  const TarjetaLocal({super.key, required this.local, this.mostrarAsistencia = true, this.acciones = const []});

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    final a = local.asistencia;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 56,
                  height: 56,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(colors: [Colores.verde, Colores.lima]),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    local.numero,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 18),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Local ${local.numero}',
                          style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                      Text('Coeficiente: ${decimal(local.coeficiente)} %',
                          style: TextStyle(color: colores.onSurfaceVariant, fontSize: 15)),
                    ],
                  ),
                ),
              ],
            ),
            const Divider(height: 24),
            Dato(
              icono: Icons.person,
              etiqueta: 'Propietario',
              valor: '${local.propietario.nombre}\nC.C. ${local.propietario.cedula}',
            ),
            if (local.apoderado != null)
              Dato(
                icono: Icons.badge_outlined,
                etiqueta: local.apoderado!.registradoPor == 'apoderado'
                    ? 'Apoderado (registrado desde la app)'
                    : 'Apoderado',
                valor: '${local.apoderado!.nombre}\nC.C. ${local.apoderado!.cedula}',
              ),
            if (mostrarAsistencia) ...[
              const SizedBox(height: 10),
              a != null && a.retirado
                  ? Aviso(
                      icono: Icons.logout,
                      color: colores.onSurfaceVariant,
                      texto: 'Se retiró a las ${a.salida}',
                      detalle: 'Llegó a las ${a.hora} · ${a.tipoTexto}: ${a.nombre}',
                    )
                  : a != null
                  ? Aviso(
                      icono: Icons.check_circle,
                      color: verdeOk,
                      texto: 'Presente desde las ${a.hora}',
                      detalle: '${a.tipoTexto}: ${a.nombre} (C.C. ${a.cedula})',
                    )
                  : Aviso(
                      icono: Icons.schedule,
                      color: ambar,
                      texto: 'No ha registrado asistencia',
                    ),
            ],
            if (acciones.isNotEmpty) ...[
              const SizedBox(height: 12),
              Wrap(spacing: 8, runSpacing: 8, children: acciones),
            ],
          ],
        ),
      ),
    );
  }
}

/// Resumen del quórum por coeficiente.
class TarjetaQuorum extends StatelessWidget {
  final Quorum quorum;
  const TarjetaQuorum({super.key, required this.quorum});

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    final q = quorum;
    final color = q.hayQuorum ? verdeOk : ambar;
    final valor = (q.porcentaje / 100).clamp(0.0, 1.0);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          children: [
            if (q.asamblea != null) ...[
              Text(q.asamblea!.nombre, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 4),
              Text('${fechaBonita(q.asamblea!.fecha)} · ${q.asamblea!.estadoTexto}',
                  style: TextStyle(color: colores.onSurfaceVariant)),
              const SizedBox(height: 16),
            ],
            SizedBox(
              width: 170,
              height: 170,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  CircularProgressIndicator(
                    value: valor.toDouble(),
                    strokeWidth: 14,
                    backgroundColor: colores.surfaceContainerHighest,
                    color: color,
                  ),
                  Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('${decimal(q.porcentaje, decimales: 2)} %',
                            style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
                        Text('del coeficiente', style: TextStyle(color: colores.onSurfaceVariant)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Chip(
              avatar: Icon(q.hayQuorum ? Icons.check_circle : Icons.hourglass_bottom, color: color),
              label: Text(q.hayQuorum ? 'Hay quórum' : 'Aún no hay quórum (se necesita más del 50 %)'),
            ),
            const SizedBox(height: 12),
            LayoutBuilder(
              builder: (context, restricciones) {
                final dos = restricciones.maxWidth < 560;
                final ancho = dos ? (restricciones.maxWidth - 10) / 2 : (restricciones.maxWidth - 30) / 4;
                return Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    SizedBox(
                      width: ancho,
                      child: TarjetaEstadistica(
                        icono: Icons.storefront,
                        color: Colores.verde,
                        valor: '${q.localesPresentes} de ${q.totalLocales}',
                        etiqueta: 'Locales presentes',
                      ),
                    ),
                    SizedBox(
                      width: ancho,
                      child: TarjetaEstadistica(
                        icono: Icons.person,
                        color: const Color(0xFF1E88E5),
                        valor: '${q.propietarios}',
                        etiqueta: 'Propietarios',
                      ),
                    ),
                    SizedBox(
                      width: ancho,
                      child: TarjetaEstadistica(
                        icono: Icons.badge_outlined,
                        color: const Color(0xFF8E24AA),
                        valor: '${q.apoderados}',
                        etiqueta: 'Apoderados',
                      ),
                    ),
                    SizedBox(
                      width: ancho,
                      child: TarjetaEstadistica(
                        icono: Icons.pie_chart_outline,
                        color: Colores.ambar,
                        valor: '${decimal(q.coeficientePresente, decimales: 2)} %',
                        etiqueta: 'Coeficiente presente',
                      ),
                    ),
                  ],
                );
              },
            ),
            if (q.retirados > 0) ...[
              const SizedBox(height: 10),
              Text(
                '${q.retirados} ${q.retirados == 1 ? 'local se retiró' : 'locales se retiraron'} y ya no cuenta${q.retirados == 1 ? '' : 'n'} para el quórum',
                textAlign: TextAlign.center,
                style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Tarjeta de cifra con efecto al pasar el mouse (igual que en la app del parqueadero).
class TarjetaEstadistica extends StatefulWidget {
  final IconData icono;
  final Color color;
  final String valor;
  final String etiqueta;
  final VoidCallback? alTocar;

  const TarjetaEstadistica({
    super.key,
    required this.icono,
    required this.color,
    required this.valor,
    required this.etiqueta,
    this.alTocar,
  });

  @override
  State<TarjetaEstadistica> createState() => _TarjetaEstadisticaState();
}

class _TarjetaEstadisticaState extends State<TarjetaEstadistica> {
  bool _encima = false;

  @override
  Widget build(BuildContext context) {
    final w = widget;
    const duracion = Duration(milliseconds: 180);
    final radio = BorderRadius.circular(Radios.fila);
    final oscuro = Theme.of(context).brightness == Brightness.dark;
    return MouseRegion(
      onEnter: (_) => setState(() => _encima = true),
      onExit: (_) => setState(() => _encima = false),
      child: AnimatedScale(
        scale: _encima ? 1.04 : 1,
        duration: duracion,
        curve: Curves.easeOut,
        child: AnimatedContainer(
          duration: duracion,
          curve: Curves.easeOut,
          decoration: BoxDecoration(
            color: oscuro ? ColoresOscuros.superficie : Colores.pagina,
            borderRadius: radio,
            border: Border.all(color: _encima ? w.color : Colors.transparent, width: 2),
            boxShadow: _encima
                ? [BoxShadow(color: w.color.withAlpha(70), blurRadius: 16, offset: const Offset(0, 6))]
                : const [],
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: radio,
              onTap: w.alTocar,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AnimatedContainer(
                      duration: duracion,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(color: w.color.withAlpha(_encima ? 60 : 30), shape: BoxShape.circle),
                      child: Icon(w.icono, color: w.color, size: 22),
                    ),
                    const SizedBox(height: 8),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(w.valor, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                    ),
                    Text(
                      w.etiqueta,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Colores para las opciones de una votación.
const List<Color> coloresOpciones = [
  Color(0xFF43A047),
  Color(0xFFE53935),
  Color(0xFF757575),
  Color(0xFF1E88E5),
  Color(0xFF8E24AA),
  Color(0xFFFB8C00),
  Color(0xFF00897B),
  Color(0xFF6D4C41),
  Color(0xFF3949AB),
  Color(0xFFC0CA33),
];

Color colorOpcion(int indice) => coloresOpciones[indice % coloresOpciones.length];

/// Resultados de una votación: una barra por opción con votos y coeficiente.
class BarrasResultados extends StatelessWidget {
  final Resultados resultados;
  final bool mostrarFaltantes;

  /// true mientras la votación sigue abierta (el resultado todavía puede cambiar).
  final bool parcial;
  const BarrasResultados({super.key, required this.resultados, this.mostrarFaltantes = true, this.parcial = false});

  @override
  Widget build(BuildContext context) {
    final r = resultados;
    final colores = Theme.of(context).colorScheme;
    // En elecciones se marcan los elegidos; en las demás preguntas, la opción con más coeficiente.
    bool gana(int i) => r.esEleccion ? r.ganadores.contains(i) : r.ganadora == i;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (r.aprobada != null) ...[
          FranjaDecision(resultados: r, parcial: parcial),
          const SizedBox(height: 14),
        ] else if (r.esEleccion) ...[
          FranjaEleccion(resultados: r, parcial: parcial),
          const SizedBox(height: 14),
        ] else if (r.regla.isNotEmpty) ...[
          Text(r.regla, style: TextStyle(color: colores.onSurfaceVariant, fontWeight: FontWeight.w600)),
          const SizedBox(height: 10),
        ],
        for (final o in r.opciones) ...[
          Row(
            children: [
              Icon(
                gana(o.indice) ? Icons.emoji_events : Icons.circle,
                size: gana(o.indice) ? 20 : 12,
                color: gana(o.indice) ? Colores.ambar : colorOpcion(o.indice),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  o.texto,
                  style: TextStyle(
                    fontWeight: gana(o.indice) ? FontWeight.w900 : FontWeight.w700,
                    fontSize: 15,
                  ),
                ),
              ),
              if (r.esEleccion && gana(o.indice)) ...[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(color: verdeOk, borderRadius: BorderRadius.circular(20)),
                  child: Text(
                    parcial ? 'VA GANANDO' : (r.cupos > 1 ? 'ELEGIDO' : 'GANA'),
                    style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w900),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              Text(
                '${decimal(o.porcentajePresentes, decimales: 2)} %',
                style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16),
              ),
            ],
          ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(20),
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: (o.porcentajePresentes / 100).clamp(0.0, 1.0).toDouble()),
              duration: const Duration(milliseconds: 500),
              curve: Curves.easeOut,
              builder: (context, valor, _) => LinearProgressIndicator(
                value: valor,
                minHeight: 14,
                color: colorOpcion(o.indice),
                backgroundColor: colores.surfaceContainerHighest,
              ),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${o.votos} ${o.votos == 1 ? 'voto' : 'votos'} · coeficiente ${decimal(o.coeficiente)} % · '
            '${decimal(o.porcentajeTotal, decimales: 2)} % del total',
            style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5),
          ),
          const SizedBox(height: 14),
        ],
        if (mostrarFaltantes)
          Text(
            'Votaron ${r.votaronLocales} de ${r.presentesLocales} locales presentes'
            '${r.faltanLocales > 0 ? ' · faltan ${r.faltanLocales} (${decimal(r.faltanCoeficiente)} % de coeficiente)' : ''}',
            style: TextStyle(color: colores.onSurfaceVariant, fontWeight: FontWeight.w600),
          ),
      ],
    );
  }
}


/// Resultado de una elección: quiénes quedan elegidos.
class FranjaEleccion extends StatelessWidget {
  final Resultados resultados;
  final bool parcial;
  final double tamano;
  const FranjaEleccion({super.key, required this.resultados, this.parcial = false, this.tamano = 18});

  @override
  Widget build(BuildContext context) {
    final r = resultados;
    final nombres = r.ganadores
        .map((i) => r.opciones.where((o) => o.indice == i).map((o) => o.texto).join())
        .where((t) => t.isNotEmpty)
        .join(', ');
    final hay = nombres.isNotEmpty;
    final color = hay ? verdeOk : Colores.ambar;
    final plural = r.cupos > 1;
    final titulo = !hay
        ? (r.votaronLocales == 0 ? 'Sin votos todavía' : 'Empate: sin definir')
        : parcial
            ? 'Van ganando: $nombres'
            : '${plural ? 'Elegidos' : 'Elegido'}: $nombres';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: color.withAlpha(parcial ? 22 : 36),
        borderRadius: BorderRadius.circular(Radios.fila),
        border: Border.all(color: color, width: parcial ? 1 : 2),
      ),
      child: Row(
        children: [
          Icon(hay ? Icons.how_to_reg : Icons.hourglass_empty, color: color, size: tamano + 10),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: TextStyle(color: color, fontWeight: FontWeight.w900, fontSize: tamano)),
                Text(
                  r.empate && hay ? '${r.regla} · Hay empate en el último puesto' : r.regla,
                  style: TextStyle(fontSize: tamano * 0.7),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// «APROBADA» / «NO APROBADA» según el tipo de decisión.
class FranjaDecision extends StatelessWidget {
  final Resultados resultados;
  final bool parcial;
  final double tamano;
  const FranjaDecision({super.key, required this.resultados, this.parcial = false, this.tamano = 18});

  @override
  Widget build(BuildContext context) {
    final r = resultados;
    final aprobada = r.aprobada == true;
    final color = aprobada ? verdeOk : Colores.rojo;
    final titulo = parcial
        ? (aprobada ? 'Por ahora: SE APRUEBA' : 'Por ahora: NO ALCANZA')
        : (aprobada ? 'APROBADA' : 'NO APROBADA');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: color.withAlpha(parcial ? 22 : 36),
        borderRadius: BorderRadius.circular(Radios.fila),
        border: Border.all(color: color, width: parcial ? 1 : 2),
      ),
      child: Row(
        children: [
          Icon(aprobada ? Icons.verified : Icons.cancel_outlined, color: color, size: tamano + 10),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: TextStyle(color: color, fontWeight: FontWeight.w900, fontSize: tamano)),
                Text(
                  '${r.regla}${r.porcentajeFavor != null ? ' · A favor: ${decimal(r.porcentajeFavor, decimales: 2)} %' : ''}',
                  style: TextStyle(fontSize: tamano * 0.7),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Cuenta regresiva de una votación con tiempo (mm:ss). Se vuelve roja en los últimos 15 segundos.
class CuentaRegresiva extends StatefulWidget {
  final int segundos;
  final double tamano;
  final Color? color;
  const CuentaRegresiva({super.key, required this.segundos, this.tamano = 16, this.color});

  @override
  State<CuentaRegresiva> createState() => _CuentaRegresivaState();
}

class _CuentaRegresivaState extends State<CuentaRegresiva> {
  late DateTime _fin;
  Timer? _reloj;
  int _quedan = 0;

  @override
  void initState() {
    super.initState();
    _reiniciar();
  }

  @override
  void didUpdateWidget(CuentaRegresiva anterior) {
    super.didUpdateWidget(anterior);
    if (anterior.segundos != widget.segundos) _reiniciar();
  }

  void _reiniciar() {
    _fin = DateTime.now().add(Duration(seconds: widget.segundos));
    _quedan = widget.segundos;
    _reloj?.cancel();
    _reloj = Timer.periodic(const Duration(milliseconds: 500), (_) {
      var q = _fin.difference(DateTime.now()).inSeconds;
      if (q < 0) q = 0;
      if (q != _quedan && mounted) setState(() => _quedan = q);
      if (q <= 0) _reloj?.cancel();
    });
  }

  @override
  void dispose() {
    _reloj?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final m = (_quedan ~/ 60).toString().padLeft(2, '0');
    final sg = (_quedan % 60).toString().padLeft(2, '0');
    final urgente = _quedan <= 15;
    final color = urgente ? Colores.rojo : (widget.color ?? Theme.of(context).colorScheme.onSurface);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.timer_outlined, color: color, size: widget.tamano + 4),
        const SizedBox(width: 6),
        Text(
          _quedan <= 0 ? 'Tiempo terminado' : '$m:$sg',
          style: TextStyle(
            color: color,
            fontSize: widget.tamano,
            fontWeight: FontWeight.w900,
            fontFeatures: const [FontFeature.tabularFigures()],
          ),
        ),
      ],
    );
  }
}

/// Orden del día con el punto actual resaltado. Si [alTocar] no es null, se puede marcar el punto actual.
class TarjetaOrdenDia extends StatelessWidget {
  final List<String> puntos;
  final int? actual;
  final ValueChanged<int?>? alTocar;
  const TarjetaOrdenDia({super.key, required this.puntos, this.actual, this.alTocar});

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.list_alt, color: colores.primary),
                const SizedBox(width: 8),
                const Expanded(child: Text('Orden del día', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                if (alTocar != null && actual != null)
                  TextButton(onPressed: () => alTocar!(null), child: const Text('Quitar marca')),
              ],
            ),
            if (alTocar != null)
              Text('Toca el punto que se está tratando; todos lo verán resaltado.',
                  style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5)),
            const SizedBox(height: 8),
            for (var i = 0; i < puntos.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Material(
                  color: i == actual ? colores.primaryContainer : Colors.transparent,
                  borderRadius: BorderRadius.circular(Radios.fila),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(Radios.fila),
                    onTap: alTocar == null ? null : () => alTocar!(i),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 28,
                            child: Text(
                              '${i + 1}.',
                              style: TextStyle(fontWeight: FontWeight.w800, color: i == actual ? colores.primary : null),
                            ),
                          ),
                          Expanded(
                            child: Text(
                              puntos[i],
                              style: TextStyle(fontWeight: i == actual ? FontWeight.w800 : FontWeight.w500),
                            ),
                          ),
                          if (i == actual)
                            Container(
                              margin: const EdgeInsets.only(left: 8),
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              decoration: BoxDecoration(color: colores.primary, borderRadius: BorderRadius.circular(20)),
                              child: Text('AHORA', style: TextStyle(color: colores.onPrimary, fontSize: 11, fontWeight: FontWeight.w800)),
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
    );
  }
}

/// Campo de contraseña: título arriba, candado, botón de ojo para ver lo escrito y ayuda debajo.
class CampoClave extends StatefulWidget {
  final TextEditingController controller;
  final String titulo;
  final String? pista;
  final String? ayuda;
  final bool autofocus;
  final bool verAlInicio;
  final TextInputAction? accion;
  final ValueChanged<String>? alEnviar;
  final ValueChanged<String>? alCambiar;

  const CampoClave({
    super.key,
    required this.controller,
    required this.titulo,
    this.pista,
    this.ayuda,
    this.autofocus = false,
    this.verAlInicio = false,
    this.accion,
    this.alEnviar,
    this.alCambiar,
  });

  @override
  State<CampoClave> createState() => _CampoClaveState();
}

class _CampoClaveState extends State<CampoClave> {
  late bool _ver = widget.verAlInicio;

  @override
  Widget build(BuildContext context) {
    final colores = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 6, bottom: 6),
          child: Text(widget.titulo, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
        ),
        TextField(
          controller: widget.controller,
          autofocus: widget.autofocus,
          obscureText: !_ver,
          autocorrect: false,
          enableSuggestions: false,
          textInputAction: widget.accion,
          onSubmitted: widget.alEnviar,
          onChanged: widget.alCambiar,
          decoration: InputDecoration(
            hintText: widget.pista ?? 'Escribe la contraseña',
            prefixIcon: const Icon(Icons.lock_outline),
            suffixIcon: IconButton(
              tooltip: _ver ? 'Ocultar' : 'Ver lo que escribí',
              icon: Icon(_ver ? Icons.visibility_off_outlined : Icons.visibility_outlined),
              onPressed: () => setState(() => _ver = !_ver),
            ),
          ),
        ),
        if (widget.ayuda != null)
          Padding(
            padding: const EdgeInsets.only(left: 14, top: 6),
            child: Text(widget.ayuda!, style: TextStyle(color: colores.onSurfaceVariant, fontSize: 12.5)),
          ),
      ],
    );
  }
}
