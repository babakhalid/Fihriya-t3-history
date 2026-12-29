// Draws the Fihriya icon into every place a build takes the upstream icons from. Run after changing it:
//   node scripts/export-fihriya-icons.mjs
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const require = NodeModule.createRequire(import.meta.url);
const sharp = require("sharp");

// One line drawn around both loops, in a 1766 by 928 box.
const LOOP =
  "M883.4 464.2C1062.4 311.8 1166.7 193.4 1325 193.4C1490.3 193.4 1602.2 333.5 1602.2 464.2C1602.2 594.9 1490.3 735 1325 735C1166.7 735 1062.4 616.7 883.4 464.2C704.3 311.8 600 193.4 441.8 193.4C276.5 193.4 164.6 333.5 164.6 464.2C164.6 594.9 276.5 735 441.8 735C600 735 704.3 616.7 883.4 464.2Z";
/** The mark in black, centred in the icon and this wide. */
const mark = (width) =>
  `<g transform="translate(512 512) scale(${width / 1559}) translate(-883.4 -464.2)"><path d="${LOOP}" fill="none" stroke="#000" stroke-width="121" stroke-linejoin="round"/></g>`;
const svg = (shape) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${shape}</svg>`);
// macOS draws its icons inside a margin; the other platforms fill the square and may round it themselves.
const mac = svg(
  `<rect x="100" y="100" width="824" height="824" rx="186" fill="#fff"/>${mark(620)}`,
);
const full = svg(`<rect width="1024" height="1024" fill="#fff"/>${mark(760)}`);
const web = svg(`<rect width="1024" height="1024" rx="224" fill="#fff"/>${mark(860)}`);

const png = (source, size) => sharp(source).resize(size, size).png().toBuffer();
const ico = async (source) => {
  const sizes = [16, 32, 48, 256];
  const images = await Promise.all(sizes.map((size) => png(source, size)));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(sizes[index] % 256, at);
    header.writeUInt8(sizes[index] % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(image.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([header, ...images]);
};

const root = NodeURL.fileURLToPath(new URL("..", import.meta.url));
const folders = ["assets/dev", "assets/nightly", "assets/prod", "apps/web/public"];
for (const folder of folders.map((name) => NodePath.join(root, name))) {
  for (const name of NodeFS.readdirSync(folder)) {
    const file = NodePath.join(folder, name);
    if (name.endsWith(".ico")) NodeFS.writeFileSync(file, await ico(web));
    if (!name.endsWith(".png")) continue;
    const { width } = await sharp(file).metadata();
    const source = name.includes("macos") ? mac : /ios|apple-touch/.test(name) ? full : web;
    NodeFS.writeFileSync(file, await png(source, width));
  }
}
NodeFS.writeFileSync(NodePath.join(root, "assets/prod/logo.svg"), web);
for (const channel of ["dev", "nightly", "prod"]) {
  const icon = NodePath.join(root, "assets", channel, "app-icon.icon");
  NodeFS.writeFileSync(NodePath.join(icon, "Assets/text.svg"), svg(mark(760)));
  NodeFS.writeFileSync(
    NodePath.join(icon, "icon.json"),
    `${JSON.stringify(
      {
        fill: { solid: "srgb:1.00000,1.00000,1.00000,1.00000" },
        groups: [{ layers: [{ "image-name": "text.svg", name: "Mark" }] }],
        "supported-platforms": { circles: ["watchOS"], squares: "shared" },
      },
      null,
      2,
    )}\n`,
  );
}
