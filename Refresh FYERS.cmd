@echo off
setlocal
cd /d "%~dp0"
title Refresh NIFTY futures history
python -B refresh.py
pause

