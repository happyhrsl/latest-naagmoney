#!/bin/bash
# Enable the repo's pre-push hook (blocks force-push to main).
# Run once after cloning: bash scripts/setup-hooks.sh
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
git -C "$ROOT" config core.hooksPath ".githooks"
echo "✅ Git hooks enabled (core.hooksPath = .githooks)"
echo "   The pre-push hook blocks 'git push --force' to main."
echo "   To override (only if intentional): git push --no-verify --force-with-lease origin main"
