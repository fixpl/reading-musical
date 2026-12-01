export type SpeechPhase = "idle" | "listening" | "finishing";
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } };

export interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => BrowserRecognition;
type SpeechBrowser = { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };

export function browserRecognition(): RecognitionConstructor | undefined {
  if (typeof window === "undefined") return;
  const browser = window as unknown as SpeechBrowser;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const errorMessages: Record<string, string> = {
  "not-allowed": "마이크 사용을 허용한 뒤 다시 눌러 주세요. 키보드로도 입력할 수 있어요.",
  "service-not-allowed": "이 브라우저의 음성 인식 서비스를 사용할 수 없어요. 키보드로 입력해 주세요.",
  "audio-capture": "마이크를 찾지 못했어요. 연결과 권한을 확인해 주세요.",
  "no-speech": "말소리를 인식하지 못했어요. 다시 말하거나 키보드로 입력해 주세요.",
  "language-not-supported": "이 브라우저에서 한국어 음성 인식을 사용할 수 없어요.",
  network: "음성 인식 서비스에 연결하지 못했어요. 키보드로 입력하거나 다시 시도해 주세요.",
  aborted: "음성 입력을 취소했어요. 작성한 내용은 그대로 남아 있어요."
};

type SpeechSession = {
  recognition: BrowserRecognition;
  scope: string;
  prefix: string;
  final: Map<number, string>;
  timeout: ReturnType<typeof setTimeout>;
};

/** 한 인식 세션의 확정 문장만 전달한다. abort/end와 늦은 결과는 전송 근거가 아니다. */
export class SpeechInput {
  private active: SpeechSession | null = null;

  constructor(private readonly hooks: {
    scope: () => string;
    available: () => boolean;
    preview: (text: string) => void;
    state: (phase: SpeechPhase, message: string) => void;
    complete: (text: string) => void;
  }) {}

  start(Recognition: RecognitionConstructor, prefix: string) {
    if (this.active || !this.hooks.available()) return;
    let recognition: BrowserRecognition;
    try { recognition = new Recognition(); }
    catch { this.hooks.state("idle", "이 브라우저에서 음성 입력을 시작하지 못했어요."); return; }
    recognition.lang = "ko-KR";
    recognition.continuous = false;
    recognition.interimResults = true;
    const session: SpeechSession = {
      recognition, scope: this.hooks.scope(), prefix, final: new Map(),
      timeout: setTimeout(() => this.fail(session, "음성 입력 응답이 늦어지고 있어요. 다시 시도해 주세요."), 60_000)
    };
    this.active = session;
    this.hooks.preview(prefix);
    this.hooks.state("listening", "듣고 있어요. 말을 마치면 질문을 보내요. 마이크를 다시 누르면 취소해요.");
    recognition.onresult = event => {
      if (!this.current(session)) return;
      const interim: string[] = [];
      for (let index = 0; index < event.results.length; index++) {
        const result = event.results[index];
        if (result.isFinal) session.final.set(index, result[0].transcript.trim());
        else interim.push(result[0].transcript.trim());
      }
      this.hooks.preview(this.join(session.prefix, [...session.final.values(), ...interim].join(" ")));
    };
    recognition.onerror = event => this.fail(session, errorMessages[event.error] ?? "음성을 인식하지 못했어요. 작성한 내용은 그대로 남아 있어요.");
    recognition.onspeechend = () => {
      if (!this.current(session)) return;
      this.hooks.state("finishing", "말씀하신 내용을 확인하고 있어요.");
      clearTimeout(session.timeout);
      session.timeout = setTimeout(() => this.fail(session, "인식을 마치지 못했어요. 다시 시도해 주세요."), 10_000);
      try { recognition.stop(); }
      catch { this.fail(session, "음성 입력을 마치지 못했어요. 다시 시도해 주세요."); }
    };
    recognition.onend = () => {
      if (!this.current(session)) return;
      const text = [...session.final.entries()].sort(([a], [b]) => a - b).map(([, value]) => value).join(" ").trim();
      // 먼저 세션을 소비해야 반복 end/result와 비동기 전송이 중복 질문을 만들지 않는다.
      this.release(session);
      if (!text) {
        this.hooks.preview(session.prefix);
        this.hooks.state("idle", errorMessages["no-speech"]);
        return;
      }
      this.hooks.state("idle", "음성을 질문으로 옮겼어요.");
      this.hooks.complete(this.join(session.prefix, text));
    };
    try { recognition.start(); }
    catch { this.fail(session, "음성 입력을 시작하지 못했어요. 마이크 권한을 확인해 주세요."); }
  }

  cancel(message = "음성 입력을 취소했어요. 작성한 내용은 그대로 남아 있어요.") {
    const session = this.active;
    if (!session) return;
    this.fail(session, message);
  }

  private join(prefix: string, text: string) { return [prefix.trim(), text.trim()].filter(Boolean).join(" "); }
  private current(session: SpeechSession) {
    if (this.active !== session) return false;
    if (session.scope !== this.hooks.scope() || !this.hooks.available()) {
      this.fail(session, "입력 대상이 바뀌어 음성 입력을 멈췄어요. 작성한 내용은 남아 있어요.");
      return false;
    }
    return true;
  }
  private release(session: SpeechSession) {
    this.active = null;
    clearTimeout(session.timeout);
    session.recognition.onresult = null;
    session.recognition.onerror = null;
    session.recognition.onend = null;
    session.recognition.onspeechend = null;
  }
  private fail(session: SpeechSession, message: string) {
    if (this.active !== session) return;
    this.release(session);
    try { session.recognition.abort(); } catch { /* 이미 종료된 경우에도 작성 내용은 보존한다. */ }
    this.hooks.preview(session.prefix);
    this.hooks.state("idle", message);
  }
}
