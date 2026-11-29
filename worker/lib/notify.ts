/**
 * Emails the owner when someone buys, through Resend (https://resend.com).
 * Needs RESEND_API_KEY and SALE_ALERT_EMAIL; without them it does nothing. Without a verified domain, Resend only sends
 * from onboarding@resend.dev to the Resend account's own email, so SALE_ALERT_EMAIL must be that address (may land in spam).
 * Best effort: a failed alert never affects the purchase.
 */
import { paddleSandbox } from './paddle'

export async function saleAlert(what: string, customerEmail: string | null) {
  const key = process.env.RESEND_API_KEY ?? ''
  const to = process.env.SALE_ALERT_EMAIL ?? ''
  if (!key || !to) return
  const test = paddleSandbox() ? ' (sandbox test)' : ''
  const when = new Date().toUTCString()
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.SALE_ALERT_FROM || 'Dizayr <onboarding@resend.dev>',
        to: [to],
        subject: `🎉 ${what} on Dizayr${test}`,
        text: `${what}${test}\n\nCustomer: ${customerEmail ?? 'unknown'}\nWhen: ${when}\n\nSee the details in Paddle → Transactions.`,
      }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) console.warn('Sale alert email failed', res.status, await res.text())
  } catch (e) {
    console.warn('Sale alert email failed', e)
  }
}
