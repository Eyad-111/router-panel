@echo off
chcp 65001 >nul
title Router Panel
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
  python server.py %*
  goto :end
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 server.py %*
  goto :end
)
echo.
echo  Python is not installed.  ^|  بايثون مش متسطب
echo  Download it from https://www.python.org/downloads/  (tick "Add Python to PATH")
echo.
:end
pause
