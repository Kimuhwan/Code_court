Code Court | Windows 실행 방법

1. Node.js 24 이상과 함께 제공되는 npm을 설치하세요. https://nodejs.org/
2. ZIP에서 '모두 압축 풀기'를 선택하고 이 PC의 로컬 드라이브에 있는 쓰기 가능한 새 폴더에 푸세요.
   네트워크 공유 폴더나 UNC 경로(\\서버\공유)에 풀지 마세요.
3. 풀어 놓은 폴더에서 'Start Code Court.cmd'를 두 번 클릭하세요.
   첫 실행은 npm 패키지를 내려받고 앱을 빌드하므로 인터넷 연결이 필요합니다.
4. 콘솔에 Ready가 표시되면 브라우저에서 http://127.0.0.1:3000 을 여세요.
   실행 중에는 콘솔을 열어 두세요. 종료하려면 콘솔에서 Ctrl+C를 누르세요.

기본 포트를 사용 중이라면 압축을 푼 폴더에서 PowerShell을 열고 실행하세요.
  $env:PORT='3100'; & '.\Start Code Court.cmd'
그다음 http://127.0.0.1:3100 을 여세요. 서버는 이 PC에서만 접속할 수 있습니다.

데모 재판은 Git, Codex, GitHub 계정 없이 사용할 수 있습니다.
실제 프로젝트를 심문하려면 이 PC에 Codex CLI를 설치하고 codex login을 실행하세요.
  npm install -g @openai/codex
  codex login
Git 변경 사항이나 GitHub 저장소를 쓰려면 Git for Windows를 설치하세요. https://git-scm.com/
비공개 GitHub 저장소에는 해당 저장소를 읽을 권한이 필요합니다. GitHub CLI를 설치하고
gh auth login을 실행하거나 앱에서 GitHub 계정을 연결하세요. https://cli.github.com/
CLI를 설치한 뒤에는 실행 창을 닫고 앱을 다시 시작하세요. AI 분석과 GitHub 접근에는 인터넷이 필요합니다.

사건 기록과 복제한 저장소는 압축을 푼 폴더의 .data에 저장됩니다.
다른 사람에게는 사용한 폴더 대신 원본 ZIP을 전달하세요.
