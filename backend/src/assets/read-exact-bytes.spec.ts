import { Readable } from "node:stream";
import { ObjectSizeMismatch, readExactBytes } from "./read-exact-bytes";
import { R2Storage } from "./r2-storage";

describe("공개 사진의 제한된 읽기", () => {
  test("헤더가 없는 스트림과 분할된 정상 파일도 원래 바이트로 읽는다", async () => {
    const stream = Readable.from([Buffer.from("ab"), Buffer.from("cd")]);
    await expect(readExactBytes(stream, 4)).resolves.toEqual(Buffer.from("abcd"));
  });
  test("크기가 다른 응답 헤더를 받으면 본문 읽기를 시작하지 않는다", async () => {
    const read = jest.fn();
    const stream = new Readable({ read });
    await expect(readExactBytes(stream, 4, 500)).rejects.toBeInstanceOf(ObjectSizeMismatch);
    expect(read).not.toHaveBeenCalled();
    expect(stream.destroyed).toBe(true);
  });
  test.each(["abc", "abcde"])("헤더와 실제 바이트 수가 다르면 잘린 파일이나 늘어난 파일을 거절한다", async value => {
    await expect(readExactBytes(Readable.from([Buffer.from(value)]), 4, 4)).rejects.toBeInstanceOf(ObjectSizeMismatch);
  });
  test("R2에는 등록 크기보다 한 바이트까지만 받아 초과 객체의 앞부분을 반환하지 않는다", async () => {
    const send = jest.fn().mockResolvedValue({ ContentLength: 5, Body: Readable.from([Buffer.from("abcde")]) });
    const s3 = new R2Storage({ accountId: "account", accessKeyId: "key", secretAccessKey: "secret", bucket: "test", projectName: "test", keyPrefix: "" }, { send } as never);
    await expect(s3.read("image", 4)).rejects.toBeInstanceOf(ObjectSizeMismatch);
    expect(send.mock.calls[0][0].input.Range).toBe("bytes=0-4");
  });
});
