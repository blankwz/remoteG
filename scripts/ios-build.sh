#!/usr/bin/env bash
# remoteG iOS 初版（v1）本地一键初始化、合并权限清单与打包脚本（macOS + Xcode）。
#
# 用法：
#   ./scripts/ios-build.sh --init         # 仅初始化 Xcode 工程 + 合并 Info.ios.plist
#   ./scripts/ios-build.sh --sim          # 编译 iOS 模拟器静态库 (aarch64-apple-ios-sim) 并打开 Xcode（免 Apple ID 本地测试）
#   ./scripts/ios-build.sh --ipa          # 编译真机静态库 (aarch64-apple-ios) + 导出无签名 .ipa（默认）
#   ./scripts/ios-build.sh --open-xcode   # 准备好真机静态库后打开 Xcode（免费 Apple ID 直装真机）
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/apps/rd-controller"
TAURI_DIR="$APP_DIR/src-tauri"
APPLE_DIR="$TAURI_DIR/gen/apple"
OUT_DIR="$ROOT_DIR/mobile-out"

MODE="ipa"
if [[ "${1:-}" == "--init" ]]; then
  MODE="init"
elif [[ "${1:-}" == "--sim" ]]; then
  MODE="sim"
elif [[ "${1:-}" == "--open-xcode" ]]; then
  MODE="open-xcode"
elif [[ "${1:-}" == "--ipa" || -z "${1:-}" ]]; then
  MODE="ipa"
else
  echo "用法: $0 [--init | --sim | --ipa | --open-xcode]" >&2
  exit 2
fi

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "错误：未检测到 Xcode（xcodebuild），请先安装 Xcode 并执行 xcode-select。" >&2
  exit 1
fi

echo "==> [1/5] 检查 Rust iOS 目标 (aarch64-apple-ios)"
if ! rustup target list --installed | grep -q "^aarch64-apple-ios$"; then
  rustup target add aarch64-apple-ios
fi

echo "==> [2/5] 构建前端资源 (apps/rd-controller/dist)"
cd "$APP_DIR"
if [[ -x "$APP_DIR/node_modules/.bin/vite" ]]; then
  "$APP_DIR/node_modules/.bin/tsc"
  "$APP_DIR/node_modules/.bin/vite" build
else
  pnpm build
fi

echo "==> [3/5] 初始化 Tauri iOS Xcode 工程并合并 Info.ios.plist"
export NONINTERACTIVE=1
if [[ ! -d "$APPLE_DIR" ]]; then
  if [[ -x "$APP_DIR/node_modules/.bin/tauri" ]]; then
    "$APP_DIR/node_modules/.bin/tauri" ios init --ci
  else
    pnpm tauri ios init --ci
  fi
fi

TARGET_PLIST="$(find "$APPLE_DIR" -maxdepth 2 -name "Info.plist" | head -n 1)"
if [[ -z "$TARGET_PLIST" ]]; then
  echo "错误：未在 $APPLE_DIR 下找到生成的 Info.plist" >&2
  exit 1
fi
python3 "$ROOT_DIR/scripts/ios-merge-plist.py" "$TAURI_DIR/Info.ios.plist" "$TARGET_PLIST"

if [[ "$MODE" == "init" ]]; then
  echo "✅ iOS Xcode 工程已初始化并合并 Info.ios.plist：$APPLE_DIR"
  exit 0
fi

if [[ "$MODE" == "sim" ]]; then
  echo "==> [4/5] 交叉编译 Rust iOS 模拟器静态库 (aarch64-apple-ios-sim --release + custom-protocol)"
  if ! rustup target list --installed | grep -q "^aarch64-apple-ios-sim$"; then
    rustup target add aarch64-apple-ios-sim
  fi
  cargo build --manifest-path "$TAURI_DIR/Cargo.toml" --target aarch64-apple-ios-sim --release --features tauri/custom-protocol --lib
  STATIC_LIB="$ROOT_DIR/target/aarch64-apple-ios-sim/release/librd_controller_lib.a"
else
  echo "==> [4/5] 交叉编译 Rust 控制端核心静态库 (aarch64-apple-ios --release + custom-protocol)"
  cargo build --manifest-path "$TAURI_DIR/Cargo.toml" --target aarch64-apple-ios --release --features tauri/custom-protocol --lib
  STATIC_LIB="$ROOT_DIR/target/aarch64-apple-ios/release/librd_controller_lib.a"
