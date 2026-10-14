import sharp from "sharp";
import { readFileSync } from "node:fs";

const svg = readFileSync("public/logo.svg");
for (const [size, out, purpose] of [
  [192, "public/logo-192.png", "any"],
  [512, "public/logo-512.png", "any"],
  [512, "public/logo-maskable-512.png", "maskable"],
]) {
  await sharp(svg, { density: 300 })
    .resize(size, size, { fit: "fill" })
    .png()
    .toFile(out);
  console.log("wrote", out, purpose, size);
}
