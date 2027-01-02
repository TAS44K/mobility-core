import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import '../Home/widgets/Tabs/standby_page.dart';

/// Searches can start a new route request without losing the rider's areas.
class RouteInterestPage extends StatelessWidget {
  const RouteInterestPage({
    super.key,
    required this.client,
    this.origin = '',
    this.destination = '',
  });

  final CommuterApi client;
  final String origin, destination;

  @override
  Widget build(BuildContext context) => StandbyPage(
    client: client,
    initialRouteRequest: (origin: origin, destination: destination),
  );
}
