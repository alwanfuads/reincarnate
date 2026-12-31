import { Color, ShaderChunk, Vector2, Vector3, type Material, type Texture, type WebGLProgramParametersWithUniforms } from 'three';

/** Uniform objects shared by reference across every world material. */
export const G = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uSunColor: { value: new Color() },
  uZenith: { value: new Color() },
  uFogColor: { value: new Color() },
  uGlow: { value: new Color() },
  /** x: density per metre, y: height falloff per metre. */
  uFogP: { value: new Vector2(0.0011, 0.018) },
  /** 0..1 daylight, used by unlit shaders. */
  uDay: { value: 1 },
  uCloud: { value: 0.35 },
  uWet: { value: 0 },
  uWind: { value: 1 },
  uNoise: { value: null as Texture | null },
};

/** Layered height fog with a warm glow towards the sun. Cheap stand-in for scattering. */
export const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor, uGlow, uSunDir;
  uniform vec2 uFogP;
  vec4 atmosphere(vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    vec3 dir = v / max(d, 1e-3);
    float k = clamp(dir.y * d * uFogP.y, -6.0, 40.0);
    float low = exp(-max(cameraPosition.y + 3.0, 0.0) * uFogP.y);
    low *= abs(k) > 1e-3 ? (1.0 - exp(-k)) / k : 1.0;
    float a = 1.0 - exp(-d * uFogP.x * (0.3 + low));
    return vec4(uFogColor + uGlow * pow(max(dot(dir, uSunDir), 0.0), 6.0), a);
  }`;

export const WIND_GLSL = /* glsl */ `
  uniform float uTime, uWind;
  vec2 windAt(vec2 p) {
    float gust = 0.55 + 0.45 * sin(uTime * 0.7 + p.x * 0.045 + p.y * 0.03);
    return vec2(sin(uTime * 1.9 + p.x * 0.35 + p.y * 0.21), cos(uTime * 1.5 + p.y * 0.33)) * vec2(1.0, 0.6) * gust * uWind;
  }`;

// Fog runs before tone mapping here, so distant hills match the sky dome exactly.
ShaderChunk.fog_pars_vertex = 'varying vec3 vWorld;';
ShaderChunk.fog_vertex = 'vWorld = cameraPosition + mvPosition.xyz * mat3(viewMatrix);';
ShaderChunk.fog_pars_fragment = `varying vec3 vWorld;\n${FOG_GLSL}`;
ShaderChunk.fog_fragment = '';
ShaderChunk.opaque_fragment += `
  vec4 air = atmosphere(vWorld);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);`;

export interface Patch {
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  vertexPars?: string;
  /** Replaces the normal set-up; must define `objectNormal`. */
  normal?: string;
  /** Runs after `transformed` is declared. */
  position?: string;
  fragmentPars?: string;
  /** Runs once `diffuseColor` holds the vertex colour. */
  color?: string;
  /** Keep authored normals on back faces and let sunlight shine through. */
  leafy?: boolean;
}

/** Connects a built-in material to the shared atmosphere, plus optional shader edits. */
export function patchMaterial<T extends Material>(mat: T, p: Patch = { key: 'plain' }): T {
  mat.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, G, p.uniforms);
    s.vertexShader = `${p.vertexPars ?? ''}\n${s.vertexShader}`;
    if (p.normal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', p.normal);
    if (p.position) {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.position}`);
    }
    s.fragmentShader = `${p.fragmentPars ?? ''}\n${s.fragmentShader}`;
    if (p.color) {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${p.color}`);
    }
    if (p.leafy) {
      s.fragmentShader = `uniform vec3 uSunColor;\n${s.fragmentShader
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <opaque_fragment>', `
          float through = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
          outgoingLight += diffuseColor.rgb * uSunColor * through * 0.32;
          #include <opaque_fragment>`)}`;
    }
  };
  mat.customProgramCacheKey = () => p.key;
  return mat;
}
