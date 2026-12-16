import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gem_ore_struct_finder_mc/l10n/app_localizations.dart';
import 'package:gem_ore_struct_finder_mc/l10n/localization_delegates.dart';
import 'package:gem_ore_struct_finder_mc/widgets/results_map_view.dart';
import 'package:gem_ore_struct_finder_mc/models/ore_location.dart';
import 'package:gem_ore_struct_finder_mc/models/structure_location.dart';

void main() {
  group('ResultsMapView', () {
    Widget buildTestWidget({
      List<OreLocation> results = const [],
      List<StructureLocation> structureResults = const [],
      bool isDarkMode = false,
      double width = 400,
      double height = 400,
    }) {
      return MaterialApp(
        localizationsDelegates: appLocalizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: Scaffold(
          body: SizedBox(
            width: width,
            height: height,
            child: ResultsMapView(
              results: results,
              structureResults: structureResults,
              isDarkMode: isDarkMode,
            ),
          ),
        ),
      );
    }

    testWidgets('shows empty state when no results', (tester) async {
      await tester.pumpWidget(buildTestWidget());
      await tester.pumpAndSettle();

      // Should show "No results yet" text
      expect(find.textContaining('No results yet'), findsOneWidget);
    });

    testWidgets('renders map with ore results', (tester) async {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
        OreLocation(
          x: 50,
          y: -59,
          z: 100,
          chunkX: 3,
          chunkZ: 6,
          probability: 0.65,
          oreType: OreType.gold,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(results: ores));
      await tester.pumpAndSettle();

      // Should not show empty state
      expect(find.textContaining('No results yet'), findsNothing);
      // CustomPaint should be present (the map)
      expect(find.byType(CustomPaint), findsWidgets);
    });

    testWidgets('renders legend with ore types', (tester) async {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(results: ores));
      await tester.pumpAndSettle();

      // Legend should include ore type name
      expect(find.textContaining('diamond'), findsOneWidget);
    });

    testWidgets('renders legend with structures label when structures present',
        (tester) async {
      final structures = [
        StructureLocation(
          x: 100,
          y: 64,
          z: -200,
          chunkX: 6,
          chunkZ: -13,
          probability: 0.92,
          structureType: StructureType.village,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(structureResults: structures));
      await tester.pumpAndSettle();

      // Legend should show "Structures" label
      expect(find.textContaining('Structures'), findsOneWidget);
    });

    testWidgets('InteractiveViewer is present for zoom/pan', (tester) async {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(results: ores));
      await tester.pumpAndSettle();

      expect(find.byType(InteractiveViewer), findsOneWidget);
    });

    testWidgets('renders in dark mode without errors', (tester) async {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(
        results: ores,
        isDarkMode: true,
      ));
      await tester.pumpAndSettle();

      // Should render without throwing
      expect(find.byType(ResultsMapView), findsOneWidget);
    });

    testWidgets('GestureDetector is present for tap interaction',
        (tester) async {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
      ];

      await tester.pumpWidget(buildTestWidget(results: ores));
      await tester.pumpAndSettle();

      expect(find.byType(GestureDetector), findsWidgets);
    });

    group('tiny or zero size (Dash0 "Invalid argument(s): 0.0")', () {
      final ores = [
        OreLocation(
          x: 10,
          y: -59,
          z: 20,
          chunkX: 0,
          chunkZ: 1,
          probability: 0.85,
          oreType: OreType.diamond,
        ),
      ];

      /// Taps the single ore dot so the tooltip is shown. With one result the
      /// dot is drawn at the map padding offset (40, 40).
      Future<void> showTooltip(WidgetTester tester) async {
        final mapTopLeft = tester.getTopLeft(find.byType(InteractiveViewer));
        await tester.tapAt(mapTopLeft + const Offset(40, 40));
        await tester.pump();
        expect(find.textContaining('(10, -59, 20)'), findsOneWidget);
      }

      /// Runs [body] while recording every error reported to FlutterError.
      /// At tiny sizes the legend legitimately reports layout overflows, so
      /// tests only fail on the clamp ArgumentError that crashed production.
      Future<List<Object>> collectErrors(Future<void> Function() body) async {
        final errors = <Object>[];
        final previousOnError = FlutterError.onError;
        FlutterError.onError = (details) => errors.add(details.exception);
        try {
          await body();
        } finally {
          FlutterError.onError = previousOnError;
        }
        return errors;
      }

      for (final size in const [Size(0, 0), Size(1, 1), Size(100, 50)]) {
        testWidgets(
            'keeps tooltip without throwing when resized to '
            '${size.width}x${size.height}', (tester) async {
          await tester.pumpWidget(buildTestWidget(results: ores));
          await tester.pumpAndSettle();
          await showTooltip(tester);

          final errors = await collectErrors(() async {
            await tester.pumpWidget(buildTestWidget(
              results: ores,
              width: size.width,
              height: size.height,
            ));
            await tester.pump();
          });

          expect(errors.whereType<ArgumentError>(), isEmpty);
          expect(find.byType(ResultsMapView), findsOneWidget);
        });
      }

      testWidgets('builds without throwing at zero size', (tester) async {
        final errors = await collectErrors(() async {
          await tester.pumpWidget(buildTestWidget(
            results: ores,
            width: 0,
            height: 0,
          ));
          await tester.pump();
        });

        expect(errors.whereType<ArgumentError>(), isEmpty);
        expect(find.byType(ResultsMapView), findsOneWidget);
      });
    });
  });
}
