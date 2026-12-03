import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  buildMedicalReportStoragePath,
  sanitizeFileName,
  validateUploadFile,
} from '@/lib/supabase/storage';
import { mapMedicalReportRow } from '@/lib/supabase/repositories';
import { invokePythonAI } from '@/lib/ai/python-bridge';

const VALID_DOC_TYPES = new Set(['xray', 'mri', 'lab', 'prescription', 'report']);

export async function POST(request: NextRequest) {
  let tempFilePath: string | null = null;
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const contentType = request.headers.get('content-type') || '';
    let fileType = 'report';
    let fileName = '';
    let bookingId = '';
    let fileBuffer: Buffer | null = null;
    let fileMimeType = '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      fileType = String(formData.get('fileType') ?? 'report').trim();
      bookingId = String(formData.get('bookingId') ?? '').trim();
      const uploaded = formData.get('file');
      if (uploaded instanceof File) {
        const validation = validateUploadFile({
          size: uploaded.size,
          mimeType: uploaded.type,
          fileName: uploaded.name,
        });
        if (!validation.ok) {
          return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
        }
        fileName = uploaded.name;
        fileMimeType = uploaded.type;
        fileBuffer = Buffer.from(await uploaded.arrayBuffer());
      } else {
        fileName = String(formData.get('fileName') ?? '').trim();
      }
    } else {
      const body = await request.json();
      fileType = String(body?.fileType ?? 'report').trim();
      fileName = String(body?.fileName ?? '').trim();
      bookingId = String(body?.bookingId ?? '').trim();
    }

    if (!VALID_DOC_TYPES.has(fileType) || !fileName) {
      return NextResponse.json(
        { success: false, error: 'Valid document type and file name are required.' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();

    // Verify booking ownership and resolve assigned doctor_id from DB (never trust client doctorId)
    let doctorId: string | null = null;
    if (bookingId) {
      const { data: bookingRow } = await supabase
        .from('bookings')
        .select('id, patient_id, doctor_id')
        .eq('id', bookingId)
        .eq('patient_id', auth.user.id)
        .maybeSingle();

      if (!bookingRow) {
        return NextResponse.json(
          { success: false, error: 'Booking not found or not owned by current patient.' },
          { status: 404 }
        );
      }
      doctorId = String(bookingRow.doctor_id);
    }

    // Upload real file to private `medical-reports` bucket if provided
    let storagePath = buildMedicalReportStoragePath(
      auth.user.id,
      bookingId || 'general',
      fileName
    );

    if (fileBuffer) {
      const { error: uploadErr } = await supabase.storage
        .from('medical-reports')
        .upload(storagePath, fileBuffer, {
          contentType: fileMimeType || 'application/octet-stream',
          upsert: false,
        });

      if (uploadErr) {
        return NextResponse.json(
          { success: false, error: `Storage upload failed: ${uploadErr.message}` },
          { status: 400 }
        );
      }

      // Stage temp file for Python OCR worker, always deleted in `finally`
      tempFilePath = path.join(os.tmpdir(), `raha_ocr_${Date.now()}_${sanitizeFileName(fileName)}`);
      await fs.writeFile(tempFilePath, fileBuffer);
    }

    // Run real Python AI Engine OCR & preliminary extraction
    const aiRes = await invokePythonAI<{
      preliminary_analysis: string;
      confidence: number;
      ocr_status: string;
      extracted_text?: string;
      review_status: string;
      clinical_disclaimer: string;
    }>(
      'analyze_document',
      {
        file_path: tempFilePath,
        file_name: fileName,
        document_type: fileType,
      },
      45000
    );

    const preliminaryAnalysis =
      aiRes.ok && aiRes.data?.preliminary_analysis
        ? aiRes.data.preliminary_analysis
        : `[Preliminary Draft — Pending Clinician Review] Uploaded ${fileType.toUpperCase()} (${fileName}). Automated OCR unavailable; queued for physiotherapist review.`;
    const confidence = aiRes.ok && aiRes.data ? aiRes.data.confidence : 0;

    let createdRecord = null;
    if (bookingId && doctorId) {
      const { data: inserted, error: insertErr } = await supabase
        .from('medical_reports')
        .insert({
          booking_id: bookingId,
          patient_id: auth.user.id,
          doctor_id: doctorId,
          document_type: fileType,
          file_path: storagePath,
          file_name: fileName,
          ai_preliminary_analysis: preliminaryAnalysis,
          ai_confidence_score: confidence,
          review_status: 'draft_pending_clinician_review',
          is_doctor_approved: false,
          approved_at: null,
        })
        .select('*')
        .single();

      if (insertErr) {
        return NextResponse.json(
          { success: false, error: insertErr.message },
          { status: 400 }
        );
      }
      createdRecord = mapMedicalReportRow(inserted as Record<string, unknown>);
    }

    return NextResponse.json({
      success: true,
      analysis: preliminaryAnalysis,
      confidence,
      ocrStatus: aiRes.ok ? aiRes.data?.ocr_status : 'engine_error',
      reviewStatus: 'draft_pending_clinician_review',
      reportRecord: createdRecord,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to analyze medical document';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  } finally {
    if (tempFilePath) {
      await fs.unlink(tempFilePath).catch(() => {});
    }
  }
}
