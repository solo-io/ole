import { useEffect, useState } from 'react'
import type { PermissionKind } from '../../../shared/types'
import { APP_ID } from '../../../shared/brand'
import { t } from '../../../shared/i18n'

/**
 * Ole: a permission that shows as on in System Settings but still fails. macOS keeps each grant with the signature of
 * the app that got it, so after Ole's signer changed an old row can stay switched on for a copy that no longer exists.
 * While the guide waits, after STALE_AFTER_MS (or when the person opens "Still not working?") it offers to reset Ole's
 * entry for that one permission (`tccutil reset`, no admin rights needed for the app's own bundle id) and ask again;
 * removing and adding Ole by hand is the last resort, for when the reset fails.
 */
export const STALE_AFTER_MS = 15_000

/** the TCC service behind each permission, as `tccutil` names it; notifications are not one */
export function tccService(kind: PermissionKind): string | null {
  switch (kind) {
    case 'accessibility': return 'Accessibility'
    case 'mic': return 'Microphone'
    case 'systemAudio': return 'AudioCapture'
    case 'calendar': return 'Calendar'
    case 'notifications': return null
  }
}

/** a Mac (the drawn System Settings guide) and a permission with a TCC entry */
export const resetOffered = (kind: PermissionKind, prompts = typeof window === 'undefined' ? true : window.yogurt?.capabilities?.permissionPrompts !== false): boolean =>
  prompts && tccService(kind) !== null

/** the same reset, for Terminal */
export const terminalReset = (kind: PermissionKind): string | null => {
  const service = tccService(kind)
  return service ? `tccutil reset ${service} ${APP_ID}` : null
}

/** calls onStale once, ms after it starts, unless cancelled first (the guide closed, or access came on) */
export function staleTimer(onStale: () => void, ms = STALE_AFTER_MS): () => void {
  const timer = setTimeout(onStale, ms)
  return () => clearTimeout(timer)
}

/** true once `active` has held for ms; back to false when it stops */
export function useStaleAfter(active: boolean, ms = STALE_AFTER_MS): boolean {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    setStale(false)
    if (!active) return
    return staleTimer(() => setStale(true), ms)
  }, [active, ms])
  return stale
}

export type ResetState = 'idle' | 'resetting' | 'failed'

/**
 * Resets the permission and asks again. reset: window.yogurt.ole.resetPermission; reask: the flow's own request (the
 * Mac's prompt, or System Settings for Accessibility). Returns the state to show: failed when the reset didn't work.
 */
export async function resetAndAsk(kind: PermissionKind, d: { reset(kind: PermissionKind): Promise<boolean>; reask(): void | Promise<void> }): Promise<ResetState> {
  let ok = false
  try { ok = await d.reset(kind) } catch { ok = false }
  if (!ok) return 'failed'
  await d.reask()
  return 'idle'
}

/**
 * Inside "Still not working?": the one-click reset for this permission, and, only when it fails, the steps by hand and
 * the Terminal line. Nothing for a permission without a TCC entry (notifications).
 */
export function StaleGrantHelp({ kind, reask, reset = (k) => window.yogurt.ole.resetPermission(k), initial = 'idle' }: {
  kind: PermissionKind; reask(): void | Promise<void>; reset?(kind: PermissionKind): Promise<boolean>; /** tests: the state to start in */ initial?: ResetState
}) {
  const [state, setState] = useState<ResetState>(initial)
  useEffect(() => setState(initial), [kind])
  const command = terminalReset(kind)
  if (!command) return null
  return (
    <div data-testid="stale-grant" className="ob-stale-grant">
      <p>{t('If access is on in the list but this stays open, macOS may still list an older Yogurt.')}</p>
      <button data-testid="settings-guide-reset" className="workspace-button no-drag" disabled={state === 'resetting'} onClick={() => {
        setState('resetting')
        void resetAndAsk(kind, { reset, reask }).then(setState)
      }}><span>{t("Reset Yogurt's permission")}</span></button>
      {state === 'failed' && <div data-testid="stale-grant-manual" role="alert">
        <p>{t("Couldn't reset it. In the list, select Yogurt, click −, then click + and add Yogurt from Applications, and turn it on.")}</p>
        <p>{t('Or in Terminal:')} <code data-testid="stale-grant-command" className="ob-stale-command">{command}</code></p>
      </div>}
    </div>
  )
}

/** Finish setup's one line after a signer change cleared Ole's permissions at start (ole/core/signerChange.ts) */
export function SignerNotice() {
  return <p data-testid="signer-notice" role="status" className="finish-setup-notice">
    {t('Yogurt is now signed by its developer, so macOS needs your permission again for Accessibility, the microphone and screen recording.')}
  </p>
}
