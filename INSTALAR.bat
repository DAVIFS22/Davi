@echo off
chcp 65001 >nul
title Instalar o Bot de Figurinhas com Som
cd /d "%~dp0"
echo.
echo  ==============================================
echo     Instalando o Bot de Figurinhas com Som
echo  ==============================================
echo.

where winget >nul 2>nul
if errorlevel 1 (
  echo  [ERRO] O "winget" nao foi encontrado neste Windows.
  echo  Atualize o "Instalador de Aplicativo" pela Microsoft Store e tente de novo,
  echo  ou instale manualmente o Node.js LTS ^(nodejs.org^) e o ffmpeg.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo  [1/3] Instalando o Node.js...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
) else (
  echo  [1/3] Node.js ja instalado.
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo  [2/3] Instalando o ffmpeg...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
) else (
  echo  [2/3] ffmpeg ja instalado.
)

rem Recarrega o PATH para enxergar o que acabou de ser instalado
for /f "usebackq tokens=2,*" %%A in (`reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul`) do set "SYSPATH=%%B"
for /f "usebackq tokens=2,*" %%A in (`reg query "HKCU\Environment" /v Path 2^>nul`) do set "USERPATH=%%B"
call set "PATH=%SYSPATH%;%USERPATH%;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O Node.js foi instalado, mas o Windows ainda nao o enxerga.
  echo  Feche esta janela e de dois cliques em INSTALAR.bat de novo.
  pause
  exit /b 1
)

echo  [3/3] Baixando as bibliotecas do bot...
call npm install --omit=dev
if errorlevel 1 (
  echo.
  echo  [ERRO] Falhou ao baixar as bibliotecas. Confira a internet e tente de novo.
  pause
  exit /b 1
)

echo.
echo  ==============================================
echo     Tudo pronto! Agora de dois cliques em INICIAR.bat
echo  ==============================================
echo.
pause
