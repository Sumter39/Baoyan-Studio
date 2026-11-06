@echo off
rem 编译提交版启动器（需要 Go）。产物默认输出到 ..\..\..\提交\保研Studio.exe
setlocal
cd /d "%~dp0"
go build -ldflags "-s -w" -o "D:\tmp\提交\保研Studio.exe" main.go
if errorlevel 1 (
  echo build failed
  exit /b 1
)
echo built: D:\tmp\提交\保研Studio.exe
