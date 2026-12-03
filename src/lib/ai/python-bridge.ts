import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PythonBridgeResponse<T = Record<string, unknown>> {
  ok: boolean;
  data?: T;
  error?: string;
}

function assertServerOnly(): void {
  if (typeof window !== 'undefined') {
    throw new Error('Security violation: python-bridge is server-only and cannot run in browser code.');
  }
}

export function resolvePythonExecutable(cwd: string = process.cwd()): string {
  const envBin = process.env.RAHA_AI_PYTHON_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  const candidates = [
    path.join(cwd, '.venv', 'Scripts', 'python.exe'),
    path.join(cwd, '.venv', 'bin', 'python'),
    path.join(cwd, 'raha_ai_engine', '.venv', 'Scripts', 'python.exe'),
    path.join(cwd, 'raha_ai_engine', '.venv', 'bin', 'python'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
      return candidate;
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * Invokes `raha_ai_engine.bridge.cli_bridge` as a short-lived server-side subprocess
 * over UTF-8 JSON stdin/stdout. Never exposes Python internals or secrets to the browser.
 */
export async function invokePythonAI<T = Record<string, unknown>>(
  command: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 30000
): Promise<PythonBridgeResponse<T>> {
  assertServerOnly();

  const cwd = process.cwd();
  const pythonBin = resolvePythonExecutable(cwd);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONPATH: process.env.PYTHONPATH
      ? `${cwd}${path.delimiter}${process.env.PYTHONPATH}`
      : cwd,
  };

  return new Promise((resolve) => {
    const child = spawn(
      /*turbopackIgnore: true*/ pythonBin,
      ['-m', 'raha_ai_engine.bridge.cli_bridge'],
      {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({
          ok: false,
          error: `Python AI Engine timed out after ${timeoutMs}ms for command '${command}'.`,
        });
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ ok: false, error: `Failed to launch Python AI Engine: ${err.message}` });
      }
    });

    child.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout.trim()) as PythonBridgeResponse<T>;
        resolve(parsed);
      } catch {
        resolve({
          ok: false,
          error: stderr.trim() || stdout.trim() || 'Invalid JSON response from Python AI Engine.',
        });
      }
    });

    child.stdin.write(JSON.stringify({ command, payload }), 'utf-8');
    child.stdin.end();
  });
}
