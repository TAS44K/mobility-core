import 'package:flutter/widgets.dart';
import 'package:trotxi_client/mobile_design.dart';

export 'package:trotxi_client/mobile_design.dart' show AppSpacing;

/// Horizontal gutter for pages, independent of card padding.
class AppPageInsets extends EdgeInsets {
  const AppPageInsets({double top = 20, double bottom = 32})
    : super.fromLTRB(AppSpacing.phoneEdge, top, AppSpacing.phoneEdge, bottom);
}
