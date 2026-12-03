import type { Category, Place } from '../types'
import type { ExplorationPoint, SharedMap, SharedMapInvite } from '../store'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()
const apiBaseUrl = (
  import.meta.env.VITE_MYWORLD_API_URL || 'https://myworld-account-api.vufdux.workers.dev'
).replace(/\/+$/, '')
const recoveryAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
let sessionToken = ''
let activeKey: CryptoKey | null = null
let activeUsername = ''

export type CloudAccount = {
  id: string
  username: string
  email: string
}

export type OnlinePlaceSuggestion = {
  id: string
  name: string
  detail: string
  latitude: number
  longitude: number
  sourceUrl: string
  accessStatus: 'public-tagged' | 'verify-before-visit'
}

export type EncryptedVault = {
  version: 1
  username: string
  email: string
  places: Place[]
  categories: Category[]
  settings: Record<string, unknown>
  explorationPoints: ExplorationPoint[]
  sharedMaps: SharedMap[]
  mapInvites: SharedMapInvite[]
}

type KeyEnvelope = {
  version: 1
  passwordSalt: string
  passwordWrappedKey: string
  recoverySalt: string
  recoveryWrappedKey: string
}

type ApiResult<T> = T & { error?: string }

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function randomBytes(length: number) {
  return crypto.getRandomValues(new Uint8Array(new ArrayBuffer(length)))
}

function recoveryCode() {
  return Array.from(randomBytes(24), (byte) => recoveryAlphabet[byte % recoveryAlphabet.length])
    .join('')
    .match(/.{1,6}/g)?.join('-') || ''
}

function normalizeRecoveryCode(value: string) {
  return value.replaceAll('-', '').replace(/\s/g, '').toUpperCase()
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!apiBaseUrl) throw new Error('Přihlašovací služba ještě není nakonfigurovaná.')
  const response = await fetch(`${apiBaseUrl}/api/v1${path}`, {
    ...init,
    headers: {
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  const result = await response.json() as ApiResult<T>
  if (!response.ok) throw new Error(result.error || `Požadavek selhal (${response.status}).`)
  return result
}

async function deriveWrappingKey(secret: string, salt: string) {
  const material = await crypto.subtle.importKey('raw', textEncoder.encode(secret), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({
    name: 'PBKDF2',
    salt: base64ToBytes(salt),
    iterations: 600000,
    hash: 'SHA-256',
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function wrapKey(key: CryptoKey, wrappingKey: CryptoKey) {
  const raw = await crypto.subtle.exportKey('raw', key)
  const iv = randomBytes(12)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, raw)
  return JSON.stringify({ iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) })
}

async function unwrapKey(value: string, wrappingKey: CryptoKey) {
  const wrapped = JSON.parse(value) as { iv: string; ciphertext: string }
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(wrapped.iv) },
    wrappingKey,
    base64ToBytes(wrapped.ciphertext),
  )
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function encryptValue(value: unknown, key: CryptoKey) {
  const iv = randomBytes(12)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(JSON.stringify(value)),
  )
  return JSON.stringify({ version: 1, iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) })
}

async function decryptValue<T>(value: string, key: CryptoKey): Promise<T> {
  const envelope = JSON.parse(value) as { version: number; iv: string; ciphertext: string }
  if (envelope.version !== 1 || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') {
    throw new Error('Šifrovaný soubor má neplatný formát.')
  }
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) },
    key,
    base64ToBytes(envelope.ciphertext),
  )
  return JSON.parse(textDecoder.decode(plaintext)) as T
}

async function passwordVerifier(secret: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(secret), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt,
    iterations: 90000,
    hash: 'SHA-256',
  }, key, 256)
  return bytesToBase64(new Uint8Array(bits))
}

function createEmptyVault(username: string, email: string): EncryptedVault {
  return {
    version: 1,
    username,
    email: email.trim().toLocaleLowerCase('cs'),
    places: [],
    categories: [
      { id: 'visited', name: 'Navštívená místa', color: '#2563eb' },
      { id: 'nature', name: 'Příroda', color: '#16a34a' },
      { id: 'views', name: 'Výhledy', color: '#ea580c' },
      { id: 'history', name: 'Historická místa', color: '#9333ea' },
    ],
    settings: {
      theme: 'system',
      accent: 'forest',
      panelWidth: 'standard',
      markerSize: 'medium',
      mapStyle: 'scratch',
      reducedMotion: false,
      showPlaceCount: true,
      keepScreenOn: true,
    },
    explorationPoints: [],
    sharedMaps: [],
    mapInvites: [],
  }
}

