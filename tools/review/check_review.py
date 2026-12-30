#!/usr/bin/env python3
"""Validate Alex dictation-review data and stroke coverage."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
data = json.loads((ROOT / "data/alex-dictation-review.json").read_text(encoding="utf-8"))
hanzi = {p.stem for p in (ROOT / "data/hanzi").glob("*.json")}
errors = []

words = data.get("words") or []
poems = data.get("poems") or []
d29 = [w for w in words if w.get("day") == "1229"]
d30 = [w for w in words if w.get("day") == "1230"]
if len(d29) != 38:
    errors.append(f"12月29日 words: {len(d29)} != 38")
if len(d30) != 31:
    errors.append(f"12月30日 words: {len(d30)} != 31")
if len(poems) != 2:
    errors.append("expected 2 poems")

ids = [w["id"] for w in words]
if len(ids) != len(set(ids)):
    errors.append("duplicate word ids")

need = set()
for w in words:
    for key in ("id", "day", "w", "py", "wrote", "wrongChars", "tip"):
        if not w.get(key):
            errors.append(f"{w.get('id')} missing {key}")
    for ch in w.get("wrongChars") or []:
        if ch not in w.get("w", ""):
            errors.append(f"{w['id']} wrong char {ch} not in {w['w']}")
        need.add(ch)
    need.update(w.get("w") or "")

for p in poems:
    for i, ln in enumerate(p.get("lines") or []):
        text = ln.get("text") or ""
        for ch in ln.get("blanks") or []:
            if ch not in text:
                errors.append(f"{p.get('id')} line {i} blank {ch} not in text")
            need.add(ch)
        need.update(ch for ch in text if "\u4e00" <= ch <= "\u9fff")

missing = sorted(ch for ch in need if ch not in hanzi)
if missing:
    errors.append("missing stroke data: " + "".join(missing))

# required words from the checked sheets
must29 = "连续 赶忙 眨眼 环节 伤员 刻苦 再三 陆续 难度 战斗打响 值班 考试 怒目圆睁 血丝 无尽 目瞪口呆 倒映 搬家 耳闻目睹 奥秘 不禁 放弃 坚持 司机 跌落 乐器 昆虫 轻快 温柔 争分夺秒 合奏 敲打 荣枯 尖刺 汇合 楚江 欲望".split()
must30 = "使劲 外祖父 羽毛 观察 成群结队 捕食 物产 一本正经 条纹 鹿角 机帆船 海滨小城 街道 视线 交界 山谷 朝阳 渔民 理睬 密密层层 照射 宝库 严严实实 显得 打扫 野兔 动摇 停止 朝向 内疚 深厚".split()
have29 = {w["w"] for w in d29}
have30 = {w["w"] for w in d30}
for w in must29:
    if w not in have29:
        errors.append("missing 12/29 word " + w)
for w in must30:
    if w not in have30:
        errors.append("missing 12/30 word " + w)
if sum(1 for w in d29 if w["w"] == "连续") != 2:
    errors.append("12月29日 should include 连续 twice (第4题 and 第18题)")
if any(w["w"] == "继续" for w in words):
    errors.append("继续 is not a marked item; 第18题 is 连续")
if any(w["w"] == "欠条" for w in words):
    errors.append("第69题 on 12月30日 is 内疚, not 欠条")
expect_n = {
    "d1229-5": 5, "d1229-13": 13, "d1229-18": 18, "d1229-22": 22,
    "d1229-26": 26, "d1229-27": 27, "d1229-40": 40, "d1229-43": 43,
    "d1229-47": 47, "d1229-64": 64, "d1229-76": 76, "d1229-77": 77,
    "d1229-80": 80, "d1230-69": 69,
}
by_id = {w["id"]: w for w in words}
# ids follow the sheet number after the data fix
for wid, n in {
    "d1229-5": 5, "d1229-13": 13, "d1229-18": 18, "d1229-64": 64, "d1230-69": 69,
}.items():
    if wid not in by_id or by_id[wid]["n"] != n:
        errors.append(f"{wid} should be sheet item {n}")
for w in words:
    if w["id"] != f"d{w['day']}-{w['n']}":
        errors.append(f"{w['id']} id does not match day/n {w['day']}-{w['n']}")

poem_blanks = []
for p in poems:
    for ln in p["lines"]:
        poem_blanks.extend(ln.get("blanks") or [])
for ch in "断此帆辞陵猿啼":
    if ch not in poem_blanks:
        errors.append("poem blank missing " + ch)

if errors:
    print("FAIL")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print(f"OK words={len(words)} poems={len(poems)} strokes={len(need)}")
