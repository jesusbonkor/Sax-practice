import serve
serve.start(8812)
from playwright.sync_api import sync_playwright
CHROME="/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
INIT="""
(()=>{const O=window.AudioContext;window.AudioContext=function(){const c=new O();window.__c=c;return c};window.AudioContext.prototype=O.prototype;})();
"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME,args=["--no-sandbox","--autoplay-policy=no-user-gesture-required"])
    for w,h,tag in [(360,760,"360"),(320,660,"320big")]:
        ctx=b.new_context(viewport={"width":w,"height":h},device_scale_factor=2,locale="ko-KR")
        pg=ctx.new_page(); errs=[]
        pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.on("console",lambda m:errs.append("c:"+m.text) if m.type=="error" else None)
        pg.goto("http://127.0.0.1:8812/index.html",wait_until="load")
        if tag=="320big": pg.add_style_tag(content="html{font-size:125% !important}")
        pg.wait_for_timeout(500)
        pg.screenshot(path=f"shots/v3-{tag}-cover.png")
        pg.click("#coverStart"); pg.wait_for_timeout(700)
        pg.screenshot(path=f"shots/v3-{tag}-practice.png")
        print(tag,"errors",errs, "scrollY",pg.evaluate("()=>window.scrollY"))
        ctx.close()
    b.close()
