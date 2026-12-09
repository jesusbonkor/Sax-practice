#!/usr/bin/env python3
"""색소폰 앱 기능 검수
- 이조(소프라노·알토·테너·바리톤) 표시·주파수 단위 검증
- UI에서 목표음 범위·반음 이동 확인
- YIN 튜너 정확도(합성 사인 주입)와 ±5센트 표시
- 롱톤 세션(카운트인→유지→결과) 실동작
- 메트로놈 첫 박 스케줄·탭 템포·오디오 잠금 해제
"""
import os, re, sys
from playwright.sync_api import sync_playwright
import serve

BASE = "http://127.0.0.1:8812/index.html"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
CHROME = "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"

NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
KO = ['도', '레♭', '레', '미♭', '미', '파', '파♯', '솔', '라♭', '라', '시♭', '시']
OFF = {'soprano': 2, 'alto': 9, 'tenor': 14, 'bari': 21}

def f_of(m, a4=442.0):
    return a4 * 2 ** ((m - 69) / 12)

def en(m):
    return NAMES[m % 12] + str(m // 12 - 1)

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
    window.__toneOsc = osc;
    return Promise.resolve(tctx.resume()).then(() => dest.stream);
  }
  window.__setTone = (f) => { if (osc) osc.frequency.value = f; };
  navigator.mediaDevices.getUserMedia = (c) => (c && c.audio) ? makeTone(window.__toneFreq || 234.14) : orig(c);
})();
"""

fails = []
def say(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)) if detail else ""))
    if not cond:
        fails.append(name)

def txt(pg, sel):
    return (pg.text_content(sel) or "").strip()

def run():
    serve.start(8812)
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=[
            "--no-sandbox", "--autoplay-policy=no-user-gesture-required",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                            permissions=["microphone"], locale="ko-KR")
        ctx.add_init_script(INIT)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append("pageerror " + str(e)))
        pg.on("console", lambda m: errors.append("console " + m.text) if m.type == "error" else None)
        pg.goto(BASE, wait_until="load")
        pg.wait_for_timeout(500)

        # ── 표지 → 시작: 동기 오디오 잠금 해제 ──
        say("표지 먼저 보임", not pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
        pg.click("#coverStart")
        pg.wait_for_timeout(500)
        st = pg.evaluate("()=>window.__acs.length ? {state:window.__acs[0].state, t:window.__acs[0].currentTime} : null")
        say("시작 버튼으로 오디오 컨텍스트 running", st and st["state"] == "running", st)
        say("오디오 시간이 흐름", st and st["t"] > 0, st)
        say("표지 닫힘", pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
        say("body 스크롤 잠금 해제", pg.evaluate("()=>!document.body.classList.contains('cover-open')"))

        # ── 기본값 ──
        say("기본 악기 알토(E♭)", "알토(E♭)" in txt(pg, "#sumMain"), txt(pg, "#sumMain"))
        say("기본 목표음 솔(G4)", txt(pg, "#tgtKo") == "솔" and txt(pg, "#tgtSci") == "(G4)", txt(pg, "#tgtKo") + txt(pg, "#tgtSci"))
        say("기본 실음 B♭3", txt(pg, "#tgtReal") == "B♭3", txt(pg, "#tgtReal"))
        say("기본 주파수 234.1Hz", txt(pg, "#tgtHz") == "%.1f Hz" % f_of(58), txt(pg, "#tgtHz"))
        say("기본 설정 442Hz", "A=442Hz" in txt(pg, "#sumSub"), txt(pg, "#sumSub"))

        # ── 이조: 악기 4종 × 목표음 ──
        for inst in ['soprano', 'alto', 'tenor', 'bari']:
            pg.click("#openSetup"); pg.wait_for_timeout(120)
            pg.click(f'.inst[data-inst="{inst}"]'); pg.wait_for_timeout(80)
            pg.click("#closeSetupTop"); pg.wait_for_timeout(120)
            for w in (58, 67, 90):
                pg.evaluate("(w)=>{ const b=document.querySelector('#noteReset'); b.click(); }", w)
                # reset → 67, then step to w
                steps = w - 67
                btn = "#notePlus" if steps > 0 else "#noteMinus"
                for _ in range(abs(steps)):
                    pg.click(btn)
                exp_c = w - OFF[inst]
                name_ok = txt(pg, "#tgtKo") == KO[w % 12] and txt(pg, "#tgtSci") == "(" + en(w) + ")"
                say(f"{inst} 기보 {w} 이름", name_ok, txt(pg, "#tgtKo") + txt(pg, "#tgtSci"))
                say(f"{inst} 기보 {w} 실음 {en(exp_c)}", txt(pg, "#tgtReal") == en(exp_c), txt(pg, "#tgtReal"))
                hz = txt(pg, "#tgtHz")
                say(f"{inst} 기보 {w} Hz {f_of(exp_c):.1f}", hz == "%.1f Hz" % f_of(exp_c), hz)
            # 범위 끝
            for _ in range(40):
                pg.click("#noteMinus")
            say(f"{inst} 최저 기보 B♭3 고정", txt(pg, "#tgtSci") == "(B♭3)", txt(pg, "#tgtSci"))
            for _ in range(40):
                pg.click("#notePlus")
            say(f"{inst} 최고 기보 F♯6 고정", txt(pg, "#tgtSci") == "(F♯6)", txt(pg, "#tgtSci"))
        # 알토로 되돌리기
        pg.click("#openSetup"); pg.click('.inst[data-inst="alto"]'); pg.click("#noteReset"); pg.click("#closeSetupTop")
        pg.wait_for_timeout(150)
        say("가운데 음 복귀 G4", txt(pg, "#tgtSci") == "(G4)", txt(pg, "#tgtSci"))

        # ── 정밀 튜너: 442Hz = 기보 라(A4) ──
        pg.evaluate("()=>{ window.__toneFreq = 442; }")
        pg.click("#tab-tuner"); pg.wait_for_timeout(200)
        pg.click("#tnMic")
        pg.wait_for_timeout(900)
        # 442Hz = 실음 A4 → 알토 기보 파♯(F♯5)
        say("알토 442Hz → 파♯", txt(pg, "#tnKo") == "파♯", txt(pg, "#tnKo"))
        say("알토 442Hz → F♯5", txt(pg, "#tnSci") == "F♯5", txt(pg, "#tnSci"))
        say("튜너 442Hz → ±0센트", txt(pg, "#tnCents") in ("±0¢", "+0¢", "−0¢"), txt(pg, "#tnCents"))
        say("튜너 442Hz → 정확함", txt(pg, "#tnState") == "정확함", txt(pg, "#tnState"))
        say("튜너 ±5센트 초록", pg.evaluate("()=>document.querySelector('#tnMark').classList.contains('good')"))
        say("튜너 흔들림 표시", "±" in txt(pg, "#tnStab"), txt(pg, "#tnStab"))
        say("튜너 Hz 표시", abs(float(txt(pg, "#tnHz")) - 442.0) < 0.6, txt(pg, "#tnHz"))
        pg.screenshot(path=f"{OUT}/func-tuner-442.png")

        # A=440 으로 바꾸면 442Hz 는 +7.9센트
        pg.click("#tnA4"); pg.wait_for_timeout(700)
        c = txt(pg, "#tnCents")
        say("A=440에서 442Hz는 +8센트 근처", c in ("+8¢", "+7¢", "+9¢"), c)
        say("A=440 상태 표시", txt(pg, "#tnState") in ("거의 맞음", "조금 높음"), txt(pg, "#tnState"))
        pg.click("#tnA4"); pg.wait_for_timeout(400)

        # 알토 + 실음 233.08(B♭3) → 기보 솔(G4)
        pg.evaluate("()=>window.__setTone(233.08)")
        pg.wait_for_timeout(800)
        say("알토 B♭3 → 기보 솔", txt(pg, "#tnKo") == "솔", txt(pg, "#tnKo"))
        say("알토 B♭3 → G4", txt(pg, "#tnSci") == "G4", txt(pg, "#tnSci"))
        say("알토 B♭3 실음 표기", "B♭3" in txt(pg, "#tnReal"), txt(pg, "#tnReal"))
        pg.screenshot(path=f"{OUT}/func-tuner-alto.png")

        # 바리톤 저음 D♭2(69.61Hz) → 기보 B♭3
        pg.click('.chip[data-inst="bari"]'); pg.wait_for_timeout(200)
        pg.evaluate("()=>window.__setTone(69.61)")
        pg.wait_for_timeout(1100)
        say("바리톤 D♭2 → 기보 시♭", txt(pg, "#tnKo") == "시♭", txt(pg, "#tnKo"))
        say("바리톤 D♭2 → B♭3", txt(pg, "#tnSci") == "B♭3", txt(pg, "#tnSci"))
        say("바리톤 저음 검출 Hz", abs(float(txt(pg, "#tnHz")) - 69.61) < 1.2, txt(pg, "#tnHz"))
        pg.screenshot(path=f"{OUT}/func-tuner-bari-low.png")
        pg.click('.chip[data-inst="alto"]'); pg.wait_for_timeout(150)

        # ── 롱톤 세션: 160BPM · 4박 · 카운트인 4박 ──
        pg.click("#tab-lt"); pg.wait_for_timeout(200)
        pg.click("#openSetup"); pg.wait_for_timeout(150)
        pg.click('.seg-btn[data-hold="4"]')
        for _ in range(4):
            pg.click("#setBpmPlus")   # 72 → 92? 5씩
        pg.wait_for_timeout(80)
        bpm_now = int(txt(pg, "#setBpm"))
        # 빠르게 160까지
        while bpm_now < 160:
            pg.click("#setBpmPlus"); bpm_now = int(txt(pg, "#setBpm"))
        pg.click('.seg-btn[data-meter="4"]')
        if not pg.evaluate("()=>document.querySelector('#setCountIn').checked"):
            pg.click("#setCountIn")
        if pg.evaluate("()=>document.querySelector('#setDrone').checked"):
            pg.click("#setDrone")
        pg.click("#closeSetupBottom"); pg.wait_for_timeout(200)
        say("설정 요약 4박·160BPM", "4박" in txt(pg, "#sumMain") and "160 BPM" in txt(pg, "#sumSub"), txt(pg, "#sumMain") + " / " + txt(pg, "#sumSub"))

        pg.evaluate("()=>window.__setTone(233.08)")
        pg.click("#ltStart")
        pg.wait_for_timeout(250)
        say("롱톤 시작 버튼 멈춤으로", txt(pg, "#ltStartTxt") == "멈춤", txt(pg, "#ltStartTxt"))
        say("카운트인 표시", "예비" in txt(pg, "#ltBeatTxt") or "/" in txt(pg, "#ltBeatTxt"), txt(pg, "#ltBeatTxt"))
        pg.screenshot(path=f"{OUT}/func-longtone-running.png")
        # 유지 중 흔들림
        pg.wait_for_timeout(2200)
        say("유지 중 흔들림 표시", "±" in txt(pg, "#ltStab"), txt(pg, "#ltStab"))
        say("유지 중 정확함 표시", txt(pg, "#ltState") in ("정확함", "거의 맞음"), txt(pg, "#ltState"))
        # 결과 기다리기
        got = False
        for _ in range(40):
            pg.wait_for_timeout(200)
            if pg.evaluate("()=>!document.querySelector('#ltResult').hidden"):
                got = True
                break
        res = txt(pg, "#ltResult")
        say("롱톤 결과 표시", got, res)
        say("롱톤 결과 4박 완주", "4박" in res and "완주" in res, res)
        say("롱톤 결과 정확도", "정확" in res, res)
        say("롱톤 끝나면 버튼 복귀", txt(pg, "#ltStartTxt") in ("다시 시작", "롱톤 시작"), txt(pg, "#ltStartTxt"))
        say("첫 화면 컨트롤 아직 화면 안", pg.evaluate("()=>document.querySelector('#ltStart').getBoundingClientRect().bottom <= window.innerHeight"))
        pg.screenshot(path=f"{OUT}/func-longtone-result.png")

        # ── 메트로놈 ──
        pg.click("#tab-metro"); pg.wait_for_timeout(200)
        pg.click("#mtMinus")
        osc_before = pg.evaluate("()=>window.__acs[0].currentTime")
        pg.click("#mtStart")
        pg.wait_for_timeout(1300)
        bt = txt(pg, "#mtBeatTxt")
        say("메트로놈 박자 표시", bool(re.match(r'^[1-6]박', bt)), bt)
        say("메트로놈 불빛 켜짐", pg.evaluate("()=>!!document.querySelector('#mtBeats .on')"))
        say("메트로놈 오디오 시간 진행", pg.evaluate("()=>window.__acs[0].currentTime") > osc_before + 0.5)
        pg.screenshot(path=f"{OUT}/func-metro-running.png")

        # 탭 템포: 500ms 간격 5번 → 약 120 BPM
        for _ in range(5):
            pg.click("#mtTap")
            pg.wait_for_timeout(500)
        tap_bpm = int(txt(pg, "#mtBpmNum"))
        say("탭 템포 120 근처", 110 <= tap_bpm <= 130, tap_bpm)
        pg.click("#mtStart"); pg.wait_for_timeout(300)
        say("메트로놈 멈춤", txt(pg, "#mtStartTxt") == "메트로놈 시작" and txt(pg, "#mtBeatTxt") == "준비")

        # ── 표지로 돌아가기 ──
        pg.click("#homeBtn"); pg.wait_for_timeout(500)
        say("홈 버튼 → 표지", not pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))
        pg.screenshot(path=f"{OUT}/func-cover-again.png")
        # 표지에서 튜너 바로
        pg.click('#coverScreen [data-go="tuner"]'); pg.wait_for_timeout(600)
        say("표지 튜너 링크", pg.evaluate("()=>document.body.className").find("tab-tuner") >= 0 and pg.evaluate("()=>document.querySelector('#coverScreen').hidden"))

        say("콘솔·페이지 오류 0건", not errors, errors[:4])
        b.close()
    print("\n" + ("모두 통과" if not fails else "실패 %d건:\n- " % len(fails) + "\n- ".join(fails)))
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(run())
