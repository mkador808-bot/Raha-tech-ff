export type SchedulingAppointmentType = 'online' | 'physical';
export type SlotDurationMinutes = 30 | 45 | 60;
export type ExceptionType = 'day_off' | 'break';

export interface DoctorAvailabilityRule {
  id?: string;
  doctorId?: string;
  appointmentType: SchedulingAppointmentType;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  startTime: string; // "HH:MM" or "HH:MM:SS"
  endTime: string; // "HH:MM" or "HH:MM:SS"
  slotDurationMinutes: SlotDurationMinutes;
  isActive: boolean;
  isDefaultDraft: boolean;
}

export interface DoctorAvailabilityException {
  id?: string;
  doctorId?: string;
  exceptionDate: string; // "YYYY-MM-DD"
  appointmentType: SchedulingAppointmentType | null; // null applies to both
  exceptionType: ExceptionType;
  startTime: string | null;
  endTime: string | null;
  reason?: string | null;
}

export interface BookedSlotRecord {
  appointmentDate: string; // "YYYY-MM-DD"
  timeSlot: string; // e.g. "04:00 PM"
  appointmentType?: SchedulingAppointmentType;
}

export interface AvailableDaySlots {
  date: string; // "YYYY-MM-DD"
  dayOfWeek: number;
  slots: string[]; // formatted e.g. "04:00 PM"
}

export const ALLOWED_DURATIONS: readonly SlotDurationMinutes[] = [30, 45, 60];

/**
 * Prefilled editable default schedule draft:
 * - Saturday (6) to Thursday (4)
 * - 4:00 PM (16:00) to 9:00 PM (21:00)
 * - 30-minute sessions
 * - Separate Online and Offline (`physical`) schedules
 * - Inactive draft (`isActive: false`, `isDefaultDraft: true`) until doctor reviews & activates.
 */
export function buildDefaultDraftSchedule(): DoctorAvailabilityRule[] {
  const workingDays = [6, 0, 1, 2, 3, 4]; // Sat, Sun, Mon, Tue, Wed, Thu
  const types: SchedulingAppointmentType[] = ['physical', 'online'];
  const rules: DoctorAvailabilityRule[] = [];

  for (const appointmentType of types) {
    for (const dayOfWeek of workingDays) {
      rules.push({
        appointmentType,
        dayOfWeek,
        startTime: '16:00',
        endTime: '21:00',
        slotDurationMinutes: 30,
        isActive: false,
        isDefaultDraft: true,
      });
    }
  }
  return rules;
}

export function parseTimeToMinutes(timeStr: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(timeStr.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatMinutesTo12Hour(totalMinutes: number): string {
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function normalizeTimeHHMM(timeStr: string): string {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return timeStr;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDateYYYYMMDD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function validateAvailabilityRule(
  rule: Partial<DoctorAvailabilityRule>
): { ok: true } | { ok: false; error: string } {
  if (rule.appointmentType !== 'online' && rule.appointmentType !== 'physical') {
    return { ok: false, error: 'appointmentType must be online or physical.' };
  }
  const dow = Number(rule.dayOfWeek);
  if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
    return { ok: false, error: 'dayOfWeek must be an integer between 0 (Sun) and 6 (Sat).' };
  }
  const start = parseTimeToMinutes(String(rule.startTime ?? ''));
  const end = parseTimeToMinutes(String(rule.endTime ?? ''));
  if (start === null || end === null || end <= start) {
    return { ok: false, error: 'endTime must be strictly later than startTime (HH:MM).' };
  }
  const duration = Number(rule.slotDurationMinutes);
  if (!ALLOWED_DURATIONS.includes(duration as SlotDurationMinutes)) {
    return { ok: false, error: 'slotDurationMinutes must be 30, 45, or 60.' };
  }
  if (end - start < duration) {
    return { ok: false, error: 'Time range must be at least as long as the session duration.' };
  }
  return { ok: true };
}

export function validateAvailabilityException(
  exc: Partial<DoctorAvailabilityException>
): { ok: true } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(exc.exceptionDate ?? ''))) {
    return { ok: false, error: 'exceptionDate must be YYYY-MM-DD.' };
  }
  if (exc.exceptionType !== 'day_off' && exc.exceptionType !== 'break') {
    return { ok: false, error: 'exceptionType must be day_off or break.' };
  }
  if (
    exc.appointmentType !== null &&
    exc.appointmentType !== undefined &&
    exc.appointmentType !== 'online' &&
    exc.appointmentType !== 'physical'
  ) {
    return { ok: false, error: 'appointmentType must be online, physical, or null (both).' };
  }
  if (exc.exceptionType === 'break') {
    const start = parseTimeToMinutes(String(exc.startTime ?? ''));
    const end = parseTimeToMinutes(String(exc.endTime ?? ''));
    if (start === null || end === null || end <= start) {
      return { ok: false, error: 'Break requires valid startTime and endTime with endTime > startTime.' };
    }
  }
  return { ok: true };
}

