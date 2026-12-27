@echo off
chcp 65001 >nul
"%LOCALAPPDATA%\Programs\Python\Python313\python.exe" -I -B -X utf8 "%LOCALAPPDATA%\Strate3D\Codex\relais.py" --info
pause
