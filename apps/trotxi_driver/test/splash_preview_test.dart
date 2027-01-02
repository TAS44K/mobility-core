import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/Presentations/Onboarding/pages/first_launch_page.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';

Future<void> _loadPreviewFonts() async {
  final fonts = FontLoader('Poppins');
  for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
    fonts.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
  }
  await fonts.load();
}


void main() {
  const output = String.fromEnvironment('DESIGN_OUTPUT');
  for (final dark in [true, false]) {
    for (final entry in const {
      'phone': Size(390,844), 'wide': Size(844,390),
      'tablet': Size(834,1112), 'mount': Size(1194,834),
      'short': Size(320,568), 'fold': Size(670,690),
    }.entries) {
      testWidgets('splash ${entry.key} $dark', (t) async {
        t.view.devicePixelRatio = 1;
        t.view.physicalSize = entry.value;
        addTearDown(t.view.resetDevicePixelRatio);
        addTearDown(t.view.resetPhysicalSize);
        await _loadPreviewFonts();
        await t.pumpWidget(MaterialApp(
          theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
          home: const RepaintBoundary(key: ValueKey('preview'), child: DriverLaunchSplash()),
        ));
        await t.runAsync(() async {
          for (final image in t.widgetList<Image>(find.byType(Image))) {
            await precacheImage(image.image, t.element(find.byType(DriverLaunchSplash)));
          }
        });
        await t.pump(const Duration(milliseconds: 700));
        await t.pump();
        expect(t.takeException(), isNull);
        await expectLater(find.byKey(const ValueKey('preview')), matchesGoldenFile('$output/${entry.key}-${dark ? 'dark' : 'light'}.png'));
        await t.pumpWidget(const SizedBox());
      });
    }
  }
}