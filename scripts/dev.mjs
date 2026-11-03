// Chạy API (nest --watch) và web (next dev) cùng lúc; lưu mã là tự nạp lại, không cần khởi động lại thủ công.
// Dùng: npm run dev   (API :4000, web :3000)
import { spawn } from 'node:child_process';
const run = (name, args, color) => {
  const p = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: true });
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, tag)));
  p.on('exit', (c) => { console.log(`${tag}dừng (mã ${c})`); if (c) process.exitCode = c; });
  return p;
};
const procs = [run('api', ['run', 'dev:api'], 36), run('web', ['run', 'dev:web'], 35)];
const stop = () => { for (const p of procs) { try { spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { shell: true }); } catch {} } process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
