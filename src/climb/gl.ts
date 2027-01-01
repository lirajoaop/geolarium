import type { Mat4 } from "./matrix";
import { SHADERS, type ShaderName } from "./shaders";

/** What a scene needs of WebGL2: programs, textures, targets and meshes. */

type Uniform = WebGLTexture | number | readonly number[] | Float32Array | Mat4;
export type Uniforms = Record<string, Uniform | null | undefined>;
type Program = { program: WebGLProgram; uniforms: Map<string, { location: WebGLUniformLocation; type: number }> };

export type Target = {
  frame: WebGLFramebuffer;
  width: number;
  height: number;
  color?: WebGLTexture;
  depth?: WebGLTexture;
  buffers?: WebGLRenderbuffer[];
};
export type Mesh = { array: WebGLVertexArrayObject; count: number };
type TextureOptions = { mipmaps?: boolean; repeat?: "both" | "x"; depth?: boolean };

const SAMPLES = 4;
const ANISOTROPY = 8;

/** Names of the drivers that draw on the processor, which not every browser admits to when asked. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

function isSoftware(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return SOFTWARE.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}

function openContext(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  // Drawn by the processor, the scene would stop the whole page.
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  if (!gl || isSoftware(gl) || (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float"))) {
    if (gl) closeGfx(canvas);
    throw new Error("This browser can't draw the scene");
  }
  return gl;
}

/** Gives the canvas back: phones keep few of these open at a time. */
export const closeGfx = (canvas: HTMLCanvasElement) => canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();

export type Gfx = Awaited<ReturnType<typeof createGfx>>;

/** Opens WebGL2 on a canvas and compiles every program, leaving the page free meanwhile where the browser allows. */
export async function createGfx(canvas: HTMLCanvasElement, isClosed: () => boolean) {
  const gl = openContext(canvas);
  const programs = await compile(gl, isClosed);
  const anisotropic = gl.getExtension("EXT_texture_filter_anisotropic");
  /** Uniforms every program gets, if it has them. */
  const shared: Uniforms = {};
  const empty = gl.createVertexArray();

  function select(name: ShaderName, own: Uniforms = {}) {
    const { program, uniforms } = programs[name];
    gl.useProgram(program);
    let unit = 0;
    for (const [key, { location, type }] of uniforms) {
      const value = own[key] ?? shared[key];
      if (value === null || value === undefined) continue;
      if (type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value as WebGLTexture);
        gl.uniform1i(location, unit++);
      } else if (type === gl.FLOAT && typeof value === "number") gl.uniform1f(location, value);
      else if (type === gl.FLOAT) gl.uniform1fv(location, value as Float32Array);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(location, value as number[]);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(location, value as number[]);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(location, value as number[]);
      else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(location, false, value as Mat4);
    }
  }

  function texture(width: number, height: number, { mipmaps, repeat, depth }: TextureOptions = {}): WebGLTexture {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const levels = mipmaps ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, depth ? gl.DEPTH_COMPONENT24 : gl.RGBA16F, width, height);
    const filter = depth ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat === "both" ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (repeat === "both" && anisotropic) gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, ANISOTROPY);
    return texture;
  }

  /** A texture to draw into, with its depth when `depth` is set. */
  function target(width: number, height: number, { depth, ...options }: TextureOptions = {}): Required<Pick<Target, "color">> & Target {
    const frame = gl.createFramebuffer();
    const color = texture(width, height, options);
    const depthTexture = depth ? texture(width, height, { depth }) : undefined;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    if (depthTexture) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTexture, 0);
    return { frame, width, height, color, depth: depthTexture };
  }

  /** Smooth edges: drawn here, then copied to a target of the same size. */
  function smoothTarget(width: number, height: number): Target {
    const frame = gl.createFramebuffer();
    const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null;
    const samples = Math.min(SAMPLES, supported?.[0] ?? 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    const buffers = (
      [
        [gl.RGBA16F, gl.COLOR_ATTACHMENT0],
        [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ] as const
    ).map(([format, attachment]) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      return buffer;
    });
    return { frame, width, height, buffers };
  }

  function free(target: Target | undefined) {
    if (!target) return;
    gl.deleteFramebuffer(target.frame);
    gl.deleteTexture(target.color ?? null);
    gl.deleteTexture(target.depth ?? null);
    target.buffers?.forEach((buffer) => gl.deleteRenderbuffer(buffer));
  }

  /** Draws into a target from now on; null is the screen. */
  function into(target: Target | null) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
    gl.viewport(0, 0, target?.width ?? canvas.width, target?.height ?? canvas.height);
  }

  /** Runs a program over the whole target. */
  function fill(name: ShaderName, own?: Uniforms) {
    select(name, own);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function mipmaps(texture: WebGLTexture) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Vertices with these numbers of floats per attribute, joined by `indices` in triangles. */
  function mesh(vertices: readonly number[], indices: readonly number[], sizes: readonly number[]): Mesh {
    const { array } = attributes(new Float32Array(vertices), sizes, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    return { array, count: indices.length };
  }

  function attributes(data: Float32Array<ArrayBuffer>, sizes: readonly number[], usage: number) {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
      offset += size * 4;
    });
    return { array, buffer };
  }

  function drawMesh({ array, count }: Mesh) {
    gl.bindVertexArray(array);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  }

  return { gl, shared, select, target, smoothTarget, free, into, fill, mipmaps, mesh, attributes, drawMesh, drawFlat: () => gl.bindVertexArray(empty) };
}

async function compile(gl: WebGL2RenderingContext, isClosed: () => boolean): Promise<Record<ShaderName, Program>> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const names = Object.keys(SHADERS) as ShaderName[];
  const linking = names.map((name) => {
    const program = gl.createProgram();
    const shaders = (["vertex", "fragment"] as const).map((kind) => {
      const shader = gl.createShader(kind === "vertex" ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!;
      gl.shaderSource(shader, SHADERS[name][kind]);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    });
    gl.linkProgram(program);
    return { name, program, shaders };
  });
  // Asking for the result stops the page until it is ready, so it is only asked for once it is.
  while (parallel && !linking.every(({ program }) => gl.isContextLost() || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))) {
    await new Promise((resolve) => setTimeout(resolve, 16));
    if (isClosed()) {
      closeGfx(gl.canvas as HTMLCanvasElement);
      throw new Error("Closed while opening");
    }
  }
  const programs = linking.map(({ name, program, shaders }): [ShaderName, Program] => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`${name}: ${shaders.map((s) => gl.getShaderInfoLog(s)).join(" ")} ${gl.getProgramInfoLog(program)}`);
    }
    shaders.forEach((shader) => gl.deleteShader(shader));
    const uniforms: Program["uniforms"] = new Map();
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name: uniform, type } = gl.getActiveUniform(program, i)!;
      uniforms.set(uniform.replace("[0]", ""), { location: gl.getUniformLocation(program, uniform)!, type });
    }
    return [name, { program, uniforms }];
  });
  return Object.fromEntries(programs) as Record<ShaderName, Program>;
}
