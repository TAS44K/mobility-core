import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_readiness_page.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_setup_page.dart';
late Object semantics;
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  semantics = WidgetsBinding.instance.ensureSemantics();
  await Firebase.initializeApp();
  runApp(MaterialApp(theme: AppTheme.darkTheme, home: Builder(builder: (context) => DeviceSetupPage(onStart: () => Navigator.push(context, MaterialPageRoute(builder: (_) => DeviceReadinessPage(onContinue: () {})))))));
}