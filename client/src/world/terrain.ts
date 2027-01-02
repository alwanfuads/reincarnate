import { SAKURA, SOURCES, WATER_Y, WORLD_SIZE } from '@reincarnate/shared';
import {
  BufferAttribute, DoubleSide, BufferGeometry, Group, Mesh, MeshLambertMaterial, ShaderMaterial, Sphere, Vector3,
  type Material,
} from 'three';
import type { Generator } from './generator';
import { SEG, coarseIndex, thinIndex, tileIndex, type TileData } from './tile';
import { FOG_GLSL, G, PETAL_GLSL, SURFACE_GLSL, surface } from './uniforms';

export const MIN_TILE = 64;
const CACHE_LIMIT = 260;
/** Within this distance the ground keeps every vertex. */
const FULL = 40;
/** Within this distance the water's edge follows the ground vertex by vertex. */
const WATER_FINE = 50;

/** Blends each vertex to its parent's surface before the parent takes over: no popping. */
const MORPH_GLSL = /* glsl */ `
  attribute vec2 aMorph;
  uniform float uSplit;
  float morphedY(vec3 p) {
    float reach = aMorph.y * 2.0 * uSplit;
    return mix(p.y, aMorph.x, smoothstep(0.7, 0.98, distance(p.xz, cameraPosition.xz) / reach));
  }`;

interface Tile {
  data: TileData;
  ground: Mesh;
  water: Mesh | null;
  /** Its own sparse triangles for a view from afar, made when first needed. */
  thin: BufferAttribute | null;
  used: number;
}

/** Quadtree terrain: every tile has the same triangle count, whatever area it covers. */
export class Terrain {
  readonly group = new Group();
  /** Kept apart, so reflections can leave the water itself out. */
  readonly waters = new Group();
  /** True while water lies close enough for reflections to matter. */
  nearWater = false;
  private readonly tiles = new Map<string, Tile>();
  private readonly requested = new Set<string>();
  private readonly wanted: { size: number; ix: number; iz: number; dist: number }[] = [];
  private readonly index = new BufferAttribute(tileIndex(), 1);
  private readonly coarse = new BufferAttribute(coarseIndex(), 1);
  private readonly split = { value: 1.2 };
  private slack = 0.001;
  /** Sparse meshes that may still be made this frame; the rest wait, drawn in full. */
  private budget = 0;
  private readonly ground: MeshLambertMaterial;
  private readonly water: ShaderMaterial;
  /** New tiles get the physically based ground. */
  rich = false;
  private frame = 0;

