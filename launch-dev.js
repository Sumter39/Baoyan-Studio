// 开发启动包装脚本：拉起 next dev，并把终端输出里的 0.0.0.0 实时替换成 localhost，
// 避免 Next 在 -H 0.0.0.0 绑定模式下打印出点不开的 http://0.0.0.0:3001。
// 绑定仍用 0.0.0.0（校园网/热点其他设备可访问），仅改显示文本。
const { spawn } = require('child_process');
const path = require('path');

const args = process.argv.slice(2); // 例如 ['-H', '0.0.0.0', '-p', '3001']
const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');

const child = spawn(process.execPath, [nextBin, 'dev', ...args], {
  stdio: ['inherit', 'pipe', 'pipe'],
  env: process.env,
});

function pipeToTerminal(src) {
  src.setEncoding('utf8');
  src.on('data', (chunk) => {
    // 把绑定地址 0.0.0.0 替换成 localhost，保留其余所有日志（含 ANSI 颜色与 API 请求）
    process.stdout.write(chunk.replace(/0\.0\.0\.0/g, 'localhost'));
  });
}

pipeToTerminal(child.stdout);
pipeToTerminal(child.stderr);

function stop() {
  try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
  process.exit(0);
}
process.on('exit', () => { try { child.kill('SIGKILL'); } catch (e) { /* ignore */ } });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

child.on('exit', (code) => {
  process.exit(code === null ? 0 : code);
});
