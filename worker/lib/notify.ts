/**
 * Emails the owner when someone buys, through Resend (https://resend.com): a receipt-style "new sale" email.
 * Needs RESEND_API_KEY and SALE_ALERT_EMAIL; without them it does nothing. SALE_ALERT_FROM sets the sender
 * (default "Dizayr <onboarding@resend.dev>"). Without a verified domain, Resend only sends from onboarding@resend.dev to
 * the Resend account's own email, so SALE_ALERT_EMAIL must be that address.
 * Best effort: a failed alert never affects the purchase.
 */
import { paddle, paddleId, paddleSandbox } from './paddle'

type Sale = {
  plan: 'Yearly' | 'Lifetime'
  customerEmail: string | null
  /** The payment, when known (its amount is read from it) */
  transactionId?: string | null
  /** For Yearly: its first payment is looked up from the subscription */
  subscriptionId?: string | null
  /** Already known amount, in the currency's smallest unit (e.g. cents), and currency */
  total?: string | null
  currency?: string | null
}

type Txn = { id: string; currency_code?: string; details?: { totals?: { grand_total?: string; total?: string } } }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** "2499" + "USD" → "$24.99" (minding currencies without cents, like JPY). */
function money(minor: string | null | undefined, currency: string | null | undefined): string | null {
  if (!minor || !currency || !/^-?\d+$/.test(minor)) return null
  try {
    const f = new Intl.NumberFormat('en-US', { style: 'currency', currency })
    const digits = f.resolvedOptions().maximumFractionDigits ?? 2
    return f.format(Number(minor) / 10 ** digits)
  } catch {
    return null
  }
}

/** The payment behind a sale: the given one, or the newest one of the subscription. */
async function paymentOf(sale: Sale): Promise<Txn | null> {
  if (!process.env.PADDLE_API_KEY) return null
  try {
    if (sale.transactionId && paddleId(sale.transactionId, 'txn')) return await paddle<Txn>(`/transactions/${sale.transactionId}`)
    if (sale.subscriptionId && paddleId(sale.subscriptionId, 'sub')) {
      const list = await paddle<Txn[]>(`/transactions?subscription_id=${sale.subscriptionId}&order_by=created_at[DESC]&per_page=1`)
      return list[0] ?? null
    }
  } catch (e) {
    console.warn('Sale alert: could not look up the payment', e)
  }
  return null
}

export async function saleAlert(sale: Sale) {
  const key = process.env.RESEND_API_KEY ?? ''
  const to = process.env.SALE_ALERT_EMAIL ?? ''
  if (!key || !to) return

  const txn = sale.total ? null : await paymentOf(sale)
  const amount =
    money(sale.total, sale.currency) ?? money(txn?.details?.totals?.grand_total ?? txn?.details?.totals?.total, txn?.currency_code)
  const orderId = sale.transactionId ?? txn?.id ?? null
  const test = paddleSandbox()
  const product = `Dizayr ${sale.plan}`
  const billing = sale.plan === 'Yearly' ? 'Subscription · renews yearly' : 'One-time payment'
  const when = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC'
  const dashboard = `https://${test ? 'sandbox-' : ''}vendors.paddle.com/transactions-v2${orderId ? `/${orderId}` : ''}`

  const subject = `${test ? '[Test] ' : ''}New sale: ${amount ? `${amount} · ` : ''}${product}`
  const rows: [string, string][] = [
    ['Product', product],
    ['Billing', billing],
    ['Amount', amount ?? 'See Paddle'],
    ['Customer', sale.customerEmail ?? 'Unknown'],
    ['Date', when],
    ...(orderId ? ([['Order ID', orderId]] as [string, string][]) : []),
  ]

  const text = [
    `You made a sale${amount ? ` of ${amount}` : ''}.${test ? ' (Sandbox test payment)' : ''}`,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    `View in Paddle: ${dashboard}`,
  ].join('\n')

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="display:none;max-height:0;overflow:hidden">${esc(`${product}${amount ? ` · ${amount}` : ''} · ${sale.customerEmail ?? ''}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden">
  <tr><td style="padding:28px 32px 0">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td><img src="https://dizayr.com/icon-192-v2.png" width="36" height="36" alt="Dizayr" style="display:block;border-radius:9px"></td>
      <td style="padding-left:10px;font-size:16px;font-weight:700;color:#111827">Dizayr</td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:28px 32px 8px">
    ${test ? '<div style="display:inline-block;margin-bottom:12px;padding:3px 10px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:12px;font-weight:600">Sandbox test payment</div>' : ''}
    <div style="font-size:14px;color:#6b7280">You made a sale</div>
    <div style="margin-top:6px;font-size:36px;font-weight:700;letter-spacing:-0.02em;color:#111827">${esc(amount ?? product)}</div>
    <div style="margin-top:4px;font-size:14px;color:#6b7280">${esc(amount ? `${product} · ${billing}` : billing)}</div>
  </td></tr>
  <tr><td style="padding:20px 32px 8px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0f1f3">
      ${rows
        .map(
          ([k, v]) =>
            `<tr><td style="padding:12px 0;border-bottom:1px solid #f0f1f3;font-size:14px;color:#6b7280">${esc(k)}</td><td align="right" style="padding:12px 0;border-bottom:1px solid #f0f1f3;font-size:14px;color:#111827;font-weight:500;word-break:break-all">${esc(v)}</td></tr>`,
        )
        .join('')}
    </table>
  </td></tr>
  <tr><td style="padding:20px 32px 32px">
    <a href="${esc(dashboard)}" style="display:block;text-align:center;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 16px;border-radius:10px">View in Paddle</a>
  </td></tr>
</table>
<div style="max-width:480px;margin:16px auto 0;font-size:12px;color:#9ca3af;text-align:center">Sale alert for dizayr.com · payments processed by Paddle</div>
</td></tr></table>
</body></html>`

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.SALE_ALERT_FROM || 'Dizayr <onboarding@resend.dev>', to: [to], subject, html, text }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) console.warn('Sale alert email failed', res.status, await res.text())
  } catch (e) {
    console.warn('Sale alert email failed', e)
  }
}
