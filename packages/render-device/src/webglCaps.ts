import {
  DEBUG_RENDERER_INFO,
  GL_MAX_COMBINED_TEXTURE_IMAGE_UNITS,
  GL_MAX_CUBE_MAP_TEXTURE_SIZE,
  GL_MAX_RENDERBUFFER_SIZE,
  GL_MAX_TEXTURE_IMAGE_UNITS,
  GL_MAX_TEXTURE_SIZE,
  GL_MAX_VERTEX_ATTRIBS,
  GL_MAX_VERTEX_TEXTURE_IMAGE_UNITS,
  GL_MAX_VIEWPORT_DIMS,
  GL_RENDERER,
  GL_SHADING_LANGUAGE_VERSION,
  GL_VENDOR,
  GL_VERSION,
} from './const.js'
import type { WebGLCapabilities, WebglContextLike } from './types.js'

function stringParam(ctx: WebglContextLike, pname: number): string {
  const value = ctx.getParameter(pname)
  return typeof value === 'string' ? value : ''
}

function numberParam(ctx: WebglContextLike, pname: number): number {
  const value = ctx.getParameter(pname)
  return typeof value === 'number' ? value : 0
}

function viewportDims(ctx: WebglContextLike): readonly [number, number] {
  const value = ctx.getParameter(GL_MAX_VIEWPORT_DIMS)
  if (value !== null && typeof value === 'object' && 'length' in value) {
    const tuple = value as ArrayLike<number>
    if (tuple.length >= 2) return [tuple[0], tuple[1]]
  }
  return [0, 0]
}

interface DebugRendererInfo {
  UNMASKED_VENDOR_WEBGL: number
  UNMASKED_RENDERER_WEBGL: number
}

function isDebugInfo(value: unknown): value is DebugRendererInfo {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<DebugRendererInfo>
  return (
    typeof candidate.UNMASKED_VENDOR_WEBGL === 'number' &&
    typeof candidate.UNMASKED_RENDERER_WEBGL === 'number'
  )
}

/**
 * Read a WebGL context's capabilities: limits, extension list, vendor and
 * renderer strings and the attributes it was created with.
 *
 * Accepts any object with `getParameter`/`getExtension`/`getSupportedExtensions`
 * — a real `WebGL2RenderingContext` or `WebGLRenderingContext` satisfies it
 * structurally, and so does a mock (tests).
 *
 * The vendor/renderer strings come from `WEBGL_debug_renderer_info` when the
 * browser exposes it (the real GPU names), falling back to the masked
 * `VENDOR`/`RENDERER` strings; `unmasked` reports which was used. The
 * `backend` is derived from the `VERSION` string (`"WebGL 2.0…"` → `webgl2`).
 *
 * @throws TypeError when `ctx` does not look like a WebGL context.
 */
export function readWebglCapabilities(ctx: WebglContextLike): WebGLCapabilities {
  if (
    ctx === null ||
    typeof ctx !== 'object' ||
    typeof ctx.getParameter !== 'function' ||
    typeof ctx.getExtension !== 'function' ||
    typeof ctx.getSupportedExtensions !== 'function'
  ) {
    throw new TypeError('readWebglCapabilities expects a WebGL context')
  }

  const version = stringParam(ctx, GL_VERSION)
  const maskedVendor = stringParam(ctx, GL_VENDOR)
  const maskedRenderer = stringParam(ctx, GL_RENDERER)

  let vendor = maskedVendor
  let renderer = maskedRenderer
  let unmasked = false
  const debugInfo = ctx.getExtension(DEBUG_RENDERER_INFO)
  if (isDebugInfo(debugInfo)) {
    const realVendor = ctx.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
    const realRenderer = ctx.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
    if (typeof realVendor === 'string' && realVendor.length > 0) {
      vendor = realVendor
      unmasked = true
    }
    if (typeof realRenderer === 'string' && realRenderer.length > 0) {
      renderer = realRenderer
      unmasked = true
    }
  }

  const supported = ctx.getSupportedExtensions()
  const extensions = (supported ?? [])
    .filter((name): name is string => typeof name === 'string')
    .sort()

  return {
    backend: version.startsWith('WebGL 2') ? 'webgl2' : 'webgl',
    version,
    vendor,
    renderer,
    unmasked,
    shadingLanguageVersion: stringParam(ctx, GL_SHADING_LANGUAGE_VERSION),
    maxTextureSize: numberParam(ctx, GL_MAX_TEXTURE_SIZE),
    maxCubeMapTextureSize: numberParam(ctx, GL_MAX_CUBE_MAP_TEXTURE_SIZE),
    maxRenderbufferSize: numberParam(ctx, GL_MAX_RENDERBUFFER_SIZE),
    maxViewportDims: viewportDims(ctx),
    maxVertexAttribs: numberParam(ctx, GL_MAX_VERTEX_ATTRIBS),
    maxTextureImageUnits: numberParam(ctx, GL_MAX_TEXTURE_IMAGE_UNITS),
    maxVertexTextureImageUnits: numberParam(ctx, GL_MAX_VERTEX_TEXTURE_IMAGE_UNITS),
    maxCombinedTextureImageUnits: numberParam(ctx, GL_MAX_COMBINED_TEXTURE_IMAGE_UNITS),
    extensions,
    attributes: (ctx.getContextAttributes?.() ?? {}) as WebGLContextAttributes,
  }
}
