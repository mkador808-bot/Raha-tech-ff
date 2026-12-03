export type PrivateBucket = 'medical-reports' | 'doctor-credentials';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function sanitizeFileName(rawName: string): string {
  const base = rawName.replace(/\\/g, '/').split('/').pop() || 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_');
  return cleaned.slice(0, 120) || 'upload.bin';
}

export function validateUploadFile(params: {
  size: number;
  mimeType: string;
  fileName: string;
}): { ok: true } | { ok: false; error: string } {
  if (!params.fileName.trim()) {
    return { ok: false, error: 'File name is required.' };
  }
  if (params.size <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (params.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'File exceeds the 10 MB maximum upload limit.' };
  }
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(params.mimeType.toLowerCase())) {
    return {
      ok: false,
      error: 'Unsupported file type. Allowed formats: PDF, JPG, PNG, WEBP.',
    };
  }
  return { ok: true };
}

/**
 * Matches RLS `storage.objects` policy in Migration 003:
 * bucket `medical-reports` requires `(storage.foldername(name))[1] = auth.uid()::text`.
 */
export function buildMedicalReportStoragePath(
  patientId: string,
  bookingId: string,
  fileName: string,
  timestamp = Date.now()
): string {
  const safeName = sanitizeFileName(fileName);
  const safeBooking = bookingId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${patientId}/${safeBooking}/${timestamp}_${safeName}`;
}

/**
 * Matches RLS `storage.objects` policy in Migration 003:
 * bucket `doctor-credentials` requires `(storage.foldername(name))[1] = auth.uid()::text`.
 */
export function buildDoctorCredentialStoragePath(
  doctorId: string,
  fileName: string,
  timestamp = Date.now()
): string {
  const safeName = sanitizeFileName(fileName);
  return `${doctorId}/${timestamp}_${safeName}`;
}
