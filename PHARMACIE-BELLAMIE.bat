@echo off
chcp 65001 >nul
title PHARMACIE BELLAMIE - Gestion pharmaceutique
cd /d "%~dp0."

rem Installation reelle : base vierge (pas de donnees de demonstration)
set "PB_NO_DEMO=1"

rem Utiliser le moteur Node embarque s'il est present, sinon le Node du systeme
if exist "%~dp0runtime\node.exe" (
  set "NODE_EXE=%~dp0runtime\node.exe"
  set "BUNDLED=1"
) else (
  set "NODE_EXE=node"
  set "BUNDLED=0"
  where node >nul 2>nul
  if errorlevel 1 (
    echo [ERREUR] Node.js est introuvable. Installez Node.js 20 ou superieur : https://nodejs.org
    pause
    exit /b 1
  )
)

if "%BUNDLED%"=="0" (
  if not exist "node_modules" (
    echo Installation des dependances ^(premiere utilisation^)...
    call npm install
    if errorlevel 1 (
      echo [ERREUR] Echec de l'installation des dependances.
      pause
      exit /b 1
    )
  )
  if not exist "dist\index.html" (
    echo Compilation de l'interface web...
    call npm run build
    if errorlevel 1 (
      echo [ERREUR] Echec de la compilation de l'interface web.
      pause
      exit /b 1
    )
  )
)

echo.
echo   PHARMACIE BELLAMIE
echo   Demarrage du serveur sur http://127.0.0.1:3001
echo   Compte par defaut : admin / Admin@2026
echo   Laissez cette fenetre ouverte pendant l'utilisation. Ctrl+C pour arreter.
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul & start "" http://127.0.0.1:3001"
"%NODE_EXE%" "node_modules\tsx\dist\cli.mjs" server/index.ts
pause