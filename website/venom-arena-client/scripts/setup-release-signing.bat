@echo off
setlocal enabledelayedexpansion

echo ========================================================
echo  Venom Arena - Android Release Keystore Generator
echo ========================================================
echo.

set KEYSTORE_DIR=%~dp0..\android
set KEYSTORE_FILE=%KEYSTORE_DIR%\venom-arena-release.jks
set PROP_FILE=%KEYSTORE_DIR%\keystore.properties

if exist "%KEYSTORE_FILE%" (
    echo [!] Release keystore already exists:
    echo     %KEYSTORE_FILE%
    echo.
    set /p OVERWRITE="Do you want to generate a new one and overwrite? (y/N): "
    if /i not "!OVERWRITE!"=="y" (
        echo Keystore generation skipped.
        goto write_prop
    )
)

echo.
echo Please enter a strong password for your release keystore (min 6 characters).
set /p KEY_PASS="Keystore Password: "
if "%KEY_PASS%"=="" (
    echo [ERROR] Password cannot be empty.
    exit /b 1
)

echo.
echo Generating release keystore (valid for 10,000 days)...
keytool -genkeypair -v -keystore "%KEYSTORE_FILE%" -alias venom-arena -keyalg RSA -keysize 2048 -validity 10000 -storepass "%KEY_PASS%" -keypass "%KEY_PASS%" -dname "CN=Venom Arena, OU=Gaming, O=Venom Arena, L=Global, ST=Global, C=US"

if %ERRORLEVEL% neq 0 (
    echo [ERROR] keytool failed to create keystore.
    exit /b %ERRORLEVEL%
)

echo.
echo [+] Keystore successfully created at:
echo     %KEYSTORE_FILE%

:write_prop
set "FORWARD_PATH=%KEYSTORE_FILE:\=/%"

echo # Android Release Keystore Configuration > "%PROP_FILE%"
echo storeFile=%FORWARD_PATH% >> "%PROP_FILE%"
echo storePassword=%KEY_PASS% >> "%PROP_FILE%"
echo keyAlias=venom-arena >> "%PROP_FILE%"
echo keyPassword=%KEY_PASS% >> "%PROP_FILE%"

echo.
echo [+] Created keystore properties file at:
echo     %PROP_FILE%
echo.
echo [IMPORTANT] KEEP THIS KEYSTORE AND PASSWORD SAFE AND BACKED UP!
echo If you lose this .jks file, Google Play will NOT let you update the app.
echo.
echo Ready for release build:
echo Run: npx cap sync android
echo Then in Android Studio: Build -> Generate Signed Bundle / APK -> Android App Bundle (.aab)
echo ========================================================
pause
