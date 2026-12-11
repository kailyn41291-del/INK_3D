@echo off
chcp 65001 >nul
rem 讓同一個網路的 Mac mini 連得到這台筆電的 KinectSender（TCP 9980）
rem 用法：右鍵這個檔 →「以系統管理員身分執行」。只要做一次。
rem 第一次開 KinectSender 時 Windows 跳出防火牆視窗、你按了「允許」的話，就不用跑這個。
net session >nul 2>&1
if errorlevel 1 (
  echo 請右鍵這個檔，選「以系統管理員身分執行」
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="書法3D展 KinectSender" >nul 2>&1
netsh advfirewall firewall add rule name="書法3D展 KinectSender" dir=in action=allow protocol=TCP localport=9980 profile=private,domain
echo.
echo 完成：私人網路上的電腦可以連 9980。
echo 如果筆電連的網路被 Windows 設成「公用」，請到 設定 ^> 網路和網際網路 改成「私人」。
pause
