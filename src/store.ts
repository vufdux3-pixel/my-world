import type { Category, Place } from './types'
import {
  deleteCloudFile,
  loadCloudFile,
  saveCloudFile,
} from './lib/encryptedVault'

export const categories: Category[] = [
  { id: 'visited', name: 'Navštívená místa', color: '#2563eb' },
  { id: 'nature', name: 'Příroda', color: '#16a34a' },
  { id: 'views', name: 'Výhledy', color: '#ea580c' },
  { id: 'history', name: 'Historická místa', color: '#9333ea' },
]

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

export function createId() {
  return crypto.randomUUID()
}

export async function saveFile(id: string, file: Blob) {
  await saveCloudFile(id, file)
}

export async function loadFile(id: string) {
  return loadCloudFile(id)
}

export async function deleteFile(id: string) {
  await deleteCloudFile(id)
}
