import 'package:flutter/material.dart';

class AppThemeController extends ChangeNotifier {
  AppThemeController({ThemeMode initialMode = ThemeMode.system})
    : _themeMode = initialMode;

  ThemeMode _themeMode;

  ThemeMode get themeMode => _themeMode;

  void setThemeMode(ThemeMode themeMode) {
    if (_themeMode == themeMode) {
      return;
    }
    _themeMode = themeMode;
    notifyListeners();
  }

  void toggleDeviceAppearance(Brightness deviceBrightness) {
    setThemeMode(switch (_themeMode) {
      ThemeMode.light || ThemeMode.dark => ThemeMode.system,
      ThemeMode.system =>
        deviceBrightness == Brightness.dark ? ThemeMode.light : ThemeMode.dark,
    });
  }
}
