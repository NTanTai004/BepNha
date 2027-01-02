@echo off
setlocal
cd /d "%~dp0"
echo Bep Nha v1.10 - khoi dong ban thuc
echo Thu muc: %CD%
if not exist package.json goto fail
if not exist .env goto fail
if not exist supabase-ca.crt goto fail
where node >nul 2>&1
if errorlevel 1 goto fail
where npm.cmd >nul 2>&1
if errorlevel 1 goto fail
rem Only this command process uses these settings. Read the package's .env.
for %%V in (BEPNHA_LOCAL_DEMO LOCAL_TEST_MODE PORT HOST SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_PUBLISHABLE_KEY DATABASE_URL DATABASE_CA_FILE DATABASE_SET_ROLE WORKER_DATABASE_URL WORKER_DATABASE_SET_ROLE OLLAMA_ENABLED OLLAMA_NO_CLOUD OLLAMA_MODEL GEMINI_API_KEY GEMINI_MODEL GEMINI_TEST_MODE AUTH_LOCAL_RELAY NODE_ENV) do set "%%V="
node -e "const v=process.versions.node.split('.').map(Number);if(v[0]<22||(v[0]===22&&v[1]<18))process.exit(1)"
if errorlevel 1 (
  echo Yeu cau Node.js tu 22.18 tro len.
  goto fail
)
if not exist node_modules\.bin\vite.cmd (
  echo Cai thu vien lan dau...
  call npm.cmd ci
  if errorlevel 1 goto fail
)
if not exist dist\index.html (
  call npm.cmd run build
  if errorlevel 1 goto fail
)
call npm.cmd run check:config
if errorlevel 1 goto fail
echo Neu cong 3000 dang ban, hay dung ban cu trong terminal cu bang Ctrl+C.
echo Mo http://127.0.0.1:3000 sau khi server thong bao che do supabase.
call npm.cmd start
if errorlevel 1 goto fail
exit /b 0
:fail
echo Khoi dong chua thanh cong. Kiem tra loi o tren.
pause
exit /b 1