  constructor(private readonly gen: Generator) {
    this.group.add(this.waters);
    this.ground = surface({ vertexColors: true }, {
      key: 'terrain',
      uniforms: { uSplit: this.split },
      vertexPars: MORPH_GLSL,
      position: 'transformed.y = morphedY(position);',
      fragmentPars: `uniform sampler2D uNoise; uniform float uWet; uniform float uTime, uDay; vec3 gLava; ${SURFACE_GLSL} ${PETAL_GLSL}`,
      glow: 'outgoingLight += gLava;',
      bumpy: true,
      color: /* glsl */ `
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        float far = distance(vWorld, cameraPosition);
        float mid = texture2D(uNoise, vWorld.xz * 0.031).g;
        float wide = texture2D(uNoise, vWorld.xz * 0.0043).r;
        float near = smoothstep(150.0, 20.0, far);
        float growth = diffuseColor.a;
        // Sand and snow keep a fine grain; everything else gets real surface detail.
        float loose = smoothstep(0.42, 0.55, diffuseColor.r);
        float steep = smoothstep(0.8, 0.62, wn.y + (mid - 0.5) * 0.3) * (1.0 - loose);
        float stony = (1.0 - smoothstep(0.1, 0.55, growth + (mid - 0.5) * 0.5)) * (1.0 - loose) * (1.0 - steep);
        // Earth is told from gravel by its colour: far more red than blue.
        // Bleached grass is pale and yellow, volcanic ash nearly black.
        float straw = smoothstep(0.17, 0.2, diffuseColor.r) * smoothstep(0.74, 0.8, diffuseColor.g / max(diffuseColor.r, 0.001)) * (1.0 - loose);
        float molten = smoothstep(0.16, 0.45, diffuseColor.r - diffuseColor.g * 1.7);
        float ash = smoothstep(0.08, 0.06, diffuseColor.g);
        // Cliffs of dry and high country carry no moss; their colour tells.
        float glacier = smoothstep(1.3, 1.7, diffuseColor.b / max(diffuseColor.r, 0.001)) * smoothstep(0.2, 0.4, diffuseColor.b);
        float gloom = smoothstep(0.02, 0.006, diffuseColor.r);
        float arid = smoothstep(1.06, 1.16, diffuseColor.r / max(diffuseColor.g, 0.001));
        float warm = (1.0 - straw) * (1.0 - ash) * (1.0 - molten) * smoothstep(1.8, 2.15, diffuseColor.r / max(diffuseColor.b, 0.001)) * (1.0 - loose);
        // Vertices are metres apart. Fine noise turns their soft blend into ragged turf edges with soil between.
        float bare = warm * (1.0 - smoothstep(0.72, 1.2, diffuseColor.g / max(diffuseColor.r, 0.001)));
        float ragged = warm > 0.01 ? texture2D(uNoise, vWorld.xz * 0.19).r * 0.6 + texture2D(uNoise, vWorld.xz * 0.71).g * 0.4 : 0.5;
        float cut = smoothstep(0.4, 0.6, bare + (ragged - 0.5) * 1.5) * warm;
        vec3 sod = mix(diffuseColor.rgb, vec3(0.085, 0.118, 0.024), bare * 0.85);
        vec3 dirt = mix(vec3(0.155, 0.098, 0.05), diffuseColor.rgb, bare);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(sod, dirt, cut), warm * smoothstep(0.02, 0.2, bare));
        float earth = cut * (1.0 - steep);
        stony = max(stony * (1.0 - warm), 0.0);
        float turf = (1.0 - steep) * (1.0 - stony) * (1.0 - cut);
        vec2 gp = vWorld.xz;
        #ifdef STANDARD
          // Relief: pebbles and clods lean and hide each other as the eye moves.
          float lean = smoothstep(20.0, 6.0, far) * (1.0 - steep);
          if (lean > 0.0) {
            vec3 eye = (cameraPosition - vWorld) / far;
            float top = mix(texture2D(uMoss, gp * 0.47).b, texture2D(uPebbles, gp * 0.55).b, stony);
            gp -= eye.xz / max(eye.y, 0.3) * (top - 0.5) * 0.09 * lean;
          }
        #endif
        float tone = turf * 0.95;
        if (turf > 0.01) tone = turf * mix(0.95, flatTex(uMoss, gp * 0.21, turf, 0.75 * near), 0.25 + 0.4 * near);
        // Beyond the blades one still sees tussocks, and the dark between them.
        float tufted = turf * (1.0 - loose) * smoothstep(8.0, 30.0, far) * smoothstep(230.0, 110.0, far);
        if (tufted > 0.01) tone *= mix(1.0, 0.35 + 1.3 * texture2D(uMoss, gp * 0.047 + 0.2).b, tufted * 0.75);
        if (stony > 0.01) tone += stony * flatTex(uPebbles, gp * 0.55, stony, 1.1 * near + 0.2);
        if (earth > 0.01) {
          // Crumbs and needles up close, clods and damp hollows from farther away.
          float crumb = flatTex(uMoss, gp * 0.47, earth, 0.55 * near);
          float clod = flatTex(uPebbles, gp * 1.3, earth, 0.35 * near);
          tone += earth * mix(1.0, crumb * 0.65 + clod * 0.4, 0.35 + 0.5 * near) * (0.78 + 0.5 * texture2D(uNoise, vWorld.xz * 0.11).r);
        }
        // Below the water line silt has filled every gap: smooth mud with a soft mottle.
        float sunk = smoothstep(-2.8, -3.15, vWorld.y) * cut;
        if (sunk > 0.01) {
          gBump *= 1.0 - sunk * 0.85;
          tone = mix(tone, 0.72 + 0.5 * texture2D(uNoise, vWorld.xz * 0.23).r, sunk);
        }
        // The wet rim keeps a few pebbles and rotting leaves pressed into it.
        float rimmed = smoothstep(-2.2, -2.6, vWorld.y) * (1.0 - sunk) * cut;
        if (rimmed > 0.01) tone *= mix(1.0, 0.7 + 0.6 * smoothstep(0.35, 0.75, texture2D(uPebbles, vWorld.xz * 0.9).b), rimmed * 0.6);
        // Broken colour keeps meadows from reading as one flat green.
        vec3 base = diffuseColor.rgb * (0.62 + wide * 0.5 + mid * 0.32);
        base = mix(base, base * vec3(1.5, 1.25, 0.6), turf * (1.0 - loose) * smoothstep(0.5, 0.72, mid) * 0.5);
        if (steep > 0.01) {
          float big = triTex(uCliff, vWorld * vec3(0.019, 0.017, 0.019), wn, steep, 0.9);
          float small = far < 260.0 ? triTex(uCliff, vWorld * vec3(0.083, 0.077, 0.083) + 0.37, wn, steep, 0.8) : 1.0;
          // Close at hand every block shows its own grain and chips.
          if (far < 46.0) small *= mix(1.0, triTex(uCliff, vWorld.zyx * 0.41, wn.zyx, 0.0, 0.0), 0.75 * smoothstep(46.0, 18.0, far));
          float streak = texture2D(uNoise, vec2((vWorld.x + vWorld.z) * 0.012, vWorld.y * 0.0022)).r;
          // Wet rock by the falls is dark; the dry cliffs show tan where slabs broke away.
          float dry = smoothstep(60.0, 190.0, far);
          vec3 stone = mix(mix(vec3(0.085, 0.088, 0.078), vec3(0.13, 0.135, 0.125), dry), mix(vec3(0.3, 0.26, 0.2), vec3(0.52, 0.37, 0.23), dry), smoothstep(0.36, 0.56, streak));
          stone *= big * big * mix(1.0, small, 0.7);
          // Shrubs cling to every shelf.
          float hold = smoothstep(0.4, 0.68, wn.y + mid * 0.7 - 0.12);
          // Seams where water runs down the cliff stay green.
          float seam = texture2D(uNoise, vec2((vWorld.x - vWorld.z * 0.6) * 0.021 + 0.4, vWorld.y * 0.004)).g;
          hold = max(hold, dry * smoothstep(0.53, 0.64, seam) * 0.85);
          // Nothing green clings to rock between the snows.
          hold *= 1.0 - smoothstep(-100.0, 150.0, vWorld.x) * smoothstep(-1820.0, -1960.0, vWorld.z);
          hold *= (1.0 - arid) * smoothstep(-3.6, -2.9, vWorld.y);
          // Up close the green is cushions of moss; from afar it is the dark of shrubs.
          float soft = far < 90.0 ? triTex(uMoss, vWorld * 0.3, wn, steep * hold, 0.9) : 1.0;
          stone = mix(stone, mix(vec3(0.1, 0.14, 0.02) * (0.2 + soft * 0.85), vec3(0.045, 0.075, 0.022), smoothstep(40.0, 120.0, far)), hold * mix(0.7, 0.92, smoothstep(30.0, 120.0, far)));
          stone = mix(stone, stone * vec3(1.6, 0.68, 0.45), smoothstep(1.75, 2.1, diffuseColor.r / max(diffuseColor.g, 0.001)) * (1.0 - molten));
          stone = mix(stone, vec3(0.055, 0.047, 0.05) * big * big * mix(1.0, small, 0.7), ash);
          // Sheer ice: blue in the depth of the wall, banded by the snows of many years.
          float layer = smoothstep(0.35, 0.65, texture2D(uNoise, vec2((vWorld.x + vWorld.z) * 0.004, vWorld.y * 0.055)).r);
          stone = mix(stone, mix(vec3(0.13, 0.34, 0.48), vec3(0.6, 0.76, 0.84), layer * 0.6 + small * 0.3) * (0.6 + big * 0.4), glacier);
          // Beds of harder and softer rock.
          float bed = texture2D(uNoise, vec2((vWorld.x - vWorld.z) * 0.0016 + 0.3, vWorld.y * 0.021 + (vWorld.x + vWorld.z) * 0.0012)).g;
          stone *= mix(1.0, mix(0.74, 1.14, smoothstep(0.4, 0.58, bed)), (1.0 - glacier * 0.6) * smoothstep(900.0, 300.0, far));
          stone *= 1.0 - gloom;
          base = mix(base, stone, steep);
          tone += steep;
        }
        diffuseColor.rgb = base * mix(1.0, tone, 0.95);
        gLava = vec3(0.0);
        // Wind combs sand into ripples and snow into long ridges; neither ever lies flat.
        float drifted = loose * (1.0 - steep) * smoothstep(130.0, 25.0, far) * smoothstep(-2.4, -1.6, vWorld.y);
        if (drifted > 0.01) {
          float snowy = smoothstep(0.92, 1.05, diffuseColor.b / max(diffuseColor.r, 0.001));
          float sway = texture2D(uNoise, gp * 0.014).r;
          if (snowy < 0.99) {
            float phase = dot(gp, vec2(3.9, 1.7)) + (sway - 0.5) * 34.0 + (texture2D(uNoise, gp * 0.06).g - 0.5) * 7.0;
            float crest = drifted * (1.0 - snowy) * smoothstep(0.3, 0.55, texture2D(uNoise, gp * 0.021 + 0.4).b) * smoothstep(45.0, 12.0, far);
            gBump += vec3(0.9, 0.0, 0.4) * cos(phase) * 0.3 * crest;
            diffuseColor.rgb *= 1.0 + 0.1 * sin(phase) * crest;
          }
          if (snowy > 0.01) {
            vec2 lie = vec2(dot(gp, vec2(0.92, 0.39)) * 0.021, dot(gp, vec2(-0.39, 0.92)) * 0.1);
            float h0 = texture2D(uNoise, lie).r;
            float h1 = texture2D(uNoise, lie + vec2(0.0, 0.018)).r;
            gBump += vec3(-0.39, 0.0, 0.92) * (h0 - h1) * 6.5 * drifted * snowy;
            diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.6, 0.74, 0.92), vec3(1.05), smoothstep(0.4, 0.56, h0)), drifted * snowy * 0.85);
            // Single crystals catch the light as one walks past.
            vec2 grain = floor(gp * 14.0);
            float star = fract(sin(dot(grain, vec2(12.99, 78.23))) * 43758.5);
            vec3 look = normalize(cameraPosition - vWorld);
            gLava += vec3(0.5, 0.62, 0.75) * step(0.988, star) * step(0.72, fract(star * 91.0 + dot(look, vec3(3.0, 5.0, 4.0)))) * snowy * smoothstep(16.0, 4.0, far) * (0.25 + 0.6 * uDay);
          }
        }
        // Parched and burnt ground is burst into plates; under the ashes the clefts still glow here and there.
        float burst = stony * (1.0 - steep) * smoothstep(-1500.0, -1800.0, vWorld.x) * smoothstep(-900.0, -1150.0, vWorld.z) * (1.0 - loose) * smoothstep(130.0, 50.0, far) * max(ash, smoothstep(1.25, 1.4, diffuseColor.r / max(diffuseColor.g, 0.001)));
        if (burst > 0.01) {
          vec2 bent = gp * 0.085 + (texture2D(uNoise, gp * 0.06).rg - 0.5) * 0.05;
          float plateau = texture2D(uPebbles, bent).b;
          float cleft = smoothstep(0.36, 0.2, plateau);
          diffuseColor.rgb = mix(diffuseColor.rgb, base * (0.72 + 0.5 * texture2D(uNoise, gp * 0.21).r) * mix(1.0, 0.16, cleft), burst);
          gBump *= 1.0 - burst * 0.6;
          flatTex(uPebbles, bent, burst, 1.3);
          gLava = vec3(1.1, 0.2, 0.02) * smoothstep(0.24, 0.1, plateau) * burst * ash * smoothstep(0.56, 0.7, texture2D(uNoise, gp * 0.013).r);
        }
        if (molten > 0.01) {
          // Plates of dark crust drift apart; the melt shines through the seams.
          vec2 flow = vWorld.xz * 0.09 + uTime * vec2(0.0016, 0.0011);
          float plate = texture2D(uNoise, flow).r * 0.6 + texture2D(uNoise, vWorld.xz * 0.31 - uTime * 0.0009).g * 0.4;
          float seam = smoothstep(0.16, 0.015, abs(plate - 0.5)) * molten;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.022, 0.022), molten);
          gLava += mix(vec3(0.55, 0.045, 0.004), vec3(1.9, 0.62, 0.1), seam) * (0.16 * molten + seam);
        }
        // Distant forest: canopies stand in for trees beyond their draw distance.
        float wood = turf * (1.0 - smoothstep(-2000.0, -2150.0, vWorld.x) * smoothstep(-900.0, -1100.0, vWorld.z)) * (1.0 - straw) * (1.0 - ash) * (1.0 - molten) * (1.0 - loose) * smoothstep(130.0, 330.0, far) * smoothstep(11.0, 24.0, vWorld.y);
        float canopy = wood > 0.01 ? texture2D(uNoise, vWorld.xz * 0.06).r * 0.65 + texture2D(uNoise, vWorld.xz * 0.17).g * 0.35 : 0.0;
        if (wood > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.058, 0.02) * (0.3 + canopy * 1.7), wood * 0.85);
        diffuseColor.rgb *= 1.0 - 0.45 * max(uWet * 0.8, 1.0 - smoothstep(${(WATER_Y + 0.05).toFixed(2)}, ${(WATER_Y + 0.5).toFixed(2)}, vWorld.y));
        float under = ${(WATER_Y - 0.3).toFixed(2)} - vWorld.y;
        if (under > 0.0) {
          // Ripples of sand, and the net of light that waves cast on the bed.
          diffuseColor.rgb *= 1.0 + 0.16 * sin(vWorld.x * 2.6 + vWorld.z * 1.1 + (texture2D(uNoise, vWorld.xz * 0.04).r - 0.5) * 26.0) * smoothstep(40.0, 8.0, far) * (1.0 - steep);
          vec2 q = vWorld.xz * 0.062;
          float net = abs(texture2D(uNoise, q + uTime * vec2(0.011, 0.007)).b + texture2D(uNoise, q * 1.35 - uTime * vec2(0.008, 0.012)).a - 1.0);
          diffuseColor.rgb *= 1.0 + uDay * smoothstep(0.09, 0.0, net) * smoothstep(0.0, 1.5, under) * exp(-under * 0.07) * smoothstep(70.0, 25.0, far) * 0.75;
        }
        float garden = smoothstep(1.06, 0.9, distance(vWorld.xz, uGarden.xy) / uGarden.z) * (1.0 - steep);
        if (garden > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, PETAL * 0.8, min(1.0, petals(vWorld.xz, garden * petalBed(vWorld.xz) * (0.55 + mid * 0.9), far)) * step(${(WATER_Y + 0.1).toFixed(2)}, vWorld.y));
        // Hollows are rough, worn tops smoother, and wet stone by the water shines.
        float damp = max(uWet * 0.8, 1.0 - smoothstep(-2.95, -2.55, vWorld.y));
        gRough = mix(1.0 - 0.14 * stony - 0.1 * steep * tone, 0.34, damp * (1.0 - turf * 0.7));
        diffuseColor.a = 1.0;`,
    }, 0.22);
    this.water = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { ...G, uSplit: this.split },
      vertexShader: /* glsl */ `
        ${MORPH_GLSL}
        varying vec3 vWorld;
        varying float vDepth;
        void main() {
          float level = ${WATER_Y.toFixed(1)};
          vDepth = level - morphedY(position);
          vWorld = vec3(position.x, level, position.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise, uMirror;
        uniform vec3 uZenith, uSunColor;
        uniform float uTime, uDay, uWet, uMirrorOn;
        uniform vec2 uScreen, uRealm;
        varying vec3 vWorld;
        varying float vDepth;
        ${FOG_GLSL}
        ${PETAL_GLSL}
        void main() {
          if (vDepth < 0.0) discard;
          vec2 p = vWorld.xz;
          vec2 a = texture2D(uNoise, p * 0.043 + uTime * vec2(0.011, 0.018)).ba - 0.502;
          vec2 b = texture2D(uNoise, p * 0.017 - uTime * vec2(0.009, 0.004)).ba - 0.502;
          vec2 c = texture2D(uNoise, p * 0.19 + uTime * vec2(-0.03, 0.021)).ba - 0.502;
          vec3 V = vWorld - cameraPosition;
          float dist = length(V);
          V /= dist;
          if (cameraPosition.y < vWorld.y) {
            // Seen from below: a bright window to the sky overhead, and around it a mirror of the deep.
            vec2 w = (a + b + c * 0.8) * 0.9;
            float open = smoothstep(0.6, 0.78, V.y + w.x * 0.35);
            float gleam = smoothstep(0.1, 0.0, abs(w.x + w.y)) * 0.35;
            vec3 sky = vec3(0.55, 0.86, 0.95) * (0.08 + uDay) + uSunColor * 0.5 * pow(max(dot(normalize(V + vec3(w.x, 0.0, w.y) * 0.5), uSunDir), 0.0), 24.0);
            vec4 haze = atmosphere(vWorld);
            vec3 up = mix(uFogColor * (1.15 + gleam), sky * (0.8 + gleam), open);
            gl_FragColor = vec4(mix(up, haze.rgb, haze.a), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }
          float calm = 1.0 / (1.0 + dist * 0.02);
          vec2 slope = (a + b + c * 0.5) * (0.11 + uWet * 0.3);
          vec3 n = normalize(vec3(slope * calm, 1.0).xzy);
          float fres = 0.025 + 0.975 * pow(1.0 - max(dot(-V, n), 0.0), 5.0);
          vec3 R = reflect(V, n);
          vec3 sky = mix(uFogColor * 0.85, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));
          sky += uGlow * pow(max(dot(R, uSunDir), 0.0), 8.0);
          if (uMirrorOn > 0.0) {
            vec2 uv = gl_FragCoord.xy / uScreen + slope * vec2(0.25, 0.5) * (0.3 + calm);
            sky = mix(sky, min(texture2D(uMirror, vec2(uv.x, 1.0 - uv.y)).rgb, vec3(2.2)), uMirrorOn);
          }
          // Still water holds the light of the aurora.
          sky += vec3(0.015, 0.16, 0.14) * uRealm.y;
          float along = vDepth / max(-V.y, 0.25);
          vec3 body = mix(vec3(0.042, 0.15, 0.112), vec3(0.01, 0.062, 0.056), 1.0 - exp(-along * 0.16)) * (0.05 + uDay * 0.95);
          // The pond under the falls is green with algae over its mud.
          body *= mix(vec3(1.0), vec3(1.15, 0.8, 0.56), smoothstep(34.0, 22.0, distance(p, vec2(2.0, -26.0))));
          float garden = smoothstep(1.06, 0.9, distance(p, uGarden.xy) / uGarden.z);
          float river = smoothstep(1.0, 0.85, length((p - vec2(${SAKURA.x.toFixed(1)}, ${(SAKURA.z - 390).toFixed(1)})) / vec2(470.0, 330.0))) * (1.0 - garden);
          // The river carries silt: olive, and clear only in the shallows.
          body *= mix(vec3(1.0), vec3(1.05, 0.66, 0.44), river);
          // Garden ponds are deep, tea-dark and still.
          body *= mix(vec3(1.0), vec3(1.05, 0.56, 0.34), garden);
          body = mix(body, mix(vec3(0.03, 0.085, 0.056), vec3(0.03, 0.056, 0.03), max(garden, river * 0.75)) * (0.05 + uDay * 0.95), 0.45 * smoothstep(3.5, 15.0, dist));
          vec3 color = mix(body, sky, fres);
          color += uSunColor * pow(max(dot(R, uSunDir), 0.0), 900.0) * 2.0;
          // Foam only where the water thins out against stones and banks.
          float lap = texture2D(uNoise, p * 0.16 + a * 0.5).r;
          float edge = vDepth + sin(uTime * 0.9 + p.x * 0.12 + p.y * 0.1) * 0.03;
          float foam = smoothstep(0.16, 0.0, edge) * smoothstep(0.42, 0.66, lap + 0.1);
          // Churned water below the falls, drawn out in streaks by the current, and over the sill.
          vec2 churn = (p - vec2(-6.0, -21.0)) * vec2(0.8, 0.62);
          vec2 sill = p - vec2(11.8, -22.9);
          float lively = smoothstep(7.5, 1.0, length(churn)) + 0.8 * smoothstep(5.0, 1.0, length(sill));
          vec2 plunge = p - vec2(${(SAKURA.x + 56).toFixed(1)}, ${(SAKURA.z - 28.5).toFixed(1)});
          lively += smoothstep(5.0, 0.8, length(plunge));
          ${SOURCES.map((f, i) => `lively += smoothstep(${i ? '9.0, 2.0' : '15.0, 3.0'}, length(p - vec2(${(SAKURA.x - f.x1).toFixed(1)}, ${(SAKURA.z - f.z1).toFixed(1)})));`).join(' ')}
          foam += lively * smoothstep(0.42, 0.7, texture2D(uNoise, vec2(p.x * 0.05 - uTime * 0.035, p.y * 0.2)).r * 0.6 + lap * 0.5) * 1.5;
          // Far away the shoreline is too coarse to draw foam along it.
          foam = min(foam, 1.6) * smoothstep(240.0, 110.0, dist);
          color = mix(color, vec3(0.75, 0.8, 0.8) * (0.08 + uDay), foam * 0.5);
          // Clear at one's feet; from farther away the eye meets suspended silt and algae, not the bed.
          float murk = smoothstep(3.5, 15.0, dist);
          float alpha = max(1.0 - exp(-along * 0.3 - vDepth * murk * 7.0), max(fres, foam * 0.6)) * smoothstep(0.0, 0.08, vDepth);
          if (garden > 0.0) {
            // Petals gather in drifting rafts.
            float raft = smoothstep(0.44, 0.7, texture2D(uNoise, p * 0.021 + uTime * 0.0006).r + smoothstep(1.2, 0.0, vDepth) * 0.16);
            float f = min(1.0, petals(p + uTime * vec2(0.035, 0.02) + a * 0.5, garden * (0.02 + raft * 0.5 * smoothstep(0.03, 0.3, petalBed(p)) + petalBed(p) * 0.25), dist));
            color = mix(color, PETAL * (0.06 + uDay * 0.9), f);
            alpha = max(alpha, f);
          }
          vec4 air = atmosphere(vWorld);
          gl_FragColor = vec4(mix(color, air.rgb, air.a), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  /** Low ground hardly shows in a reflection; leaving it out saves a third of that pass. */
  get lowTiles(): readonly Mesh[] {
    const out: Mesh[] = [];
    for (const t of this.tiles.values()) if (t.ground.visible && t.data.maxY < 7) out.push(t.ground);
    return out;
  }

  /** `slack` is the error allowed, as a share of the distance. */
  setDetail(split: number, slack: number): void {
    this.split.value = split;
    if (slack !== this.slack) for (const t of this.tiles.values()) this.dropThin(t);
    this.slack = slack;
  }

  /** Finest-level tile data under a point, if it has been generated. */
  tileAt(ix: number, iz: number): TileData | undefined {
    return this.tiles.get(`${MIN_TILE},${ix},${iz}`)?.data;
  }

  update(cam: Vector3): void {
    this.frame++;
    for (const t of this.tiles.values()) {
      t.ground.visible = false;
      if (t.water) t.water.visible = false;
    }
    this.wanted.length = 0;
    this.nearWater = false;
    this.budget = 3;
    for (let i = 0; i < 4; i++) this.visit(WORLD_SIZE / 2, (i & 1) - 1, (i >> 1) - 1, cam);

    // Coarse tiles first (they cover holes), then nearest.
    this.wanted.sort((a, b) => b.size - a.size || a.dist - b.dist);
    for (const w of this.wanted) {
      if (this.gen.busy) break;
      this.request(w.size, w.ix, w.iz);
    }
    if (this.tiles.size > CACHE_LIMIT) this.evict();
  }

  private visit(size: number, ix: number, iz: number, cam: Vector3): void {
    const tile = this.tiles.get(`${size},${ix},${iz}`);
    const dx = Math.max(ix * size - cam.x, 0, cam.x - (ix + 1) * size);
    const dz = Math.max(iz * size - cam.z, 0, cam.z - (iz + 1) * size);
    const dist = Math.hypot(dx, dz);
    if (!tile) {
      this.wanted.push({ size, ix, iz, dist });
      return;
    }
    tile.used = this.frame;
    if (size > MIN_TILE && dist < size * this.split.value) {
      const half = size / 2;
      let ready = true;
      for (let i = 0; i < 4; i++) {
        const cx = ix * 2 + (i & 1);
        const cz = iz * 2 + (i >> 1);
        const child = this.tiles.get(`${half},${cx},${cz}`);
        if (child) child.used = this.frame;
        else {
          ready = false;
          this.wanted.push({ size: half, ix: cx, iz: cz, dist });
        }
      }
      if (ready) {
        for (let i = 0; i < 4; i++) this.visit(half, ix * 2 + (i & 1), iz * 2 + (i >> 1), cam);
        return;
      }
    }
    tile.ground.visible = true;
    const geo = tile.ground.geometry;
    let index = this.index;
    if (size > MIN_TILE || dist > FULL) {
      // Flat ground needs few triangles, and nobody sees small bumps from the nearest place a tile is drawn from.
      if (!tile.thin && this.budget-- > 0) tile.thin = new BufferAttribute(thinIndex(tile.data, this.slack * (size > MIN_TILE ? size * this.split.value : FULL)), 1);
      index = tile.thin ?? index;
    }
    if (geo.index !== index) geo.setIndex(index);
    if (tile.water) {
      tile.water.visible = true;
      // Flat, so away from the viewer's own shore a quarter of the triangles will do.
      const sheet = dist < WATER_FINE && size === MIN_TILE ? this.index : this.coarse;
      if (tile.water.geometry.index !== sheet) tile.water.geometry.setIndex(sheet);
      if (dist < 90) this.nearWater = true;
    }
  }

  private dropThin(t: Tile): void {
    // Disposing drops the old buffers from the GPU; the shared ones are uploaded again when next drawn.
    if (t.thin) { t.ground.geometry.setIndex(this.index); t.ground.geometry.dispose(); }
    t.thin = null;
  }

  private request(size: number, ix: number, iz: number): void {
    const key = `${size},${ix},${iz}`;
    if (this.requested.has(key)) return;
    this.requested.add(key);
    this.gen.tile(size, ix, iz, (data) => {
      this.requested.delete(key);
      this.tiles.set(key, this.createTile(data, size, ix, iz));
    });
  }

  private createTile(data: TileData, size: number, ix: number, iz: number): Tile {
    const geo = new BufferGeometry();
    geo.setIndex(this.index);
    geo.setAttribute('position', new BufferAttribute(data.position, 3));
    geo.setAttribute('normal', new BufferAttribute(data.normal, 4, true));
    geo.setAttribute('color', new BufferAttribute(data.color, 4, true));
    geo.setAttribute('aMorph', new BufferAttribute(data.morph, 2));
    const drop = (size / SEG) * 1.5;
    const y = (data.minY - drop + data.maxY) / 2;
    geo.boundingSphere = new Sphere(
      new Vector3((ix + 0.5) * size, y, (iz + 0.5) * size),
      Math.hypot(size * 0.7072, Math.max(data.maxY, WATER_Y) - y, 0) + 1,
    );
    const ground = new Mesh(geo, this.rich ? this.ground.userData.twin as Material : this.ground);
    ground.receiveShadow = true;
    // Drawn after everything that stands on it: hidden ground is never shaded.
    ground.renderOrder = 0.5;
    ground.visible = false;
    ground.matrixAutoUpdate = false;
    this.group.add(ground);
    let water: Mesh | null = null;
    if (data.minY < WATER_Y) {
      // Same buffers: height becomes depth, so the shoreline matches the ground exactly.
      const sheet = new BufferGeometry();
      sheet.setIndex(this.coarse);
      for (const n of ['position', 'aMorph']) sheet.setAttribute(n, geo.getAttribute(n));
      sheet.boundingSphere = geo.boundingSphere;
      water = new Mesh(sheet, this.water);
      water.visible = false;
      water.matrixAutoUpdate = false;
      water.renderOrder = 2;
      this.waters.add(water);
    }
    return { data, ground, water, thin: null, used: this.frame };
  }

  private evict(): void {
    const old = [...this.tiles].filter(([, t]) => t.used < this.frame - 120).sort((a, b) => a[1].used - b[1].used);
    for (const [key, t] of old.slice(0, this.tiles.size - CACHE_LIMIT)) {
      this.group.remove(t.ground);
      if (t.water) this.waters.remove(t.water);
      t.water?.geometry.dispose();
      t.ground.geometry.dispose();
      this.tiles.delete(key);
    }
  }
}
