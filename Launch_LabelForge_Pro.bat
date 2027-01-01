@echo off
title LabelForge Pro - Smart Shipping Label Studio
chcp 65001 >nul
setlocal

cd /d "%~dp0"
echo ===================================================
echo   LabelForge Pro - Smart Shipping Label Studio
echo   Built by Suvankar Roychoudhury
echo   GitHub: https://github.com/SuvankarRv/labelforge-pro
echo   100%% Offline Browser Processing - No Upload
echo ===================================================
echo.

set "PORT=8765"

:: Check if Python is installed for fast local HTTP server (enables PDF.js Web Worker)
where python >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Starting local server on http://127.0.0.1:%PORT% ...
    echo Close this window anytime to stop LabelForge Pro.
    echo.
    start "" "http://127.0.0.1:%PORT%/index.html"
    python -m http.server %PORT% --bind 127.0.0.1
    goto :end
)

where py >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Starting local server on http://127.0.0.1:%PORT% ...
    echo Close this window anytime to stop LabelForge Pro.
    echo.
    start "" "http://127.0.0.1:%PORT%/index.html"
    py -m http.server %PORT% --bind 127.0.0.1
    goto :end
)

:: Check if Node.js npx is available as secondary option
where node >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Python not found. Opening index.html directly in your browser...
    echo (Tip: Install Python to enable background server mode.)
    start "" "%~dp0index.html"
    goto :end
)

:: Fallback: open index.html directly (works 100% offline with zero installs!)
echo Opening LabelForge Pro directly in your default browser...
start "" "%~dp0index.html"

:end
endlocal
