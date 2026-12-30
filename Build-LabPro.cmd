@echo off
setlocal
cd /d "%~dp0"
pushd web\frontend
call npm.cmd run build
if errorlevel 1 goto fail
popd
pushd mobile-app
call flutter.bat build apk --release --dart-define=API_BASE_URL=https://labpro-3713.onrender.com
if errorlevel 1 goto fail
popd
pushd offline-pc-app\labpro-agent
call npm.cmd run build:exe -- --publish never
if errorlevel 1 goto fail
popd
pushd offline-pc-app\whatsapp-agent
call npm.cmd run build:exe -- --publish never
if errorlevel 1 goto fail
popd
node scripts\agent-smoke.cjs
if errorlevel 1 goto fail
node scripts\stage-release.cjs
if errorlevel 1 goto fail
echo Local release ready in R2_Bucket. Upload manifest last.
pause
exit /b 0
:fail
echo Build failed. Check the error above.
pause
exit /b 1
