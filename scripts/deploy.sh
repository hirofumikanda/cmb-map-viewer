#!/usr/bin/env bash
# ビューワをビルドし、gh-pagesブランチとして公開する。
# gh-pagesは毎回作り直す(履歴を残すと、タイルの分だけリポジトリが大きくなるため)。
set -euo pipefail
cd "$(dirname "$0")/.."

LIMIT_MB=1000 # GitHub Pagesの公開サイトの上限は1GB
remote=$(git remote get-url origin)
name=$(git config user.name)
email=$(git config user.email)
rev=$(git rev-parse --short HEAD)

for t in {planck,planck-q,planck-u,wmap}{,-mollweide}; do
  [ -f "viewer/public/tiles/$t/metadata.json" ] || { echo "タイルがありません: $t" >&2; exit 1; }
done
(cd viewer && npm run build)

size=$(($(du -sb viewer/dist | cut -f1) / 1000000))
echo "公開サイズ: ${size}MB"
[ "$size" -lt "$LIMIT_MB" ] || { echo "上限(${LIMIT_MB}MB)を超えています" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
touch viewer/dist/.nojekyll
export GIT_DIR="$work/.git" GIT_WORK_TREE="$PWD/viewer/dist"
git init -q -b gh-pages
git config core.compression 0 # PNGは圧縮済み
git add -A
git -c user.name="$name" -c user.email="$email" commit -q -m "Deploy $rev"
git push --force "$remote" gh-pages
