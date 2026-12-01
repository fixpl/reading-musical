export function matchesRasterImage(body: Buffer, mime: string) {
  if (mime === "image/png") return body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/jpeg") return body.length >= 3 && body[0] === 255 && body[1] === 216 && body[2] === 255;
  return mime === "image/webp" && body.length >= 12 && body.subarray(0, 4).toString() === "RIFF" && body.subarray(8, 12).toString() === "WEBP";
}
