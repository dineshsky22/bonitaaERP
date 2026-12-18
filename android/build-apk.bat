@echo off
rem Builds the Bonitaa ERP Android app and puts it where the ERP offers it for download (/download/bonitaa-erp.apk).
rem Uses the build tools in C:\Users\Dinesh\android-build (JDK 17, Android SDK, Gradle cache, signing key).
rem For another server: build-apk.bat https://erp.example.com
set B=C:\Users\Dinesh\android-build
set JAVA_HOME=%B%\jdk\jdk-17.0.21.1+2
set ANDROID_HOME=%B%\sdk
set GRADLE_USER_HOME=%B%\gradle
set PATH=%JAVA_HOME%\bin;%PATH%
cd /d "%~dp0"
if "%~1"=="" (call gradlew.bat assembleRelease) else (call gradlew.bat assembleRelease -PerpServer=%~1)
if errorlevel 1 exit /b 1
if not exist "..\server\data\downloads" mkdir "..\server\data\downloads"
copy /y "app\build\outputs\apk\release\app-release.apk" "..\server\data\downloads\bonitaa-erp.apk" >nul
echo.
echo APK ready: server\data\downloads\bonitaa-erp.apk
echo On the server, copy it to /var/lib/bonitaa-erp/downloads/bonitaa-erp.apk
