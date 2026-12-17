/**
 * WebGL enum values used by {@link readWebglCapabilities} — the standard GL
 * constants, inlined so probing works in any context without relying on the
 * context object exposing them.
 */

export const GL_VENDOR = 0x1f00
export const GL_RENDERER = 0x1f01
export const GL_VERSION = 0x1f02
export const GL_SHADING_LANGUAGE_VERSION = 0x8b8c
export const GL_MAX_TEXTURE_SIZE = 0x0d33
export const GL_MAX_VIEWPORT_DIMS = 0x0d3a
export const GL_MAX_RENDERBUFFER_SIZE = 0x84e8
export const GL_MAX_CUBE_MAP_TEXTURE_SIZE = 0x851c
export const GL_MAX_VERTEX_ATTRIBS = 0x8869
export const GL_MAX_TEXTURE_IMAGE_UNITS = 0x8872
export const GL_MAX_VERTEX_TEXTURE_IMAGE_UNITS = 0x8b4c
export const GL_MAX_COMBINED_TEXTURE_IMAGE_UNITS = 0x8b4d

/** Extension exposing the real GPU strings behind the masked ones. */
export const DEBUG_RENDERER_INFO = 'WEBGL_debug_renderer_info'
/** Extension whose `loseContext()` releases a WebGL context deterministically. */
export const LOSE_CONTEXT = 'WEBGL_lose_context'
