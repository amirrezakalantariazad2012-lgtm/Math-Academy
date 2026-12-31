"""R5 MathLab tools (`آزمایشگاه ریاضی`) — pure-math verification via Node.

The interactive tools live in frontend/assets/js/mathlab_tools.js and are
pure frontend (no backend). Their math core (safe expression parser,
evaluator, root finder, triangle geometry, fractions) is exported with
module.exports, so these tests execute the *real* shipped code in Node and
assert exact values — no re-implementation in Python that could drift.

Also guards the safety contract: no eval/Function in the shipped file, and
the auto-mount hooks the coordinator integrates against stay present.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
JS = REPO_ROOT / "frontend" / "assets" / "js" / "mathlab_tools.js"
CSS = REPO_ROOT / "frontend" / "assets" / "css" / "mathlab_tools.css"

NODE_SCRIPT = r"""
const P = require(process.argv[1]);
const out = {};
const ev = (expr, x) => {
  const c = P.compileFunction(expr);
  return c.ok ? c.fn(x === undefined ? 0 : x) : 'ERR:' + c.error;
};
out.values = {
  linear: ev('2x+1', 3),
  quadratic: ev('x^2-2x-3', 3),
  negPower: ev('-x^2', 3),              // -(x^2), not (-x)^2
  powerRightAssoc: ev('2^3^2'),         // 2^(3^2) = 512
  powerNegExp: ev('2^-3'),
  implicit1: ev('2x', 4),
  implicit2: ev('(x+1)(x-1)', 3),
  implicit3: ev('3(x+2)', 1),
  absBars: ev('|x-1|', -2),
  absImplicit: ev('2|x|', -3),
  sqrtFn: ev('sqrt(x)', 9),
  sinNoParen: ev('sin x', Math.PI / 2),
  persianDigits: ev('۲x+۱', 3),
  yPrefix: ev('y = 3x', 2),
  piConst: ev('2pi'),
  lnE: ev('ln(e)'),
  log100: ev('log(100)'),
  divZeroIsNaN: Number.isNaN(ev('4/x', 0)),
  sqrtNegIsNaN: Number.isNaN(ev('sqrt(x)', -1)),
  logNegIsNaN: Number.isNaN(ev('log(x)', -5)),
  inverse: ev('4/x', 2),
};
out.errors = ['x^2+', 'alert(1)', 'x;evil', 'foo(x)', '((x+1)', '', '2**x', 'x^^2']
  .map(e => { const c = P.compileFunction(e); return c.ok ? 'NO-ERROR' : 'err'; });
const quad = P.analyzeFunction(P.compileFunction('x^2-2x-3').fn);
out.quad = { kind: quad.kind, vx: quad.vertex.x, vy: quad.vertex.y,
             axis: quad.axis, disc: quad.discriminant, opensUp: quad.opensUp };
const lin = P.analyzeFunction(P.compileFunction('2x+1').fn);
out.lin = { kind: lin.kind, slope: lin.slope, intercept: lin.intercept, root: lin.root };
out.otherKind = P.analyzeFunction(P.compileFunction('sin(x)').fn).kind;
out.rootsQuad = P.findRoots(P.compileFunction('x^2-2x-3').fn, -10, 10);
out.rootsInverse = P.findRoots(P.compileFunction('1/x').fn, -10, 10); // asymptote != root
out.rootsAbs = P.findRoots(P.compileFunction('|x-1|-2').fn, -10, 10);
const tri = P.triangleStats({x:0,y:0}, {x:4,y:0}, {x:0,y:3});       // 3-4-5
out.tri = {
  sides: tri.sides, angleA: tri.angles.A,
  angleSum: tri.angles.A + tri.angles.B + tri.angles.C,
  perimeter: tri.perimeter, area: tri.area,
  circumR: tri.circumcircle.radius, inR: tri.incircle.radius,
  inCenter: tri.incircle.center, angleKind: tri.angleKind, sideKind: tri.sideKind,
};
const eq = P.triangleStats({x:-1,y:0}, {x:1,y:0}, {x:0,y:Math.sqrt(3)});
out.equilateral = { sideKind: eq.sideKind, angleKind: eq.angleKind, angleA: eq.angles.A };
const deg = P.triangleStats({x:0,y:0}, {x:1,y:1}, {x:2,y:2});
out.degenerate = { degenerate: deg.degenerate, area: deg.area, circum: deg.circumcircle };
out.fractions = {
  simplify: P.simplifyFraction(6, 8),
  simplifyNeg: P.simplifyFraction(3, -9),
  cmpLess: P.compareFractions(3, 4, 5, 6),
  cmpEqual: P.compareFractions(2, 4, 3, 6),
  cmpGreater: P.compareFractions(7, 8, 5, 6),
  mixed: P.mixedNumber(7, 3),
  gcd: P.gcd(12, 18),
};
const pts = P.sampleFunction(P.compileFunction('1/x').fn, -5, 5, y => 100 - y * 20);
out.asymptoteBreaks = pts.filter(p => p === null).length;
const smooth = P.sampleFunction(P.compileFunction('x^2').fn, -5, 5, y => 100 - y * 4);
out.smoothBreaks = smooth.filter(p => p === null).length;
out.smoothPoints = smooth.length;
out.niceSteps = [P.niceStep(20, 9), P.niceStep(0.9, 9), P.niceStep(140, 9)];
out.fa = P.faNum(-12.5, 2);
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def results():
    node = shutil.which("node")
    if not node:
        pytest.skip("node not available")
    assert JS.is_file(), f"missing {JS}"
    proc = subprocess.run(
        [node, "-e", NODE_SCRIPT, str(JS)],
        capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout)


