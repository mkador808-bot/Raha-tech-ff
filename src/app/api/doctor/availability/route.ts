import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  buildDefaultDraftSchedule,
  normalizeTimeHHMM,
  validateAvailabilityException,
  validateAvailabilityRule,
  type DoctorAvailabilityException,
  type DoctorAvailabilityRule,
  type SlotDurationMinutes,
} from '@/lib/scheduling/slots';

function mapRuleRow(row: Record<string, unknown>): DoctorAvailabilityRule {
  return {
    id: String(row.id),
    doctorId: String(row.doctor_id),
    appointmentType: row.appointment_type === 'online' ? 'online' : 'physical',
    dayOfWeek: Number(row.day_of_week),
    startTime: normalizeTimeHHMM(String(row.start_time ?? '16:00')),
    endTime: normalizeTimeHHMM(String(row.end_time ?? '21:00')),
    slotDurationMinutes: Number(row.slot_duration_minutes ?? 30) as SlotDurationMinutes,
    isActive: Boolean(row.is_active),
    isDefaultDraft: Boolean(row.is_default_draft),
  };
}

function mapExceptionRow(row: Record<string, unknown>): DoctorAvailabilityException {
  return {
    id: String(row.id),
    doctorId: String(row.doctor_id),
    exceptionDate: String(row.exception_date),
    appointmentType:
      row.appointment_type === 'online' || row.appointment_type === 'physical'
        ? row.appointment_type
        : null,
    exceptionType: row.exception_type === 'break' ? 'break' : 'day_off',
    startTime: row.start_time ? normalizeTimeHHMM(String(row.start_time)) : null,
    endTime: row.end_time ? normalizeTimeHHMM(String(row.end_time)) : null,
    reason: row.reason ? String(row.reason) : null,
  };
}

