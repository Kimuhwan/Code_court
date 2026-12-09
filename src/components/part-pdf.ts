import type { PDFDocumentLoadingTask } from "pdfjs-dist";

export interface PartPdf {
  readonly pageCount: number;
  readPages(first: number, last: number): Promise<string>;
  close(): Promise<void>;
}

export async function openPartPdf(file: File): Promise<PartPdf> {
  const { getDocument, GlobalWorkerOptions, PasswordException } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  GlobalWorkerOptions.workerSrc ||= "/pdfjs/pdf.worker.min.mjs";

  let task: PDFDocumentLoadingTask | undefined;
  try {
    const loading = getDocument({
      data: await file.arrayBuffer(),
      cMapUrl: "/pdfjs/cmaps/",
      disableWorkerRendering: true,
      stopAtErrors: true,
    });
    task = loading;
    const doc = await loading.promise;
    const pageCount = doc.numPages;
    return {
      pageCount,
      async readPages(first, last) {
        if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || first > last || last > pageCount) {
          throw new RangeError(`1~${pageCount} 사이의 페이지 범위를 선택하세요.`);
        }
        const pages: string[] = [];
        for (let number = first; number <= last; number++) {
          try {
            const page = await doc.getPage(number);
            const content = await page.getTextContent();
            const text = content.items.map(item =>
              "str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""
            ).join("").trim();
            if (text) pages.push(text);
          } catch (cause) {
            throw new Error(`${number}쪽의 텍스트를 읽을 수 없습니다. 다른 PDF를 선택하세요.`, { cause });
          }
        }
        if (!pages.length) {
          throw new Error("선택한 페이지에 텍스트가 없습니다. 스캔본이라면 문자 인식(OCR) 후 다시 선택하세요.");
        }
        return pages.join("\n\n");
      },
      close: () => loading.destroy(),
    };
  } catch (cause) {
    await task?.destroy();
    if (cause instanceof PasswordException) {
      throw new Error("암호가 걸린 PDF입니다. 암호를 해제한 사본을 선택하세요.", { cause });
    }
    throw new Error("PDF를 읽을 수 없습니다. 파일이 손상되지 않았는지 확인하세요.", { cause });
  }
}
