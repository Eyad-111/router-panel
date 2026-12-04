@echo off
chcp 65001 >nul
title Router Panel - install
cd /d "%~dp0"

rem Find pythonw (Python without a black window)
set "PYW="
for /f "delims=" %%i in ('where pythonw 2^>nul') do if not defined PYW set "PYW=%%i"
if not defined PYW for /f "delims=" %%i in ('where pyw 2^>nul') do if not defined PYW set "PYW=%%i"
if not defined PYW goto :nopython

rem Start with Windows: a shortcut in the Startup folder
set "RP_PYW=%PYW%"
set "RP_DIR=%CD%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\Router Panel.lnk'); $s.TargetPath = $env:RP_PYW; $s.Arguments = 'server.py --no-browser --bg'; $s.WorkingDirectory = $env:RP_DIR; $s.WindowStyle = 7; $s.Save()"

rem Stop an older background copy (after an update), then start it now, hidden
powershell -NoProfile -ExecutionPolicy Bypass -Command "$port = @(Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess }); Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'py*' -and ($_.CommandLine -like '*server.py --no-browser --bg*' -or ($port -contains $_.ProcessId -and $_.CommandLine -like '*server.py*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Start-Sleep -Milliseconds 800"
start "" "%PYW%" server.py --no-browser --bg

echo.
echo  Done. The panel now runs in the background and starts with Windows.
echo  خلاص. اللوحة شغالة في الخلفية وهتشتغل لوحدها مع الكمبيوتر.
echo.
echo  Open:  https://eyad-111.github.io/router-panel/web/
echo     or: http://localhost:8080
echo.
echo  Keep this folder where it is. To remove: uninstall.bat
echo  متنقلش الفولدر ده من مكانه. عشان تشيلها: uninstall.bat
echo.
timeout /t 2 >nul
start "" "https://eyad-111.github.io/router-panel/web/"
pause
exit /b 0

:nopython
echo.
echo  Python is not installed.  ^|  بايثون مش متسطب
echo  Download it from https://www.python.org/downloads/  - tick "Add Python to PATH"
echo.
pause
exit /b 1
