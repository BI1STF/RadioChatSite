#!/usr/bin/env bash
# ============================================================
# RadioChat 官网 · 一键迁移脚本
#
# 将本 website/ 目录完整复制到另一个本地 GitHub 工程目录：
#   ./website/migrate.sh /path/to/other-repo
#   ./website/migrate.sh /path/to/other-repo --dest docs/website --force
#   ./website/migrate.sh /path/to/other-repo --commit --push
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET=""
DEST="website"
FORCE=0
COMMIT=0
PUSH=0

die() {
  printf '错误：%s\n' "$1" >&2
  exit 1
}

usage() {
  cat <<'EOF'
用法：
  migrate.sh <目标 GitHub 工程目录> [选项]

选项：
  --dest <相对路径>   目标仓库内的落盘目录，默认 website
                      （使用 . 表示直接复制到仓库根目录）
  --force             目标目录已存在且非空时覆盖同步（会删除目标内多余旧文件）
  --commit            复制完成后在目标仓库执行 git add + git commit
  --push              复制并提交后执行 git push（隐含 --commit）
  -h, --help          显示本帮助

示例：
  ./website/migrate.sh ~/Coding/my-site
  ./website/migrate.sh ~/Coding/my-site --dest website --force --commit --push
EOF
}

expand_home() {
  case "$1" in
    "~") printf '%s' "$HOME" ;;
    "~/"*) printf '%s/%s' "$HOME" "${1#\~/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --dest)
      [[ $# -ge 2 ]] || die "--dest 需要指定目录名"
      DEST="$2"
      shift 2
      ;;
    --force)
      FORCE=1
      shift
      ;;
    --commit)
      COMMIT=1
      shift
      ;;
    --push)
      PUSH=1
      COMMIT=1
      shift
      ;;
    -*)
      die "未知选项：$1（使用 --help 查看用法）"
      ;;
    *)
      if [[ -n "$TARGET" ]]; then
        die "只能指定一个目标目录"
      fi
      TARGET="$1"
      shift
      ;;
  esac
done

if [[ -z "$TARGET" ]]; then
  usage >&2
  exit 1
fi

TARGET="$(expand_home "$TARGET")"
[[ -d "$TARGET" ]] || die "目标目录不存在：$TARGET"
TARGET_ABS="$(cd "$TARGET" && pwd)"

DEST_EXPANDED="$(expand_home "$DEST")"
if [[ "$DEST_EXPANDED" = /* ]]; then
  DEST_ABS="$DEST_EXPANDED"
else
  DEST_ABS="$TARGET_ABS/$DEST_EXPANDED"
fi
# 归一化末尾以 . 或 .. 结尾的路径
mkdir -p "$DEST_ABS"
DEST_ABS="$(cd "$DEST_ABS" && pwd)"

# 防止把网站复制进网站自身或它的祖先目录（会递归/误删）
if [[ "$DEST_ABS" == "$SCRIPT_DIR" ]]; then
  die "目标目录就是当前 website 目录，无需迁移"
fi
if [[ "$DEST_ABS" == "$SCRIPT_DIR"/* ]]; then
  die "目标目录不能位于当前 website 源目录内部"
fi
if [[ "$SCRIPT_DIR" == "$DEST_ABS"/* ]]; then
  die "目标目录包含了 website 源目录，请换一个目标路径"
fi
if [[ ! -d "$DEST_ABS" ]]; then
  die "无法创建目标目录：$DEST_ABS"
fi

if [[ "$DEST_ABS" == "$TARGET_ABS" ]]; then
  DEST_FOR_GIT="."
else
  DEST_FOR_GIT="${DEST_ABS#"$TARGET_ABS"/}"
fi

# 非空目标默认拒绝覆盖，避免误删另一个仓库的文件（.git 不计入非空）
if [[ "$DEST_ABS" != "$SCRIPT_DIR" && -n "$(find "$DEST_ABS" -mindepth 1 -maxdepth 1 ! -name .git -print -quit 2>/dev/null || true)" && "$FORCE" -ne 1 ]]; then
  die "目标目录已存在且非空：${DEST_ABS}；如确认覆盖请追加 --force"
fi

if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete \
    --exclude '.DS_Store' \
    --exclude '.git' \
    --exclude '*.log' \
    --exclude 'node_modules' \
    "$SCRIPT_DIR"/ "$DEST_ABS"/
else
  # 无 rsync 时的兜底：清空目标目录后完整复制（目标为仓库根目录时保留 .git）
  if [[ "$DEST_ABS" == "$TARGET_ABS" ]]; then
    find "$DEST_ABS" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  else
    find "$DEST_ABS" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  fi
  cp -R "$SCRIPT_DIR"/. "$DEST_ABS"/
  find "$DEST_ABS" -name '.DS_Store' -delete 2>/dev/null || true
fi

# 迁移完整性校验
REQUIRED_FILES=(
  "index.html"
  "css/site.css"
  "js/site-i18n.js"
  "js/demo-events.js"
  "js/site.js"
  "demo/index.html"
  "demo/desktop.html"
  "demo/js/embed-agent.js"
  "demo/js/satellite-ephemeris.js"
  "demo/vendor/satellite.min.js"
  "assets/app-icon.png"
  "programmer/index.html"
  "programmer/desktop/desktop.js"
  "programmer/js/programmer-local-bridge.js"
  "robots.txt"
  "sitemap.xml"
)
for file in "${REQUIRED_FILES[@]}"; do
  [[ -f "$DEST_ABS/$file" ]] || die "迁移校验失败，缺少文件：$DEST_ABS/$file"
done

printf '已迁移官方网站到：%s\n' "$DEST_ABS"

if git -C "$TARGET_ABS" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  printf '目标目录是 Git 仓库：%s\n' "$TARGET_ABS"
  if [[ "$COMMIT" -eq 1 ]]; then
    git -C "$TARGET_ABS" add -- "$DEST_FOR_GIT"
    if git -C "$TARGET_ABS" diff --cached --quiet; then
      printf '没有可提交的变更。\n'
    else
      git -C "$TARGET_ABS" commit -m "feat(website): migrate RadioChat official website"
    fi
    if [[ "$PUSH" -eq 1 ]]; then
      git -C "$TARGET_ABS" push
    fi
  else
    printf '下一步：\n  cd "%s"\n  git add -- %s\n  git commit -m "feat(website): migrate RadioChat official website"\n' \
      "$TARGET_ABS" "$DEST_FOR_GIT"
  fi
else
  printf '提示：目标目录不是 Git 仓库，仅完成文件复制。\n'
fi
