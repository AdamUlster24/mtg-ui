import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { clickVisible, enterDeck, openSeat, snap, uniqueName, type Seat } from '../../helpers'
import { PLAY_SERVER, ROOT } from '../../servers'

const deck = (name: string) => readFileSync(path.join(ROOT, 'e2e', 'decks', name + '.txt'), 'utf8')
const editor = (seat: Seat, bot: number) => seat.page.getByRole('region', { name: `Computer ${bot}`, exact: true })

async function propose(seat: Seat, bot: number, list: string, editing = false) {
  const card = editor(seat, bot)
  await card.getByRole('button', { name: editing ? 'Edit deck' : 'Add deck' }).click()
  await card.getByLabel('Commander decklist').fill(list)
  await card.getByRole('button', { name: 'Submit deck' }).click()
  await expect(card).toContainText(`Submitted by ${seat.name}`)
}

async function commandError(seat: Seat, command: string, args = {}) {
  return seat.page.evaluate(async ({ command, args }) => {
    const state = (window as any).mtgui.store.getState()
    try {
      await state.request(command, { ...args, tableId: state.table.id })
      return 'accepted'
    } catch (e) {
      return (e as Error).message
    }
  }, { command, args })
}

test('two humans can start a Commander pod with two XMage players', async ({ browser }) => {
  test.setTimeout(180_000)
  const host = await openSeat(browser, PLAY_SERVER, uniqueName('host'))
  const guest = await openSeat(browser, PLAY_SERVER, uniqueName('guest'))
  const humans = [host, guest]
  try {
    for (const seat of humans) await enterDeck(seat, deck('soldiers'))
    await host.page.getByLabel('Table format').selectOption('bots')
    await host.page.getByRole('button', { name: 'Create table' }).click()
    await expect(host.page.locator('.seat.taken')).toHaveCount(1)
    const start = host.page.getByRole('button', { name: 'Start game' })
    await expect(start).toBeDisabled()
    await propose(host, 1, deck('elves'))
    await propose(host, 2, deck('elves'))
    expect(await commandError(host, 'approveBotDeck', { bot: 0, revision: 1 })).toContain('other player')
    await guest.page.locator('.table-row', { hasText: host.name }).getByRole('button', { name: 'Join' }).click()
    const first = editor(guest, 1)
    await expect(first.locator('pre')).toHaveText(deck('elves'))
    expect(await commandError(host, 'startMatch')).toContain('approval')
    await first.getByRole('button', { name: 'Approve deck' }).click()
    await editor(guest, 2).getByRole('button', { name: 'Approve deck' }).click()
    await expect(start).toBeEnabled()

    // The guest can also build a deck. Replacing an approved version invalidates its signatures.
    await propose(guest, 1, deck('goblins'), true)
    await expect(start).toBeDisabled()
    expect(await commandError(host, 'approveBotDeck', { bot: 0, revision: 1 })).toContain('changed')
    await host.page.reload()
    const changed = editor(host, 1)
    await expect(changed.locator('pre')).toHaveText(deck('goblins'))
    expect(await commandError(host, 'submitBotDeck', { bot: 0, revision: 2, deck: 'Commander\n1 Marwyn, the Nurturer\nDeck\n3 Forest' })).toMatch(/100 cards/)
    await changed.getByRole('button', { name: 'Approve deck' }).click()
    await start.click()

    for (const seat of humans) {
      await expect(seat.page.locator('.player-panel')).toHaveCount(4)
      await expect(seat.page.locator('.pod-seat')).toHaveCount(3)
      const bots = (await snap(seat)).game.players.filter((p: any) => !p.human)
      expect(bots.map((p: any) => p.name).sort()).toEqual(['Computer 1', 'Computer 2'])
      for (const [name, commander] of [['Computer 1', 'Krenko, Mob Boss'], ['Computer 2', 'Marwyn, the Nurturer']]) {
        await expect(seat.page.locator('.player-panel', { hasText: name }).locator('.command-zone .card')).toHaveAttribute('data-name', commander)
      }
      const graveyard = seat.page.getByRole('region', { name: 'Computer 2' }).getByTitle(/^Graveyard/)
      await graveyard.click()
      await expect(seat.page.locator('.modal')).toContainText("Computer 2's graveyard")
      await seat.page.locator('.modal header button').click()
    }

    // Keep both hands and pass until both server-side bots have developed their own boards.
    await expect.poll(async () => {
      for (const seat of humans) {
        const s = await snap(seat)
        if (s.answering || !s.prompt) continue
        const message = s.prompt.data.message ?? ''
        if (s.prompt.method === 'GAME_TARGET' && /starting player/i.test(message)) {
          await seat.page.locator('.pod-seat', { hasText: 'Computer 2' }).locator('.life-orb').click()
        } else if (s.prompt.method === 'GAME_ASK' && /mulligan/i.test(message)) {
          await seat.page.getByRole('button', { name: /^Keep/ }).click()
        } else if (s.prompt.method === 'GAME_SELECT') {
          await seat.page.keyboard.press('F2')
        } else if (s.prompt.method === 'GAME_TARGET' && /discard/i.test(message)) {
          await clickVisible(seat, seat.page.locator('.hand .mark-target').last())
        }
      }
      const bots = (await snap(host)).game.players.filter((p: any) => !p.human)
      return bots.every((p: any) => p.battlefield.length > 0)
    }, { timeout: 120_000, intervals: [100] }).toBe(true)

    await guest.page.reload()
    await expect(guest.page.locator('.pod-seat')).toHaveCount(3)
    await host.page.evaluate(() => (window as any).mtgui.store.getState().action('CONCEDE'))
    await expect.poll(async () => (await snap(guest)).game.players.find((p: any) => p.name === host.name)?.hasLeft).toBe(true)
    expect((await snap(guest)).gameEnd).toBeNull()
    for (const seat of humans) expect(seat.problems).toEqual([])
  } finally {
    for (const seat of humans) {
      await seat.page.evaluate(() => {
        const s = (window as any).mtgui.store.getState()
        if (s.game && !s.gameEnd) s.action('CONCEDE')
      }).catch(() => {})
      await seat.context.close()
    }
  }
})
