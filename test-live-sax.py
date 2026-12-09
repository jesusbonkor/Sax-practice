#!/usr/bin/env python3
"""배포판(https://jesusbonkor.github.io/Sax-practice/) 라이브 검수.
390px·360px 실제 페이지에서 표지→시작→첫 화면, 튜너(합성 442Hz), 메트로놈, 콘솔 오류를 확인한다."""
import os, sys, urllib.request
from playwright.sync_api import sync_playwright

LIVE = "https://jesusbonkor.github.io/Sax-practice/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
CHROME = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"

INIT = """
(() => {
  const O = window.AudioContext || window.webkitAudioContext;
  window.__acs = [];
  function Wrapped(){ const c = new O(); window.__acs.push(c); return c; }
  Wrapped.prototype = O.prototype;
  window.AudioContext = Wrapped; window.webkitAudioContext = Wrapped;
  const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  let tctx = null, osc = null, gain = null;
  function makeTone(freq){
    if (!tctx) tctx = new O();
    if (!osc) {
      osc = tctx.createOscillator(); gain = tctx.createGain();
      osc.type = 'sine'; gain.gain.value = 0.5;
      osc.frequency.value = freq; osc.connect(gain); osc.start();
    }
    const dest = tctx.createMediaStreamDestination();
    gain.connect(dest);
    return Promise.resolve(tctx.resume()).then(() => dest.stream);
  }
  navigator.mediaDevices.getUserMedia = (c) => (c && c.audio) ? makeTone(442) : orig(c);
})();
"""

fails = []
def say(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)) if detail else ""))
    if not cond:
        fails.append(name)

def head(url):
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, len(r.read())

def run():
    for f in ["index.html", "app.js", "styles.css", "manifest.json", "icon-192.png", "icon-512.png"]:
        code, n = head(LIVE + f)
        say(f"HTTP 200 {f}", code == 200 and n > 100, f"{code} {n}B")

    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=[
            "--no-sandbox", "--autoplay-policy=no-user-gesture-required",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for (w, h, tag) in [(390, 844, "390"), (360, 760, "360")]:
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                permissions=["microphone"], locale="ko-KR")
            ctx.add_init_script(INIT)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e, t=tag: errors.append(f"{t} pageerror {e}"))
            pg.on("console", lambda m, t=tag: errors.append(f"{t} console {m.text}") if m.type == "error" else None)
            pg.goto(LIVE, wait_until="load")
            pg.wait_for_timeout(700)
            say(f"{tag} 표지 표시", not pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
            pg.screenshot(path=f"{OUT}/live-{tag}-1-cover.png")

            cover_fit = pg.evaluate("""() => {
              const vh = innerHeight, vw = innerWidth;
              return [...document.querySelectorAll('#coverScreen .cover-eyebrow,#coverScreen .cover-art,#coverScreen .cover-title,#coverScreen .cover-sub,#coverStart,#coverScreen .cover-links,#coverScreen .cover-foot')]
                .every(el => { const r = el.getBoundingClientRect(); return r.top >= -1 && r.bottom <= vh + 1 && r.right <= vw + 1; });
            }""")
            say(f"{tag} 표지 스크롤 없이 한눈에", cover_fit)

            pg.click("#coverStart")
            pg.wait_for_timeout(700)
            st = pg.evaluate("()=>window.__acs.length ? {s:window.__acs[0].state,t:window.__acs[0].currentTime} : null")
            say(f"{tag} 시작 후 오디오 running", st and st["s"] == "running" and st["t"] > 0, st)
            say(f"{tag} 표지 닫힘", pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
            fit = pg.evaluate("""() => {
              const vh = innerHeight, vw = innerWidth, out = [];
              ['.practice-bar','.tgt-card','.beat-wrap','#ltStart','.note-row','.tog-row'].forEach(s => {
                const el = document.querySelector(s);
                if (!el) { out.push(s + ':missing'); return; }
                const r = el.getBoundingClientRect();
                if (r.bottom > vh + 1 || r.right > vw + 1) out.push(s + ':' + Math.round(r.bottom) + '>' + vh);
              });
              return { bad: out, scrollY: window.scrollY };
            }""")
            say(f"{tag} 첫 화면 핵심 컨트롤 모두 보임", not fit["bad"] and fit["scrollY"] == 0, fit)
            pg.screenshot(path=f"{OUT}/live-{tag}-2-practice.png")

            # 튜너: 442Hz → 알토 기보 파♯(F♯5)
            pg.click("#tab-tuner"); pg.wait_for_timeout(200)
            pg.click("#tnMic"); pg.wait_for_timeout(1000)
            say(f"{tag} 튜너 음이름", (pg.text_content("#tnKo") or "").strip() == "파♯", pg.text_content("#tnKo"))
            say(f"{tag} 튜너 0센트", (pg.text_content("#tnCents") or "").strip() in ("±0¢", "+0¢", "−0¢"), pg.text_content("#tnCents"))
            say(f"{tag} 튜너 정확함", (pg.text_content("#tnState") or "").strip() == "정확함", pg.text_content("#tnState"))
            pg.screenshot(path=f"{OUT}/live-{tag}-3-tuner.png")

            # 메트로놈
            pg.click("#tab-metro"); pg.wait_for_timeout(250)
            pg.click("#mtStart"); pg.wait_for_timeout(1400)
            bt = (pg.text_content("#mtBeatTxt") or "").strip()
            say(f"{tag} 메트로놈 박자 표시", bt.endswith("박") or "박 ·" in bt, bt)
            say(f"{tag} 메트로놈 불빛", pg.evaluate("()=>!!document.querySelector('#mtBeats .on')"))
            pg.screenshot(path=f"{OUT}/live-{tag}-4-metro.png")
            pg.click("#mtStart"); pg.wait_for_timeout(250)

            pg.click("#tab-guide"); pg.wait_for_timeout(300)
            pg.screenshot(path=f"{OUT}/live-{tag}-5-guide.png", full_page=True)
            ctx.close()
        b.close()

    say("라이브 콘솔·페이지 오류 0건", not errors, errors[:4])
    print("\n" + ("모두 통과" if not fails else "실패 %d건:\n- " % len(fails) + "\n- ".join(fails)))
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(run())
