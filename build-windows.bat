@echo off
chcp 65001 >nul
echo === AURA VIDEO: сборка установщика для Windows ===
where node >nul 2>nul || (echo Установите Node.js 22 или новее: https://nodejs.org & pause & exit /b 1)
call npm install || (echo Не удалось выполнить npm install & pause & exit /b 1)
call npm run dist:win || (echo Сборка не удалась & pause & exit /b 1)
echo.
echo Готово. Установщик: release\AURA-VIDEO-Setup-*.exe
explorer release
pause
