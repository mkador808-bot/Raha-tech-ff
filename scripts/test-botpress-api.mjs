import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOTPRESS_CORS_HEADERS,
  isValidSpecialtyId,
  isValidUuid,
  matchSpecialtiesForSymptom,
  toBotpressPublicDoctor,
} from '../src/lib/botpress/doctor-discovery.ts';

test('matchSpecialtiesForSymptom maps Arabic and English body areas without diagnosing', () => {
  assert.ok(matchSpecialtiesForSymptom('I have lower back pain and knee stiffness').includes('orthopedic'));
  assert.ok(matchSpecialtiesForSymptom('أعاني من آلام أسفل الظهر وخشونة الركبة').includes('orthopedic'));
  assert.ok(matchSpecialtiesForSymptom('ACL tear rehabilitation').includes('sports'));
  assert.ok(matchSpecialtiesForSymptom('شلل العصب السابع').includes('neurological'));
  assert.ok(matchSpecialtiesForSymptom('BPPV vertigo and dizziness').includes('vestibular'));
  assert.ok(matchSpecialtiesForSymptom('متلازمة النفق الرسغي في اليد').includes('hand'));
  assert.deepEqual(matchSpecialtiesForSymptom(''), []);
});

test('toBotpressPublicDoctor strips private email and attaches bookingPageUrl', () => {
  const pub = toBotpressPublicDoctor(
    {
      id: '11111111-1111-4111-8111-111111111111',
      nameAr: 'د. كريم الهواري',
      nameEn: 'Dr. Karim El-Hawary',
      email: 'private.doctor@raha-tech.com',
      phone: '+201012345678',
      whatsapp: '201012345678',
      age: 40,
      gender: 'male',
      governorate: 'cairo',
      clinicAddress: { address: 'Maadi', area: 'Maadi', street: 'Road 9', details: '' },
      onlineAvailable: true,
      classification: 'general_specialized',
      primarySpecialty: 'orthopedic',
      additionalSpecialties: ['sports'],
      profilePhoto: '',
      verification: {
        type: 'practice_license',
        documentUrl: '',
        documentName: '',
        isVerified: true,
        verificationConfidence: 100,
        hasOfficialStampOrSignature: true,
      },
      pricing: { inClinic: 450, online: 350, session: 400, followUp: 250 },
      rating: 4.9,
      reviewsCount: 32,
      yearsOfExperience: 14,
      aboutAr: '',
      aboutEn: '',
      supportedConditionsAr: ['آلام أسفل الظهر'],
      supportedConditionsEn: ['Lower back pain'],
      createdAt: '2026-12-01T00:00:00Z',
    },
    'https://raha-tech.vercel.app'
  );

  assert.equal('email' in pub, false);
  assert.equal(
    pub.bookingPageUrl,
    'https://raha-tech.vercel.app/doctors/11111111-1111-4111-8111-111111111111/book'
  );
  assert.equal(pub.primarySpecialtyEn, 'Orthopedic Rehabilitation');
});

test('validators and CORS/cache headers enforce read-only GET and no-store freshness', () => {
  assert.equal(isValidUuid('11111111-1111-4111-8111-111111111111'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidSpecialtyId('orthopedic'), true);
  assert.equal(isValidSpecialtyId('invalid_spec'), false);
  assert.equal(BOTPRESS_CORS_HEADERS['Access-Control-Allow-Methods'], 'GET, OPTIONS');
  assert.match(BOTPRESS_CORS_HEADERS['Cache-Control'], /no-store/);
});
