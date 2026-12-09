/// Whether the user allows anonymous diagnostics (Dash0 RUM).
///
/// On the web the choice is stored in localStorage under `lckhd_consent` by
/// the consent banner (`consent.js`). Native platforms always return true.
library;

export 'analytics_consent_stub.dart'
    if (dart.library.js_interop) 'analytics_consent_web.dart';
