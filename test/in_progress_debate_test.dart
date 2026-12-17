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

  testWidgets('History summary counts unfinished debates by their estimate', (
    tester,
  ) async {
    await tester.pumpWidget(
      ChangeNotifierProvider(
        create: (_) => ThemeProvider(),
        child: MaterialApp(
          theme: AppTheme.dark(),
          home: Scaffold(
            body: HistorySummaryStrip(
              compact: true,
              records: [
                record(80),
                record(20, status: 'active'),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle(const Duration(seconds: 2));
    // Both debates count: Debates = 2, Avg score = 50.
    expect(find.text('2'), findsWidgets);
    expect(find.text('50'), findsWidgets);
  });
}
