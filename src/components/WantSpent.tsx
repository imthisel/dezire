import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Link2 } from 'lucide-react'
import { allExpenseIds, bookOf, useFmt, useItemIndex, useStore, type SpendInput } from '../store'
import { MAX_ITEM_NAME, dayLabel, longDate, todayKey } from '../lib/expenses'
import { netCost } from '../lib/calc'
import { spentDay, wantsCategory } from '../lib/needs'
import { MONTHS_SHORT } from '../lib/time'
import type { ExpenseCategory } from '../lib/types'
import { useIsPhone } from '../lib/useMedia'
import { round, walletState, type AccountState } from '../lib/wallet'
import { showExpenses } from '../showExpenses'
import { toast } from '../toast'
import { CategoryField, NameField, NotesField, PlaceField, Section, WhenRow, WhenSide, lastPaid, useSpendMarks } from './ExpenseModal'
import { ExpenseSettings, type SettingsTab } from './ExpenseSettings'
import { Modal } from './Modal'
import { MoneyInput } from './MoneyInput'
import { AfterPaying, BookPicker, PaidLines, elsewhere, isEarly, leftText, plural, remember, takesOff, tracked } from './PayFrom'
import { AccountPicker, LateSwitch } from './Wallet'

/*
 * Marking a Wants item spent: the same form as adding an expense, with what the item already says filled in. It becomes
 * an expense linked to the item, and comes off your money. Several items at once share the day, place, category and note.
 * On phones, it's paid from the wallet its mode is compared with (see PlanWallet), without asking.
 */

/** Marks Wants items spent (after asking for the details), or takes them back out. `what`: how to name them, like “Rolex”. */
export function markWantsSpent(ids: string[], on: boolean, what?: string) {
  if (on) return useStore.getState().openModal({ type: 'spent', ids, what })
  const { count, undo } = useStore.getState().setItemsSpent(ids, false)
  if (count) toast.undo(`${what ?? plural(count)} no longer marked spent. Taken out of Expenses.`, undo)
}

function spend(ids: string[], pay: SpendInput & { date: string }, what?: string) {
  const before = pay.account ? (tracked(pay.book).find((a) => a.account.id === pay.account)?.balance ?? null) : null
  const { count, expenses, undo } = useStore.getState().setItemsSpent(ids, true, pay)
  if (!count) return
  const left = pay.account ? leftText(pay.account, before, pay.book) : ''
  const where = elsewhere(pay.book)
  toast.added(`${what ?? plural(count)} marked spent and added to Expenses${where ? ` (${where})` : ''} · ${dayLabel(pay.date)}.${left}`, { label: 'Show in expenses', run: () => showExpenses(expenses) }, undo)
}

/** Stands for the Wants category while there isn't one: it's made when something is saved in it. */
const NEW_WANTS: ExpenseCategory = { id: '_wants', label: 'Wants', icon: 'other', color: 'violet', items: [] }

function makeWants() {
  const s = useStore.getState()
  const id = s.addExpenseCat(NEW_WANTS.label)
  s.updateExpenseCat(id, { icon: NEW_WANTS.icon })
  return id
}

