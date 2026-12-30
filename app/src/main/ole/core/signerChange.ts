/**
 * macOS keeps each privacy grant (TCC) with the code signature of the app that got it. Up to 0.1.8 Ole was signed with
 * the self-signed "Ole Local" certificate; from 0.1.9 with a Developer ID of team HMW8588H8U. After that switch the
 * old grants still show as on in System Settings, but they belong to the old signer, so the new build is refused.
 *
 * Once, at the first start under the new signer, Ole clears its own entries (`tccutil reset <service> <bundle id>`,
 * which needs no admin rights for the app's own bundle id) before it asks for anything, so the person sees the Mac's
 * normal prompts and a clean row in each list. The signer is recorded at every start; nothing happens on a first
 * install or while it stays the same.
 */

/** The team that signs Ole's Developer ID builds */
export const OLE_TEAM_ID = 'HMW8588H8U'

/** a signer as recorded in settings: `team:<id>` for a Developer ID, `local` for a certificate without a team */
export type Signer = `team:${string}` | 'local'

/** Ole's permissions by the TCC service that holds each */
export type TccKind = 'mic' | 'systemAudio' | 'calendar' | 'accessibility'
export const TCC_SERVICES: Record<TccKind, string[]> = {
  mic: ['Microphone'],
  // the audio-only list and the screen list share one pane ("Screen & System Audio Recording")
  systemAudio: ['AudioCapture', 'ScreenCapture'],
  calendar: ['Calendar'],
  accessibility: ['Accessibility'],
}
/** everything cleared once on the signer change: the four above, and Apple Events (the music players Ole asks) */
export const SIGNER_RESET_SERVICES = [...new Set([...Object.values(TCC_SERVICES).flat(), 'AppleEvents'])]
export const isTccKind = (k: unknown): k is TccKind => typeof k === 'string' && k in TCC_SERVICES

/**
 * The signer in `codesign -dv` output (it prints to stderr): `TeamIdentifier=ABCDE12345`, or `TeamIdentifier=not set`
 * for a self-signed or ad-hoc signature. undefined when the output says neither (unsigned, or codesign failed).
 */
export function signerOf(codesignOutput: string): Signer | undefined {
  const m = String(codesignOutput ?? '').match(/^TeamIdentifier=(.+)$/m)
  if (!m) return undefined
  const team = m[1].trim()
  if (team === 'not set') return 'local'
  return /^[A-Z0-9]{10}$/.test(team) ? `team:${team}` : undefined
}

export type SignerDecision = { reset: boolean; record?: Signer }

/**
 * What a start does with the signer it runs under.
 * - current unknown (a development build, codesign failed): nothing, and nothing recorded.
 * - same as recorded: nothing.
 * - nothing recorded and a fresh profile (first install): record it, no reset.
 * - nothing recorded on a profile already in use: a copy from before signers were recorded (0.1.9-rc.2 and older), so
 *   its grants came from "Ole Local" or an early Developer ID build without this check: reset under Ole's team.
 * - recorded `local`, now Ole's team: reset.
 * - any other change: record it only.
 */
export function decideSignerReset(o: { recorded?: string; current?: Signer; profileInUse: boolean }): SignerDecision {
  const { recorded, current } = o
  if (!current) return { reset: false }
  if (recorded === current) return { reset: false }
  const toOleTeam = current === `team:${OLE_TEAM_ID}`
  if (recorded === undefined) return { reset: o.profileInUse && toOleTeam, record: current }
  return { reset: recorded === 'local' && toOleTeam, record: current }
}

/**
 * Runs the check at start, before anything asks for a permission (synchronous: the window waits for it, and the adapter
 * runs it only when the app's version changed since the last start). readSigner: the running app's signer. reset: `tccutil reset <service>` for Ole's
 * bundle id, true when it worked. record: saves the signer, and the permissions that were cleared (for the one line
 * Home shows). A failed reset is still recorded, so this never runs again for the same signer.
 */
export function checkSigner(d: {
  readSigner(): Signer | undefined
  recorded?: string
  profileInUse: boolean
  reset(service: string): boolean
  record(signer: Signer, cleared: string[]): void
  log?(message: string): void
}): { reset: boolean; cleared: string[] } {
  let current: Signer | undefined
  try { current = d.readSigner() } catch { current = undefined }
  const decision = decideSignerReset({ recorded: d.recorded, current, profileInUse: d.profileInUse })
  const cleared: string[] = []
  if (decision.reset) {
    for (const service of SIGNER_RESET_SERVICES) {
      let ok = false
      try { ok = d.reset(service) } catch { ok = false }
      if (ok) cleared.push(service)
      else d.log?.(`signer change: could not reset ${service}`)
    }
  }
  if (decision.record) d.record(decision.record, cleared)
  return { reset: decision.reset, cleared }
}
