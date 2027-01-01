import { CHUNK, WATER_Y, heightAt } from '@reincarnate/shared';
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEG } from './tile';
import { FOG_GLSL, G } from './uniforms';

const STEP = CHUNK / SEG;
/** Height of the finest drawn terrain mesh, so ribbons never dip below its facets. */
export function meshHeight(x: number, z: number): number {
  const gx = Math.floor(x / STEP);
  const gz = Math.floor(z / STEP);
  const u = x / STEP - gx;
  const v = z / STEP - gz;
  const h = (i: number, j: number) => heightAt((gx + i) * STEP, (gz + j) * STEP);
  return u + v <= 1
    ? h(0, 0) * (1 - u - v) + h(1, 0) * u + h(0, 1) * v
    : h(1, 1) * (u + v - 1) + h(1, 0) * (1 - v) + h(0, 1) * (1 - u);
}

/** Storm-felled pines: bleached trunks lying where the water dropped them. */
export function buildDriftwood(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const [x, z, len, r, turn, lean] of [[10.6, -13.4, 3.2, 0.17, 0.6, 0.16], [-3.4, -12.3, 2.6, 0.14, 2.5, 0.05], [5.5, -44, 4.6, 0.2, 0.2, 0.08], [13.4, -33, 2.2, 0.2, 1.2, 1.15], [-7, -37.5, 4.2, 0.19, 1.9, 0.14]] as const) {
    const g = new CylinderGeometry(r * 0.45, r, len, 7, 6);
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const k = p.getY(i) / len + 0.5;
      p.setXYZ(i, p.getX(i) + Math.sin(k * 4 + x) * 0.12, p.getY(i), p.getZ(i) + Math.cos(k * 5 + z) * 0.1);
      c.set('#7d7364').multiplyScalar(0.7 + 0.4 * Math.sin(i * 7.3) ** 2).toArray(col, i * 3);
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.translate(0, len / 2 - 0.2, 0).rotateZ(-(Math.PI / 2 - lean)).rotateY(turn).translate(x, Math.max(meshHeight(x, z), WATER_Y - 0.1) + r * 0.7, z);
    g.computeVertexNormals();
    parts.push(g.toNonIndexed());
  }
  return mergeGeometries(parts);
}

/** Soft banks of cloud drifting in front of the cliffs, plus spray at the falls. */
export function buildMist(): Mesh {
  // x, y, z, width, height, strength
  const banks = [
    // Cold air drains into the valley at night and lies as a bank against the foot of the cliffs.
    [-62, 38, -200, 180, 34, 1.6], [-15, 30, -188, 130, 24, 1.3], [-135, 50, -210, 170, 50, 1.2], [45, 28, -195, 120, 20, 0.8],
    [-160, 34, -160, 150, 42, 0.6], [-10, 7, -140, 190, 11, 0.45], [-210, 90, -330, 220, 70, 0.7], [-230, 30, 30, 200, 44, 0.45], [150, 20, -210, 150, 20, 0.4],
    // Around the sanctuary's cliffs.
    [600, 34, -455, 260, 34, 0.7], [690, 26, -470, 170, 30, 0.55], [500, 30, -490, 190, 34, 0.6], [455, 24, -570, 150, 34, 0.5], [740, 26, -560, 160, 34, 0.5],
    // Spray in front of the falls.
    [-8, -1.3, -20.5, 9, 4.5, 0.4], [-8, -1.6, -25, 7, 3.5, 0.28], [1, -2, -36, 24, 2.4, 0.16],
  ];
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aAt', new InstancedBufferAttribute(Float32Array.from(banks.flatMap((b) => b.slice(0, 3))), 3));
  g.setAttribute('aSize', new InstancedBufferAttribute(Float32Array.from(banks.flatMap((b) => b.slice(3))), 3));
  g.instanceCount = banks.length;
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute vec3 aAt, aSize;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        vec3 to = aAt - cameraPosition;
        float d = length(to.xz);
        vec3 side = vec3(-to.z, 0.0, to.x) / max(d, 0.01);
        vWorld = aAt + side * position.x * aSize.x * 0.5 + vec3(0.0, position.y * aSize.y * 0.5, 0.0);
        vQ = position.xy;
        // Dissolves as the camera walks into it.
        vA = aSize.z * smoothstep(aSize.x * 0.1, aSize.x * 0.5, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uDay;
      uniform vec3 uSunColor;
      varying vec2 vQ;
      varying float vA;
      varying vec3 vWorld;
      ${FOG_GLSL}
      void main() {
        vec2 p = vec2(dot(vWorld.xz, vec2(0.0022, 0.0017)), vWorld.y * 0.006);
        float n = texture2D(uNoise, p + vec2(uTime * 0.0011, 0.0)).r * 0.6 + texture2D(uNoise, p * 2.3 - vec2(uTime * 0.0016, 0.0)).g * 0.4;
        float body = smoothstep(1.0, 0.1, length(vQ * vec2(1.0, 1.0 + 0.35 * vQ.y))) * smoothstep(-1.0, -0.2, vQ.y);
        float a = body * smoothstep(0.34, 0.8, n + body * 0.2) * vA * 0.85;
        vec4 air = atmosphere(vWorld);
        vec3 c = mix(vec3(0.86, 0.9, 0.93) * (0.05 + uDay * 0.8) + uSunColor * 0.035, air.rgb, 0.45);
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 2.5;
  return m;
}
