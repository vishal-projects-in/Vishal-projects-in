# Vishal Wave — Android APK Build Files

1. Ready-to-build Android Studio / Gradle APK project is located at:
   `android-apk/` (Package ID: `com.vishalwave.music`, Version: `3.0.0`)

2. When building a signed binary `.apk`:
   - In the app's Export menu -> **Generate & Download Android APK (.apk)**:
     Requires your Vishal Wave app URL to be publicly Shared/Deployed over HTTPS (`https://.../manifest.json`). When invoked against a public URL, the backend compiles a signed `.apk` via PWABuilder CloudAPK and saves it directly to `public/downloads/Vishal-Wave-v3.0.0.apk`.
   - Or open `android-apk/` in Android Studio -> **Build -> Generate Signed Bundle / APK -> APK**, or run `public/uptodown/build-uptodown-apk.sh <PUBLIC_HTTPS_URL>`.
