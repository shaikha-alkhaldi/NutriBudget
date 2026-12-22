#!/bin/bash
# NutriBudget launcher for Mac. Double-click this file to start NutriBudget.
# It installs Node.js (free, from nodejs.org) the first time if this Mac does not have it.

pause() {
  echo
  read -n 1 -s -r -p "Press any key to close this window."
  echo
}
fail() {
  echo
  echo "Something went wrong: $1"
  [ -n "$2" ] && echo "$2"
  pause
  exit 1
}

# 1. Go into the NutriBudget folder (the folder this file is in)
cd "$(dirname "$0")" || fail "Could not open the NutriBudget folder."
[ -f "server.js" ] || fail "This file must stay inside the NutriBudget folder." "Put it back next to server.js and try again."

# Finder starts with a short PATH, so add the usual Node.js locations
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; fi

# 2. Is Node.js 22.5 or newer installed?
node_ok() {
  [ -z "$NB_TEST_PRETEND_NO_NODE" ] || return 1
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)' >/dev/null 2>&1
}

# 3. If not, download the official Node.js LTS installer from nodejs.org and run it
install_node() {
  echo "NutriBudget needs Node.js (free). This Mac does not have it yet, or it is too old."
  echo "Downloading the latest Node.js LTS from nodejs.org. This can take a minute."
  command -v curl >/dev/null 2>&1 || fail "curl is missing on this Mac." "Install Node.js LTS from https://nodejs.org, then double-click this file again."

  local ver
  ver=$(curl -fsSL https://nodejs.org/dist/index.json 2>/dev/null | tr '{' '\n' | grep '"lts":"' | head -n 1 | sed -E 's/.*"version":"(v[0-9.]+)".*/\1/')
  case "$ver" in v[0-9]*) ;; *) fail "Could not reach nodejs.org. Check the internet connection." "Or install Node.js LTS from https://nodejs.org by hand, then double-click this file again." ;; esac

  # The official Mac .pkg is universal: the same file works on Apple Silicon (M1, M2...) and Intel Macs.
  local arch file tmp sum expected
  arch=$(uname -m)
  file="node-$ver.pkg"
  echo "Node.js $ver for this Mac ($arch)."
  tmp=$(mktemp -d) || fail "Could not create a temporary folder."
  curl -fL --progress-bar -o "$tmp/$file" "https://nodejs.org/dist/$ver/$file" || fail "The download did not finish. Check the internet connection and try again."

  # Check the file is exactly the one nodejs.org published
  expected=$(curl -fsSL "https://nodejs.org/dist/$ver/SHASUMS256.txt" | grep " $file\$" | cut -d ' ' -f 1)
  sum=$(shasum -a 256 "$tmp/$file" | cut -d ' ' -f 1)
  [ -n "$expected" ] && [ "$sum" = "$expected" ] || fail "The download looks damaged. Please try again."

  if [ -n "$NB_TEST_PRETEND_NO_NODE" ]; then
    echo "TEST MODE: downloaded and checked $tmp/$file. Would now run: sudo installer -pkg \"$tmp/$file\" -target /"
    rm -rf "$tmp"; exit 0
  fi

  echo
  echo "Your Mac will now ask for your password."
  echo "Type the password you use to log in to this Mac, then press Return."
  echo "Nothing appears while you type. That is normal."
  echo
  sudo installer -pkg "$tmp/$file" -target / || fail "Node.js could not be installed." "This often happens on school or work laptops without administrator rights. Ask your IT admin to install Node.js LTS from https://nodejs.org, then double-click this file again."
  rm -rf "$tmp"
  export PATH="/usr/local/bin:$PATH"
  hash -r
  node_ok || fail "Node.js was installed, but it does not start." "Restart the Mac and double-click this file again."
  echo "Node.js is installed."
  echo
}

node_ok || install_node

# 4. Start NutriBudget. The server picks a free port, waits until it answers, then opens the browser.
echo "Starting NutriBudget..."
echo "To use it on a phone, connect the phone to the same Wi-Fi and type the \"On your phone\" address shown below."
echo "If your Mac asks whether node may accept incoming connections, click Allow."
echo "To let your class try it, open the \"Share with your class\" address shown below on this Mac."
node --disable-warning=ExperimentalWarning server.js --open
code=$?
if [ $code -ne 0 ]; then
  echo
  echo "NutriBudget stopped because of an error. The message above says what went wrong."
fi
pause
