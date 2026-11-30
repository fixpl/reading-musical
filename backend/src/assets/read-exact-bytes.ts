import { Readable } from "node:stream";

export class ObjectSizeMismatch extends Error {}

/** 고정된 크기만 할당하고, 헤더가 없거나 잘못된 경우에도 초과하는 청크는 복사하지 않는다. */
export async function readExactBytes(stream: Readable, expected: number, contentLength?: number) {
  try {
    if (!Number.isSafeInteger(expected) || expected <= 0 || (contentLength !== undefined && expected !== contentLength)) {
      throw new ObjectSizeMismatch();
    }
    const body = Buffer.allocUnsafe(expected);
    let offset = 0;
    for await (const chunk of stream) {
      if (!(chunk instanceof Uint8Array) || chunk.length > expected - offset) throw new ObjectSizeMismatch();
      body.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== expected) throw new ObjectSizeMismatch();
    return body;
  } finally {
    stream.destroy();
  }
}
