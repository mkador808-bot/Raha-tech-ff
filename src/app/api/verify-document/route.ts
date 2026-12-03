import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getServerAuthUser } from '@/lib/supabase/auth-server';
import {
  buildDoctorCredentialStoragePath,
  sanitizeFileName,
  validateUploadFile,
} from '@/lib/supabase/storage';
import { invokePythonAI } from '@/lib/ai/python-bridge';

const VALID_CREDENTIAL_TYPES = new Set(['practice_license', 'qualification_certificate']);

export async function POST(request: NextRequest) {
  let tempFilePath: string | null = null;
  try {
    const contentType = request.headers.get('content-type') || '';
    let docType = 'practice_license';
    let fileName = '';
    let doctorName = '';
    let fileBuffer: Buffer | null = null;
    let fileMimeType = '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      docType = String(formData.get('docType') ?? 'practice_license').trim();
      doctorName = String(formData.get('doctorName') ?? '').trim();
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
      docType = String(body?.docType ?? 'practice_license').trim();
      fileName = String(body?.fileName ?? '').trim();
      doctorName = String(body?.doctorName ?? '').trim();
    }

    if (!VALID_CREDENTIAL_TYPES.has(docType) || !fileName) {
      return NextResponse.json(
        { success: false, error: 'Document type and file name are required.' },
        { status: 400 }
      );
    }

    if (fileBuffer) {
      tempFilePath = path.join(os.tmpdir(), `raha_cred_${Date.now()}_${sanitizeFileName(fileName)}`);
      await fs.writeFile(tempFilePath, fileBuffer);
    }

    // Preliminary AI OCR check via Python AI Engine (never grants admin approval!)
    const aiRes = await invokePythonAI<{
      ai_confidence_score: number;
      has_official_stamp_or_signature: boolean;
      extracted_info: Record<string, string | null>;
      ocr_status: string;
    }>(
      'verify_credential',
      {
        file_path: tempFilePath,
        file_name: fileName,
        doc_type: docType,
        doctor_name: doctorName,
      },
      45000
    );

    const confidence = aiRes.ok && aiRes.data ? aiRes.data.ai_confidence_score : 0;
    const hasStamp = aiRes.ok && aiRes.data ? aiRes.data.has_official_stamp_or_signature : false;
    const extractedInfo = aiRes.ok && aiRes.data ? aiRes.data.extracted_info : {
      doctorName: doctorName || undefined,
      notes: 'Queued for mandatory administrator verification.',
    };

    // If the caller is already an authenticated doctor, persist file to private `doctor-credentials`
    // bucket and insert into `public.doctor_verification_documents` (RLS-enforced).
    let persistedDocumentId: string | null = null;
    let storagePath = '';
    const authUser = await getServerAuthUser().catch(() => null);

    if (authUser && authUser.role === 'doctor') {
      const supabase = await createSupabaseServerClient();
      storagePath = buildDoctorCredentialStoragePath(authUser.id, fileName);

      if (fileBuffer) {
        const { error: uploadErr } = await supabase.storage
          .from('doctor-credentials')
          .upload(storagePath, fileBuffer, {
            contentType: fileMimeType || 'application/octet-stream',
            upsert: false,
          });
        if (uploadErr) {
          return NextResponse.json(
            { success: false, error: `Credential upload failed: ${uploadErr.message}` },
            { status: 400 }
          );
        }
      }

      const { data: insertedDoc, error: docErr } = await supabase
        .from('doctor_verification_documents')
        .insert({
          doctor_id: authUser.id,
          document_type: docType,
          document_path: storagePath,
          document_name: fileName,
          ai_confidence_score: confidence,
          has_official_stamp_or_signature: hasStamp,
          extracted_info: extractedInfo,
          review_status: 'preliminary_pending_admin_review',
          manual_review_required: true,
        })
        .select('id')
        .single();

      if (!docErr && insertedDoc) {
        persistedDocumentId = String(insertedDoc.id);
      }
    }

    return NextResponse.json({
      success: true,
      persistedDocumentId,
      verification: {
        type: docType,
        documentUrl: storagePath,
        documentName: fileName,
        isVerified: false, // Mandatory human administrator approval required
        verificationConfidence: confidence,
        hasOfficialStampOrSignature: hasStamp,
        extractedInfo,
        reviewStatus: 'preliminary_pending_admin_review',
        manualReviewRequired: true,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Credential verification failed';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  } finally {
    if (tempFilePath) {
      await fs.unlink(tempFilePath).catch(() => {});
    }
  }
}
