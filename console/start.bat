@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title AlertLens Console

if not exist "%~dp0server.py" (
  echo.
  echo  [ERROR] server.py not found.
  echo  Do not run start.bat from inside the ZIP window.
  echo  Right-click the ZIP - "Extract All", then run start.bat in the extracted folder.
  echo.
  pause
  exit /b 1
)

rem --- find a real Python (skip the Microsoft Store shortcut in WindowsApps) ---
set "PY="
where py >nul 2>nul
if !errorlevel! equ 0 (
  py -3 -c "import sys" >nul 2>nul
  if !errorlevel! equ 0 set "PY=py -3"
)
if not defined PY (
  for /f "delims=" %%i in ('where python 2^>nul') do (
    if not defined PY (
      echo %%i | find /i "WindowsApps" >nul
      if errorlevel 1 set "PY="%%i""
    )
  )
)
if not defined PY (
  echo.
  echo  [ERROR] Python 3.8+ is not installed.
  echo  Install from https://www.python.org/downloads/
  echo  and CHECK "Add python.exe to PATH" during install. Then run start.bat again.
  echo.
  start "" https://www.python.org/downloads/
  pause
  exit /b 1
)

echo  Python: !PY!
!PY! -c "import sys; print('  version', sys.version.split()[0]); sys.exit(0 if sys.version_info >= (3, 8) else 1)"
if errorlevel 1 (
  echo  [ERROR] Python 3.8 or newer is required.
  pause
  exit /b 1
)

echo.
!PY! server.py --open %*
echo.
echo  AlertLens stopped. If you see an error above, take a screenshot of this window.
pause
