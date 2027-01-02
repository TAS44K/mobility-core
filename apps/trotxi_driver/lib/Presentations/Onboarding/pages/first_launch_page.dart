import 'dart:math' as math;
import 'dart:ui' show PathMetric;

import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_radii.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/widgets/trotxi_wordmark.dart';

/// Launch artwork from Driver page 04. Each background contains just the
/// map, skyline and road. Keep the foreground independent of aspect ratio.
class DriverLaunchSplash extends StatelessWidget {
  const DriverLaunchSplash({super.key});

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final tone = Theme.of(context).brightness == Brightness.dark
        ? 'dark'
        : 'light';
    return Scaffold(
      body: LayoutBuilder(
        builder: (context, box) {
          final size = box.biggest;
          final landscape = size.width > size.height;
          final tablet = size.shortestSide >= 600;
          final (layout, logo, van, headingEnd, road, footer) =
              switch ((landscape, tablet)) {
                (false, false) => ('phone', 86.0, 122.0, .511, .803, .851),
                (true, false) => ('wide', 69.0, 144.0, .575, .736, .833),
                (false, true) => ('tablet', 126.0, 194.0, .465, .829, .886),
                (true, true) => ('mount', 134.0, 190.0, .422, .826, .892),
              };
          final insets = MediaQuery.paddingOf(context);
          final compact = landscape && !tablet;
          final h = size.height;
          final vanWidth = math.min(van, h * (compact ? .37 : tablet ? .23 : .16));
          // Cover can crop the top and bottom on short or square screens.
          // Keep the caption above the skyline even after that crop.
          final (aspect, skyline) = switch (layout) {
            'phone' => (390 / 844, .56),
            'tablet' => (834 / 1112, .50),
            'mount' => (1194 / 834, .44),
            _ => (844 / 390, .59),
          };
          final artHeight = math.max(h, size.width / aspect);
          final skylineTop = h * road - artHeight * (road - skyline);
          final titleEnd = math.min(h * headingEnd, skylineTop - (compact ? 4 : 14));
          final bottom = math.max(insets.bottom + 4, h * (compact ? .04 : .05));
          return Stack(
            fit: StackFit.expand,
            children: [
              Image.asset(
                'assets/brand/splash-$layout-$tone.webp',
                excludeFromSemantics: true,
                fit: BoxFit.cover,
                alignment: Alignment(0, road * 2 - 1),
              ),
              Positioned(
                top: insets.top + 6,
                left: insets.left + 16,
                right: insets.right + 16,
                bottom: h - math.max(h * .25, titleEnd),
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.bottomCenter,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TrotxiWordmark(height: logo),
                      SizedBox(height: compact ? 6 : 10),
                      DecoratedBox(
                        decoration: BoxDecoration(
                          color: colors.action,
                          borderRadius: BorderRadius.circular(24),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 24,
                            vertical: 6,
                          ),
                          child: Text(
                            'DRIVER',
                            style: AppTypography.chipLabel.copyWith(
                              color: colors.onAction,
                            ),
                          ),
                        ),
                      ),
                      SizedBox(height: compact ? 6 : 14),
                      Text(
                        'Drive smart, move better.',
                        style: AppTypography.heading2.copyWith(
                          fontSize: tablet ? 23 : 18,
                          color: colors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Your Trotxi driver workspace.',
                        style: AppTypography.body.copyWith(
                          fontSize: tablet ? 14 : 12,
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Positioned(
                top: h * road - vanWidth / 4,
                left: 0,
                right: 0,
                height: vanWidth / 2,
                child: Image.asset(
                  'assets/brand/splash-van-$tone.webp',
                  fit: BoxFit.contain,
                  excludeFromSemantics: true,
                ),
              ),
              Positioned(
                top: h * footer,
                bottom: math.min(bottom, h * (1 - footer) * .75),
                left: insets.left + 12,
                right: insets.right + 12,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.topCenter,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        'Preparing today’s assignments…',
                        style: AppTypography.caption.copyWith(
                          fontSize: tablet ? 15 : 12,
                          color: colors.textSecondary,
                        ),
                      ),
                      SizedBox(height: compact ? 8 : 14),
                      SizedBox(
                        width: tablet ? 320 : 220,
                        child: LinearProgressIndicator(
                          borderRadius: BorderRadius.circular(4),
                          color: colors.action,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// The first-launch welcome screen from design page 04.
///
/// Phone layouts stack the introduction and capabilities. Driver-mount and
/// tablet-landscape layouts put them side by side, matching the 1194×834
/// reference instead of stretching a phone column across the windscreen.
class DriverFirstLaunchPage extends StatelessWidget {
  const DriverFirstLaunchPage({super.key, required this.onContinue});

  final Future<void> Function() onContinue;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final wide = constraints.maxWidth >= 800;
            final content = wide
                ? Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(
                        child: SingleChildScrollView(
                          child: _WelcomeLead(colors: colors),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.space40),
                      Expanded(
                        child: SingleChildScrollView(
                          child: _WelcomeActions(onContinue: onContinue),
                        ),
                      ),
                    ],
                  )
                : SingleChildScrollView(
                    child: Column(
                      children: [
                        _WelcomeLead(colors: colors),
                        const SizedBox(height: AppSpacing.space24),
                        _WelcomeActions(onContinue: onContinue),
                      ],
                    ),
                  );

            return Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1194),
                child: Padding(
                  padding: EdgeInsets.fromLTRB(
                    wide ? AppSpacing.space48 : AppSpacing.space24,
                    AppSpacing.space24,
                    wide ? AppSpacing.space48 : AppSpacing.space20,
                    AppSpacing.space24,
                  ),
                  child: content,
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _WelcomeLead extends StatelessWidget {
  const _WelcomeLead({required this.colors});

  final AppColors colors;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    mainAxisSize: MainAxisSize.min,
    children: [
      const SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          runSpacing: 8,
          children: [TrotxiWordmark(height: 42), _DriverPill()],
        ),
      ),
      const SizedBox(height: 28),
      const _RouteHero(),
      const SizedBox(height: 28),
      Text(
        'Ready for the road.',
        style: AppTypography.heading1.copyWith(color: colors.textPrimary),
      ),
      const SizedBox(height: 12),
      Text(
        'Your next trip. Your passengers. Your team. Everything you need for the day ahead.',
        style: AppTypography.body.copyWith(color: colors.textSecondary),
      ),
    ],
  );
}

class _WelcomeActions extends StatelessWidget {
  const _WelcomeActions({required this.onContinue});

  final Future<void> Function() onContinue;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const _FeatureCard(
          icon: Icons.assignment_outlined,
          title: 'Know your next trip',
          detail: 'Route, vehicle and departure details',
        ),
        const SizedBox(height: AppSpacing.space12),
        const _FeatureCard(
          icon: Icons.qr_code_scanner,
          title: 'Board passengers quickly',
          detail: 'Scan QR codes or enter a boarding code',
        ),
        const SizedBox(height: AppSpacing.space12),
        const _FeatureCard(
          icon: Icons.route_outlined,
          title: 'Stay connected on route',
          detail: 'Route guidance and help from your team',
        ),
        const SizedBox(height: AppSpacing.space24),
        FilledButton(onPressed: onContinue, child: const Text('Continue')),
        const SizedBox(height: AppSpacing.space12),
        Text(
          'Your operator must have linked your driver ID.',
          textAlign: TextAlign.center,
          style: AppTypography.footnote.copyWith(color: colors.textMuted),
        ),
      ],
    );
  }
}

class _FeatureCard extends StatelessWidget {
  const _FeatureCard({
    required this.icon,
    required this.title,
    required this.detail,
  });

  final IconData icon;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Container(
      padding: const EdgeInsets.all(AppSpacing.space16),
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border.all(color: colors.border),
        borderRadius: AppRadii.circular(AppRadii.xl),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: colors.surfaceSelected,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: colors.textPrimary),
          ),
          const SizedBox(width: AppSpacing.space12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: AppTypography.tileLabel.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                Text(
                  detail,
                  style: AppTypography.tileCaption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _DriverPill extends StatelessWidget {
  const _DriverPill();

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.space12,
        vertical: AppSpacing.space4,
      ),
      decoration: BoxDecoration(
        color: colors.surfaceSelected,
        borderRadius: AppRadii.circular(AppRadii.full),
        border: Border.all(color: colors.border),
      ),
      child: Text(
        'DRIVER',
        style: AppTypography.chipLabel.copyWith(color: colors.textPrimary),
      ),
    );
  }
}

/// The branded van from the design file (page 04, "Welcome / Van"), exported
/// at 4x its 95 by 48 frame.
const _vanAsset = 'assets/brand/trotxi-van.png';

/// "Ready for today's run": the road from the design file runs behind the
/// title, ending at a stop beside it, and the van drives up onto it when the
/// screen opens.
///
/// The road is the file's own path (312:58), not a lookalike: the frame is
/// 350 by 180, and the path and van are scaled with the card so the stop still
/// lands beside the title on a tablet.
///
/// The van drives in once and parks where the file draws it, then the card
/// idles on a slow loop: the van rises and settles on its suspension, a soft
/// light runs up the road to the stop, and the stop pulses once. The van does
/// not drive the whole road on each lap because the top half of the road runs
/// behind the title. With reduce motion on, nothing moves.
class _RouteHero extends StatefulWidget {
  const _RouteHero();

  @override
  State<_RouteHero> createState() => _RouteHeroState();
}

class _RouteHeroState extends State<_RouteHero> with TickerProviderStateMixin {
  late final AnimationController _drive = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  );

  /// One lap of the idle loop, started once the van has parked.
  late final AnimationController _idle = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 4200),
  );

  @override
  void initState() {
    super.initState();
    _drive.addStatusListener((status) {
      if (status == AnimationStatus.completed && !_reduceMotion) {
        _idle.repeat();
      }
    });
  }

  bool get _reduceMotion => MediaQuery.of(context).disableAnimations;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_reduceMotion) {
      _idle.stop();
      _idle.value = 0;
      _drive.value = 1;
    } else if (_drive.status == AnimationStatus.dismissed) {
      _drive.forward();
    } else if (_drive.isCompleted && !_idle.isAnimating) {
      _idle.repeat();
    }
  }

  @override
  void dispose() {
    _drive.dispose();
    _idle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return ClipRRect(
      borderRadius: AppRadii.circular(AppRadii.xl),
      child: Container(
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: AppRadii.circular(AppRadii.xl),
          border: Border.all(color: colors.border),
        ),
        child: AspectRatio(
          aspectRatio: _RoadGeometry.width / _RoadGeometry.height,
          child: LayoutBuilder(
            builder: (context, box) {
              final road = _RoadGeometry(box.biggest);
              return Stack(
                children: [
                  Positioned.fill(
                    child: CustomPaint(
                      painter: _RoadPainter(
                        road: road,
                        colors: colors,
                        lap: _idle,
                      ),
                    ),
                  ),
                  AnimatedBuilder(
                    animation: Listenable.merge([_drive, _idle]),
                    builder: (context, _) {
                      final pose = road.vanAt(
                        Curves.easeOutCubic.transform(_drive.value),
                      );
                      // Two slow breaths per lap, under a pixel at phone size.
                      final rise =
                          math.sin(_idle.value * 4 * math.pi).abs() *
                          0.9 *
                          road.scale;
                      return Positioned(
                        left: pose.bottomCentre.dx - pose.size.width / 2,
                        top: pose.bottomCentre.dy - pose.size.height - rise,
                        width: pose.size.width,
                        height: pose.size.height,
                        child: Transform.rotate(
                          angle: pose.angle,
                          alignment: Alignment.bottomCenter,
                          child: Image.asset(
                            _vanAsset,
                            fit: BoxFit.contain,
                            semanticLabel: 'Trotxi bus on its route',
                          ),
                        ),
                      );
                    },
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Where the van stands at a point along its drive.
class _VanPose {
  const _VanPose(this.bottomCentre, this.angle, this.size);

  final Offset bottomCentre;
  final double angle;
  final Size size;
}

/// The design's road, scaled from its 350 by 180 card to the card on screen.
class _RoadGeometry {
  _RoadGeometry(Size size)
    : scale = size.width / width,
      _sy = size.height / height {
    path = Path()
      ..moveTo(_x(3), _y(141))
      ..cubicTo(_x(73), _y(111), _x(127), _y(135), _x(171), _y(103))
      ..cubicTo(_x(221), _y(67), _x(265), _y(85), _x(309), _y(41))
      ..cubicTo(_x(333), _y(17), _x(353), _y(5), _x(395), _y(3));
    stop = Offset(_x(309), _y(41));
    _metric = path.computeMetrics().first;
    _parked = _distanceAtX(_parkedX * scale);
    stopDistance = _distanceAtX(stop.dx);
  }

  static const double width = 350;
  static const double height = 180;

  /// The file's van: 95 by 48, its middle at x 67.5 on the card.
  static const Size _van = Size(95, 48);
  static const double _parkedX = 67.5;

  final double scale;
  final double _sy;
  late final Path path;
  late final Offset stop;
  late final PathMetric _metric;
  late final double _parked;

  /// How far along the road the stop is.
  late final double stopDistance;

  /// How far along the road the parked van's nose is, where the light starts.
  double get lightStart => _parked + _van.width * scale / 2;

  /// A stretch of road, for the light that runs along it.
  Path segment(double from, double to) => _metric.extractPath(from, to);

  // The path was exported with a 3px stroke margin, 23 left of and 15 above
  // the card's origin.
  double _x(double svg) => (svg - 23) * scale;
  double _y(double svg) => (svg + 15) * _sy;

  double _distanceAtX(double x) {
    var low = 0.0, high = _metric.length;
    for (var i = 0; i < 30; i++) {
      final mid = (low + high) / 2;
      if (_metric.getTangentForOffset(mid)!.position.dx < x) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return low;
  }

  /// [progress] 0 is just off the card on the left, 1 is parked.
  _VanPose vanAt(double progress) {
    final size = _van * scale;
    final start = -size.width;
    final distance = progress * _parked;
    final tangent = _metric.getTangentForOffset(distance)!;
    // Before the road begins at the card's edge the van rolls in level.
    final x = progress == 0 ? start : tangent.position.dx;
    // The file seats the wheels just below the road's centre line.
    final bottom = Offset(x, tangent.position.dy + 6 * _sy);
    return _VanPose(bottom, -tangent.angle, size);
  }
}

class _RoadPainter extends CustomPainter {
  _RoadPainter({required this.road, required this.colors, required this.lap})
    : super(repaint: lap);

  final _RoadGeometry road;
  final AppColors colors;

  /// The idle loop: 0 to 0.7 the light runs to the stop, then the stop pulses.
  final Animation<double> lap;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = road.scale;
    canvas.drawPath(
      road.path,
      Paint()
        ..color = colors.action
        ..style = PaintingStyle.stroke
        ..strokeWidth = 6 * scale
        ..strokeCap = StrokeCap.round,
    );

    final t = lap.value;
    if (lap is AnimationController &&
        (lap as AnimationController).isAnimating) {
      if (t < 0.7) {
        // A short soft light, fading in at the van and out at the stop.
        final run = Curves.easeInOut.transform(t / 0.7);
        final length = 46 * scale;
        final head =
            road.lightStart + (road.stopDistance - road.lightStart) * run;
        final fade = math.sin(run * math.pi);
        canvas.drawPath(
          road.segment(math.max(road.lightStart, head - length), head),
          Paint()
            ..color = colors.surface.withValues(alpha: 0.55 * fade)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 3 * scale
            ..strokeCap = StrokeCap.round,
        );
      } else {
        final pulse = Curves.easeOut.transform((t - 0.7) / 0.3);
        canvas.drawCircle(
          road.stop,
          (8 + 10 * pulse) * scale,
          Paint()..color = colors.action.withValues(alpha: 0.28 * (1 - pulse)),
        );
      }
    }

    canvas.drawCircle(road.stop, 8 * scale, Paint()..color = colors.action);
    canvas.drawCircle(road.stop, 3 * scale, Paint()..color = colors.surface);
  }

  @override
  bool shouldRepaint(covariant _RoadPainter oldDelegate) =>
      oldDelegate.road.scale != road.scale ||
      oldDelegate.colors != colors ||
      oldDelegate.lap != lap;
}
