#!/usr/bin/env python3
"""Generate a topical Fermi problem with the local reasoning model, verify its
factor chain reconstructs (math guard), and print it as a problems.js object.

Usage:  python3 gen_problem.py [theme]
Requires shalini.local Ollama up (qwen3.6:35b-a3b). If unreachable, exits 2.
"""
import json, sys, subprocess, urllib.request, re

HOST = "http://shalini.local:11434"
MODEL = "qwen3.6:35b-a3b"
THEME = sys.argv[1] if len(sys.argv) > 1 else "sports, business, tech, politics, or current events"

PROMPT = f"""Invent ONE original Fermi estimation problem about {THEME} (NOT a classic).
Return STRICT JSON only:
{{"title","question","unit","category","answer":<number>,
  "givens":[{{"value":"~X","label":"..."}}],
  "factors":[{{"label":"...","value":<number>,"op":"mul|div"}}]}}
2-4 factors that multiply/divide to ~answer. answer is a plain number. No prose."""

def ask():
    body = json.dumps({"model": MODEL, "prompt": PROMPT, "stream": False,
                       "options": {"temperature": 0.9}}).encode()
    try:
        r = urllib.request.urlopen(HOST + "/api/generate", body, timeout=180)
    except Exception as e:
        print(f"unreachable: {e}", file=sys.stderr); sys.exit(2)
    return json.loads(r.read())["response"]

def extract(txt):
    m = re.search(r"\{.*\}", txt, re.S)
    return json.loads(m.group(0)) if m else None

def verify(p):
    v = None
    for f in p["factors"]:
        x = float(f["value"]); v = x if v is None else (v / x if f["op"] == "div" else v * x)
    return v, abs((__import__("math").log10(v) - __import__("math").log10(p["answer"]))) <= 1

p = extract(ask())
if not p: print("parse failed", file=sys.stderr); sys.exit(1)
prod, ok = verify(p)
if not ok:
    print(f"MATH-CHECK FAIL: chain={prod:.2g} vs answer={p['answer']:.2g}", file=sys.stderr); sys.exit(1)
print(f"OK: {p['title']} | chain {prod:.2g} ~ answer {p['answer']:.2g}", file=sys.stderr)
print(json.dumps(p, indent=2))
