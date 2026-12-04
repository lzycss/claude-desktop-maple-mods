#!/usr/bin/env python3
"""取 Claude 账号的真实额度（5 小时 / 7 天），向标准输出打印一行 JSON。

令牌只在本进程内存里用，只发给 api.anthropic.com，不写盘、不打印。
只用现成的访问令牌，不去刷新（刷新会让桌面版的登录失效）。
失败时输出 {"ok": false, "error": "..."}，状态栏会退回引擎读数。
"""
import base64, hashlib, json, os, subprocess, sys, time, urllib.error, urllib.request


def fail(msg):
    print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False))
    sys.exit(0)


def get_token():
    pw = subprocess.run(
        ["security", "find-generic-password", "-s", "Claude Safe Storage", "-w"],
        capture_output=True, text=True, timeout=10,
    ).stdout.strip()
    if not pw:
        fail("keychain")
    key = hashlib.pbkdf2_hmac("sha1", pw.encode(), b"saltysalt", 1003, 16)
    cfg = json.load(open(os.path.expanduser("~/Library/Application Support/Claude/config.json")))
    raw = base64.b64decode(cfg["oauth:tokenCacheV2"])
    if raw[:3] != b"v10":
        fail("format")
    out = subprocess.run(
        ["openssl", "enc", "-d", "-aes-128-cbc", "-K", key.hex(), "-iv", (b" " * 16).hex()],
        input=raw[3:], capture_output=True, timeout=10,
    ).stdout
    cache = json.loads(out)
    now_ms = time.time() * 1000
    # 用量接口要 user:profile 范围；挑一个没过期的
    for k, v in cache.items():
        scope = k.split("https://api.anthropic.com:", 1)[-1]
        if "user:profile" in scope and v.get("token") and v.get("expiresAt", 0) > now_ms + 60_000:
            return v["token"]
    fail("no-valid-token")


CACHE = os.path.expanduser("~/.claude/cache/usage.json")
FRESH_MS = 20_000  # 缓存 20 秒内直接用，所有会话共享，接口最多每 20 秒打一次


def read_cache():
    try:
        return json.load(open(CACHE))
    except Exception:  # noqa: BLE001
        return None


def write_cache(obj):
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    tmp = CACHE + f".{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, CACHE)


def main():
    now_ms = int(time.time() * 1000)
    # 推送模式：会话把自己刚收到的引擎读数写进共享缓存，其他会话下一次轮询就能读到
    if len(sys.argv) > 1 and sys.argv[1] == "--push":
        try:
            inc = json.loads(sys.stdin.read())
            out = {"ok": True, "at": now_ms, "src": "push"}
            for name in ("five_hour", "seven_day"):
                if isinstance(inc.get(name), dict) and inc[name].get("pct") is not None:
                    out[name] = inc[name]
            cur = read_cache()
            # 引擎读数只有整数：和缓存里的精确值差不到 1 个点就保留精确值，不降精度
            if cur and cur.get("ok"):
                for name in ("five_hour", "seven_day"):
                    c, n = cur.get(name), out.get(name)
                    if c and n and c.get("resets_at") and n.get("resets_at") == c.get("resets_at") or (c and n and abs(c["pct"] - n["pct"]) < 1):
                        if abs(c["pct"] - n["pct"]) < 1:
                            out[name] = c
                if all(out.get(k) == cur.get(k) for k in ("five_hour", "seven_day") if k in out):
                    print(json.dumps({"ok": True}))
                    return
            write_cache(out)
        except Exception as e:  # noqa: BLE001
            fail(type(e).__name__)
        print(json.dumps({"ok": True}))
        return

    cur = read_cache()
    if "--force" not in sys.argv and cur and cur.get("ok") and now_ms - cur.get("at", 0) < FRESH_MS:
        print(json.dumps(cur))
        return
    try:
        tok = get_token()
        req = urllib.request.Request(
            "https://api.anthropic.com/api/oauth/usage",
            headers={
                "Authorization": "Bearer " + tok,
                "anthropic-beta": "oauth-2025-04-20",
                "User-Agent": "claude-code/2.0",
            },
        )
        data = json.loads(urllib.request.urlopen(req, timeout=15).read())
    except urllib.error.HTTPError as e:
        fail(f"http-{e.code}")
    except Exception as e:  # noqa: BLE001
        fail(type(e).__name__)

    out = {"ok": True, "at": int(time.time() * 1000), "src": "api"}
    for name in ("five_hour", "seven_day"):
        w = data.get(name)
        if isinstance(w, dict):
            pct = w.get("utilization_precise", w.get("utilization"))
            if pct is not None:
                out[name] = {"pct": pct, "resets_at": w.get("resets_at")}
    write_cache(out)
    print(json.dumps(out))


main()
