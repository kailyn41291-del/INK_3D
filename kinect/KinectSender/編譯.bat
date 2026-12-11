@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem 用 Windows 內建的 C# 編譯器做出 ..\KinectSender.exe（不用裝 Visual Studio）
rem 有裝 Kinect for Windows SDK 2.0 → 接 Kinect 的版本；沒裝 → 只能 --fake 的測試版本

set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe

set KDLL=
if defined KINECTSDK20_DIR if exist "%KINECTSDK20_DIR%Assemblies\Microsoft.Kinect.dll" set KDLL=%KINECTSDK20_DIR%Assemblies\Microsoft.Kinect.dll
if not defined KDLL if exist "%ProgramFiles%\Microsoft SDKs\Kinect\v2.0_1409\Assemblies\Microsoft.Kinect.dll" set KDLL=%ProgramFiles%\Microsoft SDKs\Kinect\v2.0_1409\Assemblies\Microsoft.Kinect.dll

if defined KDLL goto :full
echo 沒找到 Kinect SDK 2.0：編譯只能送假人的測試版本
"%CSC%" /nologo /codepage:65001 /optimize /out:..\KinectSender.exe *.cs
goto :done

:full
echo 找到 Kinect SDK：%KDLL%
"%CSC%" /nologo /codepage:65001 /optimize /define:KINECT /reference:"%KDLL%" /out:..\KinectSender.exe *.cs
copy /y "%KDLL%" ..\ >nul

:done
if errorlevel 1 (echo. & echo 編譯失敗，請把上面的訊息貼給 Claude) else (echo. & echo 完成：kinect\KinectSender.exe)
if not "%1"=="--quiet" pause
