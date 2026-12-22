#!/bin/bash
# Resets NutriBudget to the starting demo data (demo@nutribudget.app / demo1234, 420 points).
# Close the NutriBudget window first.

pause() {
  echo
  read -n 1 -s -r -p "Press any key to close this window."
  echo
}

cd "$(dirname "$0")" || { echo "Could not open the NutriBudget folder."; pause; exit 1; }
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; fi

echo "Make sure the NutriBudget window is closed before you reset."
echo
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed yet. Double-click \"Start NutriBudget (Mac).command\" first. It installs everything."
  pause; exit 1
fi
node --disable-warning=ExperimentalWarning scripts/reset.js
pause
