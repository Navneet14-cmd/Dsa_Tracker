/** Logic in the phone app that doesn't need a phone. */
import { commit45Day, planReminders, ReminderData } from '../src/lib/reminders';
import { normalizeServerUrl } from '../src/lib/serverUrl';

const settings = { reviewReminder: { enabled: true, hour: 9, minute: 0 }, commit45Reminder: { enabled: true, hour: 20, minute: 30 } };
const local = (day: number, h: number, m = 0) => new Date(2027, 0, day, h, m);
const data = (o: { done?: boolean; solved?: number; pending?: Date[]; day?: number; phase?: 'live' | 'ended' } = {}): ReminderData => ({
  reviews: { pendingDates: (o.pending ?? []).map((d) => d.toISOString()) },
  commit45: { phase: o.phase ?? 'live', day: o.day ?? commit45Day(local(3, 20, 30)), totalDays: 45, perDay: 4, today: { entered: 4, solved: o.solved ?? 0, done: o.done ?? false } },
});

describe('reminders', () => {
  it('turns challenge days over at 00:00 IST, like the server', () => {
    const days = ['2026-12-31T18:29:59Z', '2026-12-31T18:30:00Z', '2027-02-14T18:29:59Z', '2027-02-14T18:30:00Z'].map((t) => commit45Day(new Date(t)));
    expect(days).toEqual([0, 1, 45, 46]);
  });
  it('only reminds about reviews that will be due by then', () => {
    const plan = planReminders(data({ pending: [local(3, 8), local(5, 7)] }), { ...settings, commit45Reminder: { ...settings.commit45Reminder, enabled: false } }, local(3, 10));
    expect(plan[0]).toMatchObject({ at: local(4, 9), body: '1 problem is ready to review.', screen: 'Revision' });
    expect(plan[1].body).toBe('2 problems are ready to review.');
    expect(planReminders(data(), settings, local(3, 10)).some((r) => r.screen === 'Revision')).toBe(false);
  });
  it('uses the daily limit, not the backlog', () => {
    const backlog = { ...data({ pending: Array.from({ length: 12 }, () => local(1, 8)) }), generatedAt: local(3, 7).toISOString() };
    const bodies = (reviews: object) =>
      planReminders({ ...backlog, reviews: { ...backlog.reviews, ...reviews } }, settings, local(3, 7)).filter((r) => r.screen === 'Revision').map((r) => r.body);
    expect(bodies({ limit: 5, remainingToday: 2 }).slice(0, 2)).toEqual(['2 problems are ready to review.', '5 problems are ready to review.']);
    expect(bodies({ limit: 5, remainingToday: 0 })).toHaveLength(13); // today's is dropped
    expect(bodies({})[0]).toMatch(/^12 /); // older server without a limit
  });
  it("drops tonight's Commit45 reminder once today is done, and keeps tomorrow's", () => {
    const open = planReminders(data({ solved: 1 }), settings, local(3, 10));
    expect(open[0]).toMatchObject({ at: local(3, 20, 30), screen: 'Commit45' });
    expect(open[0].body).toMatch(/^3 problems left today/);
    expect(planReminders(data({ solved: 4, done: true }), settings, local(3, 10))[0].at).toEqual(local(4, 20, 30));
  });
  it('stops after the challenge, in the past, and when switched off', () => {
    expect(planReminders(data({ phase: 'ended', day: 45 }), settings, new Date(2027, 1, 20))).toEqual([]);
    expect(planReminders(data(), settings, local(3, 21)).every((r) => r.at > local(3, 21))).toBe(true);
    const off = { reviewReminder: { ...settings.reviewReminder, enabled: false }, commit45Reminder: { ...settings.commit45Reminder, enabled: false } };
    expect(planReminders(data({ pending: [local(1, 1)] }), off, local(3, 10))).toEqual([]);
  });
});

describe('server address', () => {
  it('accepts what people type and rejects the rest', () => {
    expect(normalizeServerUrl(' 100.101.102.103:3000/ ')).toBe('http://100.101.102.103:3000');
    expect(normalizeServerUrl('https://laptop.tail1234.ts.net')).toBe('https://laptop.tail1234.ts.net');
    expect(normalizeServerUrl('my-laptop:3000')).toBe('http://my-laptop:3000');
    for (const bad of ['', '   ', 'not a url', 'http://']) expect(normalizeServerUrl(bad)).toBeNull();
  });
});
