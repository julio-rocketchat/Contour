#!/bin/bash
# Keep the original macOS invocation; Windows can invoke install.py directly.
set -eu
if [[ $(uname -s) == Darwin ]]; then
  exec python3 "$(dirname "$0")/install.py" "$@"
fi
exec python3.12 "$(dirname "$0")/install.py" "$@"