def test_parser_evaluator_values(results):
    v = results["values"]
    assert v["linear"] == 7
    assert v["quadratic"] == 0
    assert v["negPower"] == -9
    assert v["powerRightAssoc"] == 512
    assert v["powerNegExp"] == 0.125
    assert v["implicit1"] == 8
    assert v["implicit2"] == 8
    assert v["implicit3"] == 9
    assert v["absBars"] == 3
    assert v["absImplicit"] == 6
    assert v["sqrtFn"] == 3
    assert v["sinNoParen"] == pytest.approx(1.0)
    assert v["persianDigits"] == 7
    assert v["yPrefix"] == 6
    assert v["piConst"] == pytest.approx(6.283185307179586)
    assert v["lnE"] == pytest.approx(1.0)
    assert v["log100"] == 2
    assert v["divZeroIsNaN"] is True
    assert v["sqrtNegIsNaN"] is True
    assert v["logNegIsNaN"] is True
    assert v["inverse"] == 2


def test_parser_rejects_garbage_and_code(results):
    assert results["errors"] == ["err"] * 8


def test_analysis_and_roots(results):
    assert results["quad"] == {
        "kind": "quadratic", "vx": 1, "vy": -4,
        "axis": 1, "disc": 16, "opensUp": True,
    }
    assert results["lin"]["kind"] == "linear"
    assert results["lin"]["slope"] == 2
    assert results["lin"]["intercept"] == 1
    assert results["lin"]["root"] == -0.5
    assert results["otherKind"] == "other"
    assert results["rootsQuad"] == pytest.approx([-1, 3], abs=1e-6)
    assert results["rootsInverse"] == []          # مجانب ریشه نیست
    assert results["rootsAbs"] == pytest.approx([-1, 3], abs=1e-6)


def test_triangle_geometry(results):
    tri = results["tri"]
    assert tri["sides"] == {"a": 5, "b": 3, "c": 4}
    assert tri["angleA"] == pytest.approx(90.0)
    assert tri["angleSum"] == pytest.approx(180.0)
    assert tri["perimeter"] == 12
    assert tri["area"] == 6
    assert tri["circumR"] == pytest.approx(2.5)
    assert tri["inR"] == pytest.approx(1.0)
    assert tri["inCenter"] == {"x": 1, "y": 1}
    assert tri["angleKind"] == "right"
    assert tri["sideKind"] == "scalene"
    assert results["equilateral"]["sideKind"] == "equilateral"
    assert results["equilateral"]["angleA"] == pytest.approx(60.0)
    assert results["degenerate"]["degenerate"] is True
    assert results["degenerate"]["area"] == 0
    assert results["degenerate"]["circum"] is None


def test_fractions(results):
    f = results["fractions"]
    assert f["simplify"] == {"n": 3, "d": 4}
    assert f["simplifyNeg"] == {"n": -1, "d": 3}
    assert f["cmpLess"] == -1       # 3/4 < 5/6
    assert f["cmpEqual"] == 0       # 2/4 = 3/6
    assert f["cmpGreater"] == 1     # 7/8 > 5/6
    assert f["mixed"] == {"whole": 2, "n": 1, "d": 3}
    assert f["gcd"] == 6


def test_sampling_breaks_at_asymptote_only(results):
    assert results["asymptoteBreaks"] >= 1
    assert results["smoothBreaks"] == 0
    assert results["smoothPoints"] > 20
    assert results["niceSteps"] == [2, 0.1, 20]
    assert results["fa"] == "−۱۲٫۵"


def test_shipped_files_safety_and_hooks():
    js = JS.read_text(encoding="utf-8")
    assert CSS.is_file()
    # قرارداد امنیتی: هیچ اجرای کد دلخواه در ابزار نیست
    assert "eval(" not in js
    assert "new Function" not in js
    # قلاب‌های یکپارچه‌سازی که هماهنگ‌کننده به آن‌ها تکیه می‌کند
    assert "mathlab-tools-root" in js
    assert "MathLabTools = { mount: mount" in js
    assert "fx:page" in js
    assert "prefers-reduced-motion" in js
    css = CSS.read_text(encoding="utf-8")
    assert ".mlt-root" in css
    assert "prefers-reduced-motion" in css
    assert 'data-theme="dark"' in css
