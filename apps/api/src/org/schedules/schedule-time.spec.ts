import { datesBetween, describeRecurrence, localHhmm, occurrenceInstants, openingStatus, registrationOpen, serviceStatus, type DayHours } from './schedule-time';

const NY = 'America/New_York';
const at = (iso: string) => new Date(iso);

/** Mon–Fri 08:00–17:00, Wed with a lunch break, Sat closed, Sun 08:00–12:00. */
const WEEK: DayHours[] = [
  { day: 0, mode: 'open', periods: [{ open: '08:00', close: '12:00' }] },
  { day: 1, mode: 'open', periods: [{ open: '08:00', close: '17:00' }] },
  { day: 2, mode: 'open', periods: [{ open: '08:00', close: '17:00' }] },
  { day: 3, mode: 'open', periods: [{ open: '08:00', close: '12:00' }, { open: '14:00', close: '17:00' }] },
  { day: 4, mode: 'open', periods: [{ open: '08:00', close: '17:00' }] },
  { day: 5, mode: 'open', periods: [{ open: '08:00', close: '16:00' }] },
  { day: 6, mode: 'closed', periods: [] },
];

describe('recurrence', () => {
  it('weekly on Sundays, from the start date, until the end date', () => {
    const r = { type: 'weekly' as const, weekdays: [0], endDate: '2026-12-20' };
    expect(datesBetween(r, '2026-11-29', '2026-11-01', '2027-01-31')).toEqual(['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20']);
  });

  it('every two weeks keeps the week parity of the start date', () => {
    const r = { type: 'biweekly' as const, weekdays: [2] };
    expect(datesBetween(r, '2026-12-01', '2026-12-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-15', '2026-12-29']);
  });

  it('selected weekdays, daily, yearly and custom intervals', () => {
    expect(datesBetween({ type: 'weekdays', weekdays: [2, 4] }, '2026-12-01', '2026-12-01', '2026-12-07')).toEqual(['2026-12-01', '2026-12-03']);
    expect(datesBetween({ type: 'daily' }, '2026-12-30', '2026-12-30', '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(datesBetween({ type: 'yearly' }, '2024-02-29', '2024-01-01', '2025-12-31')).toEqual(['2024-02-29']);
    expect(datesBetween({ type: 'yearly' }, '2024-02-29', '2027-06-01', '2028-06-01')).toEqual(['2028-02-29']);
    expect(datesBetween({ type: 'custom', interval: 3, unit: 'day' }, '2026-12-01', '2026-12-01', '2026-12-10')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10']);
    expect(datesBetween({ type: 'once' }, '2026-12-05', '2026-12-01', '2026-12-31')).toEqual(['2026-12-05']);
  });

  it('monthly on the same day, and on the 2nd / last weekday', () => {
    expect(datesBetween({ type: 'monthly', monthlyMode: 'day' }, '2026-01-31', '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    // 2nd Tuesday
    expect(datesBetween({ type: 'monthly', monthlyMode: 'nth' }, '2026-12-08', '2026-12-01', '2027-02-28')).toEqual(['2026-12-08', '2027-01-12', '2027-02-09']);
    // last Thursday (Dec 31, 2026 is the 5th → "last")
    expect(datesBetween({ type: 'monthly', monthlyMode: 'nth' }, '2026-12-31', '2026-12-01', '2027-02-28')).toEqual(['2026-12-31', '2027-01-28', '2027-02-25']);
  });

  it('describes recurrences in plain words', () => {
    expect(describeRecurrence({ type: 'weekly', weekdays: [0] }, '2026-11-29')).toBe('Every Sunday');
    expect(describeRecurrence({ type: 'biweekly', weekdays: [2, 4] }, '2026-12-01')).toBe('Every other Tue, Thu');
    expect(describeRecurrence({ type: 'monthly', monthlyMode: 'nth' }, '2026-12-08')).toBe('Monthly on the 2nd Tuesday');
  });
});

describe('time zones', () => {
  it('keeps 9:00 AM local time across the daylight saving change', () => {
    const before = occurrenceInstants('2026-10-25', '09:00', '11:30', NY);
    const after = occurrenceInstants('2026-11-08', '09:00', '11:30', NY);
    expect(before.startsAt.toISOString()).toBe('2026-10-25T13:00:00.000Z');
    expect(after.startsAt.toISOString()).toBe('2026-11-08T14:00:00.000Z');
    expect(localHhmm(after.startsAt, NY)).toBe('09:00');
  });

  it('a service ending at or before its start continues past midnight', () => {
    const o = occurrenceInstants('2026-12-31', '22:00', '01:00', NY);
    expect(o.overnight).toBe(true);
    expect(o.endsAt.getTime() - o.startsAt.getTime()).toBe(3 * 3600_000);
  });

  it('organizations in other countries use their own zone', () => {
    const paris = occurrenceInstants('2026-12-06', '10:00', '11:00', 'Europe/Paris');
    expect(paris.startsAt.toISOString()).toBe('2026-12-06T09:00:00.000Z');
  });
});

describe('opening status', () => {
  const soon = { opening: 30, closing: 30 };

  it('is "Hours Not Available" (never "Closed") when nothing is configured', () => {
    expect(openingStatus(at('2026-12-01T15:00:00Z'), NY, null, [], soon).state).toBe('unavailable');
    expect(openingStatus(at('2026-12-01T15:00:00Z'), NY, [], [], soon).state).toBe('unavailable');
  });

  it('open now with the closing time; closing soon in the last 30 minutes', () => {
    // Tuesday Dec 1, 2026 10:00 New York
    const s = openingStatus(at('2026-12-01T15:00:00Z'), NY, WEEK, [], soon);
    expect(s.state).toBe('open');
    expect(s.closesAt).toBe('2026-12-01T22:00:00.000Z');
    expect(openingStatus(at('2026-12-01T21:40:00Z'), NY, WEEK, [], soon)).toMatchObject({ state: 'closing_soon', minutes: 20 });
  });

  it('multiple periods: closed at lunch, opening soon before the afternoon', () => {
    // Wednesday Dec 2 12:30 → closed, opens 14:00; 13:45 → opening soon (15 min)
    expect(openingStatus(at('2026-12-02T17:30:00Z'), NY, WEEK, [], soon)).toMatchObject({ state: 'closed', opensAt: '2026-12-02T19:00:00.000Z' });
    expect(openingStatus(at('2026-12-02T18:45:00Z'), NY, WEEK, [], soon)).toMatchObject({ state: 'opening_soon', minutes: 15 });
  });

  it('closed on Saturday, opens Sunday 8:00', () => {
    const s = openingStatus(at('2026-12-05T17:00:00Z'), NY, WEEK, [], soon);
    expect(s.state).toBe('closed');
    expect(s.opensAt).toBe('2026-12-06T13:00:00.000Z');
  });

  it('overnight periods and 24 hours', () => {
    const night: DayHours[] = [{ day: 5, mode: 'open', periods: [{ open: '20:00', close: '02:00' }] }];
    // Saturday 1:00 AM local (Friday's period)
    expect(openingStatus(at('2026-12-05T06:00:00Z'), NY, night, [], soon).state).toBe('open');
    const allWeek: DayHours[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, mode: '24h' as const, periods: [] }));
    expect(openingStatus(at('2026-12-02T08:00:00Z'), NY, allWeek, [], soon).state).toBe('open_24h');
  });

  it('appointment only', () => {
    const appt: DayHours[] = [{ day: 2, mode: 'appointment', periods: [] }];
    expect(openingStatus(at('2026-12-01T15:00:00Z'), NY, appt, [], soon).state).toBe('appointment');
  });

  it('temporary closures override the hours, and normal hours come back after', () => {
    const closure = { closed: true, startsAt: at('2026-12-01T05:00:00Z'), endsAt: at('2026-12-02T05:00:00Z'), title: 'Maintenance', publicNote: 'Back tomorrow' };
    const during = openingStatus(at('2026-12-01T15:00:00Z'), NY, WEEK, [closure], soon);
    expect(during.state).toBe('temporarily_closed');
    expect(during.opensAt).toBe('2026-12-02T13:00:00.000Z');
    expect(during.closure?.title).toBe('Maintenance');
    expect(openingStatus(at('2026-12-02T15:00:00Z'), NY, WEEK, [closure], soon).state).toBe('open');
  });

  it('special hours replace the regular hours of the day', () => {
    const special = { closed: false, startsAt: at('2026-12-24T05:00:00Z'), endsAt: at('2026-12-25T05:00:00Z'), periods: [{ open: '09:00', close: '12:00' }] };
    expect(openingStatus(at('2026-12-24T18:00:00Z'), NY, WEEK, [special], soon).state).toBe('closed'); // 13:00 local
    expect(openingStatus(at('2026-12-24T15:00:00Z'), NY, WEEK, [special], soon).state).toBe('open'); // 10:00 local
  });
});

describe('service status (independent from opening hours)', () => {
  const occ = { startsAt: at('2026-12-06T14:00:00Z'), endsAt: at('2026-12-06T16:30:00Z'), status: 'scheduled' };
  it('upcoming → starting soon → in progress → ending soon → completed', () => {
    expect(serviceStatus(at('2026-12-06T10:00:00Z'), occ, null).state).toBe('upcoming');
    expect(serviceStatus(at('2026-12-06T13:35:00Z'), occ, null)).toEqual({ state: 'starting_soon', minutes: 25 });
    expect(serviceStatus(at('2026-12-06T15:00:00Z'), occ, null)).toEqual({ state: 'in_progress', minutes: 90 });
    expect(serviceStatus(at('2026-12-06T16:20:00Z'), occ, null)).toEqual({ state: 'ending_soon', minutes: 10 });
    expect(serviceStatus(at('2026-12-06T17:00:00Z'), occ, null).state).toBe('completed');
  });

  it('cancelled, postponed and rescheduled', () => {
    expect(serviceStatus(at('2026-12-06T10:00:00Z'), { ...occ, status: 'cancelled' }, null).state).toBe('cancelled');
    expect(serviceStatus(at('2026-12-06T10:00:00Z'), { ...occ, status: 'postponed' }, null).state).toBe('postponed');
    expect(serviceStatus(at('2026-12-05T10:00:00Z'), { ...occ, status: 'rescheduled' }, null).state).toBe('rescheduled');
  });

  it('registration open / closed', () => {
    const reg = { mode: 'required' as const, opensHoursBefore: 48, closesMinutesBefore: 60 };
    expect(serviceStatus(at('2026-12-03T10:00:00Z'), occ, reg).state).toBe('upcoming');
    expect(serviceStatus(at('2026-12-05T10:00:00Z'), occ, reg).state).toBe('registration_open');
    expect(serviceStatus(at('2026-12-06T13:10:00Z'), occ, reg).state).toBe('registration_closed');
    expect(registrationOpen(at('2026-12-05T10:00:00Z'), occ, reg)).toBe(true);
    expect(registrationOpen(at('2026-12-06T13:10:00Z'), occ, reg)).toBe(false);
    expect(registrationOpen(at('2026-12-05T10:00:00Z'), { ...occ, status: 'cancelled' }, reg)).toBe(false);
  });
});
