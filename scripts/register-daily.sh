#!/bin/bash
# The installed application uses the same validated schedule for preferences
# and re-registration. Existing reminder times and the off switch survive.
set -eu
app="$HOME/Applications/个人助理.app/Contents/MacOS/PersonalAssistant"
if [ ! -x "$app" ]; then
    echo "请先将个人助理.app 放到 ~/Applications 中。" >&2
    exit 1
fi
"$app" --register-daily
