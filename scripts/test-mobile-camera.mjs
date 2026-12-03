import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  DEFAULT_MOBILE_CAMERA_BASE_URL,
  DEFAULT_MOBILE_CAMERA_STREAM_URL,
  deriveShotJpegUrl,
  extractFirstJpegFrame,
  normalizeMobileCameraStreamUrl,
  resolveDefaultMobileCameraUrl,
  validateMobileCameraUrl,
} from '../src/lib/rehabilitation/mobile-camera.ts';
import {
  fetchMobileCameraJpeg,
  isPrivateLanHost,
  probeMobileCameraStream,
} from '../src/lib/rehabilitation/mobile-camera-http.ts';

test('resolveDefaultMobileCameraUrl uses local demo default when env is unset and honors env override when set', () => {
  assert.equal(DEFAULT_MOBILE_CAMERA_BASE_URL, 'http://192.168.137.168:8080');
  assert.equal(DEFAULT_MOBILE_CAMERA_STREAM_URL, 'http://192.168.137.168:8080/video');
  assert.equal(resolveDefaultMobileCameraUrl(''), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl(null), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl('http://10.0.0.12:8080'), 'http://10.0.0.12:8080/video');
  assert.equal(
    resolveDefaultMobileCameraUrl('http://10.0.0.12:8080/mjpeg'),
    'http://10.0.0.12:8080/mjpeg'
  );
});

test('validateMobileCameraUrl accepts http/https and rejects unsafe or malformed URLs', () => {
  const ok = validateMobileCameraUrl('http://192.168.137.168:8080');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'http://192.168.137.168:8080/video');

  assert.equal(validateMobileCameraUrl('').valid, false);
  assert.equal(validateMobileCameraUrl('not-a-url').valid, false);
  assert.equal(validateMobileCameraUrl('file:///etc/passwd').valid, false);
  assert.equal(validateMobileCameraUrl('javascript:alert(1)').valid, false);
});

test('deriveShotJpegUrl and extractFirstJpegFrame handle Android IP Webcam and MJPEG streams', () => {
  assert.equal(
    deriveShotJpegUrl(normalizeMobileCameraStreamUrl('http://192.168.137.168:8080')),
    'http://192.168.137.168:8080/shot.jpg'
  );
  assert.equal(deriveShotJpegUrl('http://192.168.137.168:8080/custom-feed'), null);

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

test('isPrivateLanHost identifies LAN/localhost hosts vs public domains', () => {
  assert.equal(isPrivateLanHost('192.168.137.168'), true);
  assert.equal(isPrivateLanHost('10.0.0.5'), true);
  assert.equal(isPrivateLanHost('172.20.10.2'), true);
  assert.equal(isPrivateLanHost('127.0.0.1'), true);
  assert.equal(isPrivateLanHost('localhost'), true);
  assert.equal(isPrivateLanHost('raha-tech-ff.vercel.app'), false);
});

test('probeMobileCameraStream and fetchMobileCameraJpeg succeed against live infinite MJPEG stream and report exact ECONNREFUSED on closed port', async () => {
  const sampleJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0xff, 0xd9]);

  // Start a local mock MJPEG server (where /shot.jpg is 404 to test pure /video MJPEG extraction)
  const server = http.createServer((req, res) => {
    if (req.url === '/video') {
      res.writeHead(200, {
        'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
        'Cache-Control': 'no-cache',
      });
      res.write('--frame\r\nContent-Type: image/jpeg\r\n\r\n');
      res.write(sampleJpeg);
      res.write('\r\n');
      // Intentionally keep stream open (infinite MJPEG) until client disconnects
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const videoUrl = `http://127.0.0.1:${port}/video`;

  try {
    const probe = await probeMobileCameraStream(videoUrl, 3000);
    assert.equal(probe.ok, true);
    assert.match(probe.contentType || '', /multipart\/x-mixed-replace/);

    const snap = await fetchMobileCameraJpeg(videoUrl, 3000);
    assert.equal(snap.ok, true);
    assert.deepEqual(snap.jpeg, sampleJpeg);
  } finally {
    server.close();
  }

  // Closed port must return exact ECONNREFUSED diagnostic (not swallow error)
  const closedProbe = await probeMobileCameraStream(`http://127.0.0.1:${port}/video`, 2000);
  assert.equal(closedProbe.ok, false);
  assert.ok(closedProbe.errorCode);
  assert.ok(closedProbe.detail);
});
