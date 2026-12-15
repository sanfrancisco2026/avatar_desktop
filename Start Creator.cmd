@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Install Node.js 22.22 or newer for Windows x64 and reopen this launcher.
 pause
 exit /b 1
)
if not exist "node_modules\onnxruntime-node\dist\index.js" (
 call npm.cmd ci
 if errorlevel 1 goto failed
) else if not exist "node_modules\electron\cli.js" (
 call npm.cmd ci
 if errorlevel 1 goto failed
)
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
echo Creator could not start. Check the message above.
pause
exit /b 1
