@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 書法3D展（看完關掉這個視窗）
rem 書法3D展：開本機伺服器，伺服器準備好會自己用 Chrome（獨立顯卡）打開網頁
rem Windows 用；Mac mini 展場用 展場啟動.command

where py >nul 2>nul
if not errorlevel 1 (
  py serve.py 8810
  goto :end
)
where python >nul 2>nul
if not errorlevel 1 (
  python serve.py 8810
  goto :end
)
echo.
echo 找不到 Python。請到 https://www.python.org/downloads/ 安裝，
echo 安裝第一個畫面記得勾「Add python.exe to PATH」，裝好再雙擊這個檔。
echo.
:end
pause