async function loadAccountKey(password: string, recoveryCodeValue?: string) {
  const { envelope } = await request<{ envelope: KeyEnvelope }>('/key')
  if (envelope.version !== 1) throw new Error('Klíč účtu má nepodporovaný formát.')
  try {
    const secret = recoveryCodeValue ? normalizeRecoveryCode(recoveryCodeValue) : password
    const salt = recoveryCodeValue ? envelope.recoverySalt : envelope.passwordSalt
    const wrapped = recoveryCodeValue ? envelope.recoveryWrappedKey : envelope.passwordWrappedKey
    return await unwrapKey(wrapped, await deriveWrappingKey(secret, salt))
  } catch {
    throw new Error(recoveryCodeValue ? 'Obnovovací kód je nesprávný.' : 'Heslo je nesprávné nebo účet nelze odemknout.')
  }
}

export async function registerEmailAccount(username: string, email: string, password: string) {
  if (username.trim().length < 2 || username.trim().length > 24) throw new Error('Uživatelské jméno musí mít 2 až 24 znaků.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('Zadejte platný e-mail.')
  if (password.length < 12 || password.length > 256) throw new Error('Heslo musí mít alespoň 12 znaků.')

  const recSalt = randomBytes(16)
  const code = recoveryCode()
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  const passwordSalt = randomBytes(16)
  const passwordSaltBase64 = bytesToBase64(passwordSalt)
  const passwordWrapKey = await deriveWrappingKey(password, passwordSaltBase64)
  const recoveryWrapKey = await deriveWrappingKey(code, bytesToBase64(recSalt))
  const keyEnvelope: KeyEnvelope = {
    version: 1,
    passwordSalt: passwordSaltBase64,
    passwordWrappedKey: await wrapKey(key, passwordWrapKey),
    recoverySalt: bytesToBase64(recSalt),
    recoveryWrappedKey: await wrapKey(key, recoveryWrapKey),
  }
  const vault = createEmptyVault(username.trim(), email)
  const ciphertext = await encryptValue(vault, key)
  const { account: serverAccount, session } = await request<{
    account: Omit<CloudAccount, 'username'>
    session: string
  }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: username.trim(),
      email: email.trim(),
      password,
      recoverySalt: bytesToBase64(recSalt),
      recoveryVerifier: await passwordVerifier(normalizeRecoveryCode(code), recSalt),
      envelope: keyEnvelope,
      ciphertext,
    }),
  })
  sessionToken = session
  activeKey = key
  activeUsername = username.trim()
  const account: CloudAccount = { ...serverAccount, username: activeUsername }
  return { account, vault, recoveryCode: code }
}

export async function loginEmailAccount(email: string, password: string) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('Zadejte platný e-mail.')
  if (password.length < 12 || password.length > 256) throw new Error('Heslo musí mít alespoň 12 znaků.')
  const { account: serverAccount, session } = await request<{ account: Omit<CloudAccount, 'username'>; session: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  })
  sessionToken = session
  activeKey = await loadAccountKey(password)
  const vault = await loadEncryptedVault()
  activeUsername = vault.username
  const account: CloudAccount = { ...serverAccount, username: vault.username }
  return { account, vault }
}

export async function resetEmailAccountPassword(email: string, recoveryCodeValue: string, newPassword: string) {
  if (newPassword.length < 12 || newPassword.length > 256) throw new Error('Nové heslo musí mít alespoň 12 znaků.')
  const { account: serverAccount, session: recoverySession } = await request<{
    account: Omit<CloudAccount, 'username'>
    session: string
  }>('/auth/recover', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), recoveryCode: normalizeRecoveryCode(recoveryCodeValue) }),
  })
  sessionToken = recoverySession
  const key = await loadAccountKey('', recoveryCodeValue)
  const newPasswordSalt = randomBytes(16)
  const newPasswordWrapKey = await deriveWrappingKey(newPassword, bytesToBase64(newPasswordSalt))
  const { envelope } = await request<{ envelope: KeyEnvelope }>('/key')
  envelope.passwordSalt = bytesToBase64(newPasswordSalt)
  envelope.passwordWrappedKey = await wrapKey(key, newPasswordWrapKey)
  const { session } = await request<{ session: string }>('/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ password: newPassword, envelope }),
  })
  sessionToken = session
  activeKey = key
  const vault = await loadEncryptedVault()
  activeUsername = vault.username
  const account: CloudAccount = { ...serverAccount, username: vault.username }
  return { account, vault }
}

export async function logoutEmailAccount() {
  try {
    await request('/auth/logout', { method: 'POST', body: '{}' })
  } finally {
    sessionToken = ''
    activeKey = null
    activeUsername = ''
  }
}

