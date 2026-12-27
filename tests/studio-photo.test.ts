import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { cutAlong } from "../src/server/studio/media/subject";

const [WIDTH, HEIGHT] = [1200, 900];
const mug = (color: string) => `<rect x="470" y="300" width="260" height="320" rx="30" fill="${color}"/><circle cx="600" cy="440" r="60" fill="#ffd23f"/><rect x="520" y="540" width="160" height="26" fill="#ffffff"/>`;
const picture = (body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${body}</svg>`)).png().toBuffer();
const kitchen = Array.from({ length: 24 }, (_, index) => `<rect x="${index * 50}" y="0" width="50" height="${HEIGHT}" fill="hsl(${index * 40} 45% ${35 + (index % 5) * 9}%)"/>`).join("");

test("a cut-out takes only the outline from the model and every pixel from the photo", async () => {
  const photo = await picture(kitchen + mug("#1d3557"));
  const redrawn = await sharp(await picture(`<g transform="translate(9 -6)">${mug("#203a5e")}</g>`)).resize(1024, 768, { fit: "fill" }).png().toBuffer();
  const cut = await cutAlong(photo, redrawn);
  assert.ok(cut);
  assert.ok(Math.abs(cut.width - 260) <= 8 && Math.abs(cut.height - 320) <= 8, `${cut.width}x${cut.height}`);
  const { data } = await sharp(cut.whole).extract({ left: 500, top: 400, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([...data], [0x1d, 0x35, 0x57, 255]);
});

test("a version in which the model changed the product is refused", async () => {
  const photo = await picture(kitchen + mug("#1d3557"));
  assert.equal(await cutAlong(photo, await picture(mug("#c1121f"))), null);
});
