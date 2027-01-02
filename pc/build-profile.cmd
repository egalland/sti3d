@echo off
setlocal
cd /d "%~dp0"
set "fx=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
if not exist "%fx%\csc.exe" exit /b 2
if exist "..\bridge\filament_presets.py" (
  copy /y "..\bridge\filament_presets.py" "filament_presets.py" >nul || exit /b 3
)
if not exist "filament_presets.py" exit /b 3
"%fx%\csc.exe" /nologo /codepage:65001 /r:"%fx%\WPF\WindowsBase.dll" /r:"%fx%\WPF\UIAutomationClient.dll" /r:"%fx%\WPF\UIAutomationTypes.dll" /r:System.Web.Extensions.dll /out:StudioProfile.exe StudioProfile.cs
exit /b %errorlevel%
