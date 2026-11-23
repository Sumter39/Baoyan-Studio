// 开发启动包装脚本：拉起 next dev，并把终端输出里的 0.0.0.0 实时替换成 localhost，
// 避免 Next 在 -H 0.0.0.0 绑定模式下打印出点不开的 http://0.0.0.0:3001。
// 绑定仍用 0.0.0.0（校园网/热点其他设备可访问），仅改显示文本。
// spawn 前先探测端口：next dev 绑定失败（EADDRINUSE）之前就会写 .next，
// 双实例会把正在服务的实例搅到无限刷新/点击失效，所以被占时直接拒绝启动。
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

// web 目录按脚本自身位置定位，不依赖调用方的 cwd（启动.bat 与 `cd web && node ../launch-dev.js` 两种入口都成立）
const webDir = path.join(__dirname, 'web');
const args = process.argv.slice(2); // 例如 ['-H', '0.0.0.0', '-p', '3001']
const port = Number(args[args.indexOf('-p') + 1] ?? '') || 3001;
const nextBin = path.join(webDir, 'node_modules', 'next', 'dist', 'bin', 'next');

function probe(host) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port, timeout: 1500 });
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => resolve(false));
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
  });
}

async function portTaken() {
  return (await probe('127.0.0.1')) || (await probe('[::1]'));
}

async function main() {
  if (await portTaken()) {
    let ours = false;
    try {
      // 根路径 307 → /profile 是本应用的签名重定向；其他程序占口不会是这个形状
      const res = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
      ours = res.status === 307;
    } catch { /* 连不上但 TCP 通：视为其他程序 */ }
    if (ours) {
      console.log(`检测到端口 ${port} 已有保研 Studio 在运行，本次不重复启动（双实例会搅乱 .next，导致页面反复刷新、点击失效）。`);
      console.log(`直接在浏览器打开 http://localhost:${port} 继续使用；要重启服务请先关闭旧的启动器窗口（或用任务管理器结束 node 进程）。`);
      process.exit(0);
    }
    console.log(`端口 ${port} 被其他程序占用，无法启动。请先关闭占用该端口的进程（taskkill 或重启电脑）后再运行启动器。`);
    process.exit(1);
  }

  const child = spawn(process.execPath, [nextBin, 'dev', ...args], {
    cwd: webDir,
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

  // 预热常用板块：dev 模式首次访问要现场编译（数秒），用户第一次点击撞上就是「点了没反应」。
  // 清单=栏1/栏2 全部入口（含子页）；并发发出让服务端并行编译，串行逐条会拖长启动。
  const warmRoutes = [
    "/profile", "/materials", "/awards", "/experience",
    "/targets", "/targets/pre", "/targets/camp", "/targets/jiu", "/targets/other",
    "/advisors", "/statement", "/learn",
    "/ai", "/ai/model", "/ai/assign", "/ai/prompts", "/ai/tools", "/ai/stats", "/ai/usage", "/ai/archive",
  ];
  (async () => {
    for (let i = 0; i < 120; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
        if (r.status === 307) break;
      } catch { /* 未就绪，继续等 */ }
      await new Promise((r) => setTimeout(r, 1000));
      returnIfExited();
    }
    const lines = await Promise.all(warmRoutes.map(async (route) => {
      const t = Date.now();
      try {
        const r = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(180000) });
        return `[预热] ${route} → ${r.status}（${Date.now() - t}ms）`;
      } catch (e) {
        return `[预热] ${route} 失败：${e.message}`;
      }
    }));
    lines.forEach((line) => console.log(line));
    console.log('[预热] 完成：常用页面已编译好，首次点击不再卡编译。');
  })();

  // dev 进程若已退出就不必继续预热等待
  function returnIfExited() {
    if (child.exitCode !== null || child.signalCode) process.exit(0);
  }
}

main();
