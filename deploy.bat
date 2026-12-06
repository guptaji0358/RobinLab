@echo off
rem Deploy RobinLab to Cloudflare Pages (Direct Upload).
rem Uploads scripts/root/ + scripts/functions/ (wrangler must run from scripts/)
cd /d "%~dp0"
rem Keep wrangler's cache under out/ instead of cluttering the repo root.
set "WRANGLER_CACHE_DIR=%~dp0out\wrangler\cache"

echo.
echo === Updating 3D models from the bucket ===
rem Publishes new or changed 3D-Model/*.blend files into scripts/root/assets/3d/.
rem A failure stops here, so the site is never deployed with a model silently missing.
python "%~dp0scripts\engine3d\cli.py" sync
if errorlevel 1 (
  echo 3D model sync failed. Nothing was deployed.
  pause
  exit /b 1
)

echo.
echo === Deploying to Cloudflare Pages ===
pushd "%~dp0scripts"
call npx wrangler pages deploy root --project-name=robinlab --branch=master
set DEPLOY_RC=%errorlevel%
popd
if not "%DEPLOY_RC%"=="0" (
  echo Deploy failed.
  pause
  exit /b 1
)

echo.
echo Done: https://roveuth.com  (robinlab.pages.dev 301-redirects here; previews: https://^<hash^>.robinlab.pages.dev)
pause
