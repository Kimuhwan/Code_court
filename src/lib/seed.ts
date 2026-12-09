import type { CaseFile, Evidence, Intake, Intensity } from "@/types/case";

export const demoIntake: Intake = { projectPath: "", spec: "", scopes: ["."], includeDiff: false, mode: "mentor", intensity: "standard" };
export const demoSourceFiles: Record<string, string> = {
  "docs/checkout.md": `# 주문 결제

## 적용 범위
장바구니를 주문으로 확정한 뒤 구매자가 결제를 요청하는 단계에 적용한다.
주문 번호 하나는 한 번의 구매를 나타낸다.

## 요청과 응답
요청에는 세션과 주문 번호가 필요하다.
응답에는 결제사가 발급한 영수증 번호와 청구 금액을 담는다.

## 결제 처리 규칙
① 로그인한 구매자만 결제할 수 있다.
② 같은 주문에 대한 재시도는 최초 영수증을 반환한다.
③ 처리 여부가 불명확하면 새 청구를 만들지 않는다.

## 확인 사례
결제 직후 연결이 끊기더라도 같은 주문을 다시 제출하면 영수증 번호가 같아야 한다.`,
  "src/checkout.ts": `import type { Order, PaymentGateway } from './gateway';
import { receipts } from './receipts';

export interface CheckoutRequest { orderId: string; sessionToken: string }
interface User { id: string }
type RequireSession = (req: CheckoutRequest) => Promise<User>;
type FindOrder = (orderId: string, userId: string) => Promise<Order>;

export class CheckoutHandler {
  constructor(
    private readonly requireSession: RequireSession,
    private readonly findOrder: FindOrder,
    private readonly gateway: PaymentGateway,
  ) {}

  async handle(req: CheckoutRequest) {
    const { requireSession, findOrder, gateway } = this;
    const user = await requireSession(req);
    const order = await findOrder(req.orderId, user.id);
    const old = receipts.get(order.id);
    if (old) return old;
    const receipt = await gateway.charge(order);
    receipts.set(order.id, receipt);
    return receipt;
  }
}`,
  "src/receipts.ts": `export interface Receipt { id: string; amount: number }

export const receipts = new Map<string, Receipt>();`,
  "src/gateway.ts": `import type { Receipt } from './receipts';
export interface Order { id: string; total: number }
interface Client { post(path: string, body: { amount: number; idempotencyKey: string }): Promise<Receipt> }

export class PaymentGateway {
  constructor(private readonly client: Client) {}
  charge(order: Order) {
    const { client } = this;
    return client.post('/charges', {
      amount: order.total,
      idempotencyKey: crypto.randomUUID(),
    });
  }
}`,
};
function exhibit(meta: Omit<Evidence, "excerpt">, length: number): Evidence {
  return { ...meta, excerpt: demoSourceFiles[meta.file].split("\n").slice(meta.line - 1, meta.line - 1 + length).join("\n") };
}
export const demoFile: CaseFile = {
  title: "사라진 결제의 행방",
  summary: "버튼은 한 번 눌렀는데, 영수증은 두 장. 작은 상점의 결제 서비스에서 중복 청구 신고가 접수되었습니다. 명세와 코드를 대조해 결제가 어디서 어긋났는지 밝혀내세요.",
  evidence: [
    exhibit({ id: "E01", kind: "spec", title: "결제 처리 명세", file: "docs/checkout.md", line: 12, symbol: "결제 처리 규칙" }, 3),
    exhibit({ id: "E02", kind: "code", title: "주문 결제 핸들러", file: "src/checkout.ts", line: 18, symbol: "CheckoutHandler.handle" }, 7),
    exhibit({ id: "E03", kind: "code", title: "영수증 보관소", file: "src/receipts.ts", line: 3, symbol: "receipts" }, 1),
    exhibit({ id: "E04", kind: "code", title: "결제사 요청 모듈", file: "src/gateway.ts", line: 9, symbol: "PaymentGateway.charge" }, 4),
  ],
  questions: [
    { id: "Q01", axis: "flow", interactionType: "chat", evidenceId: "E02",
      prompt: "src/checkout.ts:19 · 왜 findOrder에 user.id를 넘긴 뒤에야 영수증을 찾나요? 주문 번호만 보고 먼저 영수증을 돌려주면 누가 무엇을 볼 수 있습니까?",
      hint: "핸들러의 첫 줄과 return old 사이를 따라가 보세요.",
      explanation: "findOrder는 주문 번호와 로그인한 구매자의 ID를 함께 받습니다. 이 확인 전에 기존 영수증을 반환하면 다른 구매자의 결제 내역이 노출될 수 있습니다.",
      studyGuide: { whatItDoes: "같은 구매자가 이미 결제한 주문을 보내면 CheckoutHandler.handle은 저장된 영수증을 반환하고 결제사를 호출하지 않습니다.",
        symbols: [{ name: "CheckoutHandler", kind: "class", role: "요청 한 건의 인증, 주문 조회, 청구 순서를 정합니다." },
          { name: "requireSession", kind: "function", role: "요청의 세션을 확인하고 구매자 식별자를 돌려줍니다." },
          { name: "findOrder", kind: "function", role: "주문 번호와 구매자 식별자로 이 사용자의 주문을 찾습니다." },
          { name: "receipts", kind: "variable", role: "주문 번호를 키로 삼아 이미 발급한 영수증을 찾습니다." }],
        whyDesigned: "주문 소유자를 확인하기 전에 영수증을 조회하면 다른 구매자의 결제 내역을 노출할 수 있습니다. 소유권 확인 뒤에만 기존 결과를 돌려줍니다.",
        howToEvolve: "다른 구매자의 주문 번호를 넣어 인증된 사용자도 그 영수증을 받을 수 없는지 확인하세요. 기존 영수증이 있는 주문에서는 청구 호출이 없는지도 검사하세요." },
      concepts: [["소유", "본인", "구매자 확인", "구매자의 ID", "구매자의 주문", "사용자의 주문", "권한", "주문 주인"], ["노출", "유출", "볼 수", "보게", "열람", "새어", "남의 영수증", "타인의 영수증"]],
      followUps: ["findOrder에 주문 번호 외에 user.id가 필요한 이유는 무엇인가요?", "검사 순서를 바꿔 남의 주문 번호로 요청하면 어떤 정보가 드러나나요?"] },
    { id: "Q02", axis: "spec_alignment", interactionType: "present_evidence", evidenceId: "E04",
      prompt: "“같은 주문은 결제사에서도 같은 키로 처리된다.” 이 주장과 직접 모순되는 코드를 제시하세요.",
      hint: "주문 번호와 요청마다 새로 생성하는 값은 다릅니다.",
      explanation: "매번 새 UUID를 멱등성 키로 보내므로, 결제사는 동일 주문의 재시도를 구별할 수 없습니다.",
      studyGuide: { whatItDoes: "PaymentGateway.charge는 주문 금액과 키를 결제사에 전송합니다. 같은 주문을 두 번 전달해도 키가 매번 달라 두 건의 청구로 보입니다.",
        symbols: [{ name: "PaymentGateway", kind: "class", role: "상점 내부의 주문을 결제사 요청 형식으로 바꿉니다." },
          { name: "charge", kind: "method", role: "금액과 멱등성 키를 /charges로 보내 영수증을 받습니다." },
          { name: "idempotencyKey", kind: "variable", role: "결제사가 같은 작업의 재전송을 알아보는 요청 필드입니다." }],
        whyDesigned: "외부 API 형식을 한 클래스에 모으면 핸들러가 결제사 세부 규약을 몰라도 됩니다. 하지만 고유한 전송 번호는 고정된 구매 번호를 대신할 수 없습니다.",
        howToEvolve: "주문별 결제 시도를 만들 때 키를 한 번만 정해 보관하세요. 같은 주문의 재전송은 키가 같고 다른 주문의 키는 다른지 확인하세요." },
      concepts: [["키", "uuid"], ["새", "매번", "랜덤", "무작위", "다른", "달라"]] },
    { id: "Q03", axis: "tradeoff", interactionType: "chat", evidenceId: "E03",
      prompt: "src/receipts.ts:3 · 왜 receipts를 데이터베이스 대신 Map에 보관할까요? 결제 직후 서버가 재시작하면 같은 주문의 재시도 결과는 어떻게 달라집니까?",
      hint: "메모리 조회 속도와 프로세스 수명을 함께 말해 보세요.",
      explanation: "메모리 조회는 빠르고 단순하지만, 재시작하면 영수증 기록이 사라져 중복 청구를 막지 못합니다.",
      studyGuide: { whatItDoes: "receipts.get(order.id)는 현재 서버 프로세스에 저장된 영수증을 찾습니다. 서버를 재시작하면 같은 주문 번호를 보내도 새 Map은 비어 있습니다.",
        symbols: [{ name: "receipts", kind: "variable", role: "주문 번호 문자열과 Receipt를 연결하는 메모리 Map입니다." },
          { name: "Receipt", kind: "interface", role: "조회 결과에 포함될 영수증 번호와 금액을 정합니다. 저장 수명을 보장하지는 않습니다." }],
        whyDesigned: "메모리 Map은 별도 저장소 없이 빠르게 조회할 수 있지만 다른 프로세스와 내용을 공유하지 않으며 종료 뒤에는 읽을 수 없습니다.",
        howToEvolve: "주문 번호에 고유 제약이 있는 영구 저장소에 영수증을 기록하세요. 한 서버에서 결제한 뒤 다른 서버에서 재시도해 같은 영수증을 받는지 확인하세요." },
      concepts: [["빠", "속도", "단순", "간단", "외부 호출 없이"], ["사라", "유실", "소실", "초기화", "잃", "날아", "손실", "삭제", "비어"], ["중복", "다시 청구", "재청구", "두 번"]],
      followUps: ["데이터베이스에 접속하지 않고 Map을 조회하면 어떤 이점이 있나요?", "서버를 다시 띄웠을 때 receipts에 무엇이 남나요?", "다시 보낸 주문의 영수증을 찾지 못하면 결제사는 어떤 요청을 받나요?"] },
    { id: "Q04", axis: "edge_case", interactionType: "present_evidence", evidenceId: "E02",
      prompt: "두 요청이 동시에 기존 영수증을 확인하고 둘 다 청구할 수 있습니다. 이 경쟁 구간이 보이는 증거는?",
      hint: "조회와 저장 사이에 await가 있는 파일을 찾아보세요.",
      explanation: "두 요청이 저장 전에 동시에 빈 캐시를 읽으면 각각 결제사를 호출합니다. 조회와 저장이 원자적이지 않습니다.",
      studyGuide: { whatItDoes: "요청 A가 빈 Map을 읽고 청구 응답을 기다리는 사이 요청 B도 빈 Map을 읽을 수 있습니다. 나중에 한 영수증이 다른 영수증을 덮어도 청구 두 건은 남습니다.",
        symbols: [{ name: "CheckoutHandler.handle", kind: "method", role: "receipts 조회와 저장 사이에서 결제사의 응답을 기다립니다." },
          { name: "old", kind: "variable", role: "조회 순간의 영수증입니다. 값이 없어도 다른 요청의 청구가 진행 중일 수 있습니다." }],
        whyDesigned: "영수증이 있을 때 일찍 반환하면 순차적인 재시도는 짧게 끝납니다. 그러나 get과 set을 나눠 호출하는 것만으로 진행 중인 결제를 예약할 수는 없습니다.",
        howToEvolve: "주문당 하나의 결제 시도만 생성하도록 원자적으로 예약하고 같은 키로 청구하세요. 두 요청을 동시에 보내 결제사 측 청구가 한 건인지 확인하세요." },
      concepts: [["동시", "둘", "두 요청", "경쟁"], ["저장", "캐시", "빈", "원자", "조회"]] },
    { id: "Q05", axis: "spec_alignment", interactionType: "chat", evidenceId: "E04",
      prompt: "src/gateway.ts:11 · idempotencyKey를 왜 요청마다 randomUUID()로 만들면 안 되나요? 결제 응답이 유실됐을 때도 안전한 키를 설계하고 재시도 결과를 설명하세요.",
      hint: "재시도할 때 바뀌지 않는 업무 식별자를 떠올려 보세요.",
      explanation: "주문 ID를 기준으로 고정한 멱등성 키를 재사용해야 결제사가 최초 청구 결과를 반환합니다.",
      studyGuide: { whatItDoes: "결제사가 돈을 받았어도 응답이 유실되면 상점에는 영수증이 없습니다. 다시 청구할 때 첫 요청과 같은 키를 보내야 결제사가 기존 결과를 찾을 수 있습니다.",
        symbols: [{ name: "idempotencyKey", kind: "variable", role: "한 결제 시도의 최초 요청과 재시도를 묶는 식별자입니다." },
          { name: "PaymentGateway.charge", kind: "method", role: "주문 금액과 식별자를 결제사에 전달하는 경계입니다." }],
        whyDesigned: "응답을 받지 못했다는 사실만으로 결제가 실패했다고 볼 수 없습니다. 결제사도 알고 있는 고정 키가 있어야 청구를 반복하지 않고 결과를 확인할 수 있습니다.",
        howToEvolve: "청구 전에 키를 영구 저장하고 타임아웃 뒤에도 그 키를 사용하세요. 첫 성공 응답을 누락시킨 뒤 재시도해 같은 영수증 번호를 받는지 검사하세요." },
      concepts: [["주문", "order", "구매"], ["고정", "재사용", "동일", "같은 키", "유지", "그대로", "똑같"], ["중복", "최초", "기존 결과", "기존 영수증", "다시 청구", "두 번"]],
      followUps: ["무엇을 기준으로 서로 다른 결제를 구분할 건가요?", "같은 주문의 두 번째 요청에는 어떤 키를 보낼 건가요?", "그 키를 받은 결제사는 첫 청구와 재시도를 어떻게 처리하나요?"] },
  ],
};

