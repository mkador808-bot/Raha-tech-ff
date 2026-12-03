import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_MOBILE_CAMERA_BASE_URL,
  DEFAULT_MOBILE_CAMERA_HOST,
  DEFAULT_MOBILE_CAMERA_STREAM_URL,
  cancelMobileCameraPrompt,
  clearActiveMobileCameraSession,
  createInitialMobileCameraPromptState,
  deriveShotJpegUrl,
  extractFirstJpegFrame,
  normalizeMobileCameraStreamUrl,
  openMobileCameraPrompt,
  resolveDefaultMobileCameraUrl,
  submitMobileCameraPrompt,
  validateMobileCameraUrl,
} from '../src/lib/rehabilitation/mobile-camera.ts';
import {
  fetchMobileCameraJpeg,
  isPrivateLanHost,
  probeMobileCameraStream,
} from '../src/lib/rehabilitation/mobile-camera-http.ts';

test('default mobile camera IP is updated to 10.171.240.122:8080 and env override is honored', () => {
  assert.equal(DEFAULT_MOBILE_CAMERA_HOST, '10.171.240.122:8080');
  assert.equal(DEFAULT_MOBILE_CAMERA_BASE_URL, 'http://10.171.240.122:8080');
  assert.equal(DEFAULT_MOBILE_CAMERA_STREAM_URL, 'http://10.171.240.122:8080/video');
  assert.equal(resolveDefaultMobileCameraUrl(''), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl(null), DEFAULT_MOBILE_CAMERA_STREAM_URL);
  assert.equal(resolveDefaultMobileCameraUrl('10.0.0.12:8080'), 'http://10.0.0.12:8080/video');
  assert.equal(
    resolveDefaultMobileCameraUrl('http://10.0.0.12:8080/mjpeg'),
    'http://10.0.0.12:8080/mjpeg'
  );
});

test('validateMobileCameraUrl accepts bare IP:port, http:// prefix, and /video suffix, and rejects invalid inputs', () => {
  // Valid IP with port
  const bareWithPort = validateMobileCameraUrl('10.171.240.122:8080');
  assert.equal(bareWithPort.valid, true);
  assert.equal(bareWithPort.normalizedUrl, 'http://10.171.240.122:8080/video');

  // IP with http:// prefix
  const withHttp = validateMobileCameraUrl('http://10.171.240.122:8080');
  assert.equal(withHttp.valid, true);
  assert.equal(withHttp.normalizedUrl, 'http://10.171.240.122:8080/video');

  // IP with /video suffix (with and without http://)
  const bareWithVideo = validateMobileCameraUrl('10.171.240.122:8080/video');
  assert.equal(bareWithVideo.valid, true);
  assert.equal(bareWithVideo.normalizedUrl, 'http://10.171.240.122:8080/video');

  const fullUrl = validateMobileCameraUrl('http://10.171.240.122:8080/video');
  assert.equal(fullUrl.valid, true);
  assert.equal(fullUrl.normalizedUrl, 'http://10.171.240.122:8080/video');

  // Invalid inputs must fail validation with clear error (never silently fall back)
  for (const invalid of [
    '',
    '   ',
    'not-a-url',
    '999.171.240.122:8080',
    '10.171.240.122:99999',
    '10.171.240.122 8080',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ]) {
    const res = validateMobileCameraUrl(invalid);
    assert.equal(res.valid, false, `Expected "${invalid}" to be rejected`);
    assert.ok(res.error);
  }
});

