import { useState } from 'react'
import type { BotDeck, TableInfo } from '../protocol/types'
import { useStore } from '../store'

interface Props {
  tableId: string
  bot: number
  deck: BotDeck
}

export function BotDeckReview({ tableId, bot, deck }: Props) {
  const { request, notify, setTable, userName } = useStore()
  const [draft, setDraft] = useState<{ text: string; revision: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const name = `Computer ${bot + 1}`
  const stale = draft !== null && draft.revision !== deck.revision

  async function save(approve: boolean) {
    setBusy(true)
    try {
      const table = await request<TableInfo>(approve ? 'approveBotDeck' : 'submitBotDeck', {
        tableId, bot, revision: draft?.revision ?? deck.revision, deck: approve ? undefined : draft?.text,
      })
      if (useStore.getState().table?.id === tableId) setTable(table)
      setDraft(null)
    } catch (error) {
      notify(name, (error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="bot-deck" aria-label={name}>
      <h3>{name}{deck.commanders && ` · ${deck.commanders}`}</h3>
      {deck.author && (
        <p className="muted">
          Submitted by {deck.author}. {deck.reviewer ? `Approved by ${deck.reviewer}.` : 'Awaiting the other player’s approval.'}
        </p>
      )}
      {deck.list && (
        <details open={!deck.reviewer && deck.author !== userName}>
          <summary>Submitted decklist</summary>
          <pre>{deck.list}</pre>
        </details>
      )}
      {draft ? (
        <>
          <label className="field">
            <span>Commander decklist</span>
            <textarea spellCheck={false} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          </label>
          {stale && <p className="muted">The submitted list changed while you were editing. Review it before submitting your draft.</p>}
          <div className="row">
            <button className="btn primary" disabled={!draft.text.trim() || busy}
              onClick={() => stale ? setDraft({ ...draft, revision: deck.revision }) : void save(false)}>
              {stale ? 'Keep draft for this revision' : 'Submit deck'}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="row">
          {deck.author && deck.author !== userName && !deck.reviewer && (
            <button className="btn primary" disabled={busy} onClick={() => void save(true)}>Approve deck</button>
          )}
          <button className="btn" disabled={busy} onClick={() => setDraft({ text: deck.list, revision: deck.revision })}>
            {deck.list ? 'Edit deck' : 'Add deck'}
          </button>
        </div>
      )}
    </section>
  )
}
