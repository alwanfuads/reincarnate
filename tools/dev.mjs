// Starts the game server and the client together; Ctrl+C stops both.
import { spawn } from 'node:child_process';

const windows = process.platform === 'win32';
// Each job leads its own process group, so stopping it also stops what npm started.
const jobs = ['server', 'client'].map((w) => spawn('npm', ['run', 'dev', '-w', w], { stdio: ['ignore', 'inherit', 'inherit'], shell: windows, detached: !windows }));
const stop = () => {
  for (const j of jobs) {
    try {
      if (windows) j.kill();
      else process.kill(-j.pid, 'SIGTERM');
    } catch { /* already gone */ }
  }
};
for (const j of jobs) j.on('exit', (code) => { process.exitCode ||= code ?? 0; stop(); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
