/** Decides which reminders to schedule. Pure, so it can be tested without a phone. */

export interface ReminderSettings {
  reviewReminder: { enabled: boolean; hour: number; minute: number };
  commit45Reminder: { enabled: boolean; hour: number; minute: number };
}

export interface ReminderData {
  generatedAt?: string;
  /** limit/remainingToday are missing when the server is older than the app. */
  reviews: { pendingDates: string[]; limit?: number; remainingToday?: number };
  commit45: {
    phase: 'upcoming' | 'live' | 'ended';
    day: number;
    totalDays: number;
    perDay: number;
    today: { entered: number; solved: number; done: boolean };
  };
}

export interface PlannedReminder {
  id: string;
  at: Date;
  title: string;
  body: string;
  screen: 'Revision' | 'Commit45';
}

const DAY_MS = 86_400_000;
const DAYS_AHEAD = 14;
// 1 Jan 2027, 00:00 IST
const COMMIT45_START = Date.UTC(2026, 11, 31, 18, 30);

export const commit45Day = (at: Date) => Math.floor((at.getTime() - COMMIT45_START) / DAY_MS) + 1;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Reminders for the next two weeks, from the latest data the phone has. Each
 * refresh replaces the whole plan, so finishing today's problems removes
 * tonight's reminder.
 */
export function planReminders(data: ReminderData, settings: ReminderSettings, now: Date): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  const times = (t: { hour: number; minute: number }) =>
    Array.from({ length: DAYS_AHEAD }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, t.hour, t.minute)).filter(
      (d) => d > now
    );

  if (settings.reviewReminder.enabled) {
    for (const at of times(settings.reviewReminder)) {
      // Reviews finished today only count against the day the data is from.
      const sameDay = !!data.generatedAt && new Date(data.generatedAt).toDateString() === at.toDateString();
      const cap = (sameDay ? data.reviews.remainingToday : undefined) ?? data.reviews.limit ?? Infinity;
      const due = Math.min(cap, data.reviews.pendingDates.filter((d) => new Date(d) <= at).length);
      if (due > 0) {
        out.push({
          id: `review-${at.getTime()}`,
          at,
          title: 'Reviews due',
          body: `${plural(due, 'problem')} ${due === 1 ? 'is' : 'are'} ready to review.`,
          screen: 'Revision',
        });
      }
    }
  }

  if (settings.commit45Reminder.enabled) {
    const { commit45 } = data;
    for (const at of times(settings.commit45Reminder)) {
      const day = commit45Day(at);
      if (day < 1 || day > commit45.totalDays) continue;
      const isKnownDay = commit45.phase === 'live' && day === commit45.day;
      if (isKnownDay && commit45.today.done) continue;
      const left = Math.max(commit45.perDay, commit45.today.entered) - commit45.today.solved;
      out.push({
        id: `commit45-${day}`,
        at,
        title: `Commit45 · Day ${day}`,
        body: isKnownDay
          ? `${plural(left, 'problem')} left today. Solve before midnight IST for 20 points each.`
          : "Have you solved today's problems? They're worth 20 points each until midnight IST.",
        screen: 'Commit45',
      });
    }
  }
  return out;
}
