/**
 * Turns the masters in assets/ into what the game downloads: GPU-compressed KTX2 textures in
 * client/public/tex, and heroes with packed geometry that refer to them.
 *   node tools/compress-assets.ts [name]
 * Colours use ETC1S (small); normal maps and packed surface data use UASTC, which keeps channels apart.
 */
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { reorder } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const run = promisify(execFile);
const os = process.platform === 'win32' ? 'win' : process.platform;
const basisu = at(`node_modules/basisu/bin/${os}/${process.arch}/basisu${os === 'win' ? '.exe' : ''}`);
if (os !== 'win') chmodSync(basisu, 0o755);
const work = mkdtempSync(join(tmpdir(), 'ktx-'));
const only = process.argv[2];

type Use = 'color' | 'leaf' | 'mask' | 'data';
/** `size` is the longest side; block compression needs multiples of four. */
async function compress(name: string, image: string | Uint8Array, use: Use, size: number): Promise<void> {
  const png = join(work, `${name}.png`);
  const { width, height } = await sharp(image).metadata();
  const k = Math.min(1, size / Math.max(width, height));
  const fit = (v: number) => Math.round((v * k) / 4) * 4;
  const fitted = sharp(image).resize(fit(width), fit(height), { fit: 'fill' });
  await (use === 'leaf' ? fitted : fitted.removeAlpha()).png().toFile(png);
  const out = at(`client/public/tex/${name}.ktx2`);
  const mode = use === 'data'
    ? ['-uastc', '-uastc_level', '1', '-uastc_rdo_l', '2', '-ktx2_zstandard_level', '18', '-linear']
    : ['-q', '255', '-comp_level', '2', ...(use === 'mask' ? ['-linear'] : [])];
  await run(basisu, ['-ktx2', ...mode, '-mipmap', '-file', png, '-output_file', out], { maxBuffer: 1e8 });
  console.log(name, `${fit(width)}x${fit(height)}`, `${(statSync(out).size / 1024).toFixed(0)} KB`);
}

async function hero(id: string): Promise<void> {
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(at(`assets/models/${id}.glb`));
  for (const t of doc.getRoot().listTextures()) {
    const name = t.getName();
    await compress(`${id}-${name}`, t.getImage()!, name === 'color' ? 'color' : name === 'normal' ? 'data' : 'mask', name === 'normal' ? 1024 : 2048);
    t.setImage(new Uint8Array(4)).setMimeType('image/png');
  }
  doc.createExtension(EXTTextureWebP).dispose();
  await doc.transform(reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const glb = await io.writeBinary(doc);

  // Textures stay files of their own: they load side by side, and never through blob: URLs, which some hosts forbid.
  const view = new DataView(glb.buffer, glb.byteOffset);
  const length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length)));
  json.images = json.images.map((i: { name: string }) => ({ name: i.name, mimeType: 'image/ktx2', uri: `../tex/${id}-${i.name}.ktx2` }));
  json.textures = json.textures.map(({ source, ...t }: { source: number }) => ({ ...t, extensions: { KHR_texture_basisu: { source } } }));
  for (const list of ['extensionsUsed', 'extensionsRequired']) json[list] = [...(json[list] ?? []), 'KHR_texture_basisu'];
  const text = new TextEncoder().encode(JSON.stringify(json));
  const head = new Uint8Array(20 + Math.ceil(text.length / 4) * 4).fill(32);
  const rest = glb.subarray(20 + length);
  const h = new DataView(head.buffer);
  [0x46546c67, 2, head.length + rest.length, head.length - 20, 0x4e4f534a].forEach((v, i) => h.setUint32(i * 4, v, true));
  head.set(text, 20);
  writeFileSync(at(`client/public/models/${id}.glb`), Buffer.concat([head, rest]));
  console.log(id, `${((head.length + rest.length) / 1024).toFixed(0)} KB`);
}

const jobs: Record<string, () => Promise<void>> = Object.fromEntries(['archer', 'swordswoman', 'swordsman', 'wanderer', 'priestess'].map((id) => [id, () => hero(id)]));
for (const n of ['cliff', 'moss', 'pebbles', 'fox-normal']) jobs[n] = () => compress(n, at(`assets/tex/${n}.webp`), 'data', 1280);
jobs.paving = () => compress('paving', at('assets/tex/paving.webp'), 'data', 2048);
jobs.plants = () => compress('plants', at('assets/tex/plants.webp'), 'leaf', 1024);
jobs['fox-color'] = () => compress('fox-color', at('assets/tex/fox-color.webp'), 'color', 1280);
try {
  for (const [name, job] of Object.entries(jobs)) if (!only || only === name) await job();
} finally {
  rmSync(work, { recursive: true });
}