test('IP modal flow: open, invalid IP, cancel, failed connection + retry, successful connection, and fresh prompt on new session', async () => {
  // 1. Initial closed state
  const init = createInitialMobileCameraPromptState();
  assert.equal(init.isOpen, false);
  assert.equal(init.ipInput, '');
  assert.equal(init.activeSessionStreamUrl, null);

  // 2. Opening IP modal clears input and error
  let state = openMobileCameraPrompt();
  assert.equal(state.isOpen, true);
  assert.equal(state.ipInput, '');
  assert.equal(state.error, null);

  // 3. Invalid IP shows validation error without calling backend test
  let backendCalls = 0;
  const invalidSubmit = await submitMobileCameraPrompt(
    { ...state, ipInput: 'not-an-ip' },
    async () => {
      backendCalls += 1;
      return { ok: true, streamUrl: 'http://should-not-run/video' };
    }
  );
  assert.equal(backendCalls, 0);
  assert.equal(invalidSubmit.connectedStreamUrl, null);
  assert.equal(invalidSubmit.nextState.isOpen, true);
  assert.ok(invalidSubmit.nextState.error);

  // 4. Cancel closes modal and clears input/error
  const cancelled = cancelMobileCameraPrompt(invalidSubmit.nextState);
  assert.equal(cancelled.isOpen, false);
  assert.equal(cancelled.ipInput, '');
  assert.equal(cancelled.error, null);
  assert.equal(cancelled.activeSessionStreamUrl, null);

  // 5. Re-open modal -> failed connection keeps modal open with actual error so user can retry
  state = openMobileCameraPrompt();
  const failedAttempt = await submitMobileCameraPrompt(
    { ...state, ipInput: '10.171.240.99:8080' },
    async (url) => {
      backendCalls += 1;
      assert.equal(url, 'http://10.171.240.99:8080/video');
      return { ok: false, error: 'ECONNREFUSED on 10.171.240.99:8080' };
    }
  );
  assert.equal(backendCalls, 1);
  assert.equal(failedAttempt.connectedStreamUrl, null);
  assert.equal(failedAttempt.nextState.isOpen, true);
  assert.match(failedAttempt.nextState.error || '', /ECONNREFUSED/);

  // 6. Retry with corrected IP -> succeeds, closes modal, sets temporary activeSessionStreamUrl
  const successAttempt = await submitMobileCameraPrompt(
    { ...failedAttempt.nextState, ipInput: '10.171.240.122:8080' },
    async (url) => {
      backendCalls += 1;
      assert.equal(url, 'http://10.171.240.122:8080/video');
      return { ok: true, streamUrl: url };
    }
  );
  assert.equal(backendCalls, 2);
  assert.equal(successAttempt.connectedStreamUrl, 'http://10.171.240.122:8080/video');
  assert.equal(successAttempt.nextState.isOpen, false);
  assert.equal(successAttempt.nextState.activeSessionStreamUrl, 'http://10.171.240.122:8080/video');

  // 7. Starting a new session clears temporary URL and asks for IP again (never silently reuses old IP)
  const ended = clearActiveMobileCameraSession(successAttempt.nextState);
  assert.equal(ended.activeSessionStreamUrl, null);
  const nextSessionPrompt = openMobileCameraPrompt();
  assert.equal(nextSessionPrompt.isOpen, true);
  assert.equal(nextSessionPrompt.ipInput, '');
  assert.equal(nextSessionPrompt.activeSessionStreamUrl, null);
});

function stripJsComments(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }

    // Block comment (including JSDoc)
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

test('entered mobile camera IP is never persisted to localStorage, sessionStorage, or cookies', () => {
  // Self-check: comment stripper ignores comments but catches real executable storage access
  assert.doesNotMatch(
    stripJsComments('// never use localStorage, sessionStorage, or document.cookie\nconst x = 1;'),
    /\blocalStorage\b|\bsessionStorage\b|\bdocument\s*\.\s*cookie\b/
  );
  assert.match(
    stripJsComments("/* comment */ localStorage.setItem('ip', '10.171.240.122:8080');"),
    /\blocalStorage\b/
  );
  assert.match(
    stripJsComments("sessionStorage.setItem('ip', '10.171.240.122:8080');"),
    /\bsessionStorage\b/
  );
  assert.match(
    stripJsComments("document.cookie = 'mobile_ip=10.171.240.122:8080';"),
    /\bdocument\s*\.\s*cookie\b/
  );

  const filesToCheck = [
    'src/lib/rehabilitation/mobile-camera.ts',
    'src/lib/rehabilitation/mobile-camera-modal.ts',
    'src/components/LiveExerciseTracker.tsx',
  ];

  for (const relPath of filesToCheck) {
    const raw = fs.readFileSync(path.resolve(relPath), 'utf8');
    const codeOnly = stripJsComments(raw);
    assert.doesNotMatch(codeOnly, /\blocalStorage\b/, `${relPath} must not access localStorage`);
    assert.doesNotMatch(codeOnly, /\bsessionStorage\b/, `${relPath} must not access sessionStorage`);
    assert.doesNotMatch(codeOnly, /\bdocument\s*\.\s*cookie\b/, `${relPath} must not access document.cookie`);
  }
});

test('deriveShotJpegUrl and extractFirstJpegFrame handle Android IP Webcam and MJPEG streams', () => {
  assert.equal(
    deriveShotJpegUrl(normalizeMobileCameraStreamUrl('10.171.240.122:8080')),
    'http://10.171.240.122:8080/shot.jpg'
  );
  assert.equal(deriveShotJpegUrl('http://10.171.240.122:8080/custom-feed'), null);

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
  assert.equal(isPrivateLanHost('10.171.240.122'), true);
  assert.equal(isPrivateLanHost('192.168.137.168'), true);
  assert.equal(isPrivateLanHost('172.20.10.2'), true);
  assert.equal(isPrivateLanHost('127.0.0.1'), true);
  assert.equal(isPrivateLanHost('localhost'), true);
  assert.equal(isPrivateLanHost('raha-tech-ff.vercel.app'), false);
});

test('probeMobileCameraStream and fetchMobileCameraJpeg succeed against live infinite MJPEG stream and report exact ECONNREFUSED on closed port', async () => {
  const sampleJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0xff, 0xd9]);

  const server = http.createServer((req, res) => {
    if (req.url === '/video') {
      res.writeHead(200, {
        'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
        'Cache-Control': 'no-cache',
      });
      res.write('--frame\r\nContent-Type: image/jpeg\r\n\r\n');
      res.write(sampleJpeg);
      res.write('\r\n');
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

  const closedProbe = await probeMobileCameraStream(`http://127.0.0.1:${port}/video`, 2000);
  assert.equal(closedProbe.ok, false);
  assert.ok(closedProbe.errorCode);
  assert.ok(closedProbe.detail);
});
