import { openDB } from 'idb'
import type { Category, Place } from './types'

export const categories: Category[] = [
  { id: 'visited', name: 'Navštívená místa', color: '#2563eb' },
  { id: 'nature', name: 'Příroda', color: '#16a34a' },
  { id: 'views', name: 'Výhledy', color: '#ea580c' },
  { id: 'history', name: 'Historická místa', color: '#9333ea' },
]

const categoriesKey = 'myworld.categories'
const accountCategoriesKey = (accountId: string) => `${categoriesKey}.${accountId}`

export function loadCategories(accountId = 'guest'): Category[] {
  try {
    const stored = accountId === 'guest'
      ? localStorage.getItem(categoriesKey)
      : localStorage.getItem(accountCategoriesKey(accountId))
    return JSON.parse(stored || 'null') as Category[] || categories
  } catch {
    return categories
  }
}
export function saveCategories(items: Category[], accountId = 'guest') {
  const key = accountId === 'guest' ? categoriesKey : accountCategoriesKey(accountId)
  localStorage.setItem(key, JSON.stringify(items))
}

export type MutationOperation = 'upsert_place' | 'delete_place'
export type Mutation = {
  id: string
  operation: MutationOperation
  payload: unknown
  createdAt: string
}

const mutationsKey = (accountId: string) => accountId === 'guest' ? 'myworld.mutations' : `myworld.mutations.${accountId}`

export function loadMutations(accountId = 'guest'): Mutation[] {
  try {
    return JSON.parse(localStorage.getItem(mutationsKey(accountId)) || '[]') as Mutation[]
  } catch {
    return []
  }
}
export function saveMutations(items: Mutation[], accountId = 'guest') {
  localStorage.setItem(mutationsKey(accountId), JSON.stringify(items))
}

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

