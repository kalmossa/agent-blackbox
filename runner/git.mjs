import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Fins de ligne inchangées : l'agent travaille sous Linux, dans un conteneur. */
const SAFE = ['-c', 'core.autocrlf=false', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false'];

export async function git(args, options = {}) {
  try {
    const { stdout } = await run('git', [...SAFE, ...args], { maxBuffer: 64 * 1024 * 1024, windowsHide: true, ...options });
    return stdout;
  } catch (error) {
    throw new Error((error.stderr || error.message).trim().slice(0, 500), { cause: error });
  }
}
