import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkSigner, decideSignerReset, SIGNER_RESET_SERVICES, signerOf } from '../../src/main/ole/core/signerChange'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn) } }))
const { bundleOf, hookSignerReset, resetKind, runSignerCheck } = await import('../../src/main/ole/yogurt/signerReset')
const { loadSettings, updateSettings } = await import('../../src/main/settings')

const TEAM = 'team:HMW8588H8U' as const

describe('the signer in codesign output', () => {
  it('reads a Developer ID team, a certificate without one, and nothing', () => {
    expect(signerOf('Executable=/Applications/Ole.app/Contents/MacOS/Ole\nTeamIdentifier=HMW8588H8U\nSealed Resources version=2')).toBe(TEAM)
    expect(signerOf('Authority=Ole Local\nTeamIdentifier=not set\n')).toBe('local')
    expect(signerOf('code object is not signed at all')).toBeUndefined()
    expect(signerOf('')).toBeUndefined()
  })
  it('finds the app bundle of the running executable', () => {
    expect(bundleOf('/Applications/Ole.app/Contents/MacOS/Ole')).toBe('/Applications/Ole.app')
    expect(bundleOf('/Users/me/ole/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')).toContain('Electron.app')
    expect(bundleOf('/usr/bin/node')).toBeUndefined()
  })
})

describe('when a start resets Ole\'s macOS permissions', () => {
  it('resets on the change from the local certificate to Ole\'s team', () => {
    expect(decideSignerReset({ recorded: 'local', current: TEAM, profileInUse: true })).toEqual({ reset: true, record: TEAM })
  })
  it('does nothing on a first install (no recorded signer, fresh profile), only records it', () => {
    expect(decideSignerReset({ current: TEAM, profileInUse: false })).toEqual({ reset: false, record: TEAM })
    expect(decideSignerReset({ current: 'local', profileInUse: false })).toEqual({ reset: false, record: 'local' })
  })
  it('does nothing while the signer is unchanged', () => {
    expect(decideSignerReset({ recorded: TEAM, current: TEAM, profileInUse: true })).toEqual({ reset: false })
    expect(decideSignerReset({ recorded: 'local', current: 'local', profileInUse: true })).toEqual({ reset: false })
  })
  it('does nothing when the signer can\'t be read (development, codesign failed)', () => {
    expect(decideSignerReset({ recorded: 'local', current: undefined, profileInUse: true })).toEqual({ reset: false })
  })
  it('treats a profile from before signers were recorded as the old signer', () => {
    expect(decideSignerReset({ current: TEAM, profileInUse: true })).toEqual({ reset: true, record: TEAM })
    expect(decideSignerReset({ current: 'local', profileInUse: true })).toEqual({ reset: false, record: 'local' })
  })
  it('records any other change without a reset', () => {
    expect(decideSignerReset({ recorded: TEAM, current: 'local', profileInUse: true })).toEqual({ reset: false, record: 'local' })
    expect(decideSignerReset({ recorded: 'local', current: 'team:ABCDE12345', profileInUse: true })).toEqual({ reset: false, record: 'team:ABCDE12345' })
  })
  it('clears every service Ole asks for', () => {
    expect(SIGNER_RESET_SERVICES).toEqual(['Microphone', 'AudioCapture', 'ScreenCapture', 'Calendar', 'Accessibility', 'AppleEvents'])
  })
  it('checkSigner resets each service and records what was cleared, even when one fails', () => {
    const reset = vi.fn((s: string) => s !== 'AppleEvents')
    const record = vi.fn()
    const log = vi.fn()
    expect(checkSigner({ readSigner: () => TEAM, recorded: 'local', profileInUse: true, reset, record, log }))
      .toEqual({ reset: true, cleared: ['Microphone', 'AudioCapture', 'ScreenCapture', 'Calendar', 'Accessibility'] })
    expect(reset).toHaveBeenCalledTimes(SIGNER_RESET_SERVICES.length)
    expect(record).toHaveBeenCalledWith(TEAM, ['Microphone', 'AudioCapture', 'ScreenCapture', 'Calendar', 'Accessibility'])
    expect(log).toHaveBeenCalledWith('signer change: could not reset AppleEvents')
  })
})

