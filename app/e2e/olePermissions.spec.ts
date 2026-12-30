import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fake, launchOle } from './oleFakes'

// Ole: macOS permissions after the signer change (ole/core/signerChange.ts, ole/staleGrant.tsx). A grant macOS keeps for
// an older copy shows as on but still fails; the guide offers "Reset ¡ole!'s permission", and the hand steps only when
// that fails. On the first start under Ole's Developer ID, the entries are cleared once and Finish setup says why.
// Fake mode: OLE_FAKE_SIGNER plays the signer, a reset is recorded in tccResets, OLE_FAKE_TCC=fail makes it fail.
const mac = (process.env.YOGURT_FAKE_PLATFORM ?? process.platform) === 'darwin'
const shots = process.env.OLE_SHOTS
const welcomed = { welcomed: true, introSeen: true }

test.skip(!mac, 'macOS permissions')

test('a grant that stays off: the guide shows ¡ole!, offers the reset after a while, and asks again', async () => {
  const { app, page } = await launchOle({ settings: welcomed, env: { YOGURT_FAKE_PERMISSIONS: 'granted', YOGURT_FAKE_AX: 'denied', YOGURT_FAKE_AX_PROMPT: 'grant' } })
  try {
    await page.getByTestId('finish-setup-open').click()
    await page.locator('[data-testid="finish-setup-item"][data-kind="accessibility"]').getByTestId('finish-setup-fix').click()
    const guide = page.getByTestId('permission-guide')
    await expect(guide).toBeVisible()
    // the illustration's row is ¡ole!, never Yogurt
    await expect(guide.getByTestId('settings-art-app')).toHaveText('¡ole!')
    await expect(guide).not.toContainText('Yogurt')
    await expect(guide).toContainText('In Accessibility, find ¡ole! and turn it on.')
    // still off after about 15 seconds: "Still not working?" opens by itself, the reset first, no hand steps yet
    await expect(guide.getByTestId('settings-guide-help')).not.toHaveAttribute('open')
    await expect(guide.getByTestId('settings-guide-help')).toHaveAttribute('open', '', { timeout: 20_000 })
    await expect(guide.getByTestId('settings-guide-reset')).toBeVisible()
    await expect(guide.getByTestId('settings-guide-reset')).toHaveText("Reset ¡ole!'s permission")
    await expect(guide.getByTestId('stale-grant')).toContainText('macOS may still list an older ¡ole!')
    await expect(guide.getByTestId('stale-grant-manual')).toHaveCount(0)
    if (shots) await page.screenshot({ path: join(shots, 'rc3-perm-stale.png') })
    // the reset clears this one permission and asks again; the Mac says yes, and the guide closes by itself
    await guide.getByTestId('settings-guide-reset').click()
    await expect(guide).toHaveCount(0, { timeout: 5000 })
    expect((await fake<{ tccResets: string[] }>(app, 'main')).tccResets).toEqual(['Accessibility'])
    expect((await fake<Record<string, string>>(app, 'permissions')).accessibility).toBe('granted')
    await expect(page.locator('[data-testid="finish-setup-item"][data-kind="accessibility"]')).toHaveCount(0)
  } finally { await app.close() }
})

test('a reset that fails: the steps by hand and the Terminal line for that permission', async () => {
  const { app, page } = await launchOle({ settings: welcomed, env: { YOGURT_FAKE_PERMISSIONS: 'granted', YOGURT_FAKE_AX: 'denied', OLE_FAKE_TCC: 'fail' } })
  try {
    await page.getByTestId('finish-setup-open').click()
    await page.locator('[data-testid="finish-setup-item"][data-kind="accessibility"]').getByTestId('finish-setup-fix').click()
    const guide = page.getByTestId('permission-guide')
    await guide.getByText('Still not working?', { exact: true }).click()
    await guide.getByTestId('settings-guide-reset').click()
    const manual = guide.getByTestId('stale-grant-manual')
    await expect(manual).toBeVisible()
    await expect(manual).toContainText('select ¡ole!, click −, then click + and add ¡ole! from Applications, and turn it on.')
    await expect(guide.getByTestId('stale-grant-command')).toHaveText('tccutil reset Accessibility net.cjett.ole')
    await expect(guide).toBeVisible()
    expect((await fake<{ tccResets: string[] }>(app, 'main')).tccResets).toEqual([])
    if (shots) await page.screenshot({ path: join(shots, 'rc3-perm-fallback.png') })
  } finally { await app.close() }
})

test('the first start under the Developer ID clears the permissions once and says why', async () => {
  const settings = { ...welcomed, oleSigner: 'local', oleSignerVersion: '0.1.8', setupDismissed: ['mic', 'systemAudio', 'accessibility', 'notifications'] }
  const env = { YOGURT_FAKE_PERMISSIONS: 'granted', OLE_FAKE_SIGNER: 'HMW8588H8U' }
  const first = await launchOle({ settings, env })
  const { userData } = first
  try {
    const notice = first.page.getByTestId('signer-notice')
    await expect(notice).toHaveText('¡ole! is now signed by its developer, so macOS needs your permission again for Accessibility, the microphone and screen recording.')
    await expect(first.page.getByTestId('finish-setup')).toBeVisible()
    await expect(first.page.getByTestId('finish-setup-item')).toHaveCount(3)
    expect((await fake<{ tccResets: string[] }>(first.app, 'main')).tccResets).toEqual(['Microphone', 'AudioCapture', 'ScreenCapture', 'Calendar', 'Accessibility', 'AppleEvents'])
    if (shots) await first.page.screenshot({ path: join(shots, 'rc3-perm-signer-notice.png') })
  } finally { await first.app.close() }
  const saved = JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'))
  expect(saved).toMatchObject({ oleSigner: 'team:HMW8588H8U' })
  expect(saved.oleSignerNotice).toBeUndefined()
  // the next start, same signer: nothing is reset and nothing is said
  const second = await launchOle({ userData, env })
  try {
    await expect(second.page.getByTestId('home')).toBeVisible()
    await expect(second.page.getByTestId('signer-notice')).toHaveCount(0)
    expect((await fake<{ tccResets: string[] }>(second.app, 'main')).tccResets).toEqual([])
  } finally { await second.app.close() }
})
