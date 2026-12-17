import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:clashchat/core/app_theme.dart';
import 'package:clashchat/core/theme_provider.dart';
import 'package:clashchat/models/debate_mode.dart';
import 'package:clashchat/models/debate_record.dart';
import 'package:clashchat/ui/ui.dart';
import 'package:clashchat/widgets/history_summary_strip.dart';

DebateRecord record(int score, {String status = 'completed'}) => DebateRecord(
      id: 'd$score$status',
      topic: 'Topic',
      stance: 'For',
      score: score,
      isRanked: false,
      mode: DebateMode.casual,
      difficulty: 'Medium',
      pointsEarned: 0,
      rankAtTime: 'Newcomer',
      durationMinutes: 0,
      date: DateTime(2026, 1, 1),
      status: status,
    );

void main() {
  AppBackdrop.animationsEnabled = false;

  test('only auto-saved debates are in progress', () {
    expect(record(50).isInProgress, isFalse);
    expect(record(50, status: 'active').isInProgress, isTrue);
  });

  testWidgets('History summary ignores unscored in-progress debates',
      (tester) async {
    await tester.pumpWidget(ChangeNotifierProvider(
      create: (_) => ThemeProvider(),
      child: MaterialApp(
        theme: AppTheme.dark(),
        home: Scaffold(
          body: HistorySummaryStrip(
            compact: true,
            records: [record(80), record(20, status: 'active')],
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle(const Duration(seconds: 2));
    // One scored debate: Debates = 1, Avg score = 80 (the estimate of 20 is ignored).
    expect(find.text('80'), findsWidgets);
    expect(find.text('2'), findsNothing);
  });
}
