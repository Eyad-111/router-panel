@echo off
chcp 65001 >nul
title Router Panel - uninstall

powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -LiteralPath ([Environment]::GetFolderPath('Startup') + '\Router Panel.lnk') -ErrorAction SilentlyContinue; Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*server.py --no-browser --bg*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"

echo.
echo  Removed. The panel no longer runs in the background.
echo  اتشالت. اللوحة مش هتشتغل في الخلفية تاني.
echo.
pause
