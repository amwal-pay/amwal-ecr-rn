#!/bin/bash
# Copy dSYMs for the prebuilt React, ReactNativeDependencies, and Hermes
# frameworks into the archive. App Store symbol upload reads that folder,
# and these frameworks are not built locally.
set -euo pipefail

if [[ "${CONFIGURATION:-}" != "Release" ]]; then
  exit 0
fi
if [[ "${PLATFORM_NAME:-}" == *"simulator"* ]]; then
  exit 0
fi
if [[ -z "${DWARF_DSYM_FOLDER_PATH:-}" ]]; then
  echo "error: DWARF_DSYM_FOLDER_PATH is not set" >&2
  exit 1
fi
if [[ -z "${REACT_NATIVE_PATH:-}" ]]; then
  echo "error: REACT_NATIVE_PATH is not set" >&2
  exit 1
fi

RN_VERSION="$(/usr/bin/python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "${REACT_NATIVE_PATH}/package.json")"
HERMES_VERSION="$(/usr/bin/grep '^HERMES_VERSION_NAME=' "${REACT_NATIVE_PATH}/sdks/hermes-engine/version.properties" | /usr/bin/cut -d= -f2)"
CACHE="${HOME}/Library/Caches/react-native-prebuilt-dsyms/${RN_VERSION}"
mkdir -p "${CACHE}" "${DWARF_DSYM_FOLDER_PATH}"

download() {
  local url="$1"
  local dest="$2"
  if [[ -s "${dest}" ]]; then
    return
  fi
  echo "Downloading $(basename "${dest}")"
  /usr/bin/curl -fL --retry 3 -o "${dest}.partial" "${url}"
  /bin/mv "${dest}.partial" "${dest}"
}

ensure_dsym() {
  local tarball="$1"
  local member="$2"
  if [[ -d "${CACHE}/${member}" ]]; then
    return
  fi
  echo "Extracting ${member}"
  /usr/bin/tar -xzf "${tarball}" -C "${CACHE}" "${member}"
}

download \
  "https://repo1.maven.org/maven2/com/facebook/react/react-native-artifacts/${RN_VERSION}/react-native-artifacts-${RN_VERSION}-reactnative-core-dSYM-release.tar.gz" \
  "${CACHE}/reactnative-core-dSYM-release.tar.gz"
download \
  "https://repo1.maven.org/maven2/com/facebook/react/react-native-artifacts/${RN_VERSION}/react-native-artifacts-${RN_VERSION}-reactnative-dependencies-dSYM-release.tar.gz" \
  "${CACHE}/reactnative-dependencies-dSYM-release.tar.gz"
download \
  "https://repo1.maven.org/maven2/com/facebook/hermes/hermes-ios/${HERMES_VERSION}/hermes-ios-${HERMES_VERSION}-hermes-framework-dSYM-release.tar.gz" \
  "${CACHE}/hermes-framework-dSYM-release.tar.gz"

ensure_dsym "${CACHE}/reactnative-core-dSYM-release.tar.gz" "ios-arm64/React.framework.dSYM"
ensure_dsym "${CACHE}/reactnative-dependencies-dSYM-release.tar.gz" "ios-arm64/ReactNativeDependencies.framework.dSYM"
ensure_dsym "${CACHE}/hermes-framework-dSYM-release.tar.gz" "iphoneos/hermesvm.framework.dSYM"

/usr/bin/rsync -a "${CACHE}/ios-arm64/React.framework.dSYM" "${DWARF_DSYM_FOLDER_PATH}/"
/usr/bin/rsync -a "${CACHE}/ios-arm64/ReactNativeDependencies.framework.dSYM" "${DWARF_DSYM_FOLDER_PATH}/"
/usr/bin/rsync -a "${CACHE}/iphoneos/hermesvm.framework.dSYM" "${DWARF_DSYM_FOLDER_PATH}/"
