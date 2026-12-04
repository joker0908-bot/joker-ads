#!/usr/bin/env bash
# 用受限密钥调用服务器上的强制命令。失败时只打印分类，不打印密钥、主机或地址。
set -euo pipefail
umask 077
dir="${RUNNER_TEMP:-/tmp}/ad-sync-ssh"
mkdir -p "$dir"
key="$dir/id_ed25519"
known="$dir/known_hosts"
printf '%s\n' "${DEPLOY_KEY:-}" > "$key"
printf '%s\n' "${DEPLOY_KNOWN_HOSTS:-}" > "$known"
chmod 600 "$key" "$known"

say() { printf '%s\n' "$1" >&2; }

[[ -n "${DEPLOY_KEY:-}" ]] || { say "部署 SSH 失败：密钥为空"; exit 1; }
[[ -n "${DEPLOY_KNOWN_HOSTS:-}" ]] || { say "部署 SSH 失败：known_hosts 为空"; exit 1; }
[[ -s "$key" ]] || { say "部署 SSH 失败：密钥文件为空"; exit 1; }
[[ -s "$known" ]] || { say "部署 SSH 失败：known_hosts 文件为空"; exit 1; }
grep -q 'BEGIN .*PRIVATE KEY' "$key" || { say "部署 SSH 失败：密钥内容不是私钥"; exit 1; }
command -v ssh >/dev/null 2>&1 || { say "部署 SSH 失败：运行器没有 ssh 客户端"; exit 1; }
[[ "${GITHUB_SHA:-}" =~ ^[a-f0-9]{40}$ ]] || { say "部署 SSH 失败：修订号不是 40 位提交 SHA"; exit 1; }

# 地址只留在脚本里，避免工作流步骤回显。
host='107.149.129.35'
port=32356
err="$dir/stderr"
out="$dir/stdout"
set +e
ssh -i "$key" -p "$port" \
  -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$known" \
  -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=20 -o ServerAliveInterval=15 \
  -o LogLevel=DEBUG1 \
  "root@${host}" "$GITHUB_SHA" >"$out" 2>"$err"
code=$?
set -e
python3 - "$code" "$err" "$out" << 'PY'
import re, sys
code = int(sys.argv[1])
err = open(sys.argv[2], errors="replace").read()
out = open(sys.argv[3], errors="replace").read()
if code == 0:
    for marker in ("开始安装发布编译依赖", "开始隔离安装并验收后台依赖", "已核对当前生产回执，跳过重复发布"):
        if marker in out.splitlines():
            print(marker)
    sys.exit(0)
text = "\n".join(line for line in err.splitlines() if not line.startswith("debug")) + "\n" + out
transport = "尚未确认建立 SSH 连接"
if re.search(r"^debug1: Connection established\.", err, re.M):
    transport = "已建立 TCP 连接"
if re.search(r"^(?:debug1: )?Authenticated to ", err, re.M):
    transport = "SSH 公钥认证已通过"
if re.search(r"^debug1: Sending command: ", err, re.M):
    transport = "SSH 已发送部署命令"
if re.search(r"^debug1: Exit status " + str(code) + r"\s*$", err, re.M):
    transport = "远端返回了退出状态"

phases = (
    "开始安装发布编译依赖",
    "开始核对线上文件",
    "开始隔离安装并验收后台依赖",
    "开始安装生产文件",
    "开始校验公网入口",
    "开始写入生产回执",
)
phase = next((step for step in reversed(phases) if step in out.splitlines()), None)
if not phase and re.search(r"^PASS audited release manifest ", out, re.M):
    phase = "远端已生成发布清单"

def has(pat):
    return re.search(pat, text, re.I) is not None
if has(r"command not found"):
    msg = "运行器没有 ssh 客户端"
elif has(r"invalid format|error in libcrypto|Load key|UNPROTECTED PRIVATE KEY|bad permissions"):
    msg = "私钥无法加载（格式或文件权限）"
elif has(r"Could not resolve|Name or service not known|Temporary failure in name resolution"):
    msg = "主机名无法解析"
elif phase == "开始安装发布编译依赖" and has(r"ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED"):
    msg = "生产端 npm 安装编译依赖时网络读取失败"
elif phase == "开始隔离安装并验收后台依赖":
    msg = "后台依赖隔离安装或验收未通过，尚未切换生产依赖"
elif has(r"timed out|Operation timed out"):
    msg = "连接或远端操作超时"
elif has(r"Connection refused|Connection reset"):
    msg = "连接被拒绝或中途重置"
elif has(r"Host key verification failed|REMOTE HOST IDENTIFICATION|No .+ host key is known"):
    msg = "主机密钥与 known_hosts 不一致"
elif has(r"Permission denied|Authentication failed|Too many authentication"):
    msg = "公钥认证被拒绝"
elif has(r"Unexpected runtime drift|Expected runtime file missing"):
    msg = "生产文件与上次回执不一致，部署未覆盖该文件"
elif has(r"无法识别首页旧跳转脚本|无法识别首页|找不到唯一的|发现未知的旧 iPhone"):
    msg = "线上入口与已知版本不一致"
elif has(r"Both application services healthy"):
    msg = "生产应用未通过服务健康检查"
elif has(r"线上文件哈希|线上前端哈希|首页仍有旧移动端跳转|旧描述文件应跳到安装说明"):
    msg = "新版本未通过服务器侧公网检查"
elif not text.strip():
    msg = "部署命令没有可分类的输出"
else:
    msg = "未分类的客户端或远端错误，退出码 %d" % code
print("部署 SSH 失败：" + msg, file=sys.stderr)
print(f"退出码 {code}，连接进度为「{transport}」", file=sys.stderr)
if phase:
    print("最后收到的发布进度为「" + phase + "」", file=sys.stderr)
sys.exit(code if code else 1)
PY