const db = () => openDB('myworld-files', 2, {
  upgrade(database) {
    if (!database.objectStoreNames.contains('files')) database.createObjectStore('files')
    if (!database.objectStoreNames.contains('exploration')) database.createObjectStore('exploration', { keyPath: 'id' })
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

export type ExplorationPoint = {
  id: string
  accountId?: string
  latitude: number
  longitude: number
  accuracy: number
  altitude: number | null
  speed: number | null
  timestamp: string
}

const explorationDb = () => openDB('myworld-files', 2, {
  upgrade(database) {
    if (!database.objectStoreNames.contains('files')) database.createObjectStore('files')
    if (!database.objectStoreNames.contains('exploration')) {
      database.createObjectStore('exploration', { keyPath: 'id' })
    }
  },
})

export async function saveExplorationPoint(point: ExplorationPoint, accountId = 'guest') {
  const database = await explorationDb()
  await database.put('exploration', { ...point, id: `${accountId}:${point.id}`, accountId })
}

export async function loadExplorationPoints(accountId = 'guest'): Promise<ExplorationPoint[]> {
  const database = await explorationDb()
  const points = await database.getAll('exploration') as ExplorationPoint[]
  return points.filter((point) => point.accountId === accountId || (accountId === 'guest' && !point.accountId))
}

export type LocalAccount = {
  id: string
  username: string
  email: string
  salt: string
  passwordHash: string
  createdAt: string
}

export type SharedMapInvite = {
  id: string
  mapId: string
  mapName: string
  invitedUsername: string
  invitedBy: string
  createdAt: string
  status: 'pending' | 'accepted'
  sharedMap: SharedMap
}

export type SharedMap = {
  id: string
  name: string
  ownerId: string
  ownerUsername: string
  memberUsernames: string[]
  places: Place[]
  createdAt: string
  updatedAt: string
}

const accountsKey = 'myworld.accounts'
const activeAccountKey = 'myworld.activeAccount'
const invitesKey = 'myworld.invites'
const sharedMapsKey = 'myworld.sharedMaps'

export function loadLocalAccounts(): LocalAccount[] {
  try {
    return JSON.parse(localStorage.getItem(accountsKey) || '[]') as LocalAccount[]
  } catch {
    return []
  }
}

export function getActiveLocalAccount(): LocalAccount | null {
  const id = localStorage.getItem(activeAccountKey)
  return loadLocalAccounts().find((account) => account.id === id) || null
}

export function setActiveLocalAccount(account: LocalAccount | null) {
  if (account) localStorage.setItem(activeAccountKey, account.id)
  else localStorage.removeItem(activeAccountKey)
}

function randomBase64(length = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return btoa(String.fromCharCode(...bytes))
}

async function passwordHash(password: string, salt: string) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt: encoder.encode(salt),
    iterations: 100000,
    hash: 'SHA-256',
  }, key, 256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}

export async function registerLocalAccount(username: string, email: string, password: string) {
  const accounts = loadLocalAccounts()
  const cleanUsername = username.trim()
  if (!cleanUsername) throw new Error('Zadejte uživatelské jméno.')
  if (accounts.length >= 5) throw new Error('Byl dosažen limit 5 uživatelských účtů.')
  if (accounts.some((account) => account.username.toLocaleLowerCase('cs') === cleanUsername.toLocaleLowerCase('cs'))) {
    throw new Error('Uživatelské jméno je již použité.')
  }
  if (accounts.some((account) => account.email.toLocaleLowerCase('cs') === email.trim().toLocaleLowerCase('cs'))) {
    throw new Error('E-mail je již použitý.')
  }
  if (password.length < 6) throw new Error('Heslo musí mít alespoň 6 znaků.')

  const account: LocalAccount = {
    id: createId(),
    username: cleanUsername,
    email: email.trim(),
    salt: randomBase64(),
    passwordHash: '',
    createdAt: new Date().toISOString(),
  }
  account.passwordHash = await passwordHash(password, account.salt)
  localStorage.setItem(accountsKey, JSON.stringify([...accounts, account]))
  setActiveLocalAccount(account)
  return account
}

export async function loginLocalAccount(identifier: string, password: string) {
  const cleanIdentifier = identifier.trim().toLocaleLowerCase('cs')
  const account = loadLocalAccounts().find((item) =>
    item.email.toLocaleLowerCase('cs') === cleanIdentifier ||
    item.username.toLocaleLowerCase('cs') === cleanIdentifier)
  if (!account) throw new Error('Účet nebyl nalezen. Zadejte e-mail nebo uživatelské jméno a ověřte, že používáte stejný prohlížeč a adresu webu jako při registraci.')
  const hash = await passwordHash(password, account.salt)
  if (hash !== account.passwordHash) throw new Error('Nesprávné heslo.')
  setActiveLocalAccount(account)
  return account
}

export function loadSharedMapInvites(): SharedMapInvite[] {
  try {
    return JSON.parse(localStorage.getItem(invitesKey) || '[]') as SharedMapInvite[]
  } catch {
    return []
  }
}

export function saveSharedMapInvites(invites: SharedMapInvite[]) {
  localStorage.setItem(invitesKey, JSON.stringify(invites))
}

export function loadSharedMaps(): SharedMap[] {
  try {
    return JSON.parse(localStorage.getItem(sharedMapsKey) || '[]') as SharedMap[]
  } catch {
    return []
  }
}

export function saveSharedMaps(maps: SharedMap[]) {
  localStorage.setItem(sharedMapsKey, JSON.stringify(maps))
}

export function placesKeyForAccount(accountId: string) {
  return `myworld.places.${accountId}`
}

export function loadPlacesForAccount(accountId: string): Place[] {
  try {
    return JSON.parse(localStorage.getItem(placesKeyForAccount(accountId)) || '[]') as Place[]
  } catch {
    return []
  }
}

export function savePlacesForAccount(accountId: string, places: Place[]) {
  localStorage.setItem(placesKeyForAccount(accountId), JSON.stringify(places))
}

export async function deleteLocalAccountData(accountId: string, username: string, fileIds: string[]) {
  const accounts = loadLocalAccounts().filter((account) => account.id !== accountId)
  localStorage.setItem(accountsKey, JSON.stringify(accounts))
  if (localStorage.getItem(activeAccountKey) === accountId) localStorage.removeItem(activeAccountKey)
  localStorage.removeItem(placesKeyForAccount(accountId))
  localStorage.removeItem(accountCategoriesKey(accountId))
  localStorage.removeItem(mutationsKey(accountId))

  const normalizedUsername = username.toLocaleLowerCase('cs')
  const nextMaps = loadSharedMaps()
    .filter((map) => map.ownerId !== accountId)
    .map((map) => ({
      ...map,
      memberUsernames: map.memberUsernames.filter((member) => member.toLocaleLowerCase('cs') !== normalizedUsername),
    }))
  saveSharedMaps(nextMaps)
  saveSharedMapInvites(loadSharedMapInvites().filter((invite) =>
    invite.invitedUsername.toLocaleLowerCase('cs') !== normalizedUsername
    && invite.invitedBy.toLocaleLowerCase('cs') !== normalizedUsername))

  const database = await explorationDb()
  const points = await database.getAll('exploration') as ExplorationPoint[]
  const transaction = database.transaction(['exploration', 'files'], 'readwrite')
  await Promise.all([
    ...points
      .filter((point) => point.accountId === accountId)
      .map((point) => transaction.objectStore('exploration').delete(point.id)),
    ...fileIds.map((fileId) => transaction.objectStore('files').delete(fileId)),
  ])
  await transaction.done
}
