import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:livestar/main.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('livestar/browser/7');
  Map<String, Object?> state = {};
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    state = {
      'url': 'https://livestar-live-nitq.onrender.com/',
      'loading': false,
      'progress': 100,
      'canGoBack': false,
      'fullscreen': false,
      'error': null,
    };
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return call.method == 'state' ? state : null;
    });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, null);
  });

  Widget app({bool aiHostEnabled = defaultAiHostEnabled}) => LiveStarApp(
        aiHostEnabled: aiHostEnabled,
        browserBuilder: (key, parameters, onCreated) =>
            _FakeBrowser(key: key, onCreated: onCreated),
      );

  test('experimental host is disabled by default', () {
    expect(defaultAiHostEnabled, isFalse);
  });

  for (final language in ['ar', 'en']) {
    for (final width in [360.0, 430.0]) {
      testWidgets('website fills safe bounds without native bars in $language at $width', (tester) async {
        tester.binding.platformDispatcher.localeTestValue = Locale(language);
        addTearDown(tester.binding.platformDispatcher.clearLocaleTestValue);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(width, 800);
        tester.view.padding = const FakeViewPadding(top: 24, bottom: 20);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetPadding);
        await tester.pumpWidget(app());
        await tester.pumpAndSettle();

        final browser = find.byType(_FakeBrowser);
        expect(find.byType(AppBar), findsNothing);
        expect(find.byType(NavigationBar), findsNothing);
        expect(find.byType(NavigationDestination), findsNothing);
        expect(find.text('LiveStar'), findsNothing);
        expect(Directionality.of(tester.element(browser)), language == 'ar' ? TextDirection.rtl : TextDirection.ltr);
        expect(tester.getRect(browser), Rect.fromLTRB(0, 24, width, 780));
      });
    }
  }

  testWidgets('development opt-in does not restore removed native navigation', (tester) async {
    await tester.pumpWidget(app(aiHostEnabled: true));
    await tester.pumpAndSettle();
    expect(find.byType(AppBar), findsNothing);
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.text('ليان'), findsNothing);
    expect(find.text('Layan'), findsNothing);
    expect(calls.where((call) => call.method == 'navigate'), isEmpty);
  });

  testWidgets('network failure offers a retry and recreates the browser', (tester) async {
    state['error'] = 'network';
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('mobile-retry')), findsOneWidget);
    final firstCount = calls.where((call) => call.method == 'state').length;
    state['error'] = null;
    await tester.tap(find.byKey(const Key('mobile-retry')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('mobile-retry')), findsNothing);
    expect(calls.where((call) => call.method == 'state').length, greaterThan(firstCount));
  });

  testWidgets('system back returns through native website history', (tester) async {
    tester.binding.platformDispatcher.localeTestValue = const Locale('en');
    addTearDown(tester.binding.platformDispatcher.clearLocaleTestValue);
    state['url'] = 'https://livestar-live-nitq.onrender.com/profile';
    state['canGoBack'] = true;
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(calls.where((call) => call.method == 'back'), hasLength(1));
    expect(find.text('Leave the studio?'), findsNothing);
  });

  testWidgets('leaving a hosting page requires an explicit user decision', (tester) async {
    tester.binding.platformDispatcher.localeTestValue = const Locale('en');
    addTearDown(tester.binding.platformDispatcher.clearLocaleTestValue);
    state['url'] = 'https://livestar-live-nitq.onrender.com/go-live';
    state['canGoBack'] = true;
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Leave the studio?'), findsOneWidget);
    expect(calls.where((call) => call.method == 'back'), isEmpty);
    await tester.tap(find.text('Stay'));
    await tester.pumpAndSettle();
    expect(calls.where((call) => call.method == 'back'), isEmpty);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Leave'));
    await tester.pumpAndSettle();
    expect(calls.where((call) => call.method == 'back'), hasLength(1));
  });

  testWidgets('system back exits fullscreen video before asking to leave the studio', (tester) async {
    tester.binding.platformDispatcher.localeTestValue = const Locale('en');
    addTearDown(tester.binding.platformDispatcher.clearLocaleTestValue);
    state['url'] = 'https://livestar-live-nitq.onrender.com/go-live';
    state['fullscreen'] = true;
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(calls.where((call) => call.method == 'back'), hasLength(1));
    expect(find.text('Leave the studio?'), findsNothing);
  });
}

class _FakeBrowser extends StatefulWidget {
  const _FakeBrowser({super.key, required this.onCreated});
  final ValueChanged<int> onCreated;

  @override
  State<_FakeBrowser> createState() => _FakeBrowserState();
}

class _FakeBrowserState extends State<_FakeBrowser> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.onCreated(7);
    });
  }

  @override
  Widget build(BuildContext context) => const SizedBox.expand();
}
