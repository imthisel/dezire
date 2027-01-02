import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, EyeOff, Link2 } from 'lucide-react'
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
 * On phones, it starts on the wallet its mode is compared with (see PlanWallet). Which account paid is always asked.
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

const HIDE_KEY = 'dz-spent-hide'

function startsHidden() {
  try {
    return localStorage.getItem(HIDE_KEY) === '1'
  } catch {
    return false
  }
}

/** The questions most people answer the same way each time. Hidden, one line still says what will happen. Remembered on this device. */
function Hideable({ summary, children }: { summary: string; children: ReactNode }) {
  const [hidden, setHidden] = useState(startsHidden)
  const toggle = useRef<HTMLButtonElement>(null)

  function change(next: boolean) {
    setHidden(next)
    try {
      localStorage.setItem(HIDE_KEY, next ? '1' : '0')
    } catch {
      // Not remembered: fine.
    }
    // The button pressed is replaced by the other one: keep the keyboard on it, and what just opened in view.
    requestAnimationFrame(() => {
      toggle.current?.focus({ preventScroll: true })
      if (!next) toggle.current?.parentElement?.parentElement?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
  }

  if (hidden)
    return (
      <button
        ref={toggle}
        type="button"
        aria-expanded={false}
        onClick={() => change(false)}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-white/[0.07] px-3 py-2 text-left text-xs text-zinc-500 transition hover:border-white/15 hover:text-zinc-300"
      >
        <span className="min-w-0 flex-1 break-words">{summary}</span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-300">
          Show <ChevronDown className="h-3.5 w-3.5" />
        </span>
      </button>
    )
  return (
    <div className="animate-fade border-t border-white/[0.07] pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-400">More options</span>
        <button
          ref={toggle}
          type="button"
          aria-expanded
          aria-label="Hide these options"
          onClick={() => change(true)}
          className="-mr-2 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200 sm:h-8"
        >
          <EyeOff className="h-3.5 w-3.5" /> Hide
        </button>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  )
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
  // Starts on the one last paid from, else one the plan follows, else the first.
  const inLink = (a: AccountState) => book === linked?.book && linked.accounts.includes(a.account.id)
  const pickAccount = () => (accounts.find((a) => a.account.id === lastPaid()) ?? accounts.find(inLink) ?? accounts[0])?.account.id ?? ''
  const [typedAccount, setAccount] = useState(pickAccount)
  // Another expense mode has its own accounts: then it's one of them.
  const chosen = accounts.find((a) => a.account.id === typedAccount) ?? accounts.find((a) => a.account.id === pickAccount())
  const account = chosen?.account.id ?? ''

  const total = one ? (amount ?? 0) : round(lines.reduce((n, l) => n + l.amount, 0))
  const [early, setEarly] = useState(true)
  const counted = chosen && takesOff(chosen, date, early, today) ? total : 0
  // The questions at the bottom, which can be hidden (see Hideable).
  const asksBook = books.length > 1
  const asksBalance = !!chosen && isEarly(chosen, date)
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
    if (account) remember(account)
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

            {accounts.length > 1 && (
              <Section label="Paid with" required>
                <AccountPicker accounts={accounts.map((a) => a.account)} balance={Object.fromEntries(accounts.map((a) => [a.account.id, a.balance]))} value={account} onChange={setAccount} />
              </Section>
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

            <CategoryField category={category} setCategory={setCategory} name={name} setName={setName} onEdit={() => setSettings('categories')} offer={wantsCat ? undefined : NEW_WANTS} />

            <PlaceField place={place} setPlace={setPlace} onEdit={() => setSettings('places')} />

            <NotesField notes={notes} setNotes={setNotes} open={notesOpen} setOpen={setNotesOpen} />

            {chosen && total > 0 && <AfterPaying account={chosen} counted={counted} total={total} />}

            {(asksBook || asksBalance) && (
              <Hideable
                summary={[asksBook && `Goes to ${books.find((b) => b.id === book)?.name ?? 'Expenses'}`, asksBalance && (early ? 'Changes the balance' : 'Balance stays the same')].filter(Boolean).join(' · ')}
              >
                <BookPicker book={book} setBook={setBook} />
                {asksBalance && <LateSwitch sets={[{ name: chosen.account.name, date: chosen.set.date }]} on={early} onChange={setEarly} />}
              </Hideable>
            )}
          </div>

          <WhenSide date={date} setDate={setDate} marks={marks} extra={extra} />
        </div>
      </Modal>
      {settings && <ExpenseSettings tab={settings} onClose={() => setSettings(null)} />}
    </>
  )
}
