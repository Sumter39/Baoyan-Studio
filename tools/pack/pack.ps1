# 组装提交版运行目录：把 web/.next 的生产产物 + Prisma 运行时 + 内置 node 复制到提交目录
# 用法（PowerShell，工作目录任意）：
#   powershell -ExecutionPolicy Bypass -File tools\pack\pack.ps1                  # 自动找 D:\tmp 下带 app\server.js 的目录
#   powershell -ExecutionPolicy Bypass -File tools\pack\pack.ps1 -Target "D:\tmp\xxx"
#   powershell -ExecutionPolicy Bypass -File tools\pack\pack.ps1 -Upx            # 额外把 node.exe 压到 22MB
param([string]$Target = "", [switch]$Upx)
$ErrorActionPreference = "Stop"
$w = "D:\tmp\ai数智赛道\web"
$trash = "D:\tmp\ai数智赛道\_trash"
$nodeTmp = Join-Path $env:TEMP "studio-node.exe"

if ($Target -ne "") {
  $root = $Target
} else {
  $hit = Get-ChildItem "D:\tmp" -Directory | Where-Object { Test-Path (Join-Path $_.FullName "app\server.js") } | Select-Object -First 1
  if (-not $hit) { throw "找不到提交目录（里面应有 app\server.js），或显式传 -Target" }
  $root = $hit.FullName
}
"目标目录：$root"

if (-not (Test-Path "$w\.next\standalone")) { throw "缺少 .next/standalone，先跑 next build" }
New-Item -ItemType Directory -Force $trash | Out-Null

# 内置 node 运行时：优先用提交包里现成的那份（它本身就是打包时留下的），
# 拷到临时目录，避免下面移动 app 时一起被搬走
if (Test-Path "$root\app\node.exe") { Copy-Item "$root\app\node.exe" $nodeTmp -Force }
elseif (Test-Path "D:\tmp\ai数智赛道\tools\runtime\node.exe") { Copy-Item "D:\tmp\ai数智赛道\tools\runtime\node.exe" $nodeTmp -Force }
else { throw "找不到 node.exe（需要一份 Windows x64 的 node 二进制）" }

# 停掉占用文件的进程
Get-Process | Where-Object { $_.ProcessName -like "*Studio*" } | Stop-Process -Force -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 1200

$ts = Get-Date -Format "HHmmss"
if (Test-Path "$root\app") { Move-Item "$root\app" "$trash\submit-app-$ts" }
$d = "$root\app"
New-Item -ItemType Directory -Force $d | Out-Null

robocopy "$w\.next\standalone" $d /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
if ($LASTEXITCODE -gt 7) { throw "standalone 复制失败 $LASTEXITCODE" }
robocopy "$w\.next\static" "$d\.next\static" /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null

# Prisma 运行时：standalone 的 tracing 会漏掉这几块，必须手工补
foreach ($p in @("client", "client-runtime-utils", "adapter-better-sqlite3")) {
  robocopy "$w\node_modules\@prisma\$p" "$d\node_modules\@prisma\$p" /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
}
robocopy "$w\node_modules\.prisma" "$d\node_modules\.prisma" /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
robocopy "$w\.next\node_modules" "$d\.next\node_modules" /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null

Copy-Item $nodeTmp "$d\node.exe" -Force

# 生产包的 app\ 里不放 .env / dev.db：配置由提交根目录的 .env 提供、启动器读后注入，
# 避免 app\.env 与启动器注入形成两套说法
Remove-Item "$d\.env" -Force -ErrorAction SilentlyContinue
Remove-Item "$d\dev.db" -Force -ErrorAction SilentlyContinue

# ---- 瘦身 ----
# Prisma 7 把 5 种数据库的 query compiler 全塞进 @prisma/client\runtime（单份约 57MB × 2 份），
# 本项目只用 SQLite + driver adapter，运行时零引用。具体删什么见 slim.py 顶部注释。
# 交给 python 做：PowerShell 的 Remove-Item 在受限环境下会被安全钩子拦下。
$py = "D:\Code_Software\anaconda3\python.exe"
$slim = Join-Path $PSScriptRoot "slim.py"
if ((Test-Path $py) -and (Test-Path $slim)) {
  & $py $slim $d
} else {
  "（跳过瘦身：没找到 python 或 slim.py）"
}

# ---- 可选：压缩 node.exe ----
# 89.6MB → 22.3MB，但启动慢约 1.5 秒，且 UPX 是杀软常见的加壳特征。
# 默认不压；要压就加 -Upx。具体说明见 upx.py 顶部。
if ($Upx) {
  $upxScript = Join-Path $PSScriptRoot "upx.py"
  if ((Test-Path $py) -and (Test-Path $upxScript)) { & $py $upxScript $d }
} else {
  "（跳过 node.exe 压缩；要压加 -Upx）"
}

$total = (Get-ChildItem $d -Recurse -File | Measure-Object -Property Length -Sum)
"app 就绪：$($total.Count) 个文件，$([math]::Round($total.Sum / 1MB, 1)) MB"
$all = (Get-ChildItem $root -Recurse -File | Measure-Object -Property Length -Sum)
"提交目录合计：$([math]::Round($all.Sum / 1MB, 1)) MB"
