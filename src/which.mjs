// Finds a program on PATH without shelling out to `which` (which Windows doesn't have).

import { statSync } from 'node:fs';
import { join } from 'node:path';

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };

/**
 * Full path of `cmd` on PATH, or null. On Windows each PATHEXT extension (.EXE, .CMD, ...) is tried too,
 * so `which('soffice')` finds soffice.exe.
 */
export function which(cmd, { env = process.env, platform = process.platform } = {}) {
  const dirs = (env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
  const exts = platform === 'win32' ? ['', ...(env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const p = join(dir, cmd + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}
