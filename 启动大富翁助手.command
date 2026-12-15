#!/bin/zsh
# 从 Finder 双击时，补上常见的 Node 安装路径。
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd -- "$(dirname -- "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  print 'Install Node.js before starting.'
  read -r '?Press Enter to close.'
  exit 1
fi
node scripts/serve.mjs --open
result=$?
if (( result != 0 )); then
  read -r '?Press Enter to close.'
fi
exit "$result"
