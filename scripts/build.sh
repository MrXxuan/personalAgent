#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
source scripts/env.sh
out="${OUT_DIR:-release}"
app="$out/个人助理.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cp mac/Info.plist "$app/"
cp mac/App.icns mac/qwen_worker.py "$app/Resources/"
go test .
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o "$app/MacOS/ZhiyuService" .
swiftc -target arm64-apple-macosx13.0 -O mac/*.swift -o "$app/MacOS/PersonalAssistant"
codesign --force -s - "$app/MacOS/ZhiyuService"
codesign --force -s - "$out/个人助理.app"
codesign --verify --deep --strict "$out/个人助理.app"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o "$out/PersonalAssistant-Windows-x64.exe" .
