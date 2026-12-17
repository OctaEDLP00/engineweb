import { describe, expect, it, vi } from 'vitest'
import { ScreenLifecycle } from './ScreenLifecycle.js'

/** Minimal Document/Window stand-in backed by a real EventTarget. */
class FakeScreen extends EventTarget {
  hidden = false
  visibilityState: DocumentVisibilityState = 'visible'

  setHidden(hidden: boolean): void {
    this.hidden = hidden
    this.visibilityState = hidden ? 'hidden' : 'visible'
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

function asDocument(screen: FakeScreen): Document {
  return screen as unknown as Document
}

function pageShow(persisted: boolean): Event {
  const event = new Event('pageshow')
  Object.defineProperty(event, 'persisted', { value: persisted })
  return event
}

describe('ScreenLifecycle', () => {
  it('is SSR safe without a document or target', () => {
    const lifecycle = new ScreenLifecycle()

    expect(lifecycle.isVisible).toBe(true)
    expect(lifecycle.isFocused).toBe(true)
    expect(lifecycle.isPaused).toBe(false)
    expect(lifecycle.isAttached).toBe(false)

    expect(() => lifecycle.attach()).not.toThrow()
    expect(lifecycle.isAttached).toBe(false)

    lifecycle.detach()
    lifecycle.dispose()
    expect(lifecycle.isAttached).toBe(false)
  })

  it('validates constructor options', () => {
    expect(() => new ScreenLifecycle({ document: {} as unknown as Document })).toThrow(TypeError)
    expect(() => new ScreenLifecycle({ target: {} as unknown as EventTarget })).toThrow(TypeError)
    expect(() => new ScreenLifecycle({ onPause: 'nope' as unknown as () => void })).toThrow(
      TypeError,
    )
    expect(
      () => new ScreenLifecycle({ onPageShow: 1 as unknown as (persisted: boolean) => void }),
    ).toThrow(TypeError)
  })

  it('starts paused when the document is already hidden', () => {
    const doc = new FakeScreen()
    doc.hidden = true
    doc.visibilityState = 'hidden'
    const onPause = vi.fn()

    const lifecycle = new ScreenLifecycle({
      document: asDocument(doc),
      autoAttach: false,
      onPause,
    })

    expect(lifecycle.isVisible).toBe(false)
    expect(lifecycle.isPaused).toBe(true)
    expect(onPause).not.toHaveBeenCalled()
  })

  it('tracks visibility transitions exactly once', () => {
    const doc = new FakeScreen()
    const onVisibilityChange = vi.fn()
    const onPause = vi.fn()
    const onResume = vi.fn()

    const lifecycle = new ScreenLifecycle({
      document: asDocument(doc),
      onVisibilityChange,
      onPause,
      onResume,
    })

    doc.setHidden(true)
    expect(lifecycle.isVisible).toBe(false)
    expect(lifecycle.isPaused).toBe(true)
    expect(onVisibilityChange).toHaveBeenCalledTimes(1)
    expect(onVisibilityChange).toHaveBeenLastCalledWith(false)
    expect(onPause).toHaveBeenCalledTimes(1)
    expect(onResume).not.toHaveBeenCalled()

    doc.setHidden(true)
    expect(onVisibilityChange).toHaveBeenCalledTimes(1)
    expect(onPause).toHaveBeenCalledTimes(1)

    doc.setHidden(false)
    expect(lifecycle.isVisible).toBe(true)
    expect(lifecycle.isPaused).toBe(false)
    expect(onVisibilityChange).toHaveBeenCalledTimes(2)
    expect(onVisibilityChange).toHaveBeenLastCalledWith(true)
    expect(onResume).toHaveBeenCalledTimes(1)

    doc.setHidden(false)
    expect(onVisibilityChange).toHaveBeenCalledTimes(2)
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('pauses on freeze and resumes on page lifecycle resume', () => {
    const target = new FakeScreen()
    const onFreeze = vi.fn()
    const onPause = vi.fn()
    const onResume = vi.fn()

    const lifecycle = new ScreenLifecycle({
      document: asDocument(new FakeScreen()),
      target,
      onFreeze,
      onPause,
      onResume,
    })

    target.dispatchEvent(new Event('freeze'))
    expect(lifecycle.isPaused).toBe(true)
    expect(onFreeze).toHaveBeenCalledTimes(1)
    expect(onPause).toHaveBeenCalledTimes(1)

    target.dispatchEvent(new Event('freeze'))
    expect(onFreeze).toHaveBeenCalledTimes(2)
    expect(onPause).toHaveBeenCalledTimes(1)

    target.dispatchEvent(new Event('resume'))
    expect(lifecycle.isPaused).toBe(false)
    expect(onResume).toHaveBeenCalledTimes(1)

    target.dispatchEvent(new Event('resume'))
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('handles pagehide and pageshow with the persisted flag', () => {
    const target = new FakeScreen()
    const onPageHide = vi.fn()
    const onPageShow = vi.fn()
    const onPause = vi.fn()
    const onResume = vi.fn()

    const lifecycle = new ScreenLifecycle({
      document: asDocument(new FakeScreen()),
      target,
      onPageHide,
      onPageShow,
      onPause,
      onResume,
    })

    target.dispatchEvent(new Event('pagehide'))
    expect(onPageHide).toHaveBeenCalledTimes(1)
    expect(lifecycle.isPaused).toBe(true)
    expect(onPause).toHaveBeenCalledTimes(1)

    target.dispatchEvent(pageShow(true))
    expect(onPageShow).toHaveBeenCalledTimes(1)
    expect(onPageShow).toHaveBeenLastCalledWith(true)
    expect(lifecycle.isPaused).toBe(false)
    expect(onResume).toHaveBeenCalledTimes(1)

    target.dispatchEvent(pageShow(false))
    expect(onPageShow).toHaveBeenLastCalledWith(false)
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('tracks focus without pausing', () => {
    const target = new FakeScreen()
    const onPause = vi.fn()

    const lifecycle = new ScreenLifecycle({
      document: asDocument(new FakeScreen()),
      target,
      onPause,
    })

    target.dispatchEvent(new Event('blur'))
    expect(lifecycle.isFocused).toBe(false)
    expect(lifecycle.isPaused).toBe(false)

    target.dispatchEvent(new Event('focus'))
    expect(lifecycle.isFocused).toBe(true)
    expect(onPause).not.toHaveBeenCalled()
  })

  it('does not report visibility changes on freeze', () => {
    const target = new FakeScreen()
    const onVisibilityChange = vi.fn()

    new ScreenLifecycle({ target, onVisibilityChange })

    target.dispatchEvent(new Event('freeze'))
    expect(onVisibilityChange).not.toHaveBeenCalled()
  })

  it('attaches and detaches idempotently', () => {
    const doc = new FakeScreen()
    const onVisibilityChange = vi.fn()
    const lifecycle = new ScreenLifecycle({
      document: asDocument(doc),
      autoAttach: false,
      onVisibilityChange,
    })

    lifecycle.attach()
    lifecycle.attach()
    expect(lifecycle.isAttached).toBe(true)

    doc.setHidden(true)
    expect(onVisibilityChange).toHaveBeenCalledTimes(1)

    lifecycle.detach()
    lifecycle.detach()
    expect(lifecycle.isAttached).toBe(false)

    doc.setHidden(false)
    expect(onVisibilityChange).toHaveBeenCalledTimes(1)

    lifecycle.attach()
    doc.setHidden(true)
    expect(onVisibilityChange).toHaveBeenCalledTimes(2)
  })

  it('can switch targets while attached', () => {
    const first = new FakeScreen()
    const second = new FakeScreen()
    const onPageHide = vi.fn()
    const lifecycle = new ScreenLifecycle({
      document: asDocument(new FakeScreen()),
      target: first,
      onPageHide,
    })

    first.dispatchEvent(new Event('pagehide'))
    expect(onPageHide).toHaveBeenCalledTimes(1)

    lifecycle.attach(second)
    first.dispatchEvent(new Event('pagehide'))
    expect(onPageHide).toHaveBeenCalledTimes(1)

    second.dispatchEvent(new Event('pagehide'))
    expect(onPageHide).toHaveBeenCalledTimes(2)
  })

  it('does nothing before attach when autoAttach is false', () => {
    const doc = new FakeScreen()
    const onPause = vi.fn()
    const onVisibilityChange = vi.fn()
    const lifecycle = new ScreenLifecycle({
      document: asDocument(doc),
      autoAttach: false,
      onPause,
      onVisibilityChange,
    })

    doc.setHidden(true)
    expect(onPause).not.toHaveBeenCalled()
    expect(onVisibilityChange).not.toHaveBeenCalled()

    lifecycle.attach()
    expect(lifecycle.isVisible).toBe(false)
    expect(lifecycle.isPaused).toBe(true)
    expect(onPause).not.toHaveBeenCalled()

    doc.setHidden(false)
    expect(lifecycle.isPaused).toBe(false)
    expect(onVisibilityChange).toHaveBeenCalledTimes(1)

    doc.setHidden(true)
    expect(onVisibilityChange).toHaveBeenCalledTimes(2)
    expect(onPause).toHaveBeenCalledTimes(1)
  })

  it('becomes inert after dispose', () => {
    const doc = new FakeScreen()
    const onVisibilityChange = vi.fn()
    const lifecycle = new ScreenLifecycle({ document: asDocument(doc), onVisibilityChange })

    lifecycle.dispose()
    expect(lifecycle.isAttached).toBe(false)

    doc.setHidden(true)
    expect(onVisibilityChange).not.toHaveBeenCalled()

    lifecycle.attach()
    expect(lifecycle.isAttached).toBe(false)
  })

  it('pauses and resumes manually without duplicate callbacks', () => {
    const onPause = vi.fn()
    const onResume = vi.fn()
    const lifecycle = new ScreenLifecycle({ autoAttach: false, onPause, onResume })

    lifecycle.pause()
    lifecycle.pause()
    expect(lifecycle.isPaused).toBe(true)
    expect(onPause).toHaveBeenCalledTimes(1)

    lifecycle.resume()
    lifecycle.resume()
    expect(lifecycle.isPaused).toBe(false)
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('listens to visibilitychange on the injected target when there is no document', () => {
    const target = new FakeScreen()
    const onVisibilityChange = vi.fn()
    const lifecycle = new ScreenLifecycle({ target, onVisibilityChange })

    target.setHidden(true)

    expect(lifecycle.isVisible).toBe(false)
    expect(lifecycle.isPaused).toBe(true)
    expect(onVisibilityChange).toHaveBeenLastCalledWith(false)
  })

  it('can attach to a target after construction', () => {
    const target = new FakeScreen()
    const onPageHide = vi.fn()
    const lifecycle = new ScreenLifecycle({ autoAttach: false, onPageHide })

    lifecycle.attach(target)
    target.dispatchEvent(new Event('pagehide'))

    expect(onPageHide).toHaveBeenCalledTimes(1)
    expect(lifecycle.isPaused).toBe(true)
  })
})