export async function GET() {
  try {
    const auth = await requireServerRole(['doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const supabase = await createSupabaseServerClient();
    const [{ data: rulesData, error: rErr }, { data: excData, error: eErr }] =
      await Promise.all([
        supabase
          .from('doctor_availability_rules')
          .select('*')
          .eq('doctor_id', auth.user.id)
          .order('appointment_type', { ascending: true })
          .order('day_of_week', { ascending: true })
          .order('start_time', { ascending: true }),
        supabase
          .from('doctor_availability_exceptions')
          .select('*')
          .eq('doctor_id', auth.user.id)
          .order('exception_date', { ascending: true }),
      ]);

    if (rErr) {
      return NextResponse.json({ success: false, error: rErr.message }, { status: 400 });
    }
    if (eErr) {
      return NextResponse.json({ success: false, error: eErr.message }, { status: 400 });
    }

    const rules = (rulesData ?? []).map((r) => mapRuleRow(r as Record<string, unknown>));
    const exceptions = (excData ?? []).map((e) =>
      mapExceptionRow(e as Record<string, unknown>)
    );

    return NextResponse.json({
      success: true,
      rules,
      exceptions,
      hasActiveSchedule: rules.some((r) => r.isActive),
      hasDefaultDraftOnly:
        rules.length > 0 && rules.every((r) => !r.isActive && r.isDefaultDraft),
      defaultDraftTemplate: buildDefaultDraftSchedule(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load availability';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? 'save_rule');
    const supabase = await createSupabaseServerClient();

    if (action === 'load_default_draft') {
      const { count } = await supabase
        .from('doctor_availability_rules')
        .select('*', { count: 'exact', head: true })
        .eq('doctor_id', auth.user.id);

      if ((count ?? 0) > 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'You already have schedule rules. Edit or delete existing rules instead of overwriting them.',
          },
          { status: 409 }
        );
      }

      const draftRows = buildDefaultDraftSchedule().map((r) => ({
        doctor_id: auth.user.id,
        appointment_type: r.appointmentType,
        day_of_week: r.dayOfWeek,
        start_time: r.startTime,
        end_time: r.endTime,
        slot_duration_minutes: r.slotDurationMinutes,
        is_active: false, // Never active until doctor explicitly activates
        is_default_draft: true,
      }));

      const { data, error } = await supabase
        .from('doctor_availability_rules')
        .insert(draftRows)
        .select('*');

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json(
        {
          success: true,
          rules: (data ?? []).map((r) => mapRuleRow(r as Record<string, unknown>)),
        },
        { status: 201 }
      );
    }

    if (action === 'add_exception') {
      const excInput: Partial<DoctorAvailabilityException> = {
        exceptionDate: String(body.exceptionDate ?? ''),
        appointmentType:
          body.appointmentType === 'online' || body.appointmentType === 'physical'
            ? body.appointmentType
            : null,
        exceptionType: body.exceptionType === 'break' ? 'break' : 'day_off',
        startTime: body.exceptionType === 'break' ? String(body.startTime ?? '') : null,
        endTime: body.exceptionType === 'break' ? String(body.endTime ?? '') : null,
        reason: body.reason ? String(body.reason).trim() : null,
      };
      const valid = validateAvailabilityException(excInput);
      if (!valid.ok) {
        return NextResponse.json({ success: false, error: valid.error }, { status: 400 });
      }

      const { data, error } = await supabase
        .from('doctor_availability_exceptions')
        .insert({
          doctor_id: auth.user.id,
          exception_date: excInput.exceptionDate,
          appointment_type: excInput.appointmentType,
          exception_type: excInput.exceptionType,
          start_time: excInput.startTime,
          end_time: excInput.endTime,
          reason: excInput.reason,
        })
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json(
          { success: false, error: error?.message || 'Failed to add exception.' },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { success: true, exception: mapExceptionRow(data as Record<string, unknown>) },
        { status: 201 }
      );
    }

    // Default action: save_rule
    const ruleInput: Partial<DoctorAvailabilityRule> = {
      appointmentType: body.appointmentType === 'online' ? 'online' : 'physical',
      dayOfWeek: Number(body.dayOfWeek),
      startTime: String(body.startTime ?? ''),
      endTime: String(body.endTime ?? ''),
      slotDurationMinutes: Number(body.slotDurationMinutes ?? 30) as SlotDurationMinutes,
      isActive: Boolean(body.isActive ?? false),
      isDefaultDraft: false,
    };
    const valid = validateAvailabilityRule(ruleInput);
    if (!valid.ok) {
      return NextResponse.json({ success: false, error: valid.error }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('doctor_availability_rules')
      .insert({
        doctor_id: auth.user.id,
        appointment_type: ruleInput.appointmentType,
        day_of_week: ruleInput.dayOfWeek,
        start_time: normalizeTimeHHMM(ruleInput.startTime!),
        end_time: normalizeTimeHHMM(ruleInput.endTime!),
        slot_duration_minutes: ruleInput.slotDurationMinutes,
        is_active: ruleInput.isActive,
        is_default_draft: false,
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Failed to save rule.' },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { success: true, rule: mapRuleRow(data as Record<string, unknown>) },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to save availability';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireServerRole(['doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? 'update_rule');
    const supabase = await createSupabaseServerClient();

    if (action === 'toggle_all') {
      const isActive = Boolean(body.isActive);
      const targetType =
        body.appointmentType === 'online' || body.appointmentType === 'physical'
          ? body.appointmentType
          : null;

      let query = supabase
        .from('doctor_availability_rules')
        .update({
          is_active: isActive,
          ...(isActive ? { is_default_draft: false } : {}),
        })
        .eq('doctor_id', auth.user.id);

      if (targetType) {
        query = query.eq('appointment_type', targetType);
      }

      const { data, error } = await query.select('*');
      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        rules: (data ?? []).map((r) => mapRuleRow(r as Record<string, unknown>)),
      });
    }

    const ruleId = String(body.ruleId ?? '').trim();
    if (!ruleId) {
      return NextResponse.json({ success: false, error: 'ruleId is required.' }, { status: 400 });
    }

    const updateFields: Record<string, unknown> = {};
    if (body.isActive !== undefined) {
      updateFields.is_active = Boolean(body.isActive);
      if (body.isActive) updateFields.is_default_draft = false;
    }
    if (body.startTime !== undefined && body.endTime !== undefined) {
      const valid = validateAvailabilityRule({
        appointmentType: body.appointmentType === 'online' ? 'online' : 'physical',
        dayOfWeek: Number(body.dayOfWeek ?? 0),
        startTime: String(body.startTime),
        endTime: String(body.endTime),
        slotDurationMinutes: Number(body.slotDurationMinutes ?? 30) as SlotDurationMinutes,
      });
      if (!valid.ok) {
        return NextResponse.json({ success: false, error: valid.error }, { status: 400 });
      }
      updateFields.start_time = normalizeTimeHHMM(String(body.startTime));
      updateFields.end_time = normalizeTimeHHMM(String(body.endTime));
      updateFields.slot_duration_minutes = Number(body.slotDurationMinutes ?? 30);
      updateFields.is_default_draft = false;
    }

    const { data, error } = await supabase
      .from('doctor_availability_rules')
      .update(updateFields)
      .eq('id', ruleId)
      .eq('doctor_id', auth.user.id)
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Rule not found.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      rule: mapRuleRow(data as Record<string, unknown>),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update availability';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireServerRole(['doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(request.url);
    const ruleId = searchParams.get('ruleId');
    const exceptionId = searchParams.get('exceptionId');
    const supabase = await createSupabaseServerClient();

    if (ruleId) {
      const { error } = await supabase
        .from('doctor_availability_rules')
        .delete()
        .eq('id', ruleId)
        .eq('doctor_id', auth.user.id);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, deletedRuleId: ruleId });
    }

    if (exceptionId) {
      const { error } = await supabase
        .from('doctor_availability_exceptions')
        .delete()
        .eq('id', exceptionId)
        .eq('doctor_id', auth.user.id);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, deletedExceptionId: exceptionId });
    }

    return NextResponse.json(
      { success: false, error: 'ruleId or exceptionId query param is required.' },
      { status: 400 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete item';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
