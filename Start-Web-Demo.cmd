@echo off
cd /d "%~dp0"
if not exist "web\frontend\dist\index.html" (
  pushd web\frontend
  call npm.cmd run build
  if errorlevel 1 exit /b 1
  popd
)
node scripts\demo.cjs
if errorlevel 1 pause
