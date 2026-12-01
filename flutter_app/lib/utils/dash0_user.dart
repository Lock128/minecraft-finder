/// Anonymous user identity and tap target tagging for Dash0.
///
/// The app has no accounts. A random id is stored on the device so events of
/// the same installation or browser profile can be grouped across sessions.
/// The id carries no personal data.
library;

import 'dart:async';
import 'dart:math';

import 'package:dash0_flutter_sdk/dash0_flutter_sdk.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Preferences key of the anonymous user id.
const String dash0AnonymousUserIdKey = 'dash0_anonymous_user_id';

/// Signal attribute that names the widget the last tap started on. The SDK
/// only reports the render object type in `app.rage_click`, which is
/// `RenderPointerListener` or similar on every screen.
const String dash0TapTargetAttribute = 'app.tap_target';

/// Signal attribute set on telemetry from automated browsers.
const String dash0AutomatedAttribute = 'app.automated';

final RegExp _uuidV4 = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
);

/// True when [value] looks like an id made by [generateAnonymousUserId].
bool isValidAnonymousUserId(String? value) =>
    value != null && _uuidV4.hasMatch(value);

/// Creates a random version 4 UUID.
String generateAnonymousUserId([Random? random]) {
  final rng = random ?? Random.secure();
  final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
      '${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

/// Returns the stored anonymous id, creating and storing one when missing or
/// malformed. When storage fails a fresh id is returned for this run only.
Future<String> loadOrCreateAnonymousUserId({
  Future<SharedPreferences> Function()? loader,
  Random? random,
}) async {
  try {
    final prefs = await (loader ?? SharedPreferences.getInstance)();
    final stored = prefs.getString(dash0AnonymousUserIdKey);
    if (isValidAnonymousUserId(stored)) return stored!;
    final id = generateAnonymousUserId(random);
    await prefs.setString(dash0AnonymousUserIdKey, id);
    return id;
  } catch (e) {
    debugPrint('Dash0: anonymous user id storage failed: $e');
    return generateAnonymousUserId(random);
  }
}

/// Identifies the Dash0 session with the anonymous id. Never throws.
Future<String?> identifyAnonymousDash0User({
  Future<SharedPreferences> Function()? loader,
  void Function(String id)? identify,
}) async {
  try {
    final id = await loadOrCreateAnonymousUserId(loader: loader);
    (identify ?? (v) => Dash0.identify(v))(id);
    return id;
  } catch (e) {
    debugPrint('Dash0: identify failed: $e');
    return null;
  }
}

/// Marks all following telemetry as coming from an automated browser. Never
/// throws.
void tagAutomatedDash0Session({
  void Function(String name, Object? value)? addAttribute,
}) {
  try {
    (addAttribute ?? Dash0.addSignalAttribute)(dash0AutomatedAttribute, true);
  } catch (e) {
    debugPrint('Dash0: tagging automated session failed: $e');
  }
}

int? _lastTaggedPointer;

/// Records [name] as the tap target for the pointer of [event]. The innermost
/// [Dash0TapTarget] sees the event first and wins; outer ones skip it.
void recordDash0TapTarget(
  String name,
  PointerDownEvent event, {
  void Function(String name, Object? value)? addAttribute,
}) {
  if (_lastTaggedPointer == event.pointer) return;
  _lastTaggedPointer = event.pointer;
  try {
    (addAttribute ?? Dash0.addSignalAttribute)(dash0TapTargetAttribute, name);
  } catch (_) {
    // Telemetry must never break input handling.
  }
}

/// Removes the tap target attribute once the pointer is released. The SDK keeps
/// signal attributes until they are removed, and its rage click detector reads
/// them synchronously while handling the pointer up, so the removal is
/// deferred to a microtask.
void clearDash0TapTarget({void Function(String name)? removeAttribute}) {
  scheduleMicrotask(() {
    try {
      (removeAttribute ?? Dash0.removeSignalAttribute)(dash0TapTargetAttribute);
    } catch (_) {
      // Telemetry must never break input handling.
    }
  });
}

/// Names the area below it for Dash0 rage click events. Does not take part in
/// hit testing and does not change layout.
class Dash0TapTarget extends StatelessWidget {
  const Dash0TapTarget({super.key, required this.name, required this.child});

  final String name;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (event) => recordDash0TapTarget(name, event),
      onPointerUp: (_) => clearDash0TapTarget(),
      onPointerCancel: (_) => clearDash0TapTarget(),
      child: child,
    );
  }
}
