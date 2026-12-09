#!/usr/bin/env python3
"""색소폰 앱 레이아웃 검수 — 320/360/390px × 보통/125% 글꼴.
표지 화면과 롱톤 첫 화면이 스크롤 없이 한눈에 들어오는지, 넘침·잘림·콘솔 오류가 없는지 확인한다."""
import os, sys
from playwright.sync_api import sync_playwright
import serve

BASE = "http://127.0.0.1:8812/index.html"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
CHROME = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
SIZES = [(320, 660), (360, 760), (390, 844)]
SCALES = [(1.0, "normal"), (1.25, "big")]

OVERFLOW_JS = """
() => {
  const bad = [];
  const vw = window.innerWidth;
  document.querySelectorAll('body *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    if (el.closest('[hidden]')) return;
    if (getComputedStyle(el).position === 'fixed') return;
    if (r.right > vw + 1.5 || r.left < -1.5) {
      const cs = getComputedStyle(el);
      if (cs.overflowX !== 'hidden' && cs.overflowX !== 'clip')
        bad.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
  });
  return { vw, scrollW: document.documentElement.scrollWidth, bad: bad.slice(0, 6) };
}
"""

CLIP_JS = """
() => {
  const bad = [];
  const sels = '.practice-sum b, .practice-sum span, .tgt-sci, .tgt-real b, .beat-txt, .tab-txt, .nbtn, .tog, .seg-btn, .inst b, .chip, .cover-start, .cover-sub, .cover-title, .setup-open, #sumMain, #sumSub';
  document.querySelectorAll(sels).forEach(el => {
    if (el.closest('[hidden]')) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    if (el.scrollWidth > el.clientWidth + 2 && (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis')) {
      bad.push((el.id || el.className) + ' ' + el.scrollWidth + '>' + el.clientWidth + ' ' + el.textContent.trim().slice(0, 18));
    }
  });
  return bad.slice(0, 8);
}
"""

FIRST_JS = """
() => {
  const sels = ['.practice-bar', '.tgt-card', '.beat-wrap', '.hold-bar', '#ltStart', '.note-row', '.tog-row'];
  const vh = window.innerHeight, vw = window.innerWidth;
  const items = sels.map(s => {
    const el = document.querySelector(s);
    if (!el) return { s, missing: true };
    const r = el.getBoundingClientRect();
    return { s, top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(r.right), visible: r.width > 0 && r.height > 0 };
  });
  return { vh, vw, scrollY: Math.round(window.scrollY), items };
}
"""

COVER_JS = """
() => {
  const sels = ['#coverScreen .cover-eyebrow', '#coverScreen .cover-art', '#coverScreen .cover-title',
                '#coverScreen .cover-sub', '#coverStart', '#coverScreen .cover-links', '#coverScreen .cover-foot'];
  const vh = window.innerHeight, vw = window.innerWidth;
  return { vh, vw, items: sels.map(s => {
    const el = document.querySelector(s);
    if (!el) return { s, missing: true };
    const r = el.getBoundingClientRect();
    return { s, top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(r.right), visible: r.width > 0 };
  }) };
}
"""

fails, notes = [], []

def say(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)) if detail else ""))
    if not cond:
        fails.append(name)

def check(page, tag):
    ov = page.evaluate(OVERFLOW_JS)
    clip = page.evaluate(CLIP_JS)
    say(f"{tag} 가로 넘침 없음", not ov["bad"], ov["bad"])
    say(f"{tag} 글자 잘림 없음", not clip, clip)
    return not ov["bad"] and not clip

def run():
    serve.start(8812)
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=[
            "--no-sandbox", "--autoplay-policy=no-user-gesture-required",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for (w, h) in SIZES:
            for scale, sname in SCALES:
                tag = f"{w}px-{sname}"
                print(f"== {tag} ==")
                ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                    permissions=["microphone"], locale="ko-KR")
                pg = ctx.new_page()
                pg.on("pageerror", lambda e, t=tag: errors.append(f"{t} pageerror {e}"))
                pg.on("console", lambda m, t=tag: errors.append(f"{t} console {m.text}") if m.type == "error" else None)
                pg.goto(BASE, wait_until="load")
                if scale != 1.0:
                    pg.add_style_tag(content="html{font-size:125% !important}")
                pg.wait_for_timeout(500)

                # 표지
                cv = pg.evaluate(COVER_JS)
                for it in cv["items"]:
                    if it.get("missing") or not it["visible"]:
                        fails.append(f"{tag} cover missing {it['s']}")
                    elif it["bottom"] > cv["vh"] + 1 or it["right"] > cv["vw"] + 1 or it["top"] < -1:
                        fails.append(f"{tag} cover below fold {it['s']} ({it['bottom']}>{cv['vh']})")
                say(f"{tag} 표지 스크롤 없음", pg.evaluate("()=>document.body.classList.contains('cover-open')"))
                check(pg, tag + " cover")
                pg.screenshot(path=f"{OUT}/{tag}-0-cover.png")

                pg.click("#coverStart")
                pg.wait_for_timeout(650)
                say(f"{tag} 표지 닫혀 본문", pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
                first = pg.evaluate(FIRST_JS)
                print("   첫 화면: scrollY=" + str(first["scrollY"]) + " " + ", ".join(
                    f"{i['s']}→{i.get('bottom')}" for i in first["items"]))
                for it in first["items"]:
                    if it.get("missing") or not it["visible"]:
                        fails.append(f"{tag} practice missing {it['s']}")
                    elif it["bottom"] > first["vh"] + 1:
                        fails.append(f"{tag} practice below fold {it['s']} ({it['bottom']}>{first['vh']})")
                say(f"{tag} 첫 화면 스크롤 없음", first["scrollY"] == 0, first["scrollY"])
                check(pg, tag + " practice")
                pg.screenshot(path=f"{OUT}/{tag}-1-practice.png")

                # 설정
                pg.click("#openSetup"); pg.wait_for_timeout(300)
                say(f"{tag} 설정 열림", not pg.evaluate("()=>document.querySelector('#ltSetup').hidden"))
                check(pg, tag + " setup")
                pg.screenshot(path=f"{OUT}/{tag}-2-setup.png")
                pg.click("#closeSetupBottom"); pg.wait_for_timeout(250)
                say(f"{tag} 설정 닫힘", pg.evaluate("()=>document.querySelector('#ltSetup').hidden"))

                # 튜너
                pg.click("#tab-tuner"); pg.wait_for_timeout(350)
                check(pg, tag + " tuner")
                pg.screenshot(path=f"{OUT}/{tag}-3-tuner.png")

                # 메트로놈
                pg.click("#tab-metro"); pg.wait_for_timeout(350)
                check(pg, tag + " metro")
                pg.screenshot(path=f"{OUT}/{tag}-4-metro.png")

                # 팁
                pg.click("#tab-guide"); pg.wait_for_timeout(350)
                check(pg, tag + " guide")
                pg.screenshot(path=f"{OUT}/{tag}-5-guide.png", full_page=True)

                # 표지로 돌아가기
                pg.click("#homeBtn"); pg.wait_for_timeout(500)
                say(f"{tag} 표지로 돌아가기", not pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
                pg.screenshot(path=f"{OUT}/{tag}-6-cover-again.png")
                ctx.close()

        b.close()

    say("콘솔·페이지 오류 0건", not errors, errors[:5])
    print("\n" + ("모두 통과" if not fails else "실패 %d건:\n- " % len(fails) + "\n- ".join(fails)))
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(run())
