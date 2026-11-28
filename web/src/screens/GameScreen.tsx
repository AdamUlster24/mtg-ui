import { LayoutGroup } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Arrows } from '../game/Arrows'
import { Battlefield, battlefieldUnits } from '../game/Battlefield'
import { CardFace, CardView, faceDownKind, iconName } from '../game/CardView'
import { CardGrid, Modal, PromptDialog } from '../game/Dialogs'
import { Effects } from '../game/Effects'
import { InteractionContext, buildInteraction, useInteraction } from '../game/interaction'
import { LogPanel } from '../game/LogPanel'
import { animateEntrances, flyIn, playedFromHand, wasVisible } from '../game/motion'
import { PhaseTrack } from '../game/PhaseTrack'
import { PlayerPanel } from '../game/PlayerPanel'
import { PromptBar } from '../game/PromptBar'
import { ManaCost, RichText, plain } from '../game/text'
import { HintsPanel, Tray } from '../game/Tray'
import type { Card, CardHalf, GameView, Player } from '../protocol/types'
import { useStore } from '../store'
import { SettingsPanel } from './SettingsPanel'

type Zone = { title: string; playerId: string; zone: 'graveyard' | 'exile' | 'sideboard' }

function Hand({ cards, playerId }: { cards: Card[]; playerId: string }) {
  const mid = (cards.length - 1) / 2
  // a gentle fan; the fuller the hand, the flatter, so that it never leans into its neighbours
  const turn = Math.min(2.6, 14 / Math.max(1, cards.length))
  const fan = (i: number) => ({
    ['--rot' as string]: `${(i - mid) * turn}deg`,
    ['--drop' as string]: `${mid ? ((i - mid) / mid) ** 2 * 6 : 0}px`,
  })
  const { click } = useInteraction()
  const setPreview = useStore((s) => s.setPreview)
  return (
    <div className="hand" style={{ ['--n' as string]: cards.length }}>
      {cards.map((card, i) => (
        // the slot keeps its place while the card under the pointer rises out of it, so the pointer
        // never "falls off" the card; a click anywhere in the slot plays the card
        <div
          key={card.id}
          className="hand-slot"
          style={fan(i)}
          onClick={() => click(card.id)}
          onMouseEnter={() => setPreview(card)}
          onMouseLeave={() => setPreview(null)}
        >
          <CardView card={card} className="in-hand" enterFrom={`[data-pile="library-${playerId}"]`} />
        </div>
      ))}
    </div>
  )
}

function OpponentHand({ count, playerId }: { count: number; playerId: string }) {
  const shown = Math.min(count, 12)
  const mid = (shown - 1) / 2
  const root = useRef<HTMLDivElement>(null)
  const before = useRef(shown)
  // cards the opponent draws come from their library
  useLayoutEffect(() => {
    const backs = Array.from(root.current?.children ?? []) as HTMLElement[]
    if (animateEntrances()) {
      const library = document.querySelector(`[data-pile="library-${playerId}"]`)
      backs.slice(before.current).forEach((el, i) => flyIn(el, library, i * 60))
    }
    before.current = shown
  }, [shown, playerId])
  return (
    <div className="opp-hand" data-hand={playerId} title={`${count} cards in hand`} ref={root}>
      {Array.from({ length: shown }, (_, i) => (
        <div key={i} className="opp-card" style={{ ['--o' as string]: i - mid }}>
          <div className="card-back mini" />
        </div>
      ))}
    </div>
  )
}