fi

if [[ ! -f "$STATIC_LIB" ]]; then
  echo "错误：未找到编译产物 $STATIC_LIB" >&2
  exit 1
fi

mkdir -p "$APPLE_DIR/Externals/arm64/release" "$APPLE_DIR/Externals/arm64/debug"
cp "$STATIC_LIB" "$APPLE_DIR/Externals/arm64/release/libapp.a"
cp "$STATIC_LIB" "$APPLE_DIR/Externals/arm64/release/librd_controller_lib.a"
cp "$STATIC_LIB" "$APPLE_DIR/Externals/arm64/debug/libapp.a"
cp "$STATIC_LIB" "$APPLE_DIR/Externals/arm64/debug/librd_controller_lib.a"

PROJ="$(find "$APPLE_DIR" -maxdepth 1 -name "*.xcodeproj" | head -n 1)"
if [[ -z "$PROJ" ]]; then
  echo "错误：未在 $APPLE_DIR 下找到 .xcodeproj" >&2
  exit 1
fi

python3 - "$PROJ/project.pbxproj" <<'PY'
import re, sys
path = sys.argv[1]
txt = open(path, "r", encoding="utf-8").read()
new_txt, n = re.subn(
    r'(shellScript\s*=\s*")((?:\\.|[^"\\])*xcode-script(?:\\.|[^"\\])*)(";)',
    r'\1echo Using prebuilt Rust staticlib\\n\3',
    txt,
)
if n >= 1:
    open(path, "w", encoding="utf-8").write(new_txt)
    print(f"Patched {n} xcode-script phase(s) in {path}")
PY

if [[ "$MODE" == "sim" ]]; then
  echo "✅ iOS 模拟器静态库已就绪，正在打开 Xcode：$PROJ"
  echo "   提示：无需 Apple ID，直接在 Xcode 顶部选择任意 iPhone / iPad Simulator，按 Cmd+R 即可运行。"
  open "$PROJ"
  exit 0
fi

if [[ "$MODE" == "open-xcode" ]]; then
  echo "✅ 已准备完毕，正在打开 Xcode：$PROJ"
  echo "   提示：在 Xcode 的 Signing & Capabilities 中选择你的免费 Apple ID (Personal Team)，连接 iPhone/iPad 按 Cmd+R 即可直装。"
  open "$PROJ"
  exit 0
fi

echo "==> [5/5] xcodebuild 构建无签名真机 .app 并打包 .ipa"

SCHEME="$(xcodebuild -list -project "$PROJ" | awk '/Schemes:/{flag=1;next} flag && NF{print $1; exit}')"
echo "Using Xcode project: $PROJ (scheme: $SCHEME)"

xcodebuild \
  -project "$PROJ" \
  -scheme "$SCHEME" \
  -configuration release \
  -sdk iphoneos \
  -arch arm64 \
  -derivedDataPath "$APPLE_DIR/build/DerivedData" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  AD_HOC_CODE_SIGNING_ALLOWED=YES \
  OTHER_LDFLAGS='$(inherited) -lresolv' \
  build

mkdir -p "$OUT_DIR/Payload"
rm -rf "$OUT_DIR/Payload"/*
APP_PATH="$(find "$APPLE_DIR/build/DerivedData/Build/Products/release-iphoneos" "$APPLE_DIR/build/DerivedData/Build/Products/Release-iphoneos" -maxdepth 1 -name "*.app" 2>/dev/null | head -n 1)"
if [[ -z "$APP_PATH" ]]; then
  echo "错误：未找到构建出的 .app 产物" >&2
  exit 1
fi

cp -R "$APP_PATH" "$OUT_DIR/Payload/"
(cd "$OUT_DIR" && rm -f rd-controller-ios-unsigned.ipa && zip -qr rd-controller-ios-unsigned.ipa Payload)
rm -rf "$OUT_DIR/Payload"

echo "✅ iOS 无签名 IPA 构建完成：$OUT_DIR/rd-controller-ios-unsigned.ipa"
ls -lh "$OUT_DIR/rd-controller-ios-unsigned.ipa"
