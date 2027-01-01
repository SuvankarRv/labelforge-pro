@echo off
title CropMate - Smart Shipping Label Studio
chcp 65001 >nul
setlocal

cd /d "%~dp0"
echo ===================================================
echo   CropMate - Smart Shipping Label Studio
echo   Built by Suvankar
echo   GitHub: https://github.com/SuvankarRv/labelforge-pro
echo   100%% Offline Browser Processing - No Upload
echo ===================================================
echo.

set "PORT=8765"

:: Check if Python is installed for fast local HTTP server (enables PDF.js Web Worker)
where python >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Starting local server on http://127.0.0.1:%PORT% ...
    echo Close this window anytime to stop CropMate.
    echo.
    start "" "http://127.0.0.1:%PORT%/index.html"
    python -m http.server %PORT% --bind 127.0.0.1
    goto :end
)

where py >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Starting local server on http://127.0.0.1:%PORT% ...
    echo Close this window anytime to stop CropMate.
    echo.
    start "" "http://127.0.0.1:%PORT%/index.html"
    py -m http.server %PORT% --bind 127.0.0.1
    goto :end
)

:: Fallback: open index.html directly (works 100% offline with zero installs!)
echo Opening CropMate directly in your default browser...
start "" "%~dp0index.html"

:end
endlocal
