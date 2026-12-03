import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MOBILE_CAMERA_BASE_URL,
  DEFAULT_MOBILE_CAMERA_STREAM_URL,
  deriveShotJpegUrl,
  extractFirstJpegFrame,
  normalizeMobileCameraStreamUrl,
  resolveDefaultMobileCameraUrl,
  validateMobileCameraUrl,
} from '../src/lib/rehabilitation/mobile-camera.ts';

test('resolveDefaultMobileCameraUrl uses local demo default when env is unset and honors env override when set', () => {
  assert.equal(DEFAULT_MOBILE_CAMERA_BASE_URL, 'http://192.168.1.7:8080');
  assert.equal(DEFAULT_MOBILE_CAMERA_STREAM_URL, 'http://192.168.1.7:8080/video');
  assert.equal(resolveDefaultMobileCameraUrl(''), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl(null), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl('http://10.0.0.12:8080'), 'http://10.0.0.12:8080/video');
  assert.equal(
    resolveDefaultMobileCameraUrl('http://10.0.0.12:8080/mjpeg'),
    'http://10.0.0.12:8080/mjpeg'
  );
});

test('validateMobileCameraUrl accepts http/https and rejects unsafe or malformed URLs', () => {
  const ok = validateMobileCameraUrl('http://192.168.1.7:8080');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'http://192.168.1.7:8080/video');

  assert.equal(validateMobileCameraUrl('').valid, false);
  assert.equal(validateMobileCameraUrl('not-a-url').valid, false);
  assert.equal(validateMobileCameraUrl('file:///etc/passwd').valid, false);
  assert.equal(validateMobileCameraUrl('javascript:alert(1)').valid, false);
});

test('deriveShotJpegUrl and extractFirstJpegFrame handle Android IP Webcam and MJPEG streams', () => {
  assert.equal(
    deriveShotJpegUrl(normalizeMobileCameraStreamUrl('http://192.168.1.7:8080')),
    'http://192.168.1.7:8080/shot.jpg'
  );
  assert.equal(deriveShotJpegUrl('http://192.168.1.7:8080/custom-feed'), null);

  const mjpeg = Buffer.concat([
    Buffer.from('--frame\r\nContent-Type: image/jpeg\r\n\r\n'),
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0xff, 0xd9]),
    Buffer.from('\r\n--frame--'),
  ]);
  const extracted = extractFirstJpegFrame(mjpeg);
  assert.ok(extracted);
  assert.deepEqual(extracted, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0xff, 0xd9]));
  assert.equal(extractFirstJpegFrame(Buffer.from('no-jpeg-here')), null);
});
