@echo off
cd /d C:\Users\lrj15\Desktop\arcade\server
:loop
echo [run-server] start %date% %time% >> _guard.log
node index.js >> _outG2.log 2>> _errG2.log
echo [run-server] exited %date% %time% code=%errorlevel% >> _guard.log
timeout /t 2 /nobreak > nul
goto loop