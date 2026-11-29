import { openDB } from 'idb'
import type { Category, Place } from './types'

export const categories: Category[] = [
  { id: 'visited', name: 'Navštívená místa', color: '#2563eb' },
  { id: 'nature', name: 'Příroda', color: '#16a34a' },
  { id: 'views', name: 'Výhledy', color: '#ea580c' },
  { id: 'history', name: 'Historická místa', color: '#9333ea' },
]

const placesKey = 'myworld.places'

export function loadPlaces(): Place[] {
  try {
    return JSON.parse(localStorage.getItem(placesKey) || '[]') as Place[]
  } catch {
    return []
  }
}

export function savePlaces(places: Place[]) {
  localStorage.setItem(placesKey, JSON.stringify(places))
}

export function createId() {
  return crypto.randomUUID()
}

const db = () => openDB('myworld-files', 1, {
  upgrade(database) {
    database.createObjectStore('files')
  },
})

export async function saveFile(id: string, file: Blob) {
  const database = await db()
  await database.put('files', file, id)
}

export async function loadFile(id: string) {
  const database = await db()
  return (await database.get('files', id)) as Blob | undefined
}

export async function deleteFile(id: string) {
  const database = await db()
  await database.delete('files', id)
}
