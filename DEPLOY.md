# 색소폰 롱톤·음정 연습 — GitHub Pages 배포 기록

- **주소: <https://jesusbonkor.github.io/Sax-practice/>** (대소문자 구분: `/sax-practice/`는 404)
- 저장소: <https://github.com/jesusbonkor/Sax-practice> (PUBLIC)
- 브랜치/경로: `main` / `/` (root), `.nojekyll` 포함, HTTPS 강제

## 배포 이력

- **2026-12-09 13:35 KST · 최초 배포** — 커밋 `35bc073` "색소폰 롱톤·음정 연습 웹앱: 표지 화면·민트 테마·튜너·메트로놈·롱톤 세션"
  - 저장소가 없어 **브라우저 세션(github.com/@jesusbonkor 로그인)** 으로 `Sax-practice` 생성.
    `gh repo create` / REST `POST /user/repos` 는 GitHub App 토큰 권한 밖이라 `403 Resource not accessible by integration`.
  - Pages 켜기도 REST `POST /repos/.../pages` 가 같은 403 → **Settings → Pages → Deploy from a branch → main / (root)** 로 저장. 이후 `gh api .../pages` 는 `status: built` 로 읽힌다.
  - `git push` 는 App 토큰으로 정상 동작(새 저장소 포함).
- **2026-12-09 13:38 KST · 2차** — 커밋 `5f9b685` "표지 시작 시 오디오 웜업, 미니 색소폰 마스코트·움직이는 음파·입체 버튼"
  - `index.html` 33,285 B · md5 `2f7b35a921d77484c02a2a62d7cc01ff` (로컬 = 배포판)
  - `app.js` 50,821 B · md5 `378913b0b4b649a2212c5f7db429ba00` (로컬 = 배포판)
  - `styles.css` 28,580 B · md5 `70887667ce0b9d9356e5cc524793adfd` (로컬 = 배포판)
  - 라이브 실측 390·360px **26/26 통과** (`test-live-sax.py`): HTTP 200 6개 파일, 표지 표시·스크롤 없음,
    시작 후 `AudioContext.state === 'running'`, 첫 화면 컨트롤 전부 뷰포트 안, 442Hz → 알토 기보 파♯(F♯5)·±0¢,
    메트로놈 박자·불빛, 콘솔/페이지 오류 0.

## 다음에 배포할 때

```bash
cd work/sax-practice-web
git add -A && git commit -m "…" && git push origin main
```

1~2분 뒤 <https://jesusbonkor.github.io/Sax-practice/> 에 반영됩니다. 배포 확인:

```bash
curl -s https://jesusbonkor.github.io/Sax-practice/index.html | md5sum   # 로컬 md5 와 비교
LD_LIBRARY_PATH=/workspace/.chromium-libs/root/usr/lib/x86_64-linux-gnu python3 test-live-sax.py
```

> 앞으로 새 저장소를 만들거나 Pages 설정을 켜야 할 때는 App 토큰으로는 403 이므로,
> 브라우저 세션(github.com 로그인)에서 저장소 생성·Settings → Pages 저장을 하면 됩니다.

## 라이브 스크린샷

`shots/` (git 제외):
- `live-390-1-cover.png`, `live-390-2-practice.png`, `live-390-3-tuner.png`, `live-390-4-metro.png`, `live-390-5-guide.png`
- `live-360-*` 동일
