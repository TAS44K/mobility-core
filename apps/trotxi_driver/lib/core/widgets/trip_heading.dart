import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Poppins can omit the direction glyph. Use the bundled icon in trip titles.
class TripHeading extends StatelessWidget {
  const TripHeading({super.key, required this.run, required this.style});

  final DriverRun run;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    final time = CorridorTime.hhmm(run.scheduledAt);
    final stops = run.routeName.split(RegExp(r'\s*→\s*|\s+[-–]\s+'));
    if (stops.length != 2 || stops.any((stop) => stop.isEmpty)) {
      return Text('$time ${run.routeName}', style: style);
    }
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(text: '$time ${stops.first} '),
          WidgetSpan(
            alignment: PlaceholderAlignment.middle,
            child: Icon(
              Icons.arrow_forward_rounded,
              size: style.fontSize ?? 18,
              color: style.color,
            ),
          ),
          TextSpan(text: ' ${stops.last}'),
        ],
      ),
      style: style,
      semanticsLabel: '$time ${stops.first} to ${stops.last}',
    );
  }
}
