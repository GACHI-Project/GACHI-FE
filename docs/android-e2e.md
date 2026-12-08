# Android E2E 테스트

CI와 로컬에서 동일한 빌드 명령으로 Android APK를 만들고 Maestro 사용자 흐름을 실행한다. 테스트 APK는 `com.gachi.app.e2e`에 설치되며, `adb reverse`로 테스트 러너의 서버에 연결된다. 로그인과 기능 검증에는 앱의 화면, 세션 저장소와 HTTP 클라이언트를 사용한다.

## 로컬 실행

Node.js 22, JDK 17, Android SDK Platform 36 및 Build Tools 36.0.0, Android Emulator와 Maestro CLI가 필요하다. Maestro 버전은 `scripts/e2e/config.cjs`에 고정되어 있다. 해당 버전의 릴리스에서 `maestro.zip`을 다운로드하고, 압축을 푼 뒤 `maestro/bin`을 `PATH`에 추가한다. [Maestro 릴리스](https://github.com/mobile-dev-inc/maestro/releases)

Android Studio에서 호스트 아키텍처와 일치하는 API 36 Google APIs 에뮬레이터를 시작한다. 여러 기기가 연결되어 있으면 `adb devices`에서 확인한 에뮬레이터를 `ANDROID_SERIAL`로 지정한다.
Gradle이 필요한 NDK, CMake와 추가 Build Tools를 설치할 수 있도록 Android SDK 라이선스를 설정한다. 명령줄에서 SDK를 설정하는 경우 `sdkmanager --licenses`를 실행한다.

```bash
npm ci
npm run e2e:android:build
npm run e2e:android
```

빌드 명령은 Expo prebuild 후 Gradle로 릴리스 APK를 만든다. 빌드 성공 후 `.expo/e2e-android/app-release.apk`에 복사하며, 테스트 러너는 이 경로의 APK를 설치한다. 일반 개발용 `android/` 디렉터리가 있는 경우 E2E APK만 빌드할 별도 체크아웃에서 실행한다. 스크립트는 해당 디렉터리를 확인해 다른 앱의 네이티브 프로젝트를 덮어쓰지 않는다.
Expo SDK 55와 Worklets의 네이티브 산출물 경로 차이는 E2E 빌드에서만 적용되는 `scripts/e2e/worklets.gradle`로 처리한다. [Expo 오류 보고](https://github.com/expo/expo/issues/42893)

```bash
npm run e2e:android -- document-retry calendar-register
E2E_REPEAT=2 npm run e2e:android
```

## 테스트 데이터와 성공 조건

`scripts/e2e/fixture-server.cjs`에서 계정, 자녀, 문서, 체크리스트, 일정 초안을 관리한다. 각 흐름은 별도 루프백 포트에서 새 서버를 시작하고, 앱 데이터를 비운 뒤 로그인한다. 정상 세션에서만 데이터를 읽고 수정할 수 있으며, 흐름이 끝나면 서버와 포트 전달을 정리한다.

| 시나리오            | 검증 내용                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`              | 아이디·비밀번호로 로그인한 뒤 프로필에서 로그아웃하고 로그인 화면으로 돌아온다. 서버 세션도 종료된다.                                                                                                                  |
| `document-summary`  | 문서 목록에서 문서 상세로 들어가 AI 요약 내용을 확인한다.                                                                                                                                                              |
| `checklist`         | 체크리스트 항목을 완료하고 상세 화면을 다시 열어 완료 상태를 확인한다. 서버에도 변경이 저장된다.                                                                                                                       |
| `calendar-register` | 완료된 스캔 결과를 딥 링크로 열고 날짜를 17일에서 18일로 수정한다. 첫 등록 응답의 `503` 안내를 닫고 날짜 입력값을 다시 확인한 뒤 등록에 성공한다. 서버에서 날짜 수정 PATCH 1회와 같은 날짜의 등록 POST 2회를 확인한다. |
| `document-retry`    | 최초 호출과 자동 재시도 2회에 `503`을 응답한다. 오류 안내와 재시도 버튼을 확인한 뒤 수동 재시도로 목록을 불러온다.                                                                                                     |

체크리스트 흐름은 화면 검증이 끝난 뒤에도 완료 상태가 담긴 재조회 응답이 전송될 때까지 최대 15초 기다린다.

로그인 ID, 비밀번호와 토큰은 각 실행에만 유효한 합성 값이다. 러너가 생성한 값을 Maestro 프로세스의 환경변수로 전달하므로 GitHub Secrets 등록이나 공유 테스트 계정이 필요하지 않다. 전용 APK는 루프백 주소의 HTTP만 허용하며 Firebase 및 Sentry 연결 설정을 포함하지 않는다.

## CI 결과 및 시나리오 추가

`develop`과 `main` 대상 PR에서 `Android E2E (Maestro)` 작업이 APK를 빌드하고 전체 흐름을 두 번 실행한다. GitHub Actions의 `android-e2e-*` 아티팩트에는 빌드 로그, Maestro의 JUnit 결과와 실행 로그, 테스트 서버 요청 로그가 들어 있다. `timings.tsv`에는 화면과 서버 검증을 합친 흐름별 결과가 기록된다. 실패 원인은 `failure.txt`에서 확인할 수 있으며 에뮬레이터 연결이 유지되면 화면과 logcat도 저장된다. 로컬 결과는 `.expo/e2e-results/`에서 확인한다.

CI 에뮬레이터는 화면을 `540×1200` 픽셀과 `210 dpi`로 설정해 Pixel 6의 논리 화면 크기를 유지하면서 소프트웨어 렌더링 부담을 줄인다.

새 시나리오는 `.maestro/flows/<이름>.yaml`에 추가하고, `.maestro/common/login.yaml`을 재사용한다. 필요한 API 응답과 서버 검증을 `fixture-server.cjs`에 추가하고, `testID`나 접근성 상태를 기준으로 화면을 확인한다. 로딩이 끝나야 하는 화면은 `extendedWaitUntil`로 조건과 시간 제한을 명시한다.
