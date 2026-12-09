import { body, parseIntake, respond } from "@/lib/api";
import { CaseError, caseStore } from "@/lib/storage/case-store";

export const POST = (req: Request) => respond(async () => {
  const intake = parseIntake(await body(req));
  const stop = new AbortController(), signal = AbortSignal.any([req.signal, stop.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function send(event: string, data: unknown) {
        if (!signal.aborted) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      }
      try {
        const session = await caseStore.create(intake, "codex", message => send("progress", { message }), signal);
        send("complete", session);
      } catch (e) {
        send("error", { message: e instanceof CaseError ? e.message : "사건 분석에 실패했습니다." });
      } finally { if (!stop.signal.aborted) controller.close(); }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
});
