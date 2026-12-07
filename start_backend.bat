@echo off
title Emergency Shelter Locator Backend
cd /d "%~dp0backend"
echo ====================================================
echo Starting Emergency Shelter FastAPI Backend on port 8001...
echo ====================================================
py -3.13 -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload
if %errorlevel% neq 0 (
    echo Retrying with python directly...
    python -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload
)
pause
