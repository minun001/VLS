# VLS

VLS의 정적 소개 페이지와 공개 Driving Studio입니다. Home, Technology, Experience, Research, Driving Studio 및 Presentation은 각각 직접 접속할 수 있습니다.

- [공식 웹사이트](https://minun001.github.io/VLS/)
- [Driving Studio](https://minun001.github.io/VLS/studio/)
- [게시 파일 목록](https://minun001.github.io/VLS/PUBLIC_FILE_MANIFEST.json)

## 빌드 및 게시

Node.js 24에서 실행합니다.

```sh
npm ci --prefix studio-src
npm run build
npm run stage-pages
npm run preview
```

`dist/`에서 빌드와 검사를 수행합니다. `npm run stage-pages`는 검사한 빌드를 `docs/`에 반영합니다. GitHub Pages의 게시 소스는 `main` 브랜치의 `/docs`이며, GitHub가 관리하는 Pages 워크플로가 게시합니다. 공개 파일 목록, 범위와 SHA-256은 `PUBLIC_FILE_MANIFEST.json`에서 확인할 수 있습니다. 승인 자료를 갱신할 때는 빌드·스테이지를 다시 실행한 뒤 소스와 `docs/`를 함께 커밋합니다.

## 공개 연구 결과 갱신

인터넷 공개가 확인된 파일만 `studio-src/public/data/replay/`에 추가합니다. `PUBLIC_DATA_APPROVAL_MANIFEST.json`에 파일의 공개 승인 참조, 파일 지문, 유형, 라이선스와 출처를 기록하고, `PUBLIC_REPLAY_MANIFEST.json`에서 해당 장면에 연결합니다. 승인 목록과 실제 파일 목록 또는 해시가 다르면 빌드가 실패합니다.

새 장면의 제목과 차량 별칭에는 공개 기술 이름을 사용합니다. 관측, 예측, 판단과 판단 조건은 동일한 기준 시각에 연결합니다. 내부 기록과 별칭의 매핑은 연구 환경에 보존합니다.

Experience의 시연 분류는 'continuous', 'interaction', 'maneuver', 'advisory', 'uncertainty' 중 하나를 장면 'category'로 지정할 수 있습니다. 'demonstration_video'는 공개 승인된 소개용 편집본에 사용합니다. VLS Driving Studio 재생·탐색에는 관측 원본에 대응하는 별도의 'observation_video'를 사용합니다. 동일 시각 기록이 확인된 장면만 영상과 분석을 함께 갱신합니다. 공개 승인된 결과가 없는 동안 연구 결과 탭에는 승인 대기 상태를 표시합니다. 공개 시각화 예시의 데이터와 파생 미디어는 VLS에서 자체 제작했습니다. 기술 단계 이미지는 예시의 동일한 기준 시각을 사용합니다. `node scripts/render-example.mjs`로 Chrome에서 다시 렌더링할 수 있습니다.

PREVENTION 공식 페이지는 CC BY-NC-SA 4.0을 표기합니다. 실제 영상이나 파생 결과를 등록하는 경우 인터넷 공개 승인, 출처와 라이선스 적용 범위를 해당 자료별로 확인합니다. [PREVENTION](https://prevention-dataset.uah.es/) · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