export async function saveEncryptedVault(vault: EncryptedVault) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const ciphertext = await encryptValue(vault, activeKey)
  await request('/vault', { method: 'PUT', body: JSON.stringify({ ciphertext }) })
}

export async function loadEncryptedVault() {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const { ciphertext } = await request<{ ciphertext: string }>('/vault')
  return decryptValue<EncryptedVault>(ciphertext, activeKey)
}

export function isCloudSessionOpen() {
  return Boolean(sessionToken && activeKey)
}

export async function searchNearbyOnlinePlaces(latitude: number, longitude: number) {
  const query = new URLSearchParams({ lat: String(latitude), lon: String(longitude) })
  const result = await request<{ places: OnlinePlaceSuggestion[] }>(`/discover?${query}`)
  return result.places
}

export async function saveCloudFile(id: string, file: Blob) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const encrypted = await encryptValue({ type: file.type, data: bytesToBase64(new Uint8Array(await file.arrayBuffer())) }, activeKey)
  await request(`/files/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ ciphertext: encrypted }) })
}

export async function loadCloudFile(id: string) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const { ciphertext } = await request<{ ciphertext: string }>(`/files/${encodeURIComponent(id)}`)
  const value = await decryptValue<{ type: string; data: string }>(ciphertext, activeKey)
  return new Blob([base64ToBytes(value.data)], { type: value.type })
}

export async function deleteCloudFile(id: string) {
  await request(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function clearCloudSession() {
  sessionToken = ''
  activeKey = null
  activeUsername = ''
}

export async function deleteEmailAccount() {
  await request('/auth/account', { method: 'DELETE' })
  clearCloudSession()
}

export async function createSharedCalendar(calendar: SharedMap) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const id = crypto.randomUUID()
  const groupKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  const wrapped = await wrapKey(groupKey, activeKey)
  await request('/shared', {
    method: 'POST',
    body: JSON.stringify({
      id,
      ciphertext: await encryptValue({
        ...calendar,
        id,
        memberUsernames: activeUsername ? [activeUsername] : calendar.memberUsernames,
      }, groupKey),
      wrappedKey: wrapped,
    }),
  })
  return { ...calendar, id }
}

export async function inviteToSharedCalendar(id: string, email: string) {
  const { inviteCode } = await request<{ inviteCode: string }>(`/shared/${encodeURIComponent(id)}/invites`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
  const key = await loadSharedCalendarKey(id)
  return { inviteCode, rawGroupKey: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', key))) }
}

export async function acceptSharedCalendarInvite(inviteCode: string, rawGroupKey: string) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const { calendar } = await request<{ calendar: { id: string } }>(`/shared/invites/${encodeURIComponent(inviteCode)}/accept`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
  const key = await crypto.subtle.importKey('raw', base64ToBytes(rawGroupKey), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  await request(`/shared/${encodeURIComponent(calendar.id)}/key`, {
    method: 'PUT',
    body: JSON.stringify({ wrappedKey: await wrapKey(key, activeKey) }),
  })
  const sharedCalendar = await loadSharedCalendar(calendar.id)
  if (!activeUsername) throw new Error('Účet není odemčený.')
  const updatedCalendar = {
    ...sharedCalendar,
    memberUsernames: Array.from(new Set([...sharedCalendar.memberUsernames, activeUsername])),
  }
  await saveSharedCalendar(updatedCalendar)
  return updatedCalendar
}

export async function listSharedCalendars() {
  const { calendars } = await request<{ calendars: Array<{ id: string }> }>('/shared')
  return Promise.all(calendars.map(({ id }) => loadSharedCalendar(id)))
}

export async function saveSharedCalendar(calendar: SharedMap) {
  const key = await loadSharedCalendarKey(calendar.id)
  return request(`/shared/${encodeURIComponent(calendar.id)}/data`, {
    method: 'PUT',
    body: JSON.stringify({ ciphertext: await encryptValue(calendar, key) }),
  })
}

export async function loadSharedCalendar(id: string) {
  const key = await loadSharedCalendarKey(id)
  const { ciphertext } = await request<{ ciphertext: string }>(`/shared/${encodeURIComponent(id)}/data`)
  return decryptValue<SharedMap>(ciphertext, key)
}

export async function loadSharedCalendarKey(id: string) {
  if (!activeKey) throw new Error('Účet není odemčený.')
  const { wrappedKey } = await request<{ wrappedKey: string }>(`/shared/${encodeURIComponent(id)}/key`)
  return unwrapKey(wrappedKey, activeKey)
}
