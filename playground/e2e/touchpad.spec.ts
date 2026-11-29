/**
 * Touchpad e2e: the two-finger scroll and high-frequency pointer paths.
 *
 * A trackpad delivers a two-finger scroll as wheel events carrying both
 * deltaX and deltaY, and coalesces several pointer positions into one
 * pointermove. Both used to be dropped: horizontal scrolling did nothing
 * and a fast stroke lost every sample but the last.
 */
import type { Page } from '@playwright/test'

import {
  at,
  canvasBox,
  drag,
  openEditor,
  pickFill,
  pickTool,
  scene,
  settleFrames,
  staticInkCentroid,
  test,
} from './helpers'
import { expect } from './helpers'

/** Dispatch a wheel event on the canvas host, as a trackpad would. */
async function wheel(
  page: Page,
  box: { x: number; y: number },
  init: { deltaX?: number; deltaY?: number; shiftKey?: boolean; ctrlKey?: boolean },
): Promise<void> {
  await page.evaluate(
    ({ x, y, init }) => {
      const host = document.querySelector('.opendraw-canvas')
      if (!(host instanceof HTMLElement)) {
        throw new Error('opendraw canvas missing')
      }
      host.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          ...init,
        }),
      )
    },
    { x: box.x + 640, y: box.y + 320, init },
  )
}

test('a horizontal two-finger scroll pans the canvas', async ({ page }) => {
  await openEditor(page)
  const box = await canvasBox(page)
  await pickTool(page, 'Rectangle (2)')
  await pickFill(page)
  await drag(page, at(box, 300, 180), at(box, 340, 220))
  await settleFrames(page)

  const before = await staticInkCentroid(page, 240, 120, 160, 160)
  expect(before?.count, 'rectangle rendered').toBeGreaterThan(400)

  // deltaX only: the gesture a sideways two-finger scroll produces.
  await wheel(page, box, { deltaX: 120 })
  await settleFrames(page)

  const after = await staticInkCentroid(page, 120, 120, 160, 160)
  expect(after?.count, 'rectangle still on screen').toBeGreaterThan(400)
  expect(after!.x).toBeCloseTo(before!.x - 120, 0)
})

test('shift+wheel pans horizontally, including a Mac deltaX-only gesture', async ({ page }) => {
  await openEditor(page)
  const box = await canvasBox(page)
  await pickTool(page, 'Rectangle (2)')
  await pickFill(page)
  await drag(page, at(box, 300, 180), at(box, 340, 220))
  await settleFrames(page)

  const before = await staticInkCentroid(page, 240, 120, 160, 160)
  expect(before?.count, 'rectangle rendered').toBeGreaterThan(400)

  // Shift maps a vertical wheel to horizontal panning.
  await wheel(page, box, { deltaY: 120, shiftKey: true })
  await settleFrames(page)
  const afterVertical = await staticInkCentroid(page, 120, 120, 160, 160)
  expect(afterVertical?.count, 'rectangle still on screen').toBeGreaterThan(400)
  expect(afterVertical!.x).toBeCloseTo(before!.x - 120, 0)

  // On a Mac trackpad the same gesture often arrives as deltaX alone.
  await wheel(page, box, { deltaX: 120, shiftKey: true })
  await settleFrames(page)
  const afterHorizontal = await staticInkCentroid(page, 0, 120, 160, 160)
  expect(afterHorizontal?.count, 'rectangle still on screen').toBeGreaterThan(400)
  expect(afterHorizontal!.x).toBeCloseTo(before!.x - 240, 0)
})

test('a coalesced pointermove keeps every freedraw sample', async ({ page }) => {
  await openEditor(page)
  await pickTool(page, 'Freedraw (P)')

  await page.evaluate(() => {
    const host = document.querySelector('.opendraw-canvas')
    if (!(host instanceof HTMLElement)) {
      throw new Error('opendraw canvas missing')
    }
    const rect = host.getBoundingClientRect()
    const pointer = (type: string, x: number, y: number, buttons: number): PointerEvent =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + x,
        clientY: rect.top + y,
        button: 0,
        buttons,
        pointerId: 7,
        pointerType: 'mouse',
        isPrimary: true,
        pressure: 0.5,
      })

    host.dispatchEvent(pointer('pointerdown', 200, 300, 1))
    // One dispatched move carrying three coalesced samples, the shape a
    // fast trackpad stroke produces between two animation frames.
    const batch = [
      pointer('pointermove', 210, 300, 1),
      pointer('pointermove', 220, 300, 1),
      pointer('pointermove', 230, 300, 1),
    ]
    const move = pointer('pointermove', 230, 300, 1)
    Object.defineProperty(move, 'getCoalescedEvents', { value: () => batch })
    host.dispatchEvent(move)
    host.dispatchEvent(pointer('pointerup', 230, 300, 0))
  })
  await settleFrames(page)

  const stroke = (await scene(page)).elements[0]!
  expect(stroke.type).toBe('freedraw')
  const points = stroke.points as unknown as Array<[number, number, number]>
  expect(points).toHaveLength(4)
  expect(points.map((point) => point[0])).toEqual([0, 10, 20, 30])
  expect(points.every((point) => point[1] === 0)).toBe(true)
})
