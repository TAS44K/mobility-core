import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/Presentations/Onboarding/pages/first_launch_page.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';

void main() {
  for (final dark in [true, false]) {
    final tone = dark ? 'dark' : 'light';
    for (final (size, layout) in const [
      (Size(320, 568), 'phone'),
      (Size(390, 844), 'phone'),
      (Size(844, 390), 'wide'),
      (Size(834, 1112), 'tablet'),
      (Size(1194, 834), 'mount'),
    ]) {
      testWidgets('Driver splash $tone $size', (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = size;
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        await tester.pumpWidget(
          MaterialApp(
            theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
            home: const DriverLaunchSplash(),
          ),
        );
        Finder asset(String name) => find.image(
          AssetImage('assets/brand/splash-$name-$tone.webp'),
        );
        expect(asset(layout), findsOneWidget);
        final van = tester.getRect(asset('van'));
        final caption = tester.getRect(find.text('Your Trotxi driver workspace.'));
        final label = tester.getRect(find.text('Preparing today’s assignments…'));
        expect(van.center.dx, closeTo(size.width / 2, 1));
        expect(van.top, greaterThan(caption.bottom));
        expect(van.bottom, lessThan(label.top));
        expect(label.bottom, lessThan(size.height));
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
