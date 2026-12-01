import 'dart:math';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gem_ore_struct_finder_mc/utils/dash0_user.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  group('anonymous user id', () {
    test('generates a version 4 UUID', () {
      final id = generateAnonymousUserId(Random(1));
      expect(isValidAnonymousUserId(id), isTrue);
      expect(generateAnonymousUserId(Random(1)), id);
      expect(generateAnonymousUserId(Random(2)), isNot(id));
    });

    test('rejects malformed ids', () {
      expect(isValidAnonymousUserId(null), isFalse);
      expect(isValidAnonymousUserId('user@example.com'), isFalse);
    });

    test('is created once and then reused', () async {
      final first = await loadOrCreateAnonymousUserId();
      final second = await loadOrCreateAnonymousUserId();
      expect(second, first);
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString(dash0AnonymousUserIdKey), first);
    });

    test('replaces a malformed stored value', () async {
      SharedPreferences.setMockInitialValues({dash0AnonymousUserIdKey: 'x'});
      final id = await loadOrCreateAnonymousUserId();
      expect(isValidAnonymousUserId(id), isTrue);
    });

    test('falls back to an in-memory id when storage fails', () async {
      final id = await loadOrCreateAnonymousUserId(
        loader: () => Future<SharedPreferences>.error('boom'),
      );
      expect(isValidAnonymousUserId(id), isTrue);
    });

    test('identify passes the stored id to the SDK', () async {
      String? identified;
      final id = await identifyAnonymousDash0User(
        identify: (v) => identified = v,
      );
      expect(identified, id);
    });

    test('identify never throws', () async {
      final id = await identifyAnonymousDash0User(
        identify: (_) => throw StateError('sdk'),
      );
      expect(id, isNull);
    });
  });

  group('automated session tag', () {
    test('sets app.automated', () {
      final attrs = <String, Object?>{};
      tagAutomatedDash0Session(addAttribute: (n, v) => attrs[n] = v);
      expect(attrs, {dash0AutomatedAttribute: true});
    });
  });

  group('tap target', () {
    Widget host(Widget child) => Directionality(
      textDirection: TextDirection.ltr,
      child: Center(child: child),
    );

    testWidgets('innermost target wins for one pointer', (tester) async {
      final recorded = <String>[];
      await tester.pumpWidget(
        host(
          Listener(
            onPointerDown: (e) => recordDash0TapTarget(
              'outer',
              e,
              addAttribute: (n, v) => recorded.add('$v'),
            ),
            child: Listener(
              onPointerDown: (e) => recordDash0TapTarget(
                'inner',
                e,
                addAttribute: (n, v) => recorded.add('$v'),
              ),
              child: const ColoredBox(
                color: Color(0xFF000000),
                child: SizedBox(width: 100, height: 100),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.byType(ColoredBox));
      expect(recorded, ['inner']);
    });

    testWidgets('Dash0TapTarget keeps taps working without the SDK', (
      tester,
    ) async {
      var taps = 0;
      await tester.pumpWidget(
        host(
          Dash0TapTarget(
            name: 'x',
            child: GestureDetector(
              onTap: () => taps++,
              child: const ColoredBox(
                color: Color(0xFF000000),
                child: SizedBox(width: 100, height: 100),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.byType(ColoredBox));
      expect(taps, 1);
    });

    test(
      'clearDash0TapTarget removes the attribute after the current event',
      () async {
        final removed = <String>[];
        clearDash0TapTarget(removeAttribute: removed.add);
        expect(removed, isEmpty);
        await Future<void>.delayed(Duration.zero);
        expect(removed, [dash0TapTargetAttribute]);
      },
    );
  });
}
