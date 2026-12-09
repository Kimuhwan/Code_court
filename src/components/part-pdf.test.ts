import assert from "node:assert/strict";
import { test } from "node:test";
import { openPartPdf } from "./part-pdf";

function threePagePdf() {
  const pages = ["First page", "Second page", ""];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 /MediaBox [0 0 300 300] /Resources << /Font << /F1 3 0 R >> >> >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const text of pages) {
    const stream = text ? `BT /F1 12 Tf 20 200 Td (${text}) Tj ET` : "";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let pdf = "%PDF-1.7\n";
  const offsets = ["0000000000 65535 f \n"];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(pdf.length).padStart(10, "0")} 00000 n \n`);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  pdf += `xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`;
  return new File([pdf], "pages.pdf");
}

test("reads only the requested one-based page range", async t => {
  const pdf = await openPartPdf(threePagePdf());
  t.after(() => pdf.close());
  assert.equal(pdf.pageCount, 3);
  assert.equal(await pdf.readPages(2, 2), "Second page");
  assert.equal(await pdf.readPages(1, 2), "First page\n\nSecond page");
  for (const [first, last] of [[0, 1], [1, 4], [2, 1], [1.5, 2]]) {
    await assert.rejects(pdf.readPages(first, last), RangeError);
  }
});

test("recommends OCR when the selected pages contain no text", async t => {
  const pdf = await openPartPdf(threePagePdf());
  t.after(() => pdf.close());
  await assert.rejects(pdf.readPages(3, 3), /OCR/);
});

test("rejects an unreadable PDF before returning a document", async () => {
  await assert.rejects(openPartPdf(new File(["not a PDF"], "broken.pdf")), /읽을 수 없/);
});