const defensePrompts: Record<Exclude<Intensity, "standard">, Record<string, string>> = {
  gentle: {
    Q01: "src/checkout.ts:19 · 민지가 남의 주문 번호를 잘못 입력했습니다. 왜 findOrder로 민지의 주문인지 먼저 확인할까요? 바로 반환하면 누구의 영수증이 보일까요?",
    Q03: "src/receipts.ts:3 · 영수증 한 장을 receipts에 넣으면 왜 다음 조회가 빠를까요? 서버를 껐다 켠 뒤 그 주문을 다시 결제하면 어떤 일이 생길까요?",
    Q05: "src/gateway.ts:11 · 같은 주문을 두 번 보냈습니다. 왜 두 번째 idempotencyKey도 첫 번째와 같아야 할까요? 다르면 결제사는 몇 번 청구할 수 있나요?",
  },
  strict: {
    Q01: "src/checkout.ts:19 · 캐시 적중 시 findOrder를 건너뛰자는 제안을 검토하세요. 로그인은 유효하지만 요청한 주문이 다른 사람 것이라면 어떤 보장이 사라집니까?",
    Q03: "src/receipts.ts:3 · receipts를 각 서버의 Map에 두는 비용을 검토하세요. A에서 청구가 끝난 직후 다른 서버 B로 재시도가 들어오면 왜 중복 청구가 가능합니까? 공유 저장소와 비교하세요.",
    Q05: "src/gateway.ts:11 · 결제사는 청구를 마쳤지만 응답을 보내기 전에 연결이 끊겼습니다. 다른 프로세스가 재시도해도 최초 청구를 식별하도록 idempotencyKey의 생성 기준과 재사용 범위를 변론하세요.",
  },
};

export function prepareDemo(intensity: Intensity): CaseFile {
  const file = structuredClone(demoFile);
  if (intensity === "standard") return file;
  for (const q of file.questions) {
    q.prompt = defensePrompts[intensity][q.id] ?? q.prompt;
    if (q.id === "Q03" && intensity === "strict") {
      q.explanation = "프로세스 안에서 빠르게 조회할 수 있지만 서버끼리 영수증을 공유하지 않습니다. B는 A의 기록이 없어 같은 주문을 다시 청구할 수 있습니다.";
      q.concepts[1] = ["공유하지 않", "공유되지 않", "공유 안", "각 서버", "다른 서버", "프로세스마다", "기록이 없"];
      q.followUps = ["서버 안에서만 조회할 때 얻는 이점은 무엇입니까?", "B에서 A의 영수증을 읽을 수 있습니까?", "영수증을 찾지 못한 B가 재시도하면 어떤 일이 생깁니까?"];
    }
  }
  return file;
}