/**
 * Generates genuinely available dates & time slots from a doctor's ACTIVE rules:
 * - Ignores inactive or unactivated draft rules (`isActive !== true`).
 * - Separates Online vs Offline (`physical`) schedules.
 * - Supports multiple time ranges per day.
 * - Excludes `day_off` dates, overlapping `break` intervals, past slots,
 *   and occupied `(appointmentDate, timeSlot)` pairs (`pending` / `approved`).
 */
export function generateAvailableSlotsForRange(params: {
  rules: DoctorAvailabilityRule[];
  exceptions: DoctorAvailabilityException[];
  bookedSlots: BookedSlotRecord[];
  appointmentType: SchedulingAppointmentType;
  startDate: string; // "YYYY-MM-DD"
  days: number;
  now?: Date;
}): AvailableDaySlots[] {
  const {
    rules,
    exceptions,
    bookedSlots,
    appointmentType,
    startDate,
    days,
    now = new Date(),
  } = params;

  const activeRules = rules.filter(
    (r) => r.isActive === true && r.appointmentType === appointmentType
  );
  if (activeRules.length === 0) {
    return [];
  }

  const todayStr = formatDateYYYYMMDD(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const bookedSet = new Set(
    bookedSlots.map((b) => `${b.appointmentDate}|${b.timeSlot.trim().toUpperCase()}`)
  );

  const [sy, sm, sd] = startDate.split('-').map(Number);
  const baseDate = new Date(sy, sm - 1, sd);
  const totalDays = Math.min(30, Math.max(1, days));
  const results: AvailableDaySlots[] = [];

  for (let offset = 0; offset < totalDays; offset++) {
    const current = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offset);
    const dateStr = formatDateYYYYMMDD(current);

    // Exclude past dates
    if (dateStr < todayStr) continue;

    const dayExceptions = exceptions.filter(
      (e) =>
        e.exceptionDate === dateStr &&
        (e.appointmentType === null || e.appointmentType === appointmentType)
    );

    // Whole day off?
    if (dayExceptions.some((e) => e.exceptionType === 'day_off')) {
      continue;
    }

    const breaks = dayExceptions
      .filter((e) => e.exceptionType === 'break' && e.startTime && e.endTime)
      .map((e) => ({
        start: parseTimeToMinutes(e.startTime!)!,
        end: parseTimeToMinutes(e.endTime!)!,
      }))
      .filter((b) => b.start !== null && b.end !== null);

    const dow = current.getDay();
    const dayRules = activeRules.filter((r) => r.dayOfWeek === dow);
    if (dayRules.length === 0) continue;

    const slotMinutesSet = new Set<number>();
    for (const rule of dayRules) {
      const startMin = parseTimeToMinutes(rule.startTime);
      const endMin = parseTimeToMinutes(rule.endTime);
      const dur = rule.slotDurationMinutes;
      if (startMin === null || endMin === null || dur <= 0) continue;

      for (let t = startMin; t + dur <= endMin; t += dur) {
        // Exclude past slots on today's date
        if (dateStr === todayStr && t <= nowMinutes) continue;

        // Exclude slots overlapping any break: [t, t+dur) overlaps [b.start, b.end)
        const overlapsBreak = breaks.some((b) => t < b.end && t + dur > b.start);
        if (overlapsBreak) continue;

        const label = formatMinutesTo12Hour(t);
        if (bookedSet.has(`${dateStr}|${label.toUpperCase()}`)) continue;

        slotMinutesSet.add(t);
      }
    }

    const sortedSlots = Array.from(slotMinutesSet)
      .sort((a, b) => a - b)
      .map(formatMinutesTo12Hour);

    if (sortedSlots.length > 0) {
      results.push({
        date: dateStr,
        dayOfWeek: dow,
        slots: sortedSlots,
      });
    }
  }

  return results;
}
