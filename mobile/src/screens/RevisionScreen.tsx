import React, { useState } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  TouchableOpacity, 
  ActivityIndicator, 
  RefreshControl,
  Alert,
} from 'react-native';
import { api, deviceTimeZone } from '../services/api';
import { refreshReminders } from '../lib/notifications';
import { useApiData } from '../hooks/useApiData';
import { Button, ErrorState, StaleBanner } from '../components/ui';
import { theme } from '../config/theme';
import RatingModal, { Rating } from '../components/RatingModal';

type UpcomingBuckets = {
  today: any[];
  tomorrow: any[];
  thisWeek: any[];
  later: any[];
};

const EMPTY_UPCOMING: UpcomingBuckets = { today: [], tomorrow: [], thisWeek: [], later: [] };

const problemName = (p: { leetcodeNumber: number | null; title: string }) =>
  p.leetcodeNumber ? `#${p.leetcodeNumber} - ${p.title}` : p.title;

export default function RevisionScreen() {
  const due = useApiData<{ revisions: any[]; limit?: number; completedToday?: number; remainingToday?: number }>('/revisions/due');
  const later = useApiData<{ data: Partial<UpcomingBuckets> }>('/revisions/upcoming', { tz: deviceTimeZone() });
  const [showAll, setShowAll] = useState(false);
  const allDue = due.data?.revisions ?? [];
  // Most overdue first, up to today's limit, until "show more" is tapped.
  const dueRevisions = showAll ? allDue : allDue.slice(0, due.data?.remainingToday ?? allDue.length);
  const hidden = allDue.length - dueRevisions.length;
  const upcoming: UpcomingBuckets = { ...EMPTY_UPCOMING, ...(later.data?.data ?? {}) };
  const error = due.error ?? later.error;

  const [isCompletingId, setIsCompletingId] = useState<string | null>(null);
  // The due revision whose rating picker is open
  const [ratingTarget, setRatingTarget] = useState<any | null>(null);

  const refresh = () => {
    due.refresh();
    later.refresh();
  };

  const handleSelectRating = (rating: Rating) => {
    const target = ratingTarget;
    setRatingTarget(null);
    if (target) handleCompleteRevision(target.id, rating);
  };

  const handleCompleteRevision = async (id: string, rating: Rating) => {
    setIsCompletingId(id);
    try {
      await api.post(`/revisions/${id}/complete`, { rating });
      // Silent refresh to update lists (no blocking alert for smooth UX)
      await Promise.all([due.reload(), later.reload()]);
      refreshReminders().catch(() => {});
    } catch (error: any) {
      console.error('[Complete Revision Error]:', error);
      const apiMsg = error.response?.data?.message || 'Failed to complete revision.';
      Alert.alert('Error', apiMsg);
    } finally {
      setIsCompletingId(null);
    }
  };

  const renderDifficultyBadge = (difficulty: string | null) => {
    const diffColor = {
      EASY: theme.colors.success,
      MEDIUM: theme.colors.warning,
      HARD: theme.colors.danger,
    }[difficulty as 'EASY' | 'MEDIUM' | 'HARD'] || theme.colors.text;

    return (
      <Text style={[styles.difficultyText, { color: diffColor }]}>
        [{difficulty ?? 'UNRATED'}]
      </Text>
    );
  };

  const renderUpcomingList = (items: any[]) => {
    if (items.length === 0) {
      return (
        <View style={styles.emptyTimelineContainer}>
          <Text style={styles.emptyTimelineText}>No reviews scheduled</Text>
        </View>
      );
    }

    return items.map((item) => {
      const scheduledDate = new Date(item.scheduledFor).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });

      return (
        <View key={item.id} style={styles.upcomingCard}>
          <View style={styles.upcomingInfo}>
            <Text style={styles.upcomingTitle}>
              {problemName(item.problem)}
            </Text>
            <View style={styles.upcomingMetadata}>
              {renderDifficultyBadge(item.problem.difficulty)}
              <Text style={styles.upcomingIntervalText}>
                INTERVAL: {item.intervalDays}D
              </Text>
            </View>
          </View>
          <View style={styles.upcomingDateContainer}>
            <Text style={styles.upcomingDateLabel}>Due</Text>
            <Text style={styles.upcomingDateText}>{scheduledDate}</Text>
          </View>
        </View>
      );
    });
  };

  // A failed load is an error, never "all caught up".
  if (!due.data && error) return <ErrorState error={error} onRetry={refresh} />;

  if (!due.data) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        refreshControl={
          <RefreshControl
            refreshing={due.refreshing || later.refreshing}
            onRefresh={refresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
          />
        }
      >
        <StaleBanner error={error} savedAt={due.savedAt ?? later.savedAt} onRetry={refresh} />

        {/* Due Reviews Header */}
        <Text style={styles.sectionTitle}>Due for Review</Text>

        {allDue.length === 0 ? (
          <View style={styles.caughtUpCard}>
            <Text style={styles.caughtUpTitle}>🎉 All caught up!</Text>
            <Text style={styles.caughtUpSubtitle}>
              No problems are due for review right now.
            </Text>
          </View>
        ) : (
          dueRevisions.map((item) => {
            const isCompleting = isCompletingId === item.id;
            const isAnyCompleting = isCompletingId !== null;
            const scheduledDate = new Date(item.scheduledFor).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });

            return (
              <View key={item.id} style={styles.dueCard}>
                <View style={styles.dueHeader}>
                  <Text style={styles.dueProblemTitle}>
                    {problemName(item.problem)}
                  </Text>
                  {renderDifficultyBadge(item.problem.difficulty)}
                </View>

                <View style={styles.dueDetails}>
                  <Text style={styles.detailLabel}>
                    SCHEDULED: <Text style={styles.detailValue}>{scheduledDate}</Text>
                  </Text>
                  <Text style={styles.detailLabel}>
                    INTERVAL: <Text style={styles.detailValue}>{item.intervalDays} DAYS</Text>
                  </Text>
                </View>

                <TouchableOpacity
                  style={[
                    styles.completeButton,
                    (isCompleting || isAnyCompleting) && styles.disabledCompleteButton
                  ]}
                  onPress={() => setRatingTarget(item)}
                  disabled={isCompleting || isAnyCompleting}
                >
                  {isCompleting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.completeButtonText}>Complete Review  →</Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })
        )}

        {dueRevisions.length === 0 && hidden > 0 ? (
          <View style={styles.caughtUpCard}>
            <Text style={styles.caughtUpTitle}>Done for today</Text>
            <Text style={styles.caughtUpSubtitle}>
              You finished {due.data?.completedToday} of today's {due.data?.limit} reviews.
            </Text>
          </View>
        ) : null}
        {hidden > 0 ? (
          <Button title={`Show ${hidden} more`} kind="secondary" onPress={() => setShowAll(true)} />
        ) : showAll && allDue.length > (due.data?.remainingToday ?? allDue.length) ? (
          <Button title="Show fewer" kind="secondary" onPress={() => setShowAll(false)} />
        ) : null}

        {/* Upcoming Review Timeline */}
        <Text style={styles.sectionTitle}>Upcoming Schedule</Text>
        
        <Text style={styles.timelineHeader}>Later Today</Text>
        {renderUpcomingList(upcoming.today)}

        <Text style={styles.timelineHeader}>Tomorrow</Text>
        {renderUpcomingList(upcoming.tomorrow)}

        <Text style={styles.timelineHeader}>This Week</Text>
        {renderUpcomingList(upcoming.thisWeek)}

        <Text style={styles.timelineHeader}>Later</Text>
        {renderUpcomingList(upcoming.later)}
      </ScrollView>

      <RatingModal
        visible={ratingTarget !== null}
        title={ratingTarget ? problemName(ratingTarget.problem) : undefined}
        intervals={ratingTarget?.nextIntervals}
        onSelect={handleSelectRating}
        onCancel={() => setRatingTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
  },
  scrollContainer: {
    padding: theme.spacing.lg,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.md,
    fontWeight: theme.typography.fontWeights.bold,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.md,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  caughtUpCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  caughtUpTitle: {
    color: theme.colors.success,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: theme.typography.fontWeights.bold,
    marginBottom: theme.spacing.xs,
  },
  caughtUpSubtitle: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.xs,
    textAlign: 'center',
  },
  dueCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  dueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.md,
  },
  dueProblemTitle: {
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: theme.typography.fontWeights.bold,
    flex: 1,
    marginRight: theme.spacing.md,
  },
  difficultyText: {
    fontFamily: theme.fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  dueDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.lg,
    backgroundColor: theme.colors.surfaceSecondary,
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  detailLabel: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.mono,
    fontSize: 10,
  },
  detailValue: {
    color: theme.colors.text,
    fontFamily: theme.fonts.mono,
    fontWeight: theme.typography.fontWeights.semibold,
  },
  completeButton: {
    backgroundColor: theme.colors.primary,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.borderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
  },
  disabledCompleteButton: {
    backgroundColor: theme.colors.border,
    opacity: 0.6,
  },
  completeButtonText: {
    color: '#ffffff',
    fontFamily: theme.fonts.mono,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: theme.typography.fontWeights.bold,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  timelineHeader: {
    color: theme.colors.primary,
    fontFamily: theme.fonts.display,
    fontStyle: 'italic',
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: theme.typography.fontWeights.bold,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.outlineVariant,
    borderStyle: 'dashed',
    paddingBottom: 4,
  },
  emptyTimelineContainer: {
    backgroundColor: 'transparent',
    borderRadius: theme.borderRadius.sm,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
    marginBottom: theme.spacing.md,
  },
  emptyTimelineText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.xs,
    fontStyle: 'italic',
  },
  upcomingCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  upcomingInfo: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  upcomingTitle: {
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: theme.typography.fontWeights.semibold,
    marginBottom: 6,
  },
  upcomingMetadata: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  upcomingIntervalText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.mono,
    fontSize: 10,
    marginLeft: theme.spacing.md,
    fontWeight: theme.typography.fontWeights.medium,
  },
  upcomingDateContainer: {
    alignItems: 'flex-end',
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.border,
    paddingLeft: theme.spacing.md,
  },
  upcomingDateLabel: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.sans,
    fontSize: 9,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  upcomingDateText: {
    color: theme.colors.text,
    fontFamily: theme.fonts.mono,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: theme.typography.fontWeights.bold,
  },
});
