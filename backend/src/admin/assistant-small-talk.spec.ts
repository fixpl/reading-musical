import { SMALL_TALK_GREETING, SMALL_TALK_THANKS, smallTalkReply } from "./assistant-small-talk";

describe("small talk shortcut", () => {
  test.each(["안녕", "안녕하세요!", "  안녕하세요 ㅎㅎ ", "하이~", "Hello"])("answers the greeting %s", text => {
    expect(smallTalkReply(text)).toBe(SMALL_TALK_GREETING);
  });
  test.each(["고마워", "고마워요!", "감사합니다.", "감사해요 😊", "thanks"])("answers the thanks %s", text => {
    expect(smallTalkReply(text)).toBe(SMALL_TALK_THANKS);
  });
  test.each([
    "안녕, 오늘 할 일 알려 줘",
    "고마워 그럼 일정도 바꿔 줘",
    "확인했어",
    "응",
    "그대로 저장해",
    "리허설 참석 미응답자를 찾아 줘",
    ""
  ])("sends %s to the normal flow", text => {
    expect(smallTalkReply(text)).toBeNull();
  });
});
