@echo off
chcp 65001 >nul
title Bot de Figurinhas com Som
cd /d "%~dp0"

for /f "usebackq tokens=2,*" %%A in (`reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul`) do set "SYSPATH=%%B"
for /f "usebackq tokens=2,*" %%A in (`reg query "HKCU\Environment" /v Path 2^>nul`) do set "USERPATH=%%B"
call set "PATH=%SYSPATH%;%USERPATH%;%PATH%"

if not exist node_modules (
  echo  Primeiro de dois cliques em INSTALAR.bat.
  pause
  exit /b 1
)

rem Na primeira vez, pergunta o numero do WhatsApp do bot e guarda no arquivo .env
if not exist "auth\creds.json" (
  findstr /b "PAIRING_NUMBER=" .env >nul 2>nul
  if errorlevel 1 (
    echo.
    echo  Digite o numero do WhatsApp que vai ser o BOT, com 55 e DDD.
    echo  Exemplo: 5511999999999
    echo.
    set /p "NUMERO=Numero: "
    call echo PAIRING_NUMBER=%%NUMERO%%>> .env
  )
)

echo.
echo  Iniciando o bot... Deixe esta janela aberta enquanto quiser o bot ligado.
echo  Para desligar, feche a janela.
echo.

:loop
node src\index.js
echo.
echo  O bot parou. Reiniciando em 5 segundos... ^(feche a janela para desligar^)
timeout /t 5 >nul
goto loop
