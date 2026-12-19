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
readonly CERT_NAME="rd-controller Local Sign"
if [ "$(uname -s)" != "Darwin" ]; then
  echo "错误：固定签名打包必须在 macOS 本机执行。" >&2
  exit 1
fi
if [ -n "${RD_MAC_SIGN_IDENTITY:-}" ] && [ "$RD_MAC_SIGN_IDENTITY" != "$CERT_NAME" ]; then
  echo "错误：本项目固定使用「$CERT_NAME」，不允许替换签名身份。" >&2
  exit 1
fi
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
if ! IDENTITIES=$(security find-identity -v -p codesigning "$KEYCHAIN"); then
  echo "错误：无法读取 login keychain 中的有效代码签名身份。" >&2
  exit 1
fi
CERT_SHA1=$(printf '%s\n' "$IDENTITIES" | awk -v name="$CERT_NAME" '
  length($2) == 40 && $2 !~ /[^[:xdigit:]]/ && $0 ~ ("\"" name "\"$") { print toupper($2) }
')
if [ "$(printf '%s\n' "$CERT_SHA1" | sed '/^$/d' | wc -l | tr -d '[:space:]')" != "1" ]; then
  echo "错误：login keychain 必须有且仅有一个有效的「${CERT_NAME}」代码签名身份（含私钥）。" >&2
  echo "请恢复原固定证书及私钥后重试；不会退回临时签名或继续生成安装包。" >&2
  exit 1
fi
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/signing" "$STAGE/package"

echo "==> [1/3] 构建 rd-controller.app（Release）..."
(cd "$APP_DIR" && pnpm tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}')

echo "==> [2/3] 使用固定证书「${CERT_NAME}」签名，保持 macOS 隐私权限跨版本通用..."
codesign --force --deep --sign "$CERT_SHA1" --identifier "com.rd.controller" "$BUNDLE_APP"
codesign --verify --deep --strict "$BUNDLE_APP"
codesign --display --extract-certificates="$STAGE/signing/cert-" "$BUNDLE_APP"
ACTUAL_SHA1=$(shasum -a 1 "$STAGE/signing/cert-0" | awk '{ print toupper($1) }')
if [ "$ACTUAL_SHA1" != "$CERT_SHA1" ]; then
  echo "错误：应用的实际签名证书与固定身份不一致，停止生成安装包。" >&2
  exit 1
fi
echo "    签名 Designated Requirement："
codesign --display -r - "$BUNDLE_APP" 2>&1 | sed 's/^/    /'

VERSION=$(node -p 'require(process.argv[1]).version' "$APP_DIR/src-tauri/tauri.conf.json")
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
cp -R "$BUNDLE_APP" "$STAGE/package/"
ln -s /Applications "$STAGE/package/Applications"
hdiutil create -volname "rd-controller" -srcfolder "$STAGE/package" -ov -format UDZO "$DMG_OUT" >/dev/null

echo ""
echo "✓ 打包完成："
echo "  APP: $BUNDLE_APP"
echo "  DMG: $DMG_OUT"
