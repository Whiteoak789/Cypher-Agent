#!/usr/bin/env bash
set -euo pipefail

launcher="${BASH_SOURCE[0]}"
while [[ -L "$launcher" ]]; do
  launcher_dir="$(cd -- "$(dirname -- "$launcher")" && pwd -P)"
  launcher="$(readlink "$launcher")"
  if [[ "$launcher" != /* ]]; then
    launcher="$launcher_dir/$launcher"
  fi
done
project_dir="$(cd -- "$(dirname -- "$launcher")" && pwd -P)"
launcher="$project_dir/cypher"

if [[ "${1:-}" == "--install" ]]; then
  bin_dir="$HOME/.local/bin"
  mkdir -p "$bin_dir"
  if [[ ! -e "$bin_dir/cypher" && ! -L "$bin_dir/cypher" ]]; then
    ln -s "$launcher" "$bin_dir/cypher"
  elif [[ ! "$bin_dir/cypher" -ef "$launcher" ]]; then
    printf 'A different launcher already exists at %s/cypher.\n' "$bin_dir" >&2
    exit 1
  fi
  printf 'Installed %s/cypher\n' "$bin_dir"
  case ":$PATH:" in
    *":$bin_dir:"*) ;;
    *) printf 'Add this line to your shell startup file, then open a new terminal:\nexport PATH="$HOME/.local/bin:$PATH"\n' ;;
  esac
  exit 0
fi

if ! command -v npm >/dev/null 2>&1; then
  printf 'Install Node.js and npm before starting Cypher Agent.\n' >&2
  exit 1
fi

cd "$project_dir/web"
printf 'Starting the Cypher Agent dashboard with sample data.\n'
if [[ ! -x node_modules/.bin/next ]]; then
  npm ci
fi

printf 'Open http://127.0.0.1:3000 once the server is ready.\n'
export NEXT_PUBLIC_MOCK=1
exec npm run dev -- --hostname 127.0.0.1 --port 3000
