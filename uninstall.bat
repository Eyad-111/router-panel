@echo off
chcp 65001 >nul
title Router Panel - uninstall

powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -LiteralPath ([Environment]::GetFolderPath('Startup') + '\Router Panel.lnk') -ErrorAction SilentlyContinue; $port = @(Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess }); Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'py*' -and ($_.CommandLine -like '*server.py --no-browser --bg*' -or ($port -contains $_.ProcessId -and $_.CommandLine -like '*server.py*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"

echo.
echo  Removed. The panel no longer runs in the background.
echo  اتشالت. اللوحة مش هتشتغل في الخلفية تاني.
echo.
pause
