# VLS

VLS의 공개 사이트입니다. Overview, Technology, Experience, Research를 한 사이트에서 제공합니다. Experience에서 같은 장면의 전방 시각화, Topview와 TKG, 정지 이미지, 소개 영상과 발표 보기를 선택합니다.

- [공식 웹사이트](https://minun001.github.io/VLS/)
- [Experience](https://minun001.github.io/VLS/experience/)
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

`dist/`에서 빌드와 검사를 수행합니다. `npm run stage-pages`는 검사한 빌드를 `docs/`에 반영합니다. GitHub Pages의 게시 소스는 `main` 브랜치의 `/docs`이며, GitHub가 관리하는 Pages 워크플로가 게시합니다. `PUBLIC_FILE_MANIFEST.json`에는 파일별 범위와 SHA-256, 설명용 미디어의 유형·크기·재생 길이를 기록합니다. 빌드와 스테이지 뒤 소스와 `docs/`를 함께 커밋하여 `main`에 반영합니다. Pages 실행이 끝나면 비로그인 Chrome에서 네 공개 메뉴와 `/studio/`, `/presentation/` 호환 주소를 확인하고 공개 파일의 SHA-256을 대조합니다.

두 호환 주소는 해당 장면·Stage·시각을 보존해 Experience로 이동합니다. 저장된 발표 주소는 발표 레이아웃에서 열립니다. 브라우저 전체 화면은 Experience의 Fullscreen 버튼을 누르면 시작합니다.

신규 추론과 실험은 로컬 Research Studio(8801), 연구 이미지·영상과 AR 렌더링 검수는 로컬 Internal Showcase(8812)에서 수행합니다. 해당 서비스와 원본 연구 파일은 정적 사이트 배포에 포함하지 않습니다.

## 공개 연구 결과 갱신

인터넷 공개가 확인된 파일만 `studio-src/public/data/replay/`에 추가합니다. `PUBLIC_DATA_APPROVAL_MANIFEST.json`에 파일의 공개 승인 참조, 파일 지문, 유형, 라이선스와 출처를 기록하고, `PUBLIC_REPLAY_MANIFEST.json`에서 해당 장면에 연결합니다. 승인 목록과 실제 파일 목록 또는 해시가 다르면 빌드가 실패합니다.

새 장면의 제목과 차량 별칭에는 공개 기술 이름을 사용합니다. 관측, 예측, 판단과 판단 조건은 동일한 기준 시각에 연결합니다. 내부 기록과 별칭의 매핑은 연구 환경에 보존합니다.

공개 연구 장면의 분류는 `continuous`, `interaction`, `maneuver`, `advisory`, `uncertainty`입니다. `demonstration_video`에는 공개 승인된 소개 편집본을 연결합니다. Experience의 관측 재생에는 같은 시각에 대응하는 `observation_video`와 `timeline`을 등록합니다. 정지 이미지 세 단계는 승인된 `stage_original_image`, `stage_prediction_image`, `stage_intelligence_image`와 동일한 `reference_seconds`를 요구합니다. `actual_model_generated`는 실제 생성과 표현 테스트를 구분합니다. 승인 정보와 파일은 경로 및 해시를 함께 검사합니다.

자체 제작 장면은 `site/data/illustration.json`에 등록합니다. 사이트와 빌드가 공유하는 미디어 경로·챕터·분류는 `site/assets/content.mjs`에 정의합니다. 파일을 등록한 뒤 Chrome에서 해상도와 재생 길이를 확인합니다. 기술 단계의 대표 이미지는 `node scripts/render-example.mjs`로 다시 렌더링할 수 있습니다.

PREVENTION 공식 페이지는 CC BY-NC-SA 4.0을 표기합니다. 실제 영상이나 파생 결과를 등록하는 경우 인터넷 공개 승인, 출처와 라이선스 적용 범위를 해당 자료별로 확인합니다. [PREVENTION](https://prevention-dataset.uah.es/) · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
