# VLS

VLS의 정적 소개 페이지와 공개 Driving Studio입니다. Home, Technology, Experience, Research, Driving Studio 및 Presentation은 각각 직접 접속할 수 있습니다.

- [공식 웹사이트](https://minun001.github.io/VLS/)
- [Driving Studio](https://minun001.github.io/VLS/studio/)
- [게시 파일 목록](https://minun001.github.io/VLS/PUBLIC_FILE_MANIFEST.json)
- [실제 연구 자료 승인 원장](https://minun001.github.io/VLS/studio/data/PUBLIC_DATA_APPROVAL_MANIFEST.json)

## 빌드 및 게시

Node.js 24에서 실행합니다.

```sh
npm ci --prefix studio-src
npm run build
npm run stage-pages
npm run preview
```

`dist/`에서 빌드와 검사를 수행합니다. `npm run stage-pages`는 검사한 빌드를 `docs/`에 반영합니다. GitHub Pages의 게시 소스는 `main` 브랜치의 `/docs`이며, GitHub가 관리하는 Pages 워크플로가 게시합니다. `PUBLIC_FILE_MANIFEST.json`에는 파일별 범위와 SHA-256, 설명용 미디어의 유형·크기·재생 길이를 기록합니다. 빌드와 스테이지를 실행한 뒤 소스와 `docs/`를 함께 커밋하여 `main`에 반영합니다. Pages 실행이 끝나면 비로그인 브라우저에서 여섯 페이지에 직접 접근하고, 공개 파일의 SHA-256을 빌드 기록과 대조합니다.

## 공개 연구 결과 갱신

인터넷 공개가 확인된 파일만 `studio-src/public/data/replay/`에 추가합니다. `PUBLIC_DATA_APPROVAL_MANIFEST.json`에 파일의 공개 승인 참조, 파일 지문, 유형, 라이선스와 출처를 기록하고, `PUBLIC_REPLAY_MANIFEST.json`에서 해당 장면에 연결합니다. 승인 목록과 실제 파일 목록 또는 해시가 다르면 빌드가 실패합니다.

새 장면의 제목과 차량 별칭에는 공개 기술 이름을 사용합니다. 관측, 예측, 판단과 판단 조건은 동일한 기준 시각에 연결합니다. 내부 기록과 별칭의 매핑은 연구 환경에 보존합니다.

Experience의 장면 분류는 `continuous`, `interaction`, `maneuver`, `advisory`, `uncertainty`입니다. `demonstration_video`에는 공개 승인된 소개용 편집본을 연결합니다. Driving Studio의 재생과 탐색에는 동일 시각에 대응하는 `observation_video`와 `timeline`을 사용합니다. 장면의 실제 관측·예측·판단이 같은 기준 시각인지 점검한 뒤 등록합니다.

공개 Studio와 세 단계 비교에 제공하는 설명용 장면은 VLS 자체 제작 자료입니다. 신규 설명용 미디어를 추가하는 경우 `site/assets/`의 파일을 `scripts/build.mjs`의 설명용 미디어 목록에 등록하고, Chrome에서 실제 크기와 재생 길이를 확인합니다. 기술 단계 정지 이미지는 `node scripts/render-example.mjs`로 다시 렌더링할 수 있습니다.

PREVENTION 공식 페이지는 CC BY-NC-SA 4.0을 표기합니다. 실제 영상이나 파생 결과를 등록하는 경우 인터넷 공개 승인, 출처와 라이선스 적용 범위를 해당 자료별로 확인합니다. [PREVENTION](https://prevention-dataset.uah.es/) · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
