export const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const skyFragment = /* glsl */ `
uniform vec3 uAbyss;
uniform vec3 uViolet;
uniform vec3 uPlum;
uniform vec3 uEmber;
uniform vec3 uMoon;
uniform vec3 uRidgeNear;
uniform vec3 uRidgeFar;
uniform vec3 uMoonDir;
uniform float uTime;
uniform vec3 uMA;
uniform vec3 uMB;
uniform float uMP;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash11(float n) { return fract(sin(n) * 43758.5453); }
float noise1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), f);
}
float ridge(float a, float freq, float seed) {
  float v = 0.0, amp = 0.5;
  for (int i = 0; i < 6; i++) {
    v += amp * noise1(a * freq + seed);
    freq *= 2.13;
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float h = max(y, 0.0);

  vec3 col = mix(uEmber, uPlum, smoothstep(0.0, 0.075, h));
  col = mix(col, uViolet, smoothstep(0.04, 0.26, h));
  col = mix(col, uAbyss, smoothstep(0.18, 0.7, h));

  float md = dot(d, uMoonDir);
  col += uEmber * pow(max(md, 0.0), 5.0) * 0.45 * (1.0 - smoothstep(0.0, 0.45, h));

  // stars
  vec3 sp = d * 230.0;
  vec3 cell = floor(sp);
  float r = hash13(cell);
  if (r > 0.991) {
    vec3 o = vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.9)) - 0.5;
    float dist = length(fract(sp) - 0.5 - o * 0.6);
    float tw = 0.55 + 0.45 * sin(uTime * (0.8 + r * 3.0) + r * 120.0);
    col += vec3(1.0, 0.92, 0.84) * smoothstep(0.1, 0.0, dist) * tw * smoothstep(0.07, 0.5, h) * 1.3;
  }

  // shooting star: a short streak travelling from uMA to uMB while uMP runs 0 -> 1
  if (uMP >= 0.0 && uMP <= 1.0) {
    vec3 head = normalize(mix(uMA, uMB, uMP));
    vec3 tail = normalize(mix(uMA, uMB, max(uMP - 0.25, 0.0)));
    vec3 ba = head - tail;
    float k = clamp(dot(d - tail, ba) / max(dot(ba, ba), 1e-7), 0.0, 1.0);
    float dist = length(d - (tail + ba * k));
    float env = sin(uMP * 3.14159);
    col += vec3(1.0, 0.92, 0.82) * smoothstep(0.0014, 0.0, dist) * k * k * env * 3.0;
    col += vec3(1.0, 0.75, 0.55) * smoothstep(0.007, 0.0, dist) * k * k * env * 0.25;
  }

  // moon
  float disc = smoothstep(0.99935, 0.99952, md);
  float mare = noise1(d.x * 620.0 + 3.0) * noise1(d.y * 540.0 + 9.0);
  vec3 moon = uMoon * (0.82 - mare * 0.25);
  col = mix(col, moon, disc);
  col += uMoon * (pow(max(md, 0.0), 1400.0) * 0.25 + pow(max(md, 0.0), 80.0) * 0.08);

  // two bands of distant islands sitting on the horizon
  float az = atan(d.z, d.x);
  float far = 0.004 + 0.042 * pow(ridge(az, 3.0, 11.0), 2.4);
  float near = 0.001 + 0.05 * pow(ridge(az, 1.7, 47.0), 3.4);
  col = mix(col, uRidgeFar, smoothstep(far + 0.0012, far, y) * 0.9);
  col = mix(col, uRidgeNear, smoothstep(near + 0.0008, near, y));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const waterShader = {
  name: 'LanternWater',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uDeep: { value: null },
    uHaze: { value: null },
    uRipples: { value: [] },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uDeep;
    uniform vec3 uHaze;
    uniform vec3 uRipples[8];
    varying vec4 vUv;
    varying vec3 vWorld;

    vec2 waveGrad(vec2 p, float t) {
      vec2 g = vec2(0.0);
      for (int i = 0; i < 7; i++) {
        float fi = float(i);
        float a = fi * 2.39996 + 0.4;
        vec2 dir = vec2(cos(a), sin(a));
        float k = 0.16 * pow(1.6, fi);
        float w = sqrt(9.8 * k) * 0.7;
        float amp = 0.85 / pow(1.75, fi);
        g += dir * k * amp * cos(dot(dir, p) * k + t * w);
      }
      return g;
    }

    void main() {
      vec2 p = vWorld.xz;
      vec2 g = waveGrad(p, uTime);

      for (int i = 0; i < 8; i++) {
        vec3 r = uRipples[i];
        float age = uTime - r.z;
        if (age < 0.0 || age > 7.0) continue;
        vec2 dv = p - r.xy;
        float d = length(dv) + 1e-4;
        float x = d - age * 4.5;
        float ring = cos(x * 2.4) * exp(-x * x * 0.12) * exp(-age * 0.55) * smoothstep(0.0, 0.25, age);
        g += (dv / d) * ring * 1.6;
      }

      vec4 uv = vUv;
      uv.xy += g * vec2(0.22, 0.75);
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;

      vec3 viewDir = normalize(cameraPosition - vWorld);
      float fres = 0.05 + 0.95 * pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 5.0);
      vec3 col = uDeep * (1.0 - fres) + refl * mix(0.42, 1.0, fres);

      float dist = length(vWorld.xz - cameraPosition.xz);
      col = mix(col, uHaze, smoothstep(500.0, 1900.0, dist) * 0.55);

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export const lanternVertex = /* glsl */ `
attribute float aSeed;
attribute float aFade;
varying vec2 vUv;
varying float vSeed;
varying float vFade;
varying vec3 vNormalW;
varying vec3 vViewW;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vFade = aFade;
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vNormalW = normalize(mat3(m) * normal);
  vViewW = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const lanternFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uCore;
uniform vec3 uEdge;
varying vec2 vUv;
varying float vSeed;
varying float vFade;
varying vec3 vNormalW;
varying vec3 vViewW;
void main() {
  float fl = 0.84 + 0.11 * sin(uTime * 8.3 + vSeed * 61.0) + 0.05 * sin(uTime * 17.1 + vSeed * 13.0);
  float v = vUv.y;
  float flame = pow(clamp(1.0 - v, 0.0, 1.0), 1.7);

  float seam = smoothstep(0.43, 0.5, abs(fract(vUv.x * 8.0) - 0.5));
  float bands = smoothstep(0.0, 0.06, v) * smoothstep(1.0, 0.9, v);
  float facing = abs(dot(normalize(vNormalW), normalize(vViewW)));

  vec3 col = mix(uEdge, uCore, flame * 0.85 + 0.15);
  col *= (0.45 + 1.7 * flame) * (0.55 + 0.6 * facing);
  col *= (1.0 - seam * 0.55) * mix(0.35, 1.0, bands);
  col *= fl * (gl_FrontFacing ? 2.2 : 1.4);

  gl_FragColor = vec4(col, vFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const haloVertex = /* glsl */ `
attribute float aSeed;
attribute float aFade;
uniform float uTime;
uniform float uScale;
varying float vFade;
varying float vFl;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(5.5 * uScale / -mv.z, 512.0);
  vFade = aFade;
  vFl = 0.85 + 0.15 * sin(uTime * 8.3 + aSeed * 61.0);
}
`;

export const haloFragment = /* glsl */ `
uniform vec3 uGold;
varying float vFade;
varying float vFl;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 5.0) * (1.0 - d);
  gl_FragColor = vec4(uGold * a * 0.42 * vFade * vFl, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
