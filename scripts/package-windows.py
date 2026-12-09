from io import BytesIO
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist" / "Code-Court-Windows.zip"
APP = """
package.json
package-lock.json
next.config.ts
postcss.config.mjs
tsconfig.json
src/app/api/cases/[id]/evidence/[evidenceId]/route.ts
src/app/api/cases/[id]/retrial/route.ts
src/app/api/cases/[id]/route.ts
src/app/api/cases/[id]/turn/route.ts
src/app/api/cases/analyze/route.ts
src/app/api/cases/route.ts
src/app/api/github/route.ts
src/app/api/workspace/route.ts
src/app/case/[id]/briefing/page.tsx
src/app/case/[id]/court/page.tsx
src/app/case/[id]/verdict/page.tsx
src/app/globals.css
src/app/layout.tsx
src/app/page.tsx
src/components/art.tsx
src/components/code-exhibit.tsx
src/components/courtroom.tsx
src/components/intake-desk.tsx
src/components/part-pdf.ts
src/components/part-scope-note.tsx
src/components/shared.tsx
src/components/study-guide.tsx
src/components/verdict.tsx
src/lib/ai/adapter.ts
src/lib/ai/codex-adapter.ts
src/lib/ai/codex-transport.ts
src/lib/ai/mock-adapter.ts
src/lib/ai/prompts/schemas.ts
src/lib/ai/prompts/templates.ts
src/lib/api.ts
src/lib/case-error.ts
src/lib/load-case.ts
src/lib/seed.ts
src/lib/session.ts
src/lib/storage/case-store.ts
src/lib/workspace/git-diff.ts
src/lib/workspace/github.ts
src/lib/workspace/scanner.ts
src/lib/workspace/source-context.ts
src/types/case.ts
public/sprites/backgrounds/court-defense.png
public/sprites/backgrounds/court-prosecutor.png
public/sprites/defense/assistant.png
public/sprites/defense/idle.png
public/sprites/defense/sweat.png
public/sprites/prosecutor/confident.png
public/sprites/prosecutor/idle.png
public/sprites/prosecutor/objection.png
public/sprites/prosecutor/shocked.png
""".split()


def build():
    entries = {name: name for name in APP}
    entries.update({"Start Code Court.cmd": "windows/Start Code Court.cmd", "README.txt": "windows/README.txt"})
    private_paths = [str(path).replace("\\", "/").lower().encode() for path in (ROOT, Path.home())]
    archive = BytesIO()
    with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
        for name, source in entries.items():
            path = ROOT / source
            if path.resolve(strict=True) != path:
                raise ValueError(f"Linked package input: {source}")
            data = path.read_bytes()
            normalized = data.lower().replace(b"\\\\", b"/").replace(b"\\", b"/")
            if any(prefix in normalized for prefix in private_paths) or re.search(
                rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{20,}", data
            ):
                raise ValueError(f"Private content in package input: {source}")
            if name.endswith((".cmd", ".txt")):
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            bundle.writestr(name, data)
    OUTPUT.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=OUTPUT.parent, delete=False) as tmp:
        tmp.write(archive.getbuffer())
    os.replace(tmp.name, OUTPUT)
    print(OUTPUT.relative_to(ROOT))


if __name__ == "__main__":
    build()
