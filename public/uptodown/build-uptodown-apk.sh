#!/usr/bin/env bash
# ======================================================================
# Vishal Wave — Android TWA Release APK Builder (Bubblewrap CLI)
# Package ID: com.vishalwave.music
# Developer:  Vishal Nyk
#
# Usage:
#   chmod +x build-uptodown-apk.sh
#   ./build-uptodown-apk.sh [PUBLISHED_HTTPS_APP_URL]
#
# Notes:
# - Never commits or overwrites an existing release keystore.
# - After first signing, copy your keystore SHA-256 fingerprint into
#   public/.well-known/assetlinks.json and redeploy your HTTPS app so
#   Trusted Web Activity runs fullscreen without a browser URL bar.
# ======================================================================

set -euo pipefail

DEFAULT_URL="https://ais-pre-eohf4b4ipexjamnacl4f3c-737734429243.asia-southeast1.run.app"
APP_URL="${1:-$DEFAULT_URL}"
CLEAN_URL="${APP_URL%/}"

if [[ ! "$CLEAN_URL" =~ ^https:// ]]; then
  echo "ERROR: Published URL must use HTTPS (got: $CLEAN_URL)"
  exit 1
fi

echo ">> Verifying published Web App Manifest at ${CLEAN_URL}/manifest.json ..."
if ! curl -fsSI "${CLEAN_URL}/manifest.json" >/dev/null 2>&1; then
  echo "ERROR: Could not reach ${CLEAN_URL}/manifest.json"
  echo "Make sure Vishal Wave is deployed and publicly accessible over HTTPS before building."
  exit 1
fi

echo ">> Checking Digital Asset Links file at ${CLEAN_URL}/.well-known/assetlinks.json ..."
if curl -fsS "${CLEAN_URL}/.well-known/assetlinks.json" | grep -q "REPLACE_WITH_YOUR_RELEASE_KEYSTORE_SHA256_FINGERPRINT"; then
  echo "WARNING: assetlinks.json still contains the placeholder SHA-256 fingerprint."
  echo "         After generating/locating your release keystore, extract its SHA-256 with:"
  echo "           keytool -list -v -keystore ./vishal-wave-release.keystore -alias vishalwave"
  echo "         then update public/.well-known/assetlinks.json and redeploy."
fi

BUILD_DIR="./vishal-wave-android-build"
mkdir -p "$BUILD_DIR"

if [ -f "./twa-manifest.json" ] && [ ! -f "${BUILD_DIR}/twa-manifest.json" ]; then
  cp "./twa-manifest.json" "${BUILD_DIR}/twa-manifest.json"
fi

cd "$BUILD_DIR"

if [ -f "./twa-manifest.json" ]; then
  echo ">> Updating existing Bubblewrap TWA project (preserving existing keystore config)..."
  npx --yes @bubblewrap/cli update
else
  echo ">> Initializing new Bubblewrap TWA project from ${CLEAN_URL}/manifest.json ..."
  npx --yes @bubblewrap/cli init --manifest="${CLEAN_URL}/manifest.json"
fi

echo ">> Building signed Android release APK..."
npx --yes @bubblewrap/cli build

if [ -f "./app-release-signed.apk" ]; then
  cp "./app-release-signed.apk" "./Vishal-Wave-v3.0.0-release.apk"
  echo ""
  echo "Build completed! Signed APK saved to:"
  echo "  -> $(pwd)/Vishal-Wave-v3.0.0-release.apk"
  echo ""
  echo "Verify signature before publishing:"
  echo "  apksigner verify --print-certs ./Vishal-Wave-v3.0.0-release.apk"
else
  echo "Build finished. Check $(pwd)/app/build/outputs/apk/release/ for generated APK outputs."
fi
