@echo off
if not exist "%LOCALAPPDATA%\Strate3D\Codex\relais.py" exit /b 1
start "" /min "%LOCALAPPDATA%\Programs\Python\Python313\pythonw.exe" -I -B -X utf8 "%LOCALAPPDATA%\Strate3D\Codex\relais.py"
