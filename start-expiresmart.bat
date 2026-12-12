@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   ExpireSmart - Local Startup
echo ==================================================

REM 1. Locate Python
set "PY_EXE=python"
if exist "%LOCALAPPDATA%\Programs\Python\Python313\python.exe" (
  set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
)

echo [1/4] Checking Python ML dependencies...
"%PY_EXE%" -c "import pandas, numpy, sklearn, fastapi, uvicorn, joblib" >nul 2>&1
if errorlevel 1 (
  echo Installing missing Python packages from ml\requirements.txt...
  "%PY_EXE%" -m pip install -r ml\requirements.txt
  if errorlevel 1 (
    echo ERROR: Failed to install Python dependencies.
    pause
    exit /b 1
  )
)

if not exist "ml\models\demand_model.joblib" (
  echo Training initial ML demand model...
  "%PY_EXE%" ml\train.py
  if errorlevel 1 (
    echo ERROR: ML model training failed.
    pause
    exit /b 1
  )
)

REM 2. Check node_modules
echo [2/4] Checking Node dependencies...
if not exist "node_modules" (
  echo Installing npm packages...
  call npm.cmd install
  if errorlevel 1 (
    echo ERROR: npm install failed.
    pause
    exit /b 1
  )
)

REM 3. Start FastAPI ML service if port 8000 is not already listening
echo [3/4] Starting FastAPI ML Service (http://127.0.0.1:8000)...
netstat -ano | findstr ":8000 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
  start "ExpireSmart ML API (Port 8000)" cmd /k "cd /d ""%~dp0ml"" && ""%PY_EXE%"" -m uvicorn api:app --host 127.0.0.1 --port 8000"
) else (
  echo   - Port 8000 is already in use; assuming ML API is already running.
)

REM 4. Start Vite React frontend if port 5173 is not already listening
echo [4/4] Starting React/Vite Frontend (http://localhost:5173)...
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
  start "ExpireSmart Frontend (Port 5173)" cmd /k "cd /d ""%~dp0"" && npm.cmd run dev -- --port 5173"
) else (
  echo   - Port 5173 is already in use; assuming Vite dev server is already running.
)

echo.
echo ==================================================
echo   Local URLs:
echo     Web App : http://localhost:5173/
echo     ML API  : http://127.0.0.1:8000/health
echo.
echo   To stop the services:
echo     Close the two opened terminal windows
echo     (or press Ctrl+C inside each window).
echo ==================================================
pause
