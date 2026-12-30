// Ole on Yogurt: macOS permissions after a change of signer (ole/core/signerChange.ts), and "Reset Ole's permission".
import { spawnSync } from 'node:child_process'
import { ipcMain } from 'electron'
import { checkSigner, isTccKind, signerOf, TCC_SERVICES, type Signer, type TccKind } from '../core/signerChange'
import { loadSettings, updateSettings } from '../../settings'

/** the .app bundle an executable inside it belongs to; undefined outside one (development) */
export const bundleOf = (exe: string): string | undefined => exe.match(/^(.*?\.app)\//)?.[1]

/** the running bundle's signer, from `codesign -dv` (which prints to stderr) */
export function codesignSigner(bundle: string): Signer | undefined {
  const r = spawnSync('/usr/bin/codesign', ['-dv', bundle], { encoding: 'utf8', timeout: 10_000 })
  return signerOf(`${r.stdout ?? ''}\n${r.stderr ?? ''}`)
}

/** `tccutil reset <service> <bundle id>`: no admin rights needed for the app's own entries (macOS 26 and later checked) */
export function tccReset(service: string, bundleId: string): boolean {
  const r = spawnSync('/usr/bin/tccutil', ['reset', service, bundleId], { encoding: 'utf8', timeout: 10_000 })
  return r.status === 0
}

export type SignerDeps = {
  file: string
  /** this build's version: the signer is read only when it differs from the last start's */
  version: string
  /** a profile existed before this start (settings or the database) */
  profileInUse: boolean
  readSigner(): Signer | undefined
  reset(service: string): boolean
  log?(message: string): void
}

/**
 * At start, before any window or permission request: reads the signer after an update, and on the change to Ole's
 * Developer ID clears Ole's macOS permissions once, so its normal prompts come back with a clean row in each list.
 */
export function runSignerCheck(d: SignerDeps): void {
  const s = loadSettings(d.file)
  if (s.oleSigner && s.oleSignerVersion === d.version) return
  let current: Signer | undefined
  const result = checkSigner({
    readSigner: () => (current = d.readSigner()),
    recorded: s.oleSigner, profileInUse: d.profileInUse, reset: d.reset, log: d.log,
    record: (signer, cleared) => updateSettings(d.file, { oleSigner: signer, oleSignerVersion: d.version,
      ...(cleared.length ? { oleSignerNotice: true, axAsked: undefined, setupDismissed: undefined } : {}) }),
  })
  // the same signer: remember the version it was read for, so the next start doesn't read it again
  if (current && !result.reset && s.oleSigner === current) updateSettings(d.file, { oleSignerVersion: d.version })
  if (result.reset) d.log?.(`signer changed to ${current}: cleared ${result.cleared.join(', ') || 'nothing'}`)
}

/** Clears one permission's entries (both of the call audio pane's lists); true when every one worked */
export function resetKind(kind: TccKind, reset: (service: string) => boolean): boolean {
  let ok = true
  for (const service of TCC_SERVICES[kind]) {
    let done = false
    try { done = reset(service) } catch { done = false }
    ok = ok && done
  }
  return ok
}

/** ole:permissions:reset (the dialog's fallback button) and ole:permissions:signer-notice (Finish setup's one line) */
export function hookSignerReset(d: { file: string; reset(service: string): boolean; enabled: boolean; log?(message: string): void }): void {
  ipcMain.handle('ole:permissions:reset', (_e, kind: unknown) => {
    if (!d.enabled || !isTccKind(kind)) return false
    const ok = resetKind(kind, d.reset)
    d.log?.(`reset ${kind}: ${ok ? 'done' : 'failed'}`)
    // the Mac asks for Accessibility again after a reset, so the saved "asked" no longer holds
    if (ok && kind === 'accessibility') updateSettings(d.file, { axAsked: undefined })
    return ok
  })
  ipcMain.handle('ole:permissions:signer-notice', () => {
    if (!loadSettings(d.file).oleSignerNotice) return false
    updateSettings(d.file, { oleSignerNotice: undefined })
    return true
  })
}
