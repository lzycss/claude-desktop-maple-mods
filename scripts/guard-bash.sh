#!/bin/bash
# PreToolUse(Bash) 安全拦截：命中危险命令则退出码 2 阻断，并用中文告诉 Claude 原因
cmd=$(jq -r '.tool_input.command // empty' 2>/dev/null)
[ -z "$cmd" ] && exit 0

block() {
  echo "已被安全钩子拦截：$1。如确需执行，请让用户在终端里亲自运行。" >&2
  exit 2
}

# 递归强删根目录、家目录、盘符通配
if echo "$cmd" | grep -Eq 'rm[[:space:]]+(-[a-zA-Z]*[rR][a-zA-Z]*[[:space:]]+)+(-[a-zA-Z]+[[:space:]]+)*("?(/|~|\$HOME|/\*|~/|\$HOME/)"?)([[:space:]]|$)'; then
  block "递归删除根目录或家目录"
fi
echo "$cmd" | grep -Eq '(^|[;&|[:space:]])sudo[[:space:]]+rm([[:space:]]|$)' && block "sudo rm"
echo "$cmd" | grep -Eq 'git[[:space:]]+push[^|;&]*(--force([[:space:]]|$)|[[:space:]]-f([[:space:]]|$))' && ! echo "$cmd" | grep -q -- '--force-with-lease' && block "git 强制推送"
echo "$cmd" | grep -Eq '(^|[;&|[:space:]])(mkfs(\.[a-z0-9]+)?|diskutil[[:space:]]+(erase|zeroDisk|secureErase))([[:space:]]|$)' && block "格式化磁盘"
echo "$cmd" | grep -Eq 'dd[[:space:]].*of=/dev/' && block "dd 写入设备"
echo "$cmd" | grep -Eq '(curl|wget)[^|]*\|[[:space:]]*(sudo[[:space:]]+)?(ba|z)?sh' && block "下载后直接管道执行脚本"
echo "$cmd" | grep -Eq 'chmod[[:space:]]+-R[[:space:]]+7[0-7][0-7][[:space:]]+(/|~)([[:space:]]|$)' && block "递归放开根目录或家目录权限"
exit 0
