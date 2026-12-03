export const packedHeroPath = "/brand/atlas-hero-study-60fps-alpha.mp4";
const packedHeroLimit = 8 * 1024 * 1024;

// A WebKit media backend may reject a ranged HTTPS response even though it decodes the file.
export async function readPackedHero(signal: AbortSignal) {
  const response = await fetch(packedHeroPath, { signal, credentials: "same-origin" });
  const bytes = Number(response.headers.get("content-length"));
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("video/mp4") ||
    !Number.isSafeInteger(bytes) ||
    bytes <= 0 ||
    bytes > packedHeroLimit
  ) {
    await response.body?.cancel();
    throw new Error("Unexpected Atlas media response.");
  }
  const media = await response.blob();
  if (media.size !== bytes) throw new Error("Incomplete Atlas media response.");
  return media;
}

// The Safari MP4 stores 784 color rows, 784 alpha rows and a 16-row black/white reference strip.
const vertexSource = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = position * .5 + .5;
  gl_Position = vec4(position, 0., 1.);
}`;

const fragmentSource = `
precision highp float;
varying vec2 uv;
uniform sampler2D frame;
uniform float halfTexel;
void main() {
  const float plane = 784. / 1584.;
  const float referenceRow = 1576. / 1584.;
  float row = clamp((1. - uv.y) * plane, halfTexel, plane - halfTexel);
  vec3 black = texture2D(frame, vec2(.125, referenceRow)).rgb;
  vec3 white = texture2D(frame, vec2(.875, referenceRow)).rgb;
  vec3 range = max(white - black, vec3(.25));
  vec3 color = clamp((texture2D(frame, vec2(uv.x, row)).rgb - black) / range, 0., 1.);
  float alpha = clamp((texture2D(frame, vec2(uv.x, row + plane)).r - black.r) / range.r, 0., 1.);
  gl_FragColor = vec4(color, alpha <= 2. / 255. ? 0. : alpha);
}`;

export function usesPackedHeroVideo(userAgent = navigator.userAgent, vendor = navigator.vendor) {
  return (
    /\b(?:iPhone|iPad|iPod)\b/.test(userAgent) ||
    (/\bAppleWebKit\//.test(userAgent) &&
      vendor === "Apple Computer, Inc." &&
      !/\b(?:Chrome|Chromium|Edg|OPR)\//.test(userAgent))
  );
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function renderPackedHero(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  onFirstFrame: () => void,
  onError: () => void,
) {
  const context = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!context) return undefined;
  const gl = context;
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const quad = gl.createBuffer();
  const texture = gl.createTexture();
  const dispose = () => {
    gl.deleteBuffer(quad);
    gl.deleteTexture(texture);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteProgram(program);
  };
  if (!program || !vertex || !fragment || !quad || !texture) {
    dispose();
    return undefined;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return undefined;
  }
  const bindProgram = gl.useProgram.bind(gl);
  bindProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program, "frame"), 0);
  const halfTexel = gl.getUniformLocation(program, "halfTexel");

  let first = true;
  let frame: number | undefined;
  let lastTime = -1;
  let width = 0;
  let height = 0;
  const decodedCallback = typeof video.requestVideoFrameCallback === "function";
  function stop() {
    if (frame === undefined) return;
    if (decodedCallback) video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    frame = undefined;
  }
  function draw() {
    frame = undefined;
    if (video.paused || video.ended) return;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      try {
        // Some media backends resize the decoded surface when their viewport changes.
        if (width !== video.videoWidth || height !== video.videoHeight) {
          width = video.videoWidth;
          height = video.videoHeight;
          gl.uniform1f(halfTexel, 0.5 / height);
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (first) {
          if (gl.getError() !== gl.NO_ERROR) throw new Error("Hero alpha rendering failed.");
          first = false;
          onFirstFrame();
        }
      } catch {
        onError();
        return;
      }
    }
    schedule();
  }
  function schedule() {
    if (frame !== undefined || video.paused) return;
    frame = decodedCallback ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
  }
  video.addEventListener("playing", schedule);
  video.addEventListener("pause", stop);
  canvas.addEventListener("webglcontextlost", onError);
  schedule();
  return () => {
    stop();
    video.removeEventListener("playing", schedule);
    video.removeEventListener("pause", stop);
    canvas.removeEventListener("webglcontextlost", onError);
    dispose();
  };
}
