@echo off
chcp 65001 >nul
title Meridian 子午线金融市场分析终端

echo ========================================================
echo   MERIDIAN 子午线金融市场分析终端
echo ========================================================
echo.

if not exist "%~dp0frontend\dist\index.html" (
    echo [1/2] 首次运行，正在构建前端静态资源...
    call npm --prefix "%~dp0frontend" run build
    if errorlevel 1 (
        echo 前端构建失败，请检查 Node.js 环境。
        pause
        exit /b 1
    )
)

echo [2/2] 正在启动 FastAPI 后端与 SQLite 采集引擎 (http://127.0.0.1:8000) ...
start "" "http://127.0.0.1:8000"
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
pause
