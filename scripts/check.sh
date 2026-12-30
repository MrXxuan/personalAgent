#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh
mkdir -p .work
for src in web/*.js scripts/*.cjs; do node --check "$src"; done
node scripts/test-film-plan.cjs
go vet ./...
go test -count=1 ./...
if [[ "$(uname)" == Darwin ]]; then
    swiftc mac/DailySchedule.swift scripts/DailyScheduleTest.swift -o .work/check-daily
    .work/check-daily
    swiftc mac/PaperImport.swift scripts/PaperImportTest.swift -o .work/check-import
    .work/check-import
    go test -c -o .work/studio-browser.test .
    swiftc -target arm64-apple-macosx13.0 mac/Narration.swift mac/StudioExport.swift scripts/StudioWebKitTest.swift -o .work/check-webkit
    .work/check-webkit
    swiftc -target arm64-apple-macosx13.0 mac/Narration.swift mac/StudioExport.swift scripts/NarrationTest.swift -o .work/check-narration
    .work/check-narration
    OUT_DIR="${OUT_DIR:-.work/check-build}" bash scripts/build.sh
else
    CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o .work/check-windows.exe .
fi
