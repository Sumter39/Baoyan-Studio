@echo off
rem 编译提交版启动器（需要 Go）。
rem 用法：build.cmd [输出路径]——缺省输出到仓库 build\保研Studio.exe（build/ 已 gitignore）
setlocal
cd /d "%~dp0"
set "OUT=%~dp0..\..\build\保研Studio.exe"
if not "%~1"=="" set "OUT=%~1"
go build -ldflags "-s -w" -o "%OUT%" main.go
if errorlevel 1 (
  echo build failed
  exit /b 1
)
echo built: %OUT%
