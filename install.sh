#!/usr/bin/env bash
set -e

echo "🚀 Installing HoTon CLI..."

# Check node version
NODE_VER=$(node -e "process.exit(parseInt(process.version.slice(1)) < 18 ? 1 : 0)" 2>&1) || {
  echo "❌ Node.js 18+ required. Current: $(node --version)"
  exit 1
}

# Build
npm install
npm run build

# Link globally
npm link 2>/dev/null || {
  # Fallback: set npm prefix to avoid sudo
  npm config set prefix ~/.npm-global
  npm link
  PROFILE="${HOME}/.zshrc"
  [[ -f "${HOME}/.bashrc" && ! -f "${HOME}/.zshrc" ]] && PROFILE="${HOME}/.bashrc"
  if ! grep -q 'npm-global/bin' "$PROFILE" 2>/dev/null; then
    echo 'export PATH="$HOME/.npm-global/bin:$PATH"' >> "$PROFILE"
    echo "⚠️  Added ~/.npm-global/bin to PATH in $PROFILE"
    echo "   Run: source $PROFILE"
  fi
}

echo "✅ HoTon CLI installed! Run: hoton --help"
