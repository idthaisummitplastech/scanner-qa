@echo off
echo ====================================================
echo Mengaktifkan Akses Port Scanner Quality di Firewall...
echo ====================================================
netsh advfirewall firewall add rule name="System-QGate Client 5173" dir=in action=allow protocol=TCP localport=5173
netsh advfirewall firewall add rule name="System-QGate Server 5000" dir=in action=allow protocol=TCP localport=5000
echo.
echo ====================================================
echo Selesai! Port 5173 dan 5000 berhasil diizinkan.
echo Silakan coba buka kembali link di HP Honeywell.
echo ====================================================
pause
