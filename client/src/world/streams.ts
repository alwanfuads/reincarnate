import { POOLS, WATER_Y, courses, isHigh, lerp, waterBend, type Flow } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial, type Vector3 } from 'three';
import { FOG_GLSL, G } from './uniforms';

const SIDE = 384;
/** Brooks farther away than this are only a line in the ground. */
const REACH = 420;

/** The running water of the high country, from the springs down to the rivers, and the lakes it gathers in. Built square by square as one comes near. */
export class Streams {
  readonly group = new Group();
  private readonly parts = new Map<number, Flow[][]>();
  private readonly built = new Map<number, Mesh>();
  private readonly material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      attribute vec4 aFlow;
      varying vec3 vWorld;
      varying vec4 vFlow;
      void main() {
        vWorld = position;
        // The ground grows coarser with distance; the water keeps on top of it.
        vWorld.y += min(distance(position, cameraPosition) * 0.0045, 1.4);
        vFlow = aFlow;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform vec3 uZenith, uSunColor;
      uniform float uTime, uDay;
      varying vec3 vWorld;
      varying vec4 vFlow;
      ${FOG_GLSL}
      void main() {
        float steep = vFlow.z;
        float speed = 0.7 + steep * 5.0;
        // Ripples are drawn out along the current.
        vec2 q = vec2(vFlow.x * 0.16, vFlow.y * 0.05 - uTime * speed * 0.05);
        vec4 a = texture2D(uNoise, q);
        vec4 b = texture2D(uNoise, q * vec2(2.3, 2.9) + vec2(0.37, -uTime * speed * 0.03));
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        V /= dist;
        vec2 slope = (a.ba + b.ba - 1.004) * (0.16 + steep * 0.5) / (1.0 + dist * 0.02);
        vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(-V, n), 0.0), 5.0);
        vec3 R = reflect(V, n);
        vec3 sky = mix(uFogColor * 0.85, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45)) + uGlow * pow(max(dot(R, uSunDir), 0.0), 8.0);
        vec3 color = mix(vec3(0.022, 0.082, 0.066) * (0.05 + uDay * 0.95), sky, fres * 0.8);
        color += uSunColor * pow(max(dot(R, uSunDir), 0.0), 500.0) * 1.4;
        // Towards the banks the water thins out over the stones: one sees the bed, and a lacework of foam.
        float shore = (vFlow.w < 0.0 ? -vFlow.w - length(vFlow.xy) : vFlow.w - abs(vFlow.x)) + (a.r - 0.5) * 0.9;
        float thin = smoothstep(0.35, 1.5, shore);
        float torn = a.r * 0.55 + b.g * 0.45;
        float foam = smoothstep(0.66 - min(steep, 0.9) * 0.34, 0.78 - min(steep, 0.9) * 0.22, torn) * smoothstep(0.02, 0.16, steep);
        foam = max(foam, smoothstep(1.1, 0.5, shore) * smoothstep(0.5, 0.68, torn) * 0.6);
        color = mix(color, vec3(0.78, 0.84, 0.86) * (0.06 + uDay * 0.8), foam * 0.85);
        vec4 haze = atmosphere(vWorld);
        color = mix(color, haze.rgb, haze.a);
        gl_FragColor = vec4(color, max(mix(0.34, 0.92, max(fres, smoothstep(8.0, 60.0, dist) * 0.6)), foam) * thin * smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.7).toFixed(1)}, dist));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  update(cam: Vector3): void {
    if (!this.parts.size) this.sort();
    const [i0, j0] = [Math.floor(cam.x / SIDE), Math.floor(cam.z / SIDE)];
    for (const m of this.built.values()) m.visible = false;
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      const key = i * 4096 + j;
      let mesh = this.built.get(key);
      if (!mesh) {
        const parts = this.parts.get(key);
        if (!parts) continue;
        mesh = this.build(parts);
        this.built.set(key, mesh);
        this.group.add(mesh);
      }
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = s.center.distanceTo(cam) < s.radius + REACH;
    }
  }

  private sort(): void {
    const put = (x: number, z: number, line: Flow[]) => {
      const key = Math.floor(x / SIDE) * 4096 + Math.floor(z / SIDE);
      const list = this.parts.get(key);
      if (list) list.push(line);
      else this.parts.set(key, [line]);
    };
    for (const line of courses().water) for (let i = 0; i < line.length - 1; i += 6) {
      const part = line.slice(i, i + 7);
      if (part.length > 1 && part.some((p) => isHigh(p[2]))) put(part[0]![0], part[0]![1], part);
    }
    for (const [x, z, r, y, kind] of POOLS) if (kind === 0) put(x, z, [[x, z, y, r]]);
  }

  private build(parts: readonly Flow[][]): Mesh {
    const [pos, flow, idx]: [number[], number[], number[]] = [[], [], []];
    for (const line of parts) {
      const first = pos.length / 3;
      if (line.length === 1) {
        const [x, z, y, r] = line[0]!;
        pos.push(x, y, z);
        flow.push(0, 0, 0, -r * 1.25);
        for (let k = 0; k <= 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          pos.push(x + Math.cos(a) * r * 1.5, y, z + Math.sin(a) * r * 1.5);
          flow.push(Math.cos(a) * r * 1.5, Math.sin(a) * r * 1.5, 0, -r * 1.25);
          if (k) idx.push(first, first + k + 1, first + k);
        }
        continue;
      }
      let run = 0;
      const steps = (line.length - 1) * 4;
      for (let k = 0; k <= steps; k++) {
        const i = Math.min(line.length - 2, k >> 2);
        const [t, a, b] = [k / 4 - i, line[i]!, line[i + 1]!];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [x, z] = waterBend(lerp(a[0], b[0], t), lerp(a[1], b[1], t));
        // Corners are mitred: across the mean of both ways.
        const c = t < 0.25 && i > 0 ? line[i - 1]! : a;
        const d = t > 0.75 && i < line.length - 2 ? line[i + 2]! : b;
        const wide = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
        const [nx, nz] = [-(d[1] - c[1]) / wide, (d[0] - c[0]) / wide];
        const half = lerp(a[3], b[3], t) + 1;
        const y = Math.max(lerp(a[2], b[2], t), WATER_Y - 0.05);
        const steep = Math.max(0, a[2] - b[2]) / len;
        for (const s of [-1, 1]) {
          pos.push(x + nx * half * s, y, z + nz * half * s);
          flow.push(half * s, run, steep, half);
        }
        run += len / 4;
        if (k) { const v = first + k * 2; idx.push(v - 2, v, v - 1, v - 1, v, v + 1); }
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('aFlow', new BufferAttribute(new Float32Array(flow), 4));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, this.material);
    mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}
