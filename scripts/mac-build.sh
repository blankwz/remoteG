#!/usr/bin/env bash
# 本地 macOS 固定签名打包脚本：
# 使用本机 login keychain 中的「rd-controller Local Sign」证书签名，
# 使 macOS TCC 将「屏幕录制 / 辅助功能」绑定到固定证书+Bundle ID 而非二进制哈希，
# 后续每次本地重编覆盖 /Applications/rd-controller.app 均可直接沿用已授权限，无需反复勾选。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/apps/rd-controller"
BUNDLE_APP="$ROOT_DIR/target/release/bundle/macos/rd-controller.app"
DMG_DIR="$ROOT_DIR/target/release/bundle/dmg"
CERT_NAME="${RD_MAC_SIGN_IDENTITY:-rd-controller Local Sign}"

echo "==> [1/3] 构建 rd-controller.app（Release）..."
(cd "$APP_DIR" && pnpm tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}')

if security find-certificate -c "${CERT_NAME}" ~/Library/Keychains/login.keychain-db >/dev/null 2>&1; then
  echo "==> [2/3] 使用固定证书「${CERT_NAME}」签名，保持 macOS 隐私权限跨版本通用..."
  codesign --force --deep --sign "${CERT_NAME}" --identifier "com.rd.controller" "$BUNDLE_APP"
  echo "    签名 Designated Requirement："
  codesign --display -r - "$BUNDLE_APP" 2>&1 | sed 's/^/    /'
else
  echo "==> [2/3] 警告：未找到证书「${CERT_NAME}」，保留默认临时签名（覆盖安装后需重新授权）"
fi

VERSION=$(node -e "console.log(require('$APP_DIR/src-tauri/tauri.conf.json').version)")
ARCH=$(uname -m)
if [ "$ARCH" = "arm64" ]; then
  ARCH_TAG="aarch64"
else
  ARCH_TAG="$ARCH"
fi
DMG_OUT="$DMG_DIR/rd-controller_${VERSION}_${ARCH_TAG}.dmg"
mkdir -p "$DMG_DIR"
rm -f "$DMG_OUT"

echo "==> [3/3] 生成安装包 $DMG_OUT ..."
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
cp -R "$BUNDLE_APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "rd-controller" -srcfolder "$STAGE" -ov -format UDZO "$DMG_OUT" >/dev/null

echo ""
echo "✓ 打包完成："
echo "  APP: $BUNDLE_APP"
echo "  DMG: $DMG_OUT"