function Stack({ cards, opponents }: { cards: Card[]; opponents: Player[] }) {
  if (cards.length === 0) return null
  // abilities come out of their source; spells that were not in my hand come from the opponent's
  const origin = (card: Card) => {
    if (card.isAbility && card.sourceCard && wasVisible(card.sourceCard.id)) return `[data-oid="${card.sourceCard.id}"]`
    const caster = opponents.find((p) => playedFromHand(p.id) && (!card.controllerName || card.controllerName === p.name))
    return caster ? `[data-hand="${caster.id}"]` : null
  }
  return (
    <div className="stack-zone" style={{ ['--n' as string]: cards.length }} data-stack-size={cards.length}>
      <div className="stack-box">
        <div className="zone-title">Stack · {cards.length}</div>
        {/* oldest on top showing its title, the next to resolve last and in full */}
        <div className="stack-cards">
          {[...cards].reverse().map((card, i) => (
            <div key={card.id} className="stack-slot" style={{ zIndex: i + 1 }}>
              <CardView card={card} className="in-stack" enterFrom={origin(card)} />
              {i === cards.length - 1 && cards.length > 1 && <span className="stack-next">next</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Half({ half }: { half: CardHalf }) {
  return (
    <div className="pv-half">
      <div className="pv-title">
        <b>{half.name}</b>
        <ManaCost cost={half.manaCost} />
      </div>
      <div className="pv-type">
        {half.typeLine}
        {half.spellType ? ` · ${half.spellType}` : ''}
      </div>
      {half.rules.map((rule, i) => (
        <p key={i}>
          <RichText html={rule} />
        </p>
      ))}
    </div>
  )
}

function Details({ card }: { card: Card }) {
  const creature = card.types.includes('CREATURE')
  const changed = creature && card.basePower !== undefined && (String(card.basePower) !== card.power || String(card.baseToughness) !== card.toughness)
  const icons = (card.icons ?? []).filter((i) => !i.type.startsWith('SYSTEM'))
  return (
    <>
      <div className="pv-title">
        <b>{card.displayFullName || card.displayName || card.name}</b>
        <ManaCost cost={card.manaCost} />
      </div>
      <div className="pv-type">{card.typeLine}</div>
      {card.leftHalf && card.rightHalf ? (
        <>
          <Half half={card.leftHalf} />
          <Half half={card.rightHalf} />
        </>
      ) : (
        card.rules.map((rule, i) => (
          <p key={i}>
            <RichText html={rule} />
          </p>
        ))
      )}
      {creature && (
        <div className="pv-pt">
          {card.power}/{card.toughness}
          {changed ? ` (printed ${card.basePower}/${card.baseToughness})` : ''}
          {card.damage ? ` · ${card.damage} damage` : ''}
        </div>
      )}
      {!creature && (card.loyalty || card.defense) && <div className="pv-pt">{card.loyalty ? `Loyalty ${card.loyalty}` : `Defense ${card.defense}`}</div>}
      {card.counters.length > 0 && <div className="pv-type">{card.counters.map((c) => `${c.count} ${c.name}`).join(', ')}</div>}
      {icons.length > 0 && (
        <div className="pv-icons">
          {icons.map((icon, i) => (
            <span key={i}>
              {iconName(icon)}
              {icon.text ? ` ${icon.text}` : ''}
              {icon.hint ? `: ${plain(icon.hint)}` : ''}
            </span>
          ))}
        </div>
      )}
      {(card.hints?.length ?? 0) > 0 && (
        <div className="pv-hints" data-preview-hints>
          {card.hints!.map((hint, i) => (
            <p key={i}>
              <RichText html={hint} />
            </p>
          ))}
        </div>
      )}
    </>
  )
}

function Preview() {
  const card = useStore((s) => s.preview)
  if (!card) return null
  const hiddenKind = faceDownKind(card)
  // my own face-down cards: XMage tells me what they are
  const real = card.faceDown && card.original ? card.original : null
  const other = (real ?? card).secondFace
  return (
    <div className={`preview${other ? ' preview-double' : ''}`} data-preview={card.name}>
      <div className="preview-face">
        <div className="preview-card">
          <CardFace card={real ?? card} />
        </div>
        <div className="preview-text">
          {hiddenKind && <div className="pv-flag">{hiddenKind}{real ? ` · really ${real.name}` : ''}</div>}
          {card.faceDown && !real ? <div className="pv-type">A face-down card.</div> : <Details card={real ?? card} />}
          {card.mutated && card.mutateView && <div className="pv-flag">Mutated with {card.mutateView.name}</div>}
          {card.permanent && card.controlledByOwner === false && <div className="pv-flag">Owned by {card.ownerName || 'the opponent'}</div>}
        </div>
      </div>
      {other && (
        <div className="preview-face pv-other" data-preview-other={other.name}>
          <div className="preview-card"><CardFace card={other} /></div>
          <div className="preview-text">
            <small>{(card.backFace ?? card.transformed) ? 'Front side' : 'Other side'}</small>
            <Details card={other} />
          </div>
        </div>
      )}
    </div>
  )
}

/** "Krenko did 6 combat damage to bob" style notes XMage keeps on commanders, as numbers per player */
export function commanderDamage(game: GameView): { id: string; commander: string; player: string; damage: number }[] {
  const out = new Map<string, { id: string; commander: string; player: string; damage: number }>()
  for (const owner of game.players) {
    const commanders = [...owner.commandZone, ...owner.battlefield].filter((c) => c.commandKind === 'commander' || c.icons?.some((i) => i.type === 'COMMANDER'))
    for (const card of commanders) {
      // XMage can attach a modal commander's damage notes to its front face while its back is in play.
      const faces = [card, ...(card.secondFace ? [card.secondFace] : [])]
      for (const line of faces.flatMap((face) => [...face.rules, ...(face.hints ?? [])])) {
        for (const m of plain(line).matchAll(/(\d+) combat damage to (?:player )?([^.,]+)/gi)) {
          const player = m[2].trim()
          const key = `${card.id}:${player}`
          const damage = Number(m[1])
          if (damage > (out.get(key)?.damage ?? 0)) out.set(key, { id: card.id, commander: card.name, player, damage })
        }
      }
    }
  }
  return [...out.values()]
}

/** Day or night, when an effect has started the cycle (XMage reports it as a hint on daybound cards) */
function dayNight(game: GameView): 'day' | 'night' | null {
  for (const p of game.players) {
    for (const card of [...p.battlefield, ...p.commandZone]) {
      for (const hint of card.hints ?? []) {
        const m = /It's currently (day|night)/i.exec(plain(hint))
        if (m) return m[1].toLowerCase() as 'day' | 'night'
      }
    }
  }
  return null
}

export function GameScreen() {
  const game = useStore((s) => s.game)
  const prompt = useStore((s) => s.prompt)
  const answering = useStore((s) => s.answering)
  const respond = useStore((s) => s.respond)
  const gameEnd = useStore((s) => s.gameEnd)
  const leaveGame = useStore((s) => s.leaveGame)
  const prefs = useStore((s) => s.prefs)
  const savePrefs = useStore((s) => s.savePrefs)
  const showSideboardOf = useStore((s) => s.showSideboardOf)
  const clearShowSideboard = useStore((s) => s.clearShowSideboard)
  const [zone, setZone] = useState<Zone | null>(null)
  const [settings, setSettings] = useState(false)
  const [hints, setHints] = useState(false)
  const showLog = prefs.showLog
  const table = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight, tableWidth: window.innerWidth * 0.7 })
  const hasGame = !!game
  useLayoutEffect(() => {
    const measure = () => {
      const el = table.current
      if (!el) return
      // the stack floats over the right edge of the table, rows must stay clear of it
      const reserved = Math.min(window.innerHeight * 0.15, window.innerWidth * 0.104) * 1.25
      setSize({ width: window.innerWidth, height: window.innerHeight, tableWidth: el.clientWidth - reserved })
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (table.current) observer.observe(table.current)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [hasGame, showLog])

  // "animations off / fast" also applies to everything done in CSS
  useEffect(() => {
    document.body.dataset.animations = prefs.animations
  }, [prefs.animations])

  const interaction = useMemo(() => buildInteraction(prompt, answering, respond), [prompt, answering, respond])

  // the server opens the sideboard viewer on request (More > Look at my sideboard)
  useEffect(() => {
    if (showSideboardOf && game) {
      const owner = game.players.find((p) => p.id === showSideboardOf)
      if (owner) setZone({ title: `${owner.name}'s sideboard`, playerId: owner.id, zone: 'sideboard' })
      clearShowSideboard()
    }
  }, [showSideboardOf, game, clearShowSideboard])

  if (!game || game.players.length === 0) {
    return <div className="center-screen">Shuffling up…</div>
  }

  const me: Player = game.players.find((p) => p.id === game.myPlayerId) ?? game.players[0]
  const opponents = game.players.filter((p) => p.id !== me.id)
  const pod = opponents.length > 1
  const panel = (p: Player) => <PlayerPanel player={p} game={game} mine={false} onShowZone={(title, z) => setZone({ title, playerId: p.id, zone: z })} />

  // battlefield cards are as big as the height allows, and shrink when a row would not fit the width
  const units = Math.max(1, ...(pod ? [me] : game.players).map((p) => battlefieldUnits(p, game)))
  const cardHeight = Math.min(size.height * 0.14, size.width * 0.104, ((size.tableWidth - 32) / units) * 1.4) * prefs.cardScale

  const zoneCards = zone ? (game.players.find((p) => p.id === zone.playerId)?.[zone.zone] ?? []) : []
  const damage = commanderDamage(game)
  const cycle = dayNight(game)

  return (
    <InteractionContext.Provider value={interaction}>
      <LayoutGroup>
        <div className={`game ${showLog ? '' : 'log-hidden'}`}>
          <div className={pod ? 'table pod' : 'table'} ref={table} style={{ ['--bf-ch' as string]: `${Math.max(40, cardHeight)}px` }}>
            {pod ? (
              <div className="pod-opponents" aria-label="Opponents">
                {opponents.map((p) => {
                  const width = Math.max(320, size.tableWidth / opponents.length)
                  const height = Math.min(size.height * 0.115, ((width - 32) / Math.max(1, battlefieldUnits(p, game))) * 1.4)
                  return (
                    <section className="pod-seat" aria-label={p.name} key={p.id} style={{ ['--bf-ch' as string]: `${Math.max(40, height * prefs.cardScale)}px` }}>
                      {panel(p)}
                      <Battlefield player={p} game={game} mine={false} />
                    </section>
                  )
                })}
              </div>
            ) : opponents[0] && (
              <>
                <div className="strip top">
                  {panel(opponents[0])}
                  <OpponentHand count={opponents[0].handCount} playerId={opponents[0].id} />
                </div>
                <Battlefield player={opponents[0]} game={game} mine={false} />
              </>
            )}
            <PhaseTrack game={game} onOpenStops={() => setSettings(true)}>
              {cycle && (
                <span className={`day-night ${cycle}`} data-day-night={cycle} title={`It is ${cycle}`}>
                  {cycle === 'day' ? '☀ Day' : '☾ Night'}
                </span>
              )}
              {damage.map((d) => (
                <span key={d.id + d.player} className="commander-damage" data-commander-damage={d.damage} title={`Combat damage dealt by ${d.commander} to ${d.player} (21 is lethal)`}>
                  {d.commander.split(',')[0]} → {d.player}: {d.damage}/21
                </span>
              ))}
            </PhaseTrack>
            <Battlefield player={me} game={game} mine />

            <div className="strip bottom">
              <PlayerPanel player={me} game={game} mine onShowZone={(title, z) => setZone({ title, playerId: me.id, zone: z })} />
              <Hand cards={game.hand} playerId={me.id} />
              <PromptBar prompt={prompt} game={game} onSettings={() => setSettings(true)} onHints={() => setHints((v) => !v)} />
            </div>

            <Stack cards={game.stack} opponents={opponents} />
            <Tray game={game} />
            <Preview />
            <Effects game={game} />
          </div>

          <aside className="side">
            <button className="btn ghost side-toggle" onClick={() => savePrefs({ showLog: !showLog })}>
              {showLog ? 'Hide log ▸' : '◂ Log'}
            </button>
            {showLog && (hints ? <HintsPanel game={game} onClose={() => setHints(false)} /> : <LogPanel />)}
          </aside>

          <Arrows game={game} />

          {prompt && <PromptDialog prompt={prompt} />}
          {settings && <SettingsPanel onClose={() => setSettings(false)} />}
          {hints && !showLog && (
            <Modal title="Hints" wide onClose={() => setHints(false)}>
              <HintsPanel game={game} onClose={() => setHints(false)} />
            </Modal>
          )}

          {zone && (
            <Modal title={zone.title} wide onClose={() => setZone(null)}>
              <CardGrid
                cards={zoneCards}
                onPick={
                  interaction.active
                    ? (card) => {
                        interaction.click(card.id)
                        setZone(null)
                      }
                    : undefined
                }
              />
            </Modal>
          )}

          {gameEnd && (
            <Modal title={gameEnd.won ? 'Victory' : 'Defeat'}>
              <div className={`game-end ${gameEnd.won ? 'won' : 'lost'}`}>
                <p>
                  <RichText html={gameEnd.gameInfo} />
                </p>
                <p className="muted">
                  <RichText html={gameEnd.matchInfo} />
                </p>
                {gameEnd.winsNeeded > 1 && (
                  <p className="match-line" data-match-score>
                    Match: {gameEnd.wins} – {gameEnd.loses} (first to {gameEnd.winsNeeded})
                  </p>
                )}
              </div>
              <footer>
                {gameEnd.winsNeeded > 1 && (
                  <span className="muted" data-next-game>
                    If the match goes on, sideboarding opens by itself.
                  </span>
                )}
                <button className="btn primary" onClick={leaveGame}>
                  Back to lobby
                </button>
              </footer>
            </Modal>
          )}
        </div>
      </LayoutGroup>
    </InteractionContext.Provider>
  )
}