export function WantSpentModal({ ids, what }: { ids: string[]; what?: string }) {
  const f = useFmt()
  const close = useStore((s) => s.closeModal)
  const today = todayKey()
  const index = useItemIndex()
  const cats = useStore((s) => s.expenseCats)
  const modes = useStore((s) => s.modes)
  const modeId = useStore((s) => s.modeId)
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  const bookData = useStore((s) => s.bookData)
  const activeWallet = useStore((s) => s.wallet)
  const activeExpenses = useStore((s) => s.expenses)
  const marks = useSpendMarks()

  // What's being paid for (only what isn't already in Expenses, in any expense mode).
  const lines = useMemo(() => {
    const inExpenses = allExpenseIds({ expenses: activeExpenses, bookData })
    return ids.flatMap((id) => {
      const p = index.byId.get(id)
      if (!p || (p.item.expenseId && inExpenses.has(p.item.expenseId))) return []
      return [{ id, name: p.item.name, amount: Math.max(0, netCost(p.item)), date: spentDay(p.key, today), month: p.key }]
    })
  }, [ids, index, activeExpenses, bookData, today])
  const one = lines.length === 1 ? lines[0] : undefined

  // Filled in from the item.
  const [start] = useState({ name: one?.name.trim().slice(0, MAX_ITEM_NAME) ?? '', amount: one && one.amount > 0 ? round(one.amount) : null })
  const [name, setName] = useState(start.name)
  const [amount, setAmount] = useState<number | null>(start.amount)
  const [place, setPlace] = useState('')
  const [notes, setNotes] = useState('')
  const [notesOpen, setNotesOpen] = useState(true)
  const [settings, setSettings] = useState<SettingsTab | null>(null)
  const amountBox = useRef<HTMLDivElement>(null)

  const wantsCat = wantsCategory(cats)
  const [picked, setCategory] = useState(wantsCat || NEW_WANTS.id)
  const category = picked === NEW_WANTS.id && wantsCat ? wantsCat : picked

  // Planned for a month that's over: that month's last day, so it lands where it was planned. Otherwise today.
  const past = lines.length > 0 && lines.every((l) => l.date === lines[0].date) && lines[0].date !== today ? lines[0].date : ''
  const [date, setDate] = useState(past || today)
  const extra = past ? { label: `${MONTHS_SHORT[Number(past.slice(5, 7)) - 1]} ${Number(past.slice(8))}`, date: past } : undefined

  // Which expense mode it goes to, and that mode's money.
  const phone = useIsPhone()
  const link = modes.find((m) => m.id === modeId)?.wallet
  const linked = phone && link && books.some((b) => b.id === link.book) ? link : undefined
  const [book, setBook] = useState(linked?.book ?? bookId)
  const { wallet, expenses } = bookOf({ bookId, expenses: activeExpenses, wallet: activeWallet, bookData }, book)
  const accounts = useMemo(() => walletState(wallet, expenses, today)?.accounts ?? [], [wallet, expenses, today])
  // The plan's own wallet (no accounts listed = all of them), while it's still tracked. Then there's nothing to choose.
  const inLink = (a: AccountState) => !!linked && (!linked.accounts.length || linked.accounts.includes(a.account.id))
  const auto = !!linked && book === linked.book && accounts.some(inLink)
  // With several accounts in that wallet: the one last paid from, or the first.
  const pickAccount = () => {
    const ids = (auto ? accounts.filter(inLink) : accounts).map((a) => a.account.id)
    return ids.includes(lastPaid()) ? lastPaid() : (ids[0] ?? '')
  }
  const [typedAccount, setAccount] = useState(pickAccount)
  // Another expense mode has its own accounts: then it's one of them.
  const chosen = accounts.find((a) => a.account.id === typedAccount) ?? accounts.find((a) => a.account.id === pickAccount())
  const account = chosen?.account.id ?? ''

  const total = one ? (amount ?? 0) : round(lines.reduce((n, l) => n + l.amount, 0))
  const [early, setEarly] = useState(true)
  const counted = chosen && takesOff(chosen, date, early, today) ? total : 0
  const ok = !one || total > 0
  const changes = one ? [name.trim() && name.trim() !== start.name ? 'name' : '', ok && amount !== start.amount ? 'price' : ''].filter(Boolean) : []

  // Nothing left to pay for (e.g. marked from another device meanwhile): nothing to ask.
  const empty = !lines.length
  useEffect(() => void (empty && close()), [empty, close])
  if (empty) return null

  function save() {
    if (!ok) {
      amountBox.current?.querySelector('input')?.focus()
      return toast.error('Type how much was spent.')
    }
    close()
    if (account && !auto) remember(account)
    spend(
      lines.map((l) => l.id),
      {
        date,
        book,
        place,
        notes: notesOpen ? notes.trim() : '',
        category: category === NEW_WANTS.id ? makeWants() : category,
        ...(account ? { account } : {}),
        takeOff: early,
        // Only what was typed differently: the item keeps the rest exactly as it is.
        ...(changes.includes('name') ? { name } : {}),
        ...(changes.includes('price') ? { amount: amount! } : {}),
      },
      one ? `“${name.trim() || one.name}”` : what,
    )
  }

  return (
    <>
      <Modal
        title={one ? 'Mark as spent' : `Mark ${plural(lines.length)} as spent`}
        subtitle={`Goes to Expenses · ${longDate(date)}`}
        onClose={close}
        width="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button onClick={close} className="h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white sm:h-10">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!ok}
              autoFocus
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:shadow-none sm:h-10"
            >
              <Check className="h-4 w-4" strokeWidth={2.75} /> Mark spent
              {total > 0 && <span className="tabular-nums opacity-80">· {f(total, true)}</span>}
            </button>
          </div>
        }
      >
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_19rem] sm:gap-6" onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && save()}>
          <div className="min-w-0 space-y-5">
            {one ? (
              <Section label="How much" required>
                <div ref={amountBox}>
                  <MoneyInput value={amount} nullable onChange={setAmount} size="md" placeholder="0" ariaLabel="Amount spent" />
                </div>
              </Section>
            ) : (
              <PaidLines lines={lines} />
            )}

            <WhenRow date={date} setDate={setDate} marks={marks} extra={extra} />

            {one && (
              <div>
                <NameField name={name} setName={setName} category={category} setCategory={setCategory} amount={amount} setAmount={setAmount} place={place} setPlace={setPlace} />
                {changes.length > 0 && (
                  <p className="animate-fade mt-2 flex items-center gap-1.5 text-xs text-indigo-200/90">
                    <Link2 className="h-3.5 w-3.5 shrink-0" /> The new {changes.join(' and ')} will show on the item too.
                  </p>
                )}
              </div>
            )}

            {!auto && <BookPicker book={book} setBook={setBook} />}

            {!auto && accounts.length > 1 && (
              <Section label="Paid with" required>
                <AccountPicker accounts={accounts.map((a) => a.account)} balance={Object.fromEntries(accounts.map((a) => [a.account.id, a.balance]))} value={account} onChange={setAccount} />
              </Section>
            )}

            <CategoryField category={category} setCategory={setCategory} name={name} setName={setName} onEdit={() => setSettings('categories')} offer={wantsCat ? undefined : NEW_WANTS} />

            <PlaceField place={place} setPlace={setPlace} onEdit={() => setSettings('places')} />

            <NotesField notes={notes} setNotes={setNotes} open={notesOpen} setOpen={setNotesOpen} />

            {chosen && isEarly(chosen, date) && <LateSwitch sets={[{ name: chosen.account.name, date: chosen.set.date }]} on={early} onChange={setEarly} />}

            {chosen && total > 0 && <AfterPaying account={chosen} counted={counted} total={total} />}
          </div>

          <WhenSide date={date} setDate={setDate} marks={marks} extra={extra} />
        </div>
      </Modal>
      {settings && <ExpenseSettings tab={settings} onClose={() => setSettings(null)} />}
    </>
  )
}
