import 'dart:async';

import 'package:dash0_flutter_sdk/dash0_flutter_sdk.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:provider/provider.dart';
import 'l10n/app_localizations.dart';
import 'l10n/localization_delegates.dart';
import 'providers/app_settings.dart';
import 'providers/favorites_provider.dart';
import 'providers/monetization_config.dart';
import 'providers/pro_status_provider.dart';
import 'providers/search_history_provider.dart';
import 'theme/gamer_theme.dart';
import 'utils/analytics_consent.dart';
import 'utils/automated_browser.dart';
import 'utils/dash0_config.dart';
import 'utils/dash0_diagnostics.dart';
import 'utils/dash0_device.dart';
import 'utils/dash0_session_store.dart';
import 'utils/dash0_user.dart';
import 'widgets/ore_finder_screen.dart';

export 'widgets/ore_finder_screen.dart' show OreFinderScreen;

Future<void> main() async {
  // Binding, SDK init and runApp share one zone to avoid a zone mismatch.
  // The SDK installs the FlutterError and PlatformDispatcher handlers itself;
  // the zone callback only covers uncaught async errors.
  await runZonedGuarded(() async {
    WidgetsFlutterBinding.ensureInitialized();
    await _initializeOpenTelemetry();
    runApp(const GemOreStructFinderApp());
  }, (error, stack) => Dash0.reportError(error, stackTrace: stack));
}

/// Initializes the Dash0 SDK from `--dart-define` values. Does nothing when
/// the endpoint or the auth token is missing, so local and test builds send
/// no telemetry. Session replay, profiling, HTTP overrides and trace header
/// propagation are intentionally not enabled: the app has no backend and
/// handles user input such as world seeds.
Future<void> _initializeOpenTelemetry() async {
  final diagnostics = Dash0Diagnostics.instance;
  diagnostics.initRan = true;
  try {
    const otlpEndpoint = String.fromEnvironment(
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      defaultValue: '',
    );
    const otlpHeaders = String.fromEnvironment(
      'OTEL_EXPORTER_OTLP_HEADERS',
      defaultValue: '',
    );
    final headers = parseOtlpHeaders(otlpHeaders);
    final authToken = extractBearerToken(headers);
    diagnostics.recordConfig(
      endpoint: otlpEndpoint.isEmpty
          ? null
          : normalizeOtlpEndpoint(otlpEndpoint),
      authToken: authToken,
      dataset: extractDash0Dataset(headers),
      environment: null,
      serviceName: null,
      serviceVersion: null,
      instrumentations: dash0Instrumentations.map((i) => i.name),
      compression: Dash0Compression.gzip.name,
    );
    if (otlpEndpoint.isEmpty || authToken == null) {
      diagnostics.recordBranch('no endpoint or token');
      debugPrint('Dash0: no OTLP endpoint or auth token, telemetry disabled');
      return;
    }

    // On the web, telemetry starts only after the visitor accepted it in the
    // consent banner (localStorage key lckhd_consent). Native apps always
    // return true.
    if (!hasAnalyticsConsent()) {
      diagnostics.recordBranch('no consent');
      debugPrint('Dash0: no analytics consent, telemetry disabled');
      return;
    }

    // Headless and WebDriver-controlled browsers start with empty storage on
    // every run, so each run would become a new RUM session.
    const recordAutomatedFlag = String.fromEnvironment(
      'DASH0_RECORD_AUTOMATED_BROWSERS',
      defaultValue: '',
    );
    if (!shouldRecordDash0Telemetry(
      automatedBrowser: isAutomatedBrowser(),
      recordAutomatedFlag: recordAutomatedFlag,
    )) {
      diagnostics.recordBranch('automated browser');
      debugPrint('Dash0: automated browser detected, telemetry disabled');
      return;
    }

    final automated = isAutomatedBrowser();
    final environment = currentDash0Environment();
    String? serviceVersion;
    try {
      final info = await PackageInfo.fromPlatform();
      serviceVersion = resolveDash0ServiceVersion(
        info.version,
        info.buildNumber,
      );
    } catch (_) {
      // The version is optional.
    }

    final serviceName = resolveDash0ServiceName(
      'minecraft-finder',
      environment,
    );
    diagnostics.recordConfig(
      endpoint: normalizeOtlpEndpoint(otlpEndpoint),
      authToken: authToken,
      dataset: extractDash0Dataset(headers),
      environment: environment,
      serviceName: serviceName,
      serviceVersion: serviceVersion,
      instrumentations: dash0Instrumentations.map((i) => i.name),
      compression: Dash0Compression.gzip.name,
    );
    await Dash0.init(
      Dash0Options(
        serviceName: serviceName,
        serviceVersion: serviceVersion,
        // Native apps have no browser user agent, so the SDK builds one.
        syntheticUserAgent: !kIsWeb,
        // Device model and OS version for the synthetic user agent.
        resourceAttributes: await loadDash0DeviceAttributes(),
        endpoint: Dash0Endpoint(
          url: normalizeOtlpEndpoint(otlpEndpoint),
          authToken: authToken,
          dataset: extractDash0Dataset(headers),
        ),
        debug: kDebugMode || dash0SdkDebug,
        environment: environment,
        enabledInstrumentations: dash0Instrumentations,
        compression: Dash0Compression.gzip,
      ),
      // Persist the session id so reloads and resumes keep the same RUM
      // session instead of starting a new one each time.
      sessionStore: Dash0SessionStore(),
    );
    // Stable anonymous id (random, no personal data) so events of one browser
    // profile or installation can be grouped across sessions.
    await identifyAnonymousDash0User();
    // Only reached for automated browsers when DASH0_RECORD_AUTOMATED_BROWSERS
    // is set. Tag them so dashboards can exclude them.
    if (automated) tagAutomatedDash0Session();
    diagnostics.recordBranch('initialized');
    debugPrint('Dash0: initialized, serviceVersion=$serviceVersion');
  } catch (e) {
    diagnostics.recordBranch('init failed: $e', error: e);
    // Telemetry must never prevent the app from starting.
    debugPrint('Failed to initialize Dash0: $e');
  }
}

class GemOreStructFinderApp extends StatelessWidget {
  const GemOreStructFinderApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => AppSettings()),
        ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ChangeNotifierProvider(create: (_) => SearchHistoryProvider()),
        ChangeNotifierProvider(create: (_) => MonetizationConfig()),
        ChangeNotifierProxyProvider<MonetizationConfig, ProStatusProvider>(
          create: (context) => ProStatusProvider(
            monetizationEnabled: context.read<MonetizationConfig>().isEnabled,
          ),
          update: (_, monetization, proStatus) {
            proStatus!.updateMonetization(monetization.isEnabled);
            return proStatus;
          },
        ),
      ],
      child: Consumer<AppSettings>(
        builder: (context, settings, _) {
          return MaterialApp(
            title:
                'Gem, Ore & Struct Finder for MC - Find Diamonds, Gold, Netherite & More',
            debugShowCheckedModeBanner: false,
            navigatorObservers: [Dash0.navigatorObserver],
            themeMode: settings.themeMode,
            theme: GamerTheme.buildLight(),
            darkTheme: GamerTheme.buildDark(),
            localizationsDelegates: appLocalizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            locale: settings.locale,
            home: OreFinderScreen(
              onThemeToggle: settings.toggleTheme,
              isDarkMode: settings.isDarkMode,
              onLocaleChanged: settings.setLocale,
              currentLocale: settings.locale,
            ),
          );
        },
      ),
    );
  }
}
