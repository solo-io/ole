import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { resetAndAsk, resetOffered, SignerNotice, STALE_AFTER_MS, StaleGrantHelp, staleTimer, tccService, terminalReset } from '../../src/renderer/src/ole/staleGrant'
import { SettingsWindowArt } from '../../src/renderer/src/components/OnboardingArt'
import { SettingsArt } from '../../src/renderer/src/components/SettingsGuide'
import { PERMISSION_KINDS, type PermissionKind } from '../../src/main/permissions'

afterEach(() => { vi.useRealTimers() })

describe('a permission that shows as on but still fails', () => {
  it('opens the help after about 15 seconds of waiting, once', () => {
    vi.useFakeTimers()
    expect(STALE_AFTER_MS).toBe(15_000)
    const onStale = vi.fn()
    staleTimer(onStale)
    vi.advanceTimersByTime(14_999)
    expect(onStale).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onStale).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it('does not open it when access came on (or the guide closed) first', () => {
    vi.useFakeTimers()
    const onStale = vi.fn()
    const cancel = staleTimer(onStale)
    vi.advanceTimersByTime(10_000)
    cancel()
    vi.advanceTimersByTime(60_000)
    expect(onStale).not.toHaveBeenCalled()
  })

  it.each([
    ['accessibility', 'Accessibility'],
    ['mic', 'Microphone'],
    ['systemAudio', 'AudioCapture'],
    ['calendar', 'Calendar'],
  ] as const)('names the TCC service for %s and its Terminal line', (kind, service) => {
    expect(tccService(kind)).toBe(service)
    expect(terminalReset(kind)).toBe(`tccutil reset ${service} net.cjett.ole`)
    expect(resetOffered(kind, true)).toBe(true)
  })

  it('offers nothing for notifications (not a TCC entry) or off a Mac', () => {
    expect(tccService('notifications')).toBeNull()
    expect(terminalReset('notifications')).toBeNull()
    expect(resetOffered('notifications', true)).toBe(false)
    expect(resetOffered('mic', false)).toBe(false)
    expect(renderToStaticMarkup(createElement(StaleGrantHelp, { kind: 'notifications', reask: () => {} }))).toBe('')
  })

  it('"Still not working?" leads with the reset button, and no manual steps until a reset fails', () => {
    const html = renderToStaticMarkup(createElement(StaleGrantHelp, { kind: 'accessibility', reask: () => {} }))
    expect(html).toContain('data-testid="settings-guide-reset"')
    expect(html).toContain('Reset ¡ole!&#x27;s permission')
    expect(html).toContain('macOS may still list an older ¡ole!')
    expect(html).not.toContain('stale-grant-manual')
    expect(html).not.toContain('tccutil')
  })

  it.each(PERMISSION_KINDS.filter((k) => k !== 'notifications'))('after a failed reset of %s: the steps by hand and its own Terminal line', (kind: PermissionKind) => {
    const html = renderToStaticMarkup(createElement(StaleGrantHelp, { kind, reask: () => {}, initial: 'failed' }))
    expect(html).toContain('data-testid="stale-grant-manual"')
    expect(html).toContain('select ¡ole!, click −, then click + and add ¡ole! from Applications, and turn it on.')
    expect(html).toContain(`>${terminalReset(kind)}</code>`)
  })

  it('the reset asks again when it worked', async () => {
    const reset = vi.fn(async () => true)
    const reask = vi.fn()
    await expect(resetAndAsk('mic', { reset, reask })).resolves.toBe('idle')
    expect(reset).toHaveBeenCalledWith('mic')
    expect(reask).toHaveBeenCalledTimes(1)
  })

  it('a reset that fails (or throws) shows the fallback and asks nothing', async () => {
    const reask = vi.fn()
    await expect(resetAndAsk('accessibility', { reset: async () => false, reask })).resolves.toBe('failed')
    await expect(resetAndAsk('accessibility', { reset: async () => { throw new Error('no') }, reask })).resolves.toBe('failed')
    expect(reask).not.toHaveBeenCalled()
  })

  it('the copy names no company', () => {
    const html = [
      renderToStaticMarkup(createElement(StaleGrantHelp, { kind: 'mic', reask: () => {}, initial: 'failed' })),
      renderToStaticMarkup(createElement(SignerNotice)),
    ].join('')
    expect(html).not.toMatch(/Yogurt|Frigade|Apple Inc/)
  })
})

describe('the signer notice', () => {
  it('says why macOS asks again, in one line', () => {
    const html = renderToStaticMarkup(createElement(SignerNotice))
    expect(html).toContain('data-testid="signer-notice"')
    expect(html).toContain('¡ole! is now signed by its developer, so macOS needs your permission again for Accessibility, the microphone and screen recording.')
  })
})

describe('the System Settings illustration', () => {
  it('shows ¡ole! with its app icon, never Yogurt', () => {
    const html = renderToStaticMarkup(createElement(SettingsWindowArt, { pane: 'Accessibility' }))
    expect(html).toContain('data-testid="settings-art-app" class="ob-settings-app">¡ole!</span>')
    expect(html).toContain('ob-app-ole')
    expect(html).not.toContain('Yogurt')
    expect(html).not.toContain('ob-app-yogurt')
  })

  it.each(PERMISSION_KINDS)('the %s pane has no Yogurt in it', (kind) => {
    const html = renderToStaticMarkup(createElement(SettingsArt, { kind }))
    expect(html).toContain('¡ole!')
    expect(html).not.toContain('Yogurt')
  })
})
