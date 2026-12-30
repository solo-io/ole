// Ole: the agenda keeps up with today (#285)
import { expect, it } from 'vitest'
import { followToday, restoredAgendaDay, shiftDay } from '../src/renderer/src/agenda'

const day = (iso: string) => shiftDay(new Date(iso).getTime(), 0)
const dec23 = day('2026-12-23T09:00:00'), dec28 = day('2026-12-28T09:00:00'), dec29 = day('2026-12-29T09:00:00'), dec30 = day('2026-12-30T09:00:00')

it('opens on today when the saved view is from an earlier day, whatever day it showed', () => {
  expect(restoredAgendaDay({ selected: dec23, today: dec23 }, dec28)).toBe(dec28)
  expect(restoredAgendaDay({ selected: dec30, today: dec23 }, dec28)).toBe(dec28)
  expect(restoredAgendaDay(undefined, dec28)).toBe(dec28)
})

it('keeps a day picked by hand while it is still the same day', () => {
  expect(restoredAgendaDay({ selected: dec30, today: dec28 }, dec28)).toBe(dec30)
  expect(restoredAgendaDay({ selected: dec23, today: dec28 }, dec28)).toBe(dec23)
})

it('moves on to the new day when the date changes while it shows today, and leaves a picked day alone', () => {
  expect(followToday(dec28, dec28, dec29)).toBe(dec29)
  expect(followToday(dec30, dec28, dec29)).toBe(dec30)
  expect(followToday(dec23, dec28, dec29)).toBe(dec23)
})
