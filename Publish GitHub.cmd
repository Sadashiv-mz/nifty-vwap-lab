@echo off
setlocal
cd /d "%~dp0"
title Publish VWAP Lab to GitHub
where gh.exe >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "if ((Get-FileHash -LiteralPath (Join-Path $env:TEMP 'nifty-lab-gh/bin/gh.exe') -ErrorAction SilentlyContinue).Hash -ne '0F91A3524706CD8DD4842BA269D972952683E5380DBF73C86330195E7A6E8CAB') {exit 1}"
  if errorlevel 1 (
    echo Install GitHub CLI from https://cli.github.com and run again.
    goto failed
  )
  set "PATH=%TEMP%\nifty-lab-gh\bin;%PATH%"
)
gh api user --jq .login >nul 2>&1
if errorlevel 1 (
  gh auth login --hostname github.com --git-protocol https --web || goto failed
)
for /f "delims=" %%u in ('gh api user --jq .login') do set "OWNER=%%u"
if not defined OWNER goto failed
set "REPO=%OWNER%/nifty-vwap-lab"
set "URL=https://github.com/%REPO%.git"
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  gh repo create "%REPO%" --private --description "NIFTY futures VWAP research and FYERS history dashboard" || goto failed
  git remote add origin "%URL%" || goto failed
)
for /f "delims=" %%u in ('git remote get-url --push origin') do set "DEST=%%u"
if /i not "%DEST%"=="%URL%" goto failed
gh repo view "%REPO%" --json visibility --jq .visibility | findstr /x PRIVATE >nul || goto failed
git -c credential.helper= -c "credential.helper=!gh auth git-credential" push -u origin main || goto failed
echo Published https://github.com/%REPO%
pause
exit /b 0
:failed
echo Publish stopped. Check login, repository ownership and private visibility.
pause
exit /b 1
