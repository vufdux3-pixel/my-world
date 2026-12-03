export type Category = {
  id: string
  name: string
  color: string
}

export type Photo = {
  id: string
  name: string
  caption: string
  createdAt: string
  mimeType: string
}

export type Model3D = {
  id: string
  name: string
  createdAt: string
  mimeType: string
  size: number
}

export type PlaceReview = {
  username: string
  rating?: 1 | 2 | 3 | 4 | 5
  memory: string
  updatedAt: string
}

export type Place = {
  id: string
  name: string
  description: string
  latitude: number
  longitude: number
  categoryId: string
  visitedAt?: string
  favorite?: boolean
  rating?: 1 | 2 | 3 | 4 | 5
  createdAt: string
  updatedAt: string
  photos: Photo[]
  models: Model3D[]
  reviews?: Record<string, PlaceReview>
  discovery?: {
    source: 'OpenStreetMap'
    sourceId: string
    sourceUrl: string
    accessStatus: 'public-tagged' | 'verify-before-visit'
  }
}
