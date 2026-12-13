@echo off
chcp 65001 >nul
where py >nul 2>nul
if errorlevel 1 (
  python -I "%~dp0agent.py"
) else (
  py -3 -I "%~dp0agent.py"
)
pause
