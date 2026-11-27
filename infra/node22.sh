# Puts Node 22 on PATH in CloudShell (it ships Node 20, the project needs 22).
# Usage: source infra/node22.sh   (installs into /tmp once per CloudShell session, ~20 s)
if node -v 2>/dev/null | grep -q '^v22\.'; then
  return 0 2>/dev/null || exit 0
fi
NODE_DIR=$(ls -d /tmp/node-v22.*-linux-x64 2>/dev/null | head -1)
if [ -z "$NODE_DIR" ]; then
  FILE=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/ | grep -o 'node-v22[0-9.]*-linux-x64.tar.xz' | head -1)
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$FILE" | tar -xJ -C /tmp
  NODE_DIR=/tmp/${FILE%.tar.xz}
fi
export PATH="$NODE_DIR/bin:$PATH"
node -v