describe('the check at start (settings.json)', () => {
  let dir = ''
  let file = ''
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ole-signer-')); file = join(dir, 'settings.json') })
  const run = (o: { version?: string; signer?: string; profileInUse?: boolean; reset?: (s: string) => boolean } = {}) => {
    const reset = vi.fn(o.reset ?? (() => true))
    const readSigner = vi.fn(() => (o.signer ?? TEAM) as never)
    runSignerCheck({ file, version: o.version ?? '0.1.9-rc.3', profileInUse: o.profileInUse ?? true, readSigner, reset })
    return { reset, readSigner }
  }

  it('resets once on the change to Ole\'s team, then never again on the same signer', () => {
    updateSettings(file, { oleSigner: 'local', oleSignerVersion: '0.1.8', axAsked: true, setupDismissed: ['mic'] })
    const first = run()
    expect(first.reset).toHaveBeenCalledTimes(SIGNER_RESET_SERVICES.length)
    const s = loadSettings(file)
    expect(s).toMatchObject({ oleSigner: TEAM, oleSignerVersion: '0.1.9-rc.3', oleSignerNotice: true })
    expect(s.axAsked).toBeUndefined()
    expect(s.setupDismissed).toBeUndefined()
    // the next start, same version: the signer isn't even read
    const second = run()
    expect(second.readSigner).not.toHaveBeenCalled()
    expect(second.reset).not.toHaveBeenCalled()
    // an update under the same signer: read, no reset
    const third = run({ version: '0.1.9' })
    expect(third.readSigner).toHaveBeenCalledTimes(1)
    expect(third.reset).not.toHaveBeenCalled()
    expect(loadSettings(file).oleSignerVersion).toBe('0.1.9')
  })

  it('does nothing on a first install, and records the signer', () => {
    const r = run({ profileInUse: false })
    expect(r.reset).not.toHaveBeenCalled()
    expect(loadSettings(file)).toEqual({ oleSigner: TEAM, oleSignerVersion: '0.1.9-rc.3' })
  })

  it('resets a copy that ran before signers were recorded (0.1.9-rc.2 and older)', () => {
    writeFileSync(file, JSON.stringify({ welcomed: true }))
    expect(run().reset).toHaveBeenCalledTimes(SIGNER_RESET_SERVICES.length)
    expect(loadSettings(file).oleSignerNotice).toBe(true)
  })

  it('does nothing and records nothing when the signer can\'t be read', () => {
    updateSettings(file, { oleSigner: 'local' })
    const reset = vi.fn(() => true)
    runSignerCheck({ file, version: '0.1.9-rc.3', profileInUse: true, readSigner: () => undefined, reset })
    expect(reset).not.toHaveBeenCalled()
    expect(loadSettings(file)).toEqual({ oleSigner: 'local' })
  })

  it('a reset where every tccutil call failed shows no notice, and still is not tried again', () => {
    updateSettings(file, { oleSigner: 'local', oleSignerVersion: '0.1.8' })
    run({ reset: () => false })
    expect(loadSettings(file).oleSignerNotice).toBeUndefined()
    expect(run({ version: '0.1.9' }).reset).not.toHaveBeenCalled()
  })
})

describe('"Reset Ole\'s permission" (the dialog\'s fallback button)', () => {
  let file = ''
  beforeEach(() => { handlers.clear(); file = join(mkdtempSync(join(tmpdir(), 'ole-signer-')), 'settings.json') })

  it('resets that one permission\'s services; call audio clears both lists of its pane', () => {
    const reset = vi.fn(() => true)
    expect(resetKind('mic', reset)).toBe(true)
    expect(reset.mock.calls).toEqual([['Microphone']])
    reset.mockClear()
    expect(resetKind('systemAudio', reset)).toBe(true)
    expect(reset.mock.calls).toEqual([['AudioCapture'], ['ScreenCapture']])
    expect(resetKind('accessibility', () => false)).toBe(false)
  })

  it('the IPC resets a known permission, forgets the Accessibility "asked", and refuses anything else', async () => {
    updateSettings(file, { axAsked: true })
    const reset = vi.fn(() => true)
    hookSignerReset({ file, reset, enabled: true })
    const call = handlers.get('ole:permissions:reset')!
    expect(await call({}, 'accessibility')).toBe(true)
    expect(reset).toHaveBeenCalledWith('Accessibility')
    expect(loadSettings(file).axAsked).toBeUndefined()
    expect(await call({}, 'notifications')).toBe(false)
    expect(await call({}, 'Microphone; rm -rf /')).toBe(false)
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('off a Mac (or in development) it resets nothing', async () => {
    const reset = vi.fn(() => true)
    hookSignerReset({ file, reset, enabled: false })
    expect(await handlers.get('ole:permissions:reset')!({}, 'mic')).toBe(false)
    expect(reset).not.toHaveBeenCalled()
  })

  it('the notice is shown once', async () => {
    updateSettings(file, { oleSignerNotice: true })
    hookSignerReset({ file, reset: () => true, enabled: true })
    const notice = handlers.get('ole:permissions:signer-notice')!
    expect(await notice({})).toBe(true)
    expect(await notice({})).toBe(false)
  })
})
