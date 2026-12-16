import 'dart:js_interop';

@JS('localStorage')
external _Storage? get _storage;

extension type _Storage._(JSObject _) implements JSObject {
  external JSString? getItem(JSString key);
}

/// True only when the visitor accepted diagnostics in the consent banner.
/// Missing or unreadable storage counts as no consent. Never throws.
bool hasAnalyticsConsent() {
  try {
    return _storage?.getItem('lckhd_consent'.toJS)?.toDart == 'granted';
  } catch (_) {
    return false;
  }
}
