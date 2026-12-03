import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultDraftSchedule,
  generateAvailableSlotsForRange,
  validateAvailabilityException,
  validateAvailabilityRule,
} from '../src/lib/scheduling/slots.ts';

test('buildDefaultDraftSchedule creates inactive Sat-Thu 4-9 PM 30-min rules for Online and Offline', () => {
  const draft = buildDefaultDraftSchedule();
  assert.equal(draft.length, 12); // 6 days x 2 types
  assert.equal(draft.filter((r) => r.appointmentType === 'physical').length, 6);
  assert.equal(draft.filter((r) => r.appointmentType === 'online').length, 6);
  // Friday (5) must NOT be included
  assert.equal(draft.some((r) => r.dayOfWeek === 5), false);
  for (const r of draft) {
    assert.equal(r.startTime, '16:00');
    assert.equal(r.endTime, '21:00');
    assert.equal(r.slotDurationMinutes, 30);
    assert.equal(r.isActive, false);
    assert.equal(r.isDefaultDraft, true);
  }
});

test('inactive default draft schedule exposes zero slots to patients until activated', () => {
  const draft = buildDefaultDraftSchedule();
  const days = generateAvailableSlotsForRange({
    rules: draft,
    exceptions: [],
    bookedSlots: [],
    appointmentType: 'physical',
    startDate: '2026-12-05', // Saturday
    days: 7,
    now: new Date(2026, 11, 5, 8, 0),
  });
  assert.deepEqual(days, []);
});

test('active schedule supports multiple daily ranges, 30/45/60 min durations, and Online/Offline separation', () => {
  const rules = [
    {
      appointmentType: 'physical',
      dayOfWeek: 6, // Saturday
      startTime: '10:00',
      endTime: '11:30',
      slotDurationMinutes: 45,
      isActive: true,
      isDefaultDraft: false,
    },
    {
      appointmentType: 'physical',
      dayOfWeek: 6,
      startTime: '16:00',
      endTime: '18:00',
      slotDurationMinutes: 60,
      isActive: true,
      isDefaultDraft: false,
    },
    {
      appointmentType: 'online',
      dayOfWeek: 6,
      startTime: '19:00',
      endTime: '20:00',
      slotDurationMinutes: 30,
      isActive: true,
      isDefaultDraft: false,
    },
  ];

  const now = new Date(2026, 11, 5, 8, 0); // Sat Dec 5 2026 08:00
  const physical = generateAvailableSlotsForRange({
    rules,
    exceptions: [],
    bookedSlots: [],
    appointmentType: 'physical',
    startDate: '2026-12-05',
    days: 1,
    now,
  });
  assert.equal(physical.length, 1);
  assert.deepEqual(physical[0].slots, ['10:00 AM', '10:45 AM', '04:00 PM', '05:00 PM']);

  const online = generateAvailableSlotsForRange({
    rules,
    exceptions: [],
    bookedSlots: [],
    appointmentType: 'online',
    startDate: '2026-12-05',
    days: 1,
    now,
  });
  assert.equal(online.length, 1);
  assert.deepEqual(online[0].slots, ['07:00 PM', '07:30 PM']);
});

test('excludes past slots, day_off dates, timed breaks, and occupied (pending/approved) slots', () => {
  const activeDraft = buildDefaultDraftSchedule().map((r) => ({
    ...r,
    isActive: true,
    isDefaultDraft: false,
  }));

  const now = new Date(2026, 11, 5, 17, 15); // Sat Dec 5, 2026 at 5:15 PM
  const days = generateAvailableSlotsForRange({
    rules: activeDraft,
    exceptions: [
      {
        exceptionDate: '2026-12-06', // Sunday full day off
        appointmentType: null,
        exceptionType: 'day_off',
        startTime: null,
        endTime: null,
      },
      {
        exceptionDate: '2026-12-05', // Saturday break 18:00-19:00
        appointmentType: 'physical',
        exceptionType: 'break',
        startTime: '18:00',
        endTime: '19:00',
      },
    ],
    bookedSlots: [
      { appointmentDate: '2026-12-05', timeSlot: '07:30 PM' }, // pending/approved
    ],
    appointmentType: 'physical',
    startDate: '2026-12-05',
    days: 3, // Sat, Sun, Mon
    now,
  });

  // Sunday (2026-12-06) must be completely excluded
  assert.equal(days.some((d) => d.date === '2026-12-06'), false);

  const sat = days.find((d) => d.date === '2026-12-05');
  assert.ok(sat);
  // 4:00, 4:30, 5:00 PM are past (now is 5:15 PM); 6:00, 6:30 PM overlap break; 7:30 PM is booked
  assert.deepEqual(sat.slots, ['05:30 PM', '07:00 PM', '08:00 PM', '08:30 PM']);
});

test('validation rejects invalid durations, reversed times, and malformed breaks', () => {
  assert.equal(
    validateAvailabilityRule({
      appointmentType: 'online',
      dayOfWeek: 1,
      startTime: '16:00',
      endTime: '18:00',
      slotDurationMinutes: 20,
    }).ok,
    false
  );
  assert.equal(
    validateAvailabilityRule({
      appointmentType: 'physical',
      dayOfWeek: 1,
      startTime: '18:00',
      endTime: '16:00',
      slotDurationMinutes: 30,
    }).ok,
    false
  );
  assert.equal(
    validateAvailabilityException({
      exceptionDate: '2026-12-10',
      exceptionType: 'break',
      appointmentType: null,
      startTime: '18:00',
      endTime: '17:00',
    }).ok,
    false
  );
});
