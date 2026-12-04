import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import JSZip from 'jszip'
import {
  ArrowDownWideNarrow,
  Camera,
  ChevronLeft,
  Clock3,
  Compass,
  Edit3,
  Download,
  Heart,
  LocateFixed,
  MapPin,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Cloud,
  HardDrive,
  X,
} from 'lucide-react'
import { MapView } from './components/MapView'
import {
  createId,
  deleteFile,
  categories as defaultCategories,
  loadFile,
  saveFile,
} from './store'
import type { ExplorationPoint, SharedMap, SharedMapInvite } from './store'
import {
  acceptSharedCalendarInvite,
  clearCloudSession,
  createSharedCalendar,
  deleteEmailAccount,
  inviteToSharedCalendar,
  listSharedCalendars,
  loginEmailAccount,
  registerEmailAccount,
  resetEmailAccountPassword,
  searchNearbyOnlinePlaces,
  saveSharedCalendar,
  saveEncryptedVault,
} from './lib/encryptedVault'
import type { CloudAccount, EncryptedVault, OnlinePlaceSuggestion } from './lib/encryptedVault'
import type { CSSProperties } from 'react'
import type { Category, Photo, Place } from './types'

type Panel = 'places' | 'discover' | 'timeline' | 'settings'
type MapSearchResult = {
  id: string
  name: string
  detail: string
  latitude: number
  longitude: number
  placeId?: string
}
type DiscoveryResult = OnlinePlaceSuggestion
type AppSettings = {
  theme: 'light' | 'dark' | 'system'
  accent: 'forest' | 'blue' | 'orange' | 'violet'
  panelWidth: 'compact' | 'standard' | 'wide'
  markerSize: 'small' | 'medium' | 'large'
  mapStyle: 'standard' | 'muted' | 'scratch'
  reducedMotion: boolean
  showPlaceCount: boolean
  keepScreenOn: boolean
}

const defaultSettings: AppSettings = {
  theme: 'system',
  accent: 'forest',
  panelWidth: 'standard',
  markerSize: 'medium',
  mapStyle: 'scratch',
  reducedMotion: false,
  showPlaceCount: true,
  keepScreenOn: true,
}

const accentColors = {
  forest: '#374b3a',
  blue: '#315a78',
  orange: '#9a5c37',
  violet: '#69517d',
}
const ModelViewer = lazy(() => import('./components/ModelViewer').then((module) => ({ default: module.ModelViewer })))

function loadSettings(): AppSettings {
  return defaultSettings
}

function normalizeSearchText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('cs')
}

function findLocalSearchResults(query: string, places: Place[]): MapSearchResult[] {
  const normalizedQuery = normalizeSearchText(query)
  return places
    .filter((place) => normalizeSearchText(`${place.name} ${place.description}`).includes(normalizedQuery))
    .slice(0, 4)
    .map((place) => ({
      id: `place-${place.id}`,
      name: place.name,
      detail: place.description || `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`,
      latitude: place.latitude,
      longitude: place.longitude,
      placeId: place.id,
    }))
}

function PhotoThumb({ id, name, onOpen }: { id: string; name: string; onOpen: () => void }) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    let activeUrl = ''
    void loadFile(id).then((blob) => {
      if (blob) {
        activeUrl = URL.createObjectURL(blob)
        setUrl(activeUrl)
      }
    })
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl)
    }
  }, [id])

  return (
    <button type="button" onClick={onOpen} className="photo-thumb" aria-label={name}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Camera className="h-5 w-5" />}
    </button>
  )
}

function PlaceCover({ place, color }: { place: Place; color: string }) {
  const [url, setUrl] = useState('')
  const photoId = place.photos[0]?.id

  useEffect(() => {
    let activeUrl = ''
    if (photoId) {
      void loadFile(photoId).then((blob) => {
        if (blob) {
          activeUrl = URL.createObjectURL(blob)
          setUrl(activeUrl)
        }
      })
    }
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl)
    }
  }, [photoId])

  return (
    <span className="place-cover" style={{ '--cover-color': color } as CSSProperties}>
      {url ? <img src={url} alt="" /> : <MapPin className="h-5 w-5" />}
      <span className="cover-index">{String(place.photos.length + 1).padStart(2, '0')}</span>
    </span>
  )
}

function App() {
  const [categories, setCategories] = useState<Category[]>(defaultCategories)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pendingPlace, setPendingPlace] = useState<{ latitude: number; longitude: number } | null>(null)
  const [focusCoordinates, setFocusCoordinates] = useState<{ latitude: number; longitude: number } | null>(null)
  const [panel, setPanel] = useState<Panel>('places')
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const [search, setSearch] = useState('')
  const [discoveryQuery, setDiscoveryQuery] = useState('')
  const [discoveryResults, setDiscoveryResults] = useState<DiscoveryResult[]>([])
  const [discoveryLoading, setDiscoveryLoading] = useState(false)
  const [discoveryError, setDiscoveryError] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'name' | 'rating'>('newest')
  const [photoPreview, setPhotoPreview] = useState<{ id: string; url: string } | null>(null)
  const [modelPreview, setModelPreview] = useState<{ name: string; blob: Blob } | null>(null)
  const [editingPlace, setEditingPlace] = useState<Place | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(true)
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login')
  const [authMessage, setAuthMessage] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [localAccount, setLocalAccount] = useState<CloudAccount | null>(null)
  const [sharedMaps, setSharedMaps] = useState<SharedMap[]>([])
  const [mapInvites, setMapInvites] = useState<SharedMapInvite[]>([])
  const [selectedSharedMapId, setSelectedSharedMapId] = useState<string | null>(null)
  const [places, setPlaces] = useState<Place[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [pagesReachable, setPagesReachable] = useState<boolean | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchResults, setSearchResults] = useState<MapSearchResult[]>([])
  const [searchingMap, setSearchingMap] = useState(false)
  const [explorationPoints, setExplorationPoints] = useState<ExplorationPoint[]>([])
  const [trackingLocation, setTrackingLocation] = useState(false)
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null)
  const [explorationYear, setExplorationYear] = useState('all')
  const [testWalking, setTestWalking] = useState(false)
  const [testLatitude, setTestLatitude] = useState('50.0755')
  const [testLongitude, setTestLongitude] = useState('14.4378')
  const [testStepCount, setTestStepCount] = useState('28')
  const [testAltitude, setTestAltitude] = useState('250')
  const [testAltitudeChange, setTestAltitudeChange] = useState('35')
  const [testSpeed, setTestSpeed] = useState('5')
  const [appVisible, setAppVisible] = useState(!document.hidden)
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false)
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null)
  const testWalkRef = useRef<number | null>(null)
  const testWalkIndexRef = useRef(0)
  const watchPositionRef = useRef<number | null>(null)
  const inviteProcessingRef = useRef(false)
  const [settings, setSettings] = useState<AppSettings>(loadSettings)
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [cloudSyncMessage, setCloudSyncMessage] = useState('')
  const saveQueueRef = useRef(Promise.resolve())
  const sharedSaveQueueRef = useRef(Promise.resolve())
  const saveRevisionRef = useRef(0)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchCacheRef = useRef(new Map<string, MapSearchResult[]>())
  const accountStorageId = localAccount?.id ?? 'guest'
  const isGitHubPages = window.location.hostname.toLocaleLowerCase('en-US').endsWith('.github.io')

  useEffect(() => {
    if (!localAccount || inviteProcessingRef.current) return
    const url = new URL(window.location.href)
    const inviteCode = url.searchParams.get('invite')
    const rawGroupKey = new URLSearchParams(url.hash.slice(1)).get('key')
    if (!inviteCode || !rawGroupKey) return

    inviteProcessingRef.current = true
    void acceptSharedCalendarInvite(inviteCode, rawGroupKey)
      .then((sharedMap) => {
        setSharedMaps((current) => [sharedMap, ...current.filter((item) => item.id !== sharedMap.id)])
        setSelectedSharedMapId(sharedMap.id)
        url.searchParams.delete('invite')
        url.hash = ''
        window.history.replaceState(null, '', url)
      })
      .catch((error: unknown) => {
        setCloudSyncStatus('error')
        setCloudSyncMessage(error instanceof Error ? error.message : 'Pozvánku se nepodařilo přijmout.')
      })
      .finally(() => {
        inviteProcessingRef.current = false
      })
  }, [localAccount])

  const installPromptRef = useRef<Event | null>(null)

  useEffect(() => {
    return () => {
      if (watchPositionRef.current !== null) navigator.geolocation.clearWatch(watchPositionRef.current)
      if (testWalkRef.current !== null) window.clearInterval(testWalkRef.current)
    }
  }, [])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        searchInputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    const handleVisibility = () => setAppVisible(!document.hidden)
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault()
      installPromptRef.current = event
      setInstallPromptAvailable(true)
    }
    const handleAppInstalled = () => {
      installPromptRef.current = null
      setInstallPromptAvailable(false)
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const resolvedTheme = settings.theme === 'system' ? (media.matches ? 'dark' : 'light') : settings.theme
      root.dataset.theme = resolvedTheme
    }
    applyTheme()
    media.addEventListener('change', applyTheme)
    root.dataset.accent = settings.accent
    root.dataset.markerSize = settings.markerSize
    root.style.setProperty('--accent-color', accentColors[settings.accent])
    return () => media.removeEventListener('change', applyTheme)
  }, [settings])

  useEffect(() => {
    if (!localAccount) return
    const snapshot: EncryptedVault = {
      version: 1,
      username: localAccount.username,
      email: localAccount.email,
      places,
      categories,
      settings,
      explorationPoints,
      sharedMaps,
      mapInvites,
    }
    if (!online) return
    const revision = ++saveRevisionRef.current
    const timeout = window.setTimeout(() => {
      setCloudSyncStatus('saving')
      setCloudSyncMessage('')
      saveQueueRef.current = saveQueueRef.current
        .catch(() => undefined)
        .then(() => saveEncryptedVault(snapshot))
        .then(() => {
          if (revision === saveRevisionRef.current) setCloudSyncStatus('saved')
        })
        .catch((error: unknown) => {
          if (revision === saveRevisionRef.current) {
            setCloudSyncStatus('error')
            setCloudSyncMessage(error instanceof Error ? error.message : 'GitHub synchronizace se nezdařila.')
          }
        })
    }, 700)
    return () => {
      saveRevisionRef.current += 1
      window.clearTimeout(timeout)
    }
  }, [localAccount, online, places, categories, settings, explorationPoints, sharedMaps, mapInvites])

  useEffect(() => {
    let active = true
    const wakeLockNavigator = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
    }
    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release()
        wakeLockRef.current = null
      }
    }

    if (trackingLocation && appVisible && settings.keepScreenOn && wakeLockNavigator.wakeLock) {
      void wakeLockNavigator.wakeLock.request('screen')
        .then((wakeLock) => {
          if (!active) {
            void wakeLock.release()
            return
          }
          wakeLockRef.current = wakeLock
        })
        .catch(() => undefined)
    } else {
      void releaseWakeLock()
    }

    return () => {
      active = false
      void releaseWakeLock()
    }
  }, [trackingLocation, appVisible, settings.keepScreenOn])

  useEffect(() => {
    if (!trackingLocation || document.hidden || !navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (position) => setGpsAccuracy(position.coords.accuracy),
      () => undefined,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    )
  }, [appVisible, trackingLocation])

  const updateSetting = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }))
  }

  const installApp = async () => {
    const promptEvent = installPromptRef.current as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
    } | null
    if (!promptEvent) return
    try {
      await promptEvent.prompt()
      await promptEvent.userChoice
    } finally {
      installPromptRef.current = null
      setInstallPromptAvailable(false)
    }
  }

  const updatePlaces = (next: Place[]) => {
    if (selectedSharedMapId) {
      const currentMap = sharedMaps.find((map) => map.id === selectedSharedMapId)
      if (currentMap) {
        const updatedMap = { ...currentMap, places: next, updatedAt: new Date().toISOString() }
        setSharedMaps((current) => current.map((map) => map.id === updatedMap.id ? updatedMap : map))
        setCloudSyncStatus('saving')
        sharedSaveQueueRef.current = sharedSaveQueueRef.current
          .catch(() => undefined)
          .then(() => saveSharedCalendar(updatedMap))
          .then(() => setCloudSyncStatus('saved'))
          .catch((error: unknown) => {
            setCloudSyncStatus('error')
            setCloudSyncMessage(error instanceof Error ? error.message : 'Sdílený kalendář se nepodařilo uložit.')
          })
        return
      }
    }
    setPlaces(next)
  }

  useEffect(() => {
    const updateConnection = () => {
      setOnline(navigator.onLine)
      if (!navigator.onLine && localAccount) {
        setCloudSyncStatus('error')
        setCloudSyncMessage('Bez připojení se změny drží jen dočasně v paměti a při zavření stránky se mohou ztratit.')
      }
    }
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
    }
  }, [localAccount])

  useEffect(() => {
    let active = true
    const checkPagesAvailability = async () => {
      try {
        const response = await fetch(import.meta.env.BASE_URL, { method: 'HEAD', cache: 'no-store' })
        if (active) setPagesReachable(response.ok)
      } catch {
        if (active) setPagesReachable(false)
      }
    }

    void checkPagesAvailability()
    const intervalId = window.setInterval(() => void checkPagesAvailability(), 60_000)
    window.addEventListener('online', checkPagesAvailability)
    window.addEventListener('offline', checkPagesAvailability)
    return () => {
      active = false
      window.clearInterval(intervalId)
      window.removeEventListener('online', checkPagesAvailability)
      window.removeEventListener('offline', checkPagesAvailability)
    }
  }, [])

  const activeUsername = localAccount?.username.toLocaleLowerCase('cs')
  const availableSharedMaps = useMemo(() => activeUsername
    ? sharedMaps.filter((sharedMap) => sharedMap.memberUsernames.some(
      (username) => username.toLocaleLowerCase('cs') === activeUsername))
    : [], [sharedMaps, activeUsername])
  const accountInvites = useMemo(() => activeUsername
    ? mapInvites.filter((invite) => invite.invitedUsername.toLocaleLowerCase('cs') === activeUsername)
    : [], [mapInvites, activeUsername])
  const activePlaces = selectedSharedMapId
    ? availableSharedMaps.find((sharedMap) => sharedMap.id === selectedSharedMapId)?.places || places
    : places
  const selectedPlace = activePlaces.find((place) => place.id === selectedId) || null
  const selectedMemberReview = selectedSharedMapId && localAccount && selectedPlace
    ? selectedPlace.reviews?.[localAccount.id]
    : undefined
  const selectedRating = selectedSharedMapId ? selectedMemberReview?.rating : selectedPlace?.rating
  const groupReviewRatings = selectedSharedMapId && selectedPlace
    ? Object.values(selectedPlace.reviews || {})
      .map((review) => review.rating)
      .filter((rating): rating is 1 | 2 | 3 | 4 | 5 => rating !== undefined)
    : []
  const groupAverage = groupReviewRatings.length
    ? (groupReviewRatings.reduce((sum, rating) => sum + rating, 0) / groupReviewRatings.length).toFixed(1)
    : null

  const visiblePlaces = useMemo(() => {
    const needle = normalizeSearchText(search.trim())
    return activePlaces
      .filter((place) => categoryFilter === 'all' || place.categoryId === categoryFilter)
      .filter((place) => !favoritesOnly || place.favorite)
      .filter((place) => !needle
        || normalizeSearchText(place.name).includes(needle)
        || normalizeSearchText(place.description).includes(needle))
      .sort((a, b) => sortOrder === 'name'
        ? a.name.localeCompare(b.name, 'cs')
        : sortOrder === 'oldest'
          ? a.createdAt.localeCompare(b.createdAt)
          : sortOrder === 'rating'
            ? (b.rating || 0) - (a.rating || 0)
            : b.createdAt.localeCompare(a.createdAt))
  }, [activePlaces, search, categoryFilter, favoritesOnly, sortOrder])

  const onMapClick = useCallback((latitude: number, longitude: number) => {
    setPendingPlace({ latitude, longitude })
  }, [])

  const onPlaceClick = useCallback((place: Place) => {
    setSelectedId(place.id)
  }, [])

  const handleSearchChange = (value: string) => {
    setSearch(value)
    const needle = value.trim()
    if (needle.length < 2) {
      setSearchResults([])
      setSearchingMap(false)
      return
    }

    const cacheKey = normalizeSearchText(needle)
    setSearchResults(searchCacheRef.current.get(cacheKey) ?? findLocalSearchResults(needle, activePlaces))
    setSearchingMap(false)
  }

  useEffect(() => {
    const needle = search.trim()
    if (needle.length < 2) return

    const localResults = findLocalSearchResults(needle, activePlaces)

    const cacheKey = normalizeSearchText(needle)
    const cachedResults = searchCacheRef.current.get(cacheKey)
    if (cachedResults) return

    const controller = new AbortController()
    const timeout = window.setTimeout(async () => {
      setSearchingMap(true)
      setSearchResults(localResults)
      try {
        const params = new URLSearchParams({
          q: needle,
          format: 'jsonv2',
          addressdetails: '1',
          limit: '5',
          'accept-language': 'cs',
        })
        const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) return
        const data = await response.json() as Array<{ place_id: number; display_name: string; lat: string; lon: string }>
        const remoteResults = data.map((result) => ({
          id: `map-${result.place_id}`,
          name: result.display_name.split(',')[0],
          detail: result.display_name,
          latitude: Number(result.lat),
          longitude: Number(result.lon),
        }))
        setSearchResults(() => {
          const combined = [...localResults, ...remoteResults]
          const seen = new Set<string>()
          const nextResults = combined.filter((result) => {
            const key = `${result.name.toLocaleLowerCase('cs')}-${result.latitude.toFixed(3)}-${result.longitude.toFixed(3)}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
          }).slice(0, 8)
          searchCacheRef.current.set(cacheKey, nextResults)
          if (searchCacheRef.current.size > 30) {
            const oldestKey = searchCacheRef.current.keys().next().value
            if (oldestKey) searchCacheRef.current.delete(oldestKey)
          }
          return nextResults
        })
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setSearchResults(localResults)
        }
      } finally {
        if (!controller.signal.aborted) setSearchingMap(false)
      }
    }, 350)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [search, activePlaces])

  const toggleFavorite = (placeId: string) => {
    updatePlaces(activePlaces.map((place) => place.id === placeId
      ? { ...place, favorite: !place.favorite, updatedAt: new Date().toISOString() }
      : place))
  }

  const setPlaceRating = (placeId: string, rating: 1 | 2 | 3 | 4 | 5) => {
    if (selectedSharedMapId && localAccount) {
      updatePlaces(activePlaces.map((place) => {
        if (place.id !== placeId) return place
        const previousReview = place.reviews?.[localAccount.id]
        const nextReview = {
          username: localAccount.username,
          rating: previousReview?.rating === rating ? undefined : rating,
          memory: previousReview?.memory || '',
          updatedAt: new Date().toISOString(),
        }
        return { ...place, reviews: { ...place.reviews, [localAccount.id]: nextReview }, updatedAt: nextReview.updatedAt }
      }))
      return
    }
    updatePlaces(activePlaces.map((place) => place.id === placeId
      ? { ...place, rating: place.rating === rating ? undefined : rating, updatedAt: new Date().toISOString() }
      : place))
  }

  const saveMemberMemory = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedPlace || !selectedSharedMapId || !localAccount) return
    const form = new FormData(event.currentTarget)
    const memory = String(form.get('memory') || '').trim()
    const now = new Date().toISOString()
    updatePlaces(activePlaces.map((place) => {
      if (place.id !== selectedPlace.id) return place
      const currentReviews = { ...place.reviews }
      const previousReview = currentReviews[localAccount.id]
      if (!memory && !previousReview?.rating) {
        delete currentReviews[localAccount.id]
        return { ...place, reviews: currentReviews, updatedAt: now }
      }
      currentReviews[localAccount.id] = {
        username: localAccount.username,
        rating: previousReview?.rating,
        memory,
        updatedAt: now,
      }
      return { ...place, reviews: currentReviews, updatedAt: now }
    }))
  }

  const searchDiscoveries = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const query = discoveryQuery.trim()
    if (query.length < 2) {
      setDiscoveryError('Zadejte alespoň dvě písmena města nebo oblasti.')
      return
    }
    setDiscoveryLoading(true)
    setDiscoveryError('')
    setDiscoveryResults([])
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 30000)
    try {
      const geocodeParams = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '1',
        'accept-language': 'cs',
      })
      const geocodeResponse = await fetch(`https://nominatim.openstreetmap.org/search?${geocodeParams}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
      if (!geocodeResponse.ok) throw new Error('Lokalitu se nepodařilo vyhledat. Zkuste to za chvíli znovu.')
      const geocoded = await geocodeResponse.json() as Array<{ lat: string; lon: string; display_name: string }>
      const location = geocoded[0]
      if (!location) throw new Error('Tuto lokalitu se nepodařilo najít.')
      const latitude = Number(location.lat)
      const longitude = Number(location.lon)
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new Error('Služba vrátila neplatné souřadnice.')

      const results = (await searchNearbyOnlinePlaces(latitude, longitude))
        .filter((result, index, all) =>
          all.findIndex((item) => item.name === result.name
            && item.latitude.toFixed(4) === result.latitude.toFixed(4)
            && item.longitude.toFixed(4) === result.longitude.toFixed(4)) === index)
        .slice(0, 40)
      setDiscoveryResults(results)
      if (!results.length) setDiscoveryError(`V okolí ${location.display_name.split(',')[0]} jsme nenašli odpovídající veřejné cíle.`)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setDiscoveryError('Vyhledávání trvá příliš dlouho. Zkuste to prosím znovu.')
      } else {
        setDiscoveryError(error instanceof Error ? error.message : 'Online vyhledávání se nezdařilo.')
      }
    } finally {
      window.clearTimeout(timeoutId)
      setDiscoveryLoading(false)
    }
  }

  const saveDiscoveryResult = (result: DiscoveryResult) => {
    const existing = activePlaces.find((place) => place.discovery?.sourceId === result.id)
    if (existing) {
      setSelectedId(existing.id)
      setFocusCoordinates({ latitude: existing.latitude, longitude: existing.longitude })
      setPanel('places')
      return
    }
    const now = new Date().toISOString()
    const place: Place = {
      id: createId(),
      name: result.name,
      description: `${result.detail}. Vstup ověřte před cestou; údaje z mapy nemusí být aktuální.`,
      latitude: result.latitude,
      longitude: result.longitude,
      categoryId: 'history',
      createdAt: now,
      updatedAt: now,
      photos: [],
      models: [],
      discovery: {
        source: 'OpenStreetMap',
        sourceId: result.id,
        sourceUrl: result.sourceUrl,
        accessStatus: result.accessStatus,
      },
    }
    updatePlaces([place, ...activePlaces])
    setSelectedId(place.id)
    setFocusCoordinates({ latitude: place.latitude, longitude: place.longitude })
    setPanel('places')
  }

  const savePlace = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!pendingPlace) return
    const form = new FormData(event.currentTarget)
    const now = new Date().toISOString()
    const place: Place = {
      id: createId(),
      name: String(form.get('name') || '').trim(),
      description: String(form.get('description') || '').trim(),
      latitude: pendingPlace.latitude,
      longitude: pendingPlace.longitude,
      categoryId: String(form.get('category')),
      visitedAt: String(form.get('visitedAt') || '') || undefined,
      createdAt: now,
      updatedAt: now,
      photos: [],
      models: [],
    }
    if (!place.name) return
    updatePlaces([place, ...activePlaces])
    setPendingPlace(null)
    setSelectedId(place.id)
  }

  const saveEdits = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingPlace) return
    const form = new FormData(event.currentTarget)
    const latitude = Number(form.get('latitude'))
    const longitude = Number(form.get('longitude'))
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      alert('Zadejte platnou zeměpisnou šířku a délku.')
      return
    }
    const nextPlace: Place = {
      ...editingPlace,
      name: String(form.get('name') || '').trim(),
      description: String(form.get('description') || '').trim(),
      latitude,
      longitude,
      categoryId: String(form.get('category')),
      visitedAt: String(form.get('visitedAt') || '') || undefined,
      updatedAt: new Date().toISOString(),
    }
    if (!nextPlace.name) return
    updatePlaces(activePlaces.map((place) => place.id === nextPlace.id ? nextPlace : place))
    setEditingPlace(null)
  }

  const saveManualPlace = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const latitude = Number(form.get('latitude'))
    const longitude = Number(form.get('longitude'))
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      alert('Zadejte platnou zeměpisnou šířku a délku.')
      return
    }
    setPendingPlace({ latitude, longitude })
    setManualOpen(false)
  }

  const accountExplorationPoints = useMemo(() => explorationPoints.filter((point) =>
    point.accountId === accountStorageId || (accountStorageId === 'guest' && !point.accountId)),
  [explorationPoints, accountStorageId])

  const filteredExplorationPoints = useMemo(() =>
    explorationYear === 'all'
      ? accountExplorationPoints
      : accountExplorationPoints.filter((point) => point.timestamp.startsWith(explorationYear)),
  [accountExplorationPoints, explorationYear])

  const explorationAltitude = useMemo(() => {
    const altitudes = filteredExplorationPoints
      .map((point) => point.altitude)
      .filter((altitude): altitude is number => altitude !== null && Number.isFinite(altitude))
    return {
      current: altitudes.length ? altitudes[altitudes.length - 1] : null,
      max: altitudes.length ? Math.max(...altitudes) : null,
    }
  }, [filteredExplorationPoints])

  const explorationSpeed = useMemo(() => {
    const speeds = filteredExplorationPoints
      .map((point) => point.speed)
      .filter((speed): speed is number => speed !== null && Number.isFinite(speed))
    if (!speeds.length) return null
    return speeds[speeds.length - 1]
  }, [filteredExplorationPoints])

  const explorationDistance = useMemo(() => {
    let meters = 0
    for (let index = 1; index < filteredExplorationPoints.length; index += 1) {
      const previous = filteredExplorationPoints[index - 1]
      const current = filteredExplorationPoints[index]
      const latitudeDelta = (current.latitude - previous.latitude) * Math.PI / 180
      const longitudeDelta = (current.longitude - previous.longitude) * Math.PI / 180
      const latitudeA = previous.latitude * Math.PI / 180
      const latitudeB = current.latitude * Math.PI / 180
      const haversine = Math.sin(latitudeDelta / 2) ** 2
        + Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(longitudeDelta / 2) ** 2
      meters += 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
    }
    return meters
  }, [filteredExplorationPoints])

  const explorationYears = useMemo(() =>
    Array.from(new Set(accountExplorationPoints.map((point) => point.timestamp.slice(0, 4)))).sort().reverse(),
  [accountExplorationPoints])

  const stopTestWalk = () => {
    if (testWalkRef.current !== null) {
      window.clearInterval(testWalkRef.current)
      testWalkRef.current = null
    }
    testWalkIndexRef.current = 0
    setTestWalking(false)
  }

  const addTestWalkPoint = (step: number, total: number) => {
    const startLatitude = Number(testLatitude)
    const startLongitude = Number(testLongitude)
    const startAltitude = Number(testAltitude)
    const altitudeChange = Number(testAltitudeChange)
    const walkingSpeed = Number(testSpeed)
    if (!Number.isFinite(startLatitude) || !Number.isFinite(startLongitude)) return

    const progress = step / Math.max(total - 1, 1)
    const angle = progress * Math.PI * 2.4
    const latitude = startLatitude + Math.sin(angle) * 0.0018 * (0.4 + progress)
    const longitude = startLongitude + Math.cos(angle) * 0.0028 * (0.4 + progress)
    const altitude = Number.isFinite(startAltitude) && Number.isFinite(altitudeChange)
      ? startAltitude + Math.sin(progress * Math.PI * 3) * altitudeChange
      : null
    const speed = Number.isFinite(walkingSpeed) ? walkingSpeed / 3.6 : null
    const timestamp = new Date().toISOString()
    const point: ExplorationPoint = {
      id: createId(),
      accountId: accountStorageId,
      latitude,
      longitude,
      accuracy: 7,
      altitude,
      speed,
      timestamp,
    }

    setExplorationPoints((current) => [...current, point])
    setGpsAccuracy(7)
    setFocusCoordinates({ latitude, longitude })
  }

  const startTestWalk = () => {
    if (testWalking) {
      stopTestWalk()
      return
    }

    const startLatitude = Number(testLatitude)
    const startLongitude = Number(testLongitude)
    const total = Number(testStepCount)
    const startAltitude = Number(testAltitude)
    const altitudeChange = Number(testAltitudeChange)
    const walkingSpeed = Number(testSpeed)
    if (!Number.isFinite(startLatitude) || startLatitude < -90 || startLatitude > 90
      || !Number.isFinite(startLongitude) || startLongitude < -180 || startLongitude > 180) {
      alert('Zadejte platné souřadnice testovací chůze.')
      return
    }
    if (!Number.isInteger(total) || total < 5 || total > 100) {
      alert('Počet kroků nastavte mezi 5 a 100.')
      return
    }
    if (!Number.isFinite(startAltitude) || !Number.isFinite(altitudeChange)
      || !Number.isFinite(walkingSpeed) || walkingSpeed < 0) {
      alert('Zadejte platnou výšku, změnu výšky a rychlost.')
      return
    }

    setSettings((current) => ({ ...current, mapStyle: 'scratch' }))
    setExplorationYear('all')
    setTestWalking(true)
    testWalkIndexRef.current = 0
    setFocusCoordinates({ latitude: startLatitude, longitude: startLongitude })
    testWalkRef.current = window.setInterval(() => {
      const step = testWalkIndexRef.current
      addTestWalkPoint(step, total)
      testWalkIndexRef.current += 1
      if (testWalkIndexRef.current >= total) stopTestWalk()
    }, 650)
  }

  const locate = () => {
    if (!navigator.geolocation) {
      alert('Toto zařízení nepodporuje sledování polohy.')
      return
    }

    if (watchPositionRef.current !== null) {
      navigator.geolocation.clearWatch(watchPositionRef.current)
      watchPositionRef.current = null
      setTrackingLocation(false)
      return
    }

    watchPositionRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const coordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }
        setGpsAccuracy(position.coords.accuracy)
        setFocusCoordinates(coordinates)

        setExplorationPoints((current) => {
          const last = current[current.length - 1]
          if (last) {
            const distanceLatitude = coordinates.latitude - last.latitude
            const distanceLongitude = coordinates.longitude - last.longitude
            if (Math.sqrt(distanceLatitude ** 2 + distanceLongitude ** 2) < 0.00008) return current
          }

          const point: ExplorationPoint = {
            id: createId(),
            accountId: accountStorageId,
            latitude: coordinates.latitude,
            longitude: coordinates.longitude,
            accuracy: coordinates.accuracy,
            altitude: Number.isFinite(position.coords.altitude) ? position.coords.altitude : null,
            speed: Number.isFinite(position.coords.speed) ? position.coords.speed : null,
            timestamp: new Date(position.timestamp).toISOString(),
          }
          return [...current, point]
        })
      },
      (error) => {
        setTrackingLocation(false)
        if (watchPositionRef.current !== null) navigator.geolocation.clearWatch(watchPositionRef.current)
        watchPositionRef.current = null
        alert(error.code === error.PERMISSION_DENIED
          ? 'Povolte přístup k poloze, aby mohlo odhalování fungovat.'
          : 'GPS polohu se nepodařilo získat.')
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 3000 },
    )
    setTrackingLocation(true)
  }

  const deletePlace = async (id: string) => {
    if (!confirm('Opravdu chcete odstranit toto místo?')) return
    const place = activePlaces.find((item) => item.id === id)
    try {
      await Promise.all([
        ...(place?.photos.map((photo) => deleteFile(photo.id)) ?? []),
        ...(place?.models.map((model) => deleteFile(model.id)) ?? []),
      ])
    } catch (error) {
      alert(error instanceof Error ? `Přílohy se nepodařilo smazat z GitHubu: ${error.message}` : 'Přílohy se nepodařilo smazat z GitHubu.')
      return
    }
    updatePlaces(activePlaces.filter((item) => item.id !== id))
    setSelectedId(null)
  }

  const uploadPhotos = async (files: FileList | null) => {
    if (!selectedPlace || !files) return
    const photos: Photo[] = []
    try {
      for (const file of Array.from(files)) {
        if (file.size > 15 * 1024 * 1024) throw new Error('Fotografie pro bezpečné nahrání na GitHub nesmí být větší než 15 MB.')
        const id = createId()
        await saveFile(id, file)
        photos.push({
          id,
          name: file.name,
          caption: '',
          createdAt: new Date(file.lastModified || Date.now()).toISOString(),
          mimeType: file.type,
        })
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Fotografii se nepodařilo uložit.')
      return
    }
    const now = new Date().toISOString()
    updatePlaces(activePlaces.map((place) => place.id === selectedPlace.id
      ? { ...place, photos: [...place.photos, ...photos], updatedAt: now }
      : place))
  }

  const removePhoto = async (photoId: string) => {
    if (!selectedPlace) return
    try {
      await deleteFile(photoId)
    } catch (error) {
      alert(error instanceof Error ? `Fotografii se nepodařilo smazat z GitHubu: ${error.message}` : 'Fotografii se nepodařilo smazat z GitHubu.')
      return
    }
    updatePlaces(activePlaces.map((place) => place.id === selectedPlace.id
      ? { ...place, photos: place.photos.filter((photo) => photo.id !== photoId), updatedAt: new Date().toISOString() }
      : place))
  }

  const editPhotoCaption = (photoId: string) => {
    if (!selectedPlace) return
    const photo = selectedPlace.photos.find((item) => item.id === photoId)
    if (!photo) return
    const caption = prompt('Popisek fotografie', photo.caption)
    if (caption === null) return
    updatePlaces(activePlaces.map((place) => place.id === selectedPlace.id
      ? { ...place, photos: place.photos.map((item) => item.id === photoId ? { ...item, caption } : item), updatedAt: new Date().toISOString() }
      : place))
  }

  const openPhoto = async (photoId: string) => {
    const blob = await loadFile(photoId)
    if (blob) setPhotoPreview({ id: photoId, url: URL.createObjectURL(blob) })
  }

  const downloadPhoto = async (photoId: string) => {
    const photo = selectedPlace?.photos.find((item) => item.id === photoId)
    const blob = await loadFile(photoId)
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = photo?.name || `fotografie-${photoId}`
    link.click()
    URL.revokeObjectURL(url)
  }

  const uploadModel = async (file: File | undefined) => {
    if (!selectedPlace || !file) return
    if (file.size > 15 * 1024 * 1024) {
      alert('3D model pro bezpečné nahrání na GitHub nesmí být větší než 15 MB.')
      return
    }
    try {
      const id = createId()
      await saveFile(id, file)
      updatePlaces(activePlaces.map((place) => place.id === selectedPlace.id
        ? {
            ...place,
            models: [...place.models, {
              id,
              name: file.name,
              createdAt: new Date().toISOString(),
              mimeType: file.type,
              size: file.size,
            }],
            updatedAt: new Date().toISOString(),
          }
        : place))
    } catch (error) {
      alert(error instanceof Error ? error.message : '3D model se nepodařilo uložit.')
    }
  }

  const openModel = async (id: string, name: string) => {
    const blob = await loadFile(id)
    if (blob) setModelPreview({ name, blob })
  }

  const downloadModel = async (id: string, name: string) => {
    const blob = await loadFile(id)
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
  }

  const removeModel = async (id: string) => {
    if (!selectedPlace) return
    try {
      await deleteFile(id)
    } catch (error) {
      alert(error instanceof Error ? `3D model se nepodařilo smazat z GitHubu: ${error.message}` : '3D model se nepodařilo smazat z GitHubu.')
      return
    }
    updatePlaces(activePlaces.map((place) => place.id === selectedPlace.id
      ? { ...place, models: place.models.filter((model) => model.id !== id), updatedAt: new Date().toISOString() }
      : place))
  }

  const downloadText = (name: string, text: string, mime = 'application/json') => {
    const url = URL.createObjectURL(new Blob([text], { type: mime }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
  }

  const exportGeoJson = () => {
    const geojson = {
      type: 'FeatureCollection',
      features: places.map((place) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [place.longitude, place.latitude] },
        properties: { id: place.id, name: place.name, description: place.description, categoryId: place.categoryId, visitedAt: place.visitedAt, createdAt: place.createdAt },
      })),
    }
    downloadText('myworld.geojson', JSON.stringify(geojson, null, 2), 'application/geo+json')
  }

  const exportZip = async () => {
    const zip = new JSZip()
    zip.file('places.json', JSON.stringify(places, null, 2))
    zip.file('myworld.geojson', JSON.stringify({
      type: 'FeatureCollection',
      features: places.map((place) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [place.longitude, place.latitude] },
        properties: place,
      })),
    }, null, 2))

    for (const place of places) {
      for (const photo of place.photos) {
        const blob = await loadFile(photo.id)
        if (blob) zip.file(`photos/${place.name.replace(/[^\w-]+/g, '-')}/${photo.name}`, blob)
      }
      for (const model of place.models) {
        const blob = await loadFile(model.id)
        if (blob) zip.file(`models/${place.name.replace(/[^\w-]+/g, '-')}/${model.name}`, blob)
      }
    }

    const blob = await zip.generateAsync({ type: 'blob' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'myworld-backup.zip'
    link.click()
    URL.revokeObjectURL(url)
  }

  const downloadPlace = async (place: Place) => {
    const zip = new JSZip()
    const folderName = place.name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'misto'
    const folder = zip.folder(folderName)
    if (!folder) return

    folder.file('misto.json', JSON.stringify(place, null, 2))
    folder.file('misto.geojson', JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [place.longitude, place.latitude] },
        properties: place,
      }],
    }, null, 2))

    for (const photo of place.photos) {
      const blob = await loadFile(photo.id)
      if (blob) folder.file(`fotky/${photo.name}`, blob)
    }
    for (const model of place.models) {
      const blob = await loadFile(model.id)
      if (blob) folder.file(`modely/${model.name}`, blob)
    }

    const blob = await zip.generateAsync({ type: 'blob' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${folderName}.zip`
    link.click()
    URL.revokeObjectURL(url)
  }

  const signOut = async () => {
    clearCloudSession()
    setSelectedSharedMapId(null)
    setLocalAccount(null)
    setPlaces([])
    setCategories(defaultCategories)
    setSettings(defaultSettings)
    setExplorationPoints([])
    setSharedMaps([])
    setMapInvites([])
    setCloudSyncStatus('idle')
    setCloudSyncMessage('')
    setAuthMode('login')
    setAuthMessage('')
    setAuthOpen(true)
  }

  const createSharedMap = async () => {
    if (!localAccount) {
      setAuthOpen(true)
      setAuthMessage('Nejdřív se přihlaste ke svému účtu.')
      return
    }
    const name = window.prompt('Název společné mapy', 'Naše společná mapa')
    if (!name?.trim()) return
    const now = new Date().toISOString()
    const sharedMap: SharedMap = {
      id: createId(),
      name: name.trim(),
      ownerId: localAccount.id,
      ownerUsername: localAccount.username,
      memberUsernames: [localAccount.username],
      places: places,
      createdAt: now,
      updatedAt: now,
    }
    try {
      const savedMap = await createSharedCalendar(sharedMap)
      const next = [savedMap, ...sharedMaps]
      setSharedMaps(next)
      setSelectedSharedMapId(savedMap.id)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Sdílený kalendář se nepodařilo založit.')
    }
  }

  const inviteToSharedMap = async (sharedMap: SharedMap) => {
    const email = window.prompt('E-mail již zaregistrovaného účtu, který chcete pozvat:')
    if (!email?.trim()) return
    try {
      const { inviteCode, rawGroupKey } = await inviteToSharedCalendar(sharedMap.id, email.trim())
      const inviteUrl = new URL(window.location.href)
      inviteUrl.searchParams.set('invite', inviteCode)
      inviteUrl.hash = new URLSearchParams({ key: rawGroupKey }).toString()
      try {
        await navigator.clipboard.writeText(inviteUrl.toString())
        alert('Pozvánka byla zkopírována. Pošlete ji pouze pozvanému účtu; odkaz obsahuje šifrovací klíč.')
      } catch {
        window.prompt('Zkopírujte pozvánku a pošlete ji pouze pozvanému účtu:', inviteUrl.toString())
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Pozvánku se nepodařilo vytvořit.')
    }
  }

  const acceptSharedMapInvite = (invite: SharedMapInvite) => {
    if (!localAccount) {
      setAuthOpen(true)
      setAuthMessage('Před přijetím pozvánky se přihlaste.')
      return
    }
    const map = {
      ...invite.sharedMap,
      memberUsernames: Array.from(new Set([...invite.sharedMap.memberUsernames, localAccount.username])),
      updatedAt: new Date().toISOString(),
    }
    const nextMaps = [map, ...sharedMaps.filter((item) => item.id !== map.id)]
    setSharedMaps(nextMaps)
    const nextInvites = mapInvites.map((item) =>
      item.id === invite.id ? { ...item, status: 'accepted' as const } : item)
    setMapInvites(nextInvites)
    setSelectedSharedMapId(map.id)
  }

  const declineSharedMapInvite = (inviteId: string) => {
    const next = mapInvites.filter((invite) => invite.id !== inviteId)
    setMapInvites(next)
  }

  const activateEmailAccount = (account: CloudAccount, vault: EncryptedVault) => {
    setLocalAccount(account)
    setPlaces(vault.places)
    setCategories(vault.categories)
    setSettings({ ...defaultSettings, ...vault.settings } as AppSettings)
    setExplorationPoints(vault.explorationPoints)
    setSharedMaps(vault.sharedMaps)
    setMapInvites(vault.mapInvites)
    setSelectedSharedMapId(null)
    setAuthOpen(false)
    setAuthMessage('')
    setCloudSyncStatus('idle')
    setCloudSyncMessage('')
    void listSharedCalendars()
      .then(setSharedMaps)
      .catch((error: unknown) => {
        setCloudSyncStatus('error')
        setCloudSyncMessage(error instanceof Error ? error.message : 'Sdílené kalendáře se nepodařilo načíst.')
      })
  }

  const submitAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    const username = String(form.get('username') || '').trim()
    try {
      if (!navigator.onLine) throw new Error('Pro přihlášení a synchronizaci je nutné internetové připojení.')
      if (authMode === 'register') {
        const result = await registerEmailAccount(username, email, password)
        activateEmailAccount(result.account, result.vault)
        setRecoveryCode(result.recoveryCode)
      } else if (authMode === 'reset') {
        const result = await resetEmailAccountPassword(
          email,
          String(form.get('recoveryCode') || ''),
          password,
        )
        activateEmailAccount(result.account, result.vault)
      } else {
        const result = await loginEmailAccount(email, password)
        activateEmailAccount(result.account, result.vault)
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Přihlášení se nezdařilo.')
    }
  }

  const addCategory = () => {
    const name = prompt('Název nové kategorii')
    if (!name?.trim()) return
    const next = [...categories, { id: createId(), name: name.trim(), color: '#64748b' }]
    setCategories(next)
  }

  const restoreBackup = async (file: File | undefined) => {
    if (!file) return
    if (!confirm('Obnovit zálohu? Aktuální lokální místa budou nahrazena obsahem JSON souboru.')) return
    try {
      const restored = JSON.parse(await file.text()) as Place[]
      if (!Array.isArray(restored)) throw new Error('Neplatný formát zálohy')
      updatePlaces(restored)
      alert(`Obnoveno ${restored.length} míst.`)
    } catch {
      alert('Soubor se nepodařilo načíst. Použijte JSON export MyWorld.')
    }
  }

  const deleteAccount = async () => {
    if (!localAccount) return
    if (!confirm(`Smazat účet ${localAccount.email} a jeho šifrovaná data? Tuto akci nelze vrátit.`)) return
    try {
      await deleteEmailAccount()
      await signOut()
      alert('Účet a jeho šifrovaná data byly odstraněny.')
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Účet se nepodařilo odstranit.')
    }
  }

  const authFields = () => (
    <>
      {authMode === 'register' && (
        <label className="field-label">Uživatelské jméno
          <input name="username" required minLength={2} maxLength={24} autoComplete="nickname" className="field-input" placeholder="například pepa" />
        </label>
      )}
      <label className="field-label">E-mail
        <input name="email" type="email" required autoComplete="email" className="field-input" placeholder="vas@email.cz" />
      </label>
      {authMode === 'reset' && (
        <label className="field-label">Obnovovací kód
          <input name="recoveryCode" required autoComplete="off" className="field-input" placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX" />
        </label>
      )}
      <label className="field-label">{authMode === 'reset' ? 'Nové heslo' : 'Šifrovací heslo'}
        <input name="password" type="password" required minLength={12} autoComplete={authMode === 'register' || authMode === 'reset' ? 'new-password' : 'current-password'} className="field-input" placeholder="Alespoň 12 znaků" />
      </label>
      <p className="github-auth-help">
        Heslo musí mít alespoň 12 znaků. Data se šifrují v prohlížeči a do úložiště se ukládá jen jejich šifrovaný obsah.
      </p>
    </>
  )

  if (!localAccount) {
    return (
      <main className="login-screen">
        <section className="login-card" aria-labelledby="login-title">
          <div className="login-brand">
            <span className="brand-mark"><Compass className="h-5 w-5" strokeWidth={1.7} /></span>
            <span className="brand-name">myworld<span className="brand-period">.</span></span>
          </div>
          <small className="eyebrow">OSOBNÍ CESTOVNÍ DENÍK</small>
          <h1 id="login-title">{authMode === 'register' ? 'Vytvořit účet' : authMode === 'reset' ? 'Obnovit heslo' : 'Vítejte zpět'}</h1>
          <p>{authMode === 'register' ? 'Založte si svůj šifrovaný osobní atlas.' : authMode === 'reset' ? 'Obnovte přístup pomocí uloženého obnovovacího kódu.' : 'Přihlaste se ke svému šifrovanému atlasu.'}</p>

          <form onSubmit={submitAuth} className="login-form">
            {authFields()}
            {authMessage && <p className="login-message">{authMessage}</p>}
            <button type="submit" className="primary-button w-full">
              {authMode === 'register' ? 'Vytvořit účet' : authMode === 'reset' ? 'Odeslat obnovení' : 'Přihlásit se'}
            </button>
          </form>

          <div className="login-switch">
            {authMode !== 'register' && (
              <button type="button" onClick={() => { setAuthMode('register'); setAuthMessage('') }}>Nový účet</button>
            )}
            {authMode !== 'login' && (
              <button type="button" onClick={() => { setAuthMode('login'); setAuthMessage('') }}>Už mám účet</button>
            )}
            {authMode !== 'reset' && (
              <button type="button" onClick={() => { setAuthMode('reset'); setAuthMessage('') }}>Obnovit heslo kódem</button>
            )}
          </div>
          <small className="login-limit">Přihlašovací služba neověřuje vlastnictví e-mailu. Obnovovací kód si uložte mimo tuto aplikaci.</small>
        </section>
      </main>
    )
  }

  return (
    <main
      className={`app-shell relative h-dvh w-full overflow-hidden panel-${settings.panelWidth} ${settings.reducedMotion ? 'reduce-motion' : ''} map-${settings.mapStyle}`}
      style={{ '--accent-color': accentColors[settings.accent] } as CSSProperties}
    >
      <div className="absolute inset-0">
        <MapView
          places={visiblePlaces}
          categories={categories}
          selectedId={selectedId}
          selectedPlace={selectedPlace}
          focusCoordinates={focusCoordinates}
          onMapClick={onMapClick}
          onPlaceClick={onPlaceClick}
          pendingPlace={pendingPlace}
          mapStyle={settings.mapStyle}
          markerSize={settings.markerSize}
          explorationPoints={filteredExplorationPoints}
        />
      </div>

      <header className="absolute left-3 right-3 top-3 z-20 flex items-center justify-between md:left-5 md:right-auto">
        <button type="button" onClick={() => setSidebarOpen(true)} className="panel-button flex h-12 items-center gap-2 rounded-2xl px-4 md:hidden">
          <Menu className="h-5 w-5" />
          <span className="font-semibold">MyWorld</span>
        </button>
        {settings.showPlaceCount && <div className="map-status hidden md:flex"><span className="status-live" /> VAŠE MÍSTA NA MAPĚ <span className="status-count">{places.length}</span></div>}
      </header>

      <aside className={`atlas-panel atlas-drawer absolute bottom-3 left-3 top-3 z-30 w-[calc(100%-24px)] max-w-[390px] overflow-hidden md:bottom-5 md:left-5 md:top-5 md:max-h-[calc(100%-40px)] ${sidebarOpen ? 'atlas-open' : 'atlas-closed'}`}>
        <div className="flex h-full flex-col">
          <div className="atlas-brand">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="brand-mark"><Compass className="h-5 w-5" strokeWidth={1.7} /></span>
                <span className="brand-name">myworld<span className="brand-period">.</span></span>
              </div>
              <div className="flex items-center gap-2">
                <span className="privacy-chip"><span /> SOUKROMÝ ATLAS</span>
                <button type="button" onClick={() => setSidebarOpen(false)} className="icon-button mobile-close md:hidden" aria-label="Zavřít"><X className="h-5 w-5" /></button>
              </div>
            </div>
            <div className="atlas-intro">
              <span className="eyebrow">OSOBNÍ CESTOVNÍ DENÍK</span>
              <h1>Váš svět,<br /><em>váš příběh.</em></h1>
              <p>Malé i velké okamžiky. Všechna místa, která stojí za to uchovat.</p>
            </div>
            <div className="atlas-stats">
              <div><strong>{places.length}</strong><span>uložených míst</span></div>
              <div className="stat-divider" />
              <div><strong>{places.reduce((sum, place) => sum + place.photos.length, 0)}</strong><span>fotografií</span></div>
              <div className="stat-divider" />
              <div><strong>{places.filter((place) => place.favorite).length}</strong><span>oblíbených</span></div>
            </div>
          </div>

          <div className="atlas-tabs-wrap">
            <nav className="atlas-tabs" aria-label="Hlavní nabídka">
              <button type="button" onClick={() => setPanel('places')} className={`atlas-tab ${panel === 'places' ? 'atlas-tab-active' : ''}`}><MapPin className="h-4 w-4" /><span>Místa</span></button>
              <button type="button" onClick={() => setPanel('discover')} className={`atlas-tab ${panel === 'discover' ? 'atlas-tab-active' : ''}`}><Sparkles className="h-4 w-4" /><span>Objevit</span></button>
              <button type="button" onClick={() => setPanel('timeline')} className={`atlas-tab ${panel === 'timeline' ? 'atlas-tab-active' : ''}`}><Clock3 className="h-4 w-4" /><span>Deník</span></button>
              <button type="button" onClick={() => setPanel('settings')} className={`atlas-tab ${panel === 'settings' ? 'atlas-tab-active' : ''}`}><SlidersHorizontal className="h-4 w-4" /><span>Nastavení</span></button>
            </nav>
          </div>

          {panel === 'places' && (
            <>
              <div className="px-4 pb-3">
                <div className="search-field-wrap">
                  <label className="search-field">
                    <Search className="h-4 w-4 shrink-0" />
                    <input
                      ref={searchInputRef}
                      value={search}
                      onChange={(event) => {
                        handleSearchChange(event.target.value)
                        setSearchOpen(true)
                      }}
                      onFocus={() => setSearchOpen(true)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setSearchOpen(false)
                          searchInputRef.current?.blur()
                        }
                        if (event.key === 'Enter' && searchResults[0]) {
                          event.preventDefault()
                          const result = searchResults[0]
                          if (result.placeId) setSelectedId(result.placeId)
                          setFocusCoordinates({ latitude: result.latitude, longitude: result.longitude })
                          setSearchOpen(false)
                        }
                      }}
                      placeholder="Najít místo, město nebo vzpomínku"
                      className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                    />
                    {searchingMap ? <span className="search-spinner" aria-label="Hledám" /> : <kbd>Ctrl K</kbd>}
                  </label>
                  {searchOpen && search.trim().length >= 2 && (
                    <div className="search-suggestions" role="listbox" aria-label="Návrhy hledání">
                      {searchResults.map((result) => (
                        <button
                          type="button"
                          role="option"
                          key={result.id}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            if (result.placeId) setSelectedId(result.placeId)
                            setFocusCoordinates({ latitude: result.latitude, longitude: result.longitude })
                            setSearchOpen(false)
                          }}
                        >
                          <span className="suggestion-icon"><MapPin className="h-3.5 w-3.5" /></span>
                          <span><strong>{result.name}</strong><small>{result.detail}</small></span>
                        </button>
                      ))}
                      {!searchingMap && searchResults.length === 0 && (
                        <div className="search-no-results">Žádná místa nenalezena</div>
                      )}
                    </div>
                  )}
                </div>
                <div className="atlas-filter-row">
                  <button type="button" onClick={() => setCategoryFilter('all')} className={`filter-chip ${categoryFilter === 'all' ? 'filter-chip-active' : ''}`}>Vše</button>
                  {categories.map((category) => (
                    <button key={category.id} type="button" onClick={() => setCategoryFilter(category.id)} className={`filter-chip ${categoryFilter === category.id ? 'filter-chip-active' : ''}`}>
                      <span className="h-2 w-2 rounded-full" style={{ background: category.color }} />{category.name}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-3">
                  <button type="button" onClick={() => setFavoritesOnly(!favoritesOnly)} className={`favorite-filter ${favoritesOnly ? 'favorite-filter-active' : ''}`}><Heart className="h-3.5 w-3.5" fill={favoritesOnly ? 'currentColor' : 'none'} />Oblíbená</button>
                  <label className="sort-select"><ArrowDownWideNarrow className="h-3.5 w-3.5" /><select aria-label="Řadit místa" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)}><option value="newest">Nejnovější</option><option value="oldest">Nejstarší</option><option value="name">Název A–Z</option><option value="rating">Nejlépe hodnocené</option></select></label>
                </div>
              </div>

              <div className="atlas-place-list min-h-0 flex-1 overflow-y-auto">
                {visiblePlaces.length === 0 ? (
                  <div className="atlas-empty">
                    <span className="empty-emblem"><Compass className="h-7 w-7" /></span>
                    <span className="eyebrow">{places.length ? 'ZATÍM NIC NENALEZENO' : 'PRVNÍ STRÁNKA VAŠEHO DENÍKU'}</span>
                    <strong>{places.length ? 'Zkuste jiný filtr.' : 'Kam povedou vaše kroky?'}</strong>
                    <p>{places.length ? 'Upravte hledání nebo výběr kategorie.' : 'Uložte si své první oblíbené místo. Později k němu přidáte fotografie i vzpomínky.'}</p>
                    <button type="button" onClick={() => places.length ? (handleSearchChange(''), setCategoryFilter('all'), setFavoritesOnly(false)) : setManualOpen(true)} className="empty-action">{places.length ? 'Zobrazit všechna místa' : 'Přidat první místo'}<span>↗</span></button>
                  </div>
                ) : visiblePlaces.map((place, index) => {
                  const category = categories.find((item) => item.id === place.categoryId)
                  return (
                    <div key={place.id} className={`atlas-place ${selectedId === place.id ? 'atlas-place-selected' : ''}`} style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}>
                      <button type="button" onClick={() => setSelectedId(place.id)} className="atlas-place-main">
                        <PlaceCover place={place} color={category?.color || '#64748b'} />
                        <span className="atlas-place-copy">
                          <span className="place-category" style={{ color: category?.color || '#64748b' }}>{category?.name || 'MÍSTO'}</span>
                          <strong>{place.name}</strong>
                          <small>{place.description || `${place.latitude.toFixed(3)}, ${place.longitude.toFixed(3)}`}{place.rating ? ` · ★ ${place.rating}/5` : ''}</small>
                        </span>
                      </button>
                      <button type="button" aria-label={place.favorite ? 'Odebrat z oblíbených' : 'Přidat do oblíbených'} onClick={() => toggleFavorite(place.id)} className={`place-favorite ${place.favorite ? 'is-favorite' : ''}`}><Heart className="h-4 w-4" fill={place.favorite ? 'currentColor' : 'none'} /></button>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {panel === 'discover' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <h2 className="text-lg font-semibold">Objevovat místa</h2>
              <p className="mt-1 text-sm leading-5 text-[#68736a]">Hledáme muzea, atrakce a veřejně přístupné historické lokality v okolí zadaného města.</p>
              <form onSubmit={(event) => void searchDiscoveries(event)} className="mt-4">
                <label className="field-label">Město nebo oblast
                  <input
                    value={discoveryQuery}
                    onChange={(event) => setDiscoveryQuery(event.target.value)}
                    className="field-input"
                    placeholder="Například Ostrava"
                    autoComplete="address-level2"
                  />
                </label>
                <button type="submit" className="primary-button mt-2 w-full" disabled={discoveryLoading}>
                  {discoveryLoading ? 'Hledám v mapových datech…' : 'Najít zajímavá místa'}
                </button>
              </form>
              <p className="mt-3 text-xs leading-5 text-[#89948b]">Výsledky pocházejí z OpenStreetMap. U urbexu a opuštěných objektů není vstup automaticky povolený — zobrazujeme jen veřejné turistické cíle nebo lokality s výslovně uvedeným veřejným přístupem. Před cestou vždy ověřte aktuální přístup a pravidla. Vyhledávané město se odešle službám OpenStreetMap.</p>
              {discoveryError && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{discoveryError}</p>}
              <div className="mt-4 space-y-2">
                {discoveryResults.map((result) => {
                  const alreadySaved = activePlaces.some((place) => place.discovery?.sourceId === result.id)
                  return (
                    <article key={result.id} className="discovery-card">
                      <button
                        type="button"
                        className="discovery-card-main"
                        onClick={() => setFocusCoordinates({ latitude: result.latitude, longitude: result.longitude })}
                      >
                        <strong>{result.name}</strong>
                        <small>{result.detail}</small>
                      </button>
                      <span className={`access-badge ${result.accessStatus === 'public-tagged' ? 'access-badge-public' : 'access-badge-check'}`}>
                        {result.accessStatus === 'public-tagged' ? 'Veřejný přístup uveden' : 'Ověřte přístup'}
                      </span>
                      <div className="discovery-card-actions">
                        <a href={result.sourceUrl} target="_blank" rel="noreferrer">Zdroj OSM ↗</a>
                        <button type="button" onClick={() => saveDiscoveryResult(result)}>
                          {alreadySaved ? 'Už uloženo' : 'Uložit do mapy'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          )}

          {panel === 'timeline' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
              <h2 className="mb-3 text-lg font-semibold">Časová osa</h2>
              {visiblePlaces.map((place) => (
                <button key={place.id} type="button" onClick={() => setSelectedId(place.id)} className="timeline-row">
                  <span className="timeline-dot" style={{ background: categories.find((category) => category.id === place.categoryId)?.color }} />
                  <span><small className="text-[#879087]">{new Date(place.visitedAt || place.createdAt).toLocaleDateString('cs-CZ')}</small><strong className="block text-sm">{place.name}</strong></span>
                </button>
              ))}
            </div>
          )}

          {panel === 'settings' && (
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <h2 className="mb-4 text-lg font-semibold">Nastavení</h2>
              <section className="settings-section">
                <h3>Vzhled aplikace</h3>
                <div className="settings-options" aria-label="Motiv">
                  {(['light', 'dark', 'system'] as const).map((theme) => (
                    <button type="button" key={theme} onClick={() => updateSetting('theme', theme)} className={settings.theme === theme ? 'settings-option-active' : ''}>
                      {theme === 'light' ? 'Světlý' : theme === 'dark' ? 'Tmavý' : 'Systém'}
                    </button>
                  ))}
                </div>
                <label className="settings-control">
                  <span>Barva akcentu</span>
                  <select value={settings.accent} onChange={(event) => updateSetting('accent', event.target.value as AppSettings['accent'])}>
                    <option value="forest">Lesní zelená</option>
                    <option value="blue">Mořská modrá</option>
                    <option value="orange">Terakotová</option>
                    <option value="violet">Fialová</option>
                  </select>
                </label>
                <label className="settings-control">
                  <span>Šířka panelu</span>
                  <select value={settings.panelWidth} onChange={(event) => updateSetting('panelWidth', event.target.value as AppSettings['panelWidth'])}>
                    <option value="compact">Kompaktní</option>
                    <option value="standard">Standardní</option>
                    <option value="wide">Široký</option>
                  </select>
                </label>
              </section>
              <section className="settings-section">
                <h3>Mapa a značky</h3>
                <label className="settings-control">
                  <span>Styl mapy</span>
                  <select value={settings.mapStyle} onChange={(event) => updateSetting('mapStyle', event.target.value as AppSettings['mapStyle'])}>
                    <option value="standard">Standardní</option>
                    <option value="muted">Tlumená</option>
                    <option value="scratch">Cestovní mapa — odkrytá místa</option>
                  </select>
                </label>
                <label className="settings-control">
                  <span>Velikost značek</span>
                  <select value={settings.markerSize} onChange={(event) => updateSetting('markerSize', event.target.value as AppSettings['markerSize'])}>
                    <option value="small">Malé</option>
                    <option value="medium">Střední</option>
                    <option value="large">Velké</option>
                  </select>
                </label>
                {settings.mapStyle === 'scratch' && (
                  <>
                    <label className="settings-control">
                      <span>Období cest</span>
                      <select value={explorationYear} onChange={(event) => setExplorationYear(event.target.value)}>
                        <option value="all">Všechna období</option>
                        {explorationYears.map((year) => <option key={year} value={year}>{year}</option>)}
                      </select>
                    </label>
                    <div className="exploration-stats">
                      <span><strong>{filteredExplorationPoints.length}</strong><small>GPS bodů</small></span>
                      <span><strong>{explorationDistance >= 1000 ? `${(explorationDistance / 1000).toFixed(1)} km` : `${Math.round(explorationDistance)} m`}</strong><small>ujeto</small></span>
                      <span><strong>{gpsAccuracy ? `±${Math.round(gpsAccuracy)} m` : '—'}</strong><small>přesnost</small></span>
                      <span><strong>{explorationAltitude.current === null ? '—' : `${Math.round(explorationAltitude.current)} m n. m.`}</strong><small>aktuální výška</small></span>
                      <span><strong>{explorationAltitude.max === null ? '—' : `${Math.round(explorationAltitude.max)} m n. m.`}</strong><small>nejvyšší výška</small></span>
                      <span><strong>{explorationSpeed === null ? '—' : `${(explorationSpeed * 3.6).toFixed(1)} km/h`}</strong><small>rychlost</small></span>
                    </div>
                    <details className="settings-advanced test-walk-details">
                      <summary>
                        <Compass className="h-5 w-5" />
                        <span><strong>Testovací chůze</strong><small>Simulovat trasu a odkrývání mapy</small></span>
                      </summary>
                      <div className="settings-advanced-content">
                        <div className="test-walk-panel">
                          <div className="test-walk-coordinates">
                            <label>Šířka<input type="number" step="any" value={testLatitude} onChange={(event) => setTestLatitude(event.target.value)} /></label>
                            <label>Délka<input type="number" step="any" value={testLongitude} onChange={(event) => setTestLongitude(event.target.value)} /></label>
                          </div>
                          <div className="test-walk-coordinates">
                            <label>Výška m n. m.<input type="number" step="1" value={testAltitude} onChange={(event) => setTestAltitude(event.target.value)} /></label>
                            <label>Změna výšky m<input type="number" step="1" value={testAltitudeChange} onChange={(event) => setTestAltitudeChange(event.target.value)} /></label>
                          </div>
                          <label className="test-walk-steps">Rychlost km/h
                            <input type="number" min="0" step="0.1" value={testSpeed} onChange={(event) => setTestSpeed(event.target.value)} />
                          </label>
                          <label className="test-walk-steps">Počet bodů
                            <select value={testStepCount} onChange={(event) => setTestStepCount(event.target.value)}>
                              <option value="12">12 — rychlý test</option>
                              <option value="28">28 — krátká cesta</option>
                              <option value="60">60 — delší cesta</option>
                            </select>
                          </label>
                          <button type="button" onClick={startTestWalk} className={`test-walk-button ${testWalking ? 'test-walk-active' : ''}`}>
                            {testWalking ? 'Zastavit testovací chůzi' : 'Spustit testovací chůzi'}
                          </button>
                        </div>
                      </div>
                    </details>
                  </>
                )}
                <label className="settings-toggle"><span><strong>Počet míst na mapě</strong><small>Zobrazit stavový údaj</small></span><input type="checkbox" checked={settings.showPlaceCount} onChange={(event) => updateSetting('showPlaceCount', event.target.checked)} /></label>
              </section>
              <section className="settings-section">
                <h3>Chování</h3>
                <label className="settings-toggle"><span><strong>Snížit animace</strong><small>Šetří výkon a podporuje klidnější režim</small></span><input type="checkbox" checked={settings.reducedMotion} onChange={(event) => updateSetting('reducedMotion', event.target.checked)} /></label>
                <label className="settings-toggle"><span><strong>Nezhasínat obrazovku</strong><small>Wake Lock drží obrazovku při sledování</small></span><input type="checkbox" checked={settings.keepScreenOn} onChange={(event) => updateSetting('keepScreenOn', event.target.checked)} /></label>
              </section>
              <section className="settings-section">
                <h3>Společné mapy</h3>
                <p className="pwa-help">Každá pozvánka se týká jen konkrétní mapy vybrané níže. Členové společné mapy mohou upravovat její obsah; vlastník může zvát další účty.</p>
                {localAccount
                  ? <button type="button" onClick={() => void createSharedMap()} className="test-walk-button">Založit společnou mapu</button>
                  : <p className="pwa-help">Přihlaste se k osobnímu účtu, chcete-li založit skupinovou mapu.</p>}
                {accountInvites.filter((invite) => invite.status === 'pending').length > 0 && (
                  <div className="shared-invites">
                    {accountInvites.filter((invite) => invite.status === 'pending').map((invite) => (
                      <div key={invite.id} className="shared-invite">
                        <span><strong>{invite.mapName}</strong><small>@{invite.invitedBy} vás zve</small></span>
                        <div>
                          <button type="button" onClick={() => acceptSharedMapInvite(invite)}>Přijmout</button>
                          <button type="button" onClick={() => declineSharedMapInvite(invite.id)}>Odmítnout</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {availableSharedMaps.map((sharedMap) => (
                  <div key={sharedMap.id} className="shared-map-row">
                    <button type="button" onClick={() => setSelectedSharedMapId(sharedMap.id)}>
                      <strong>{sharedMap.name}</strong>
                      <small>{sharedMap.memberUsernames.map((username) => `@${username}`).join(', ')}</small>
                    </button>
                    {sharedMap.ownerId === localAccount?.id && (
                      <button type="button" onClick={() => void inviteToSharedMap(sharedMap)} aria-label={`Pozvat do mapy ${sharedMap.name}`}>Pozvat</button>
                    )}
                  </div>
                ))}
                {selectedSharedMapId && (
                  <p className="pwa-help">Vybraná skupinová mapa: {availableSharedMaps.find((item) => item.id === selectedSharedMapId)?.name || 'Neznámá mapa'}</p>
                )}
              </section>
              <section className="settings-section">
                <h3>PWA a iPhone</h3>
                <div className="pwa-status">
                  <span className={appVisible ? 'pwa-live' : 'pwa-paused'} />
                  <span><strong>{appVisible ? 'Aplikace je aktivní' : 'Aplikace je na pozadí'}</strong><small>{trackingLocation ? 'Sledování je zapnuté' : 'Sledování je vypnuté'}</small></span>
                </div>
                {installPromptAvailable ? (
                  <button type="button" onClick={() => void installApp()} className="test-walk-button">Nainstalovat aplikaci</button>
                ) : (
                  <p className="pwa-help">Na iPhonu: otevřete Sdílet → Přidat na plochu. Web může sledovat GPS jen v aktivní aplikaci; po zamčení Safari může aktualizace pozastavit.</p>
                )}
              </section>
              <button type="button" className="settings-reset" onClick={() => setSettings(defaultSettings)}>Obnovit výchozí vzhled</button>
              <section className="settings-section storage-section" aria-live="polite">
                <h3>Stav a ukládání</h3>
                <div className="storage-status-row">
                  <Cloud className={`h-5 w-5 ${online && pagesReachable ? 'storage-status-online' : 'storage-status-offline'}`} />
                  <span><strong>{pagesReachable === null ? 'Ověřuji dostupnost…' : online && pagesReachable ? (isGitHubPages ? 'GitHub Pages je dostupné' : 'Webová aplikace je dostupná') : (isGitHubPages ? 'GitHub Pages není dostupné' : 'Webová aplikace není dostupná')}</strong><small>{online ? 'Internetové připojení je aktivní' : 'Bez internetového připojení'}</small></span>
                </div>
                <div className="storage-status-row">
                  <Cloud className={`h-5 w-5 ${cloudSyncStatus === 'saved' ? 'storage-status-online' : cloudSyncStatus === 'error' ? 'storage-status-offline' : 'storage-status-local'}`} />
                  <span>
                    <strong>{cloudSyncStatus === 'saving' ? 'Ukládám šifrovaná data…' : cloudSyncStatus === 'error' ? 'Synchronizace selhala' : cloudSyncStatus === 'saved' ? 'Šifrovaná data jsou uložena' : 'Šifrované cloudové úložiště'}</strong>
                    <small>{cloudSyncMessage || (cloudSyncStatus === 'saved' ? 'Místa, GPS trasy, nastavení i přílohy.' : 'Změny se šifrují v prohlížeči před odesláním.')}</small>
                  </span>
                </div>
                <p className="storage-disclaimer">Data jsou před uložením do soukromého úložiště šifrována v zařízení. E-mail zatím není ověřován; heslo ani šifrovací klíč se na GitHub neukládají v čitelné podobě.</p>
              </section>
              <details className="settings-advanced">
                <summary>
                  <HardDrive className="h-5 w-5" />
                  <span><strong>Účet a správa dat</strong><small>Účet, kategorie, exporty a zálohy</small></span>
                </summary>
                <div className="settings-advanced-content">
                  <button type="button" onClick={() => setAuthOpen(true)} className="settings-row"><MapPin className="h-5 w-5" /><span><strong>@{localAccount.username}</strong><small>{localAccount.email}</small></span></button>
                  <button type="button" onClick={addCategory} className="settings-row"><Plus className="h-5 w-5" /><span><strong>Přidat kategorii</strong><small>Uspořádejte místa podle sebe</small></span></button>
                  <button type="button" onClick={exportGeoJson} className="settings-row"><Download className="h-5 w-5" /><span><strong>Export míst (GeoJSON)</strong><small>Uložit polohy a popisy</small></span></button>
                  <button type="button" onClick={exportZip} className="settings-row"><Download className="h-5 w-5" /><span><strong>Kompletní záloha</strong><small>Místa, fotografie a 3D soubory</small></span></button>
                  <label className="settings-row cursor-pointer"><Upload className="h-5 w-5" /><span><strong>Obnovit zálohu</strong><small>Importovat místa ze souboru</small></span><input type="file" accept="application/json,.json" className="hidden" onChange={(event) => void restoreBackup(event.target.files?.[0])} /></label>
                  <button type="button" onClick={() => void deleteAccount()} className="settings-row text-red-600"><Trash2 className="h-5 w-5" /><span><strong>Smazat účet a šifrovaná data</strong><small>Odstranit soubory z tohoto GitHub repozitáře</small></span></button>
                  <button type="button" onClick={() => void signOut()} className="settings-row"><X className="h-5 w-5" /><span><strong>Odhlásit se</strong><small>Vymazat token a klíč z paměti</small></span></button>
                </div>
              </details>
            </div>
          )}
        </div>
      </aside>

      <div className="absolute bottom-5 right-5 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={startTestWalk}
          className={`floating-button test-walk-map-button ${testWalking ? 'test-walk-active' : ''}`}
          aria-label={testWalking ? 'Zastavit ruční test chůze' : 'Spustit ruční test chůze'}
          title={testWalking ? 'Zastavit ruční test chůze' : 'Spustit ruční test chůze'}
        >
          {testWalking ? <X className="h-5 w-5" /> : <Compass className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={locate}
          className={`floating-button ${trackingLocation ? 'gps-tracking-active' : ''}`}
          aria-label={trackingLocation ? 'Zastavit sledování GPS' : 'Sledovat polohu a odkrývat mapu'}
        >
          <LocateFixed className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => setManualOpen(true)} className="floating-button" aria-label="Přidat místo"><Plus className="h-6 w-6" /></button>
      </div>

      {manualOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setManualOpen(false) }}>
          <form onSubmit={saveManualPlace} className="modal-card">
            <div className="mb-5 flex items-center justify-between"><div><small className="text-[#89948b]">Ruční zadání</small><h2 className="text-xl font-semibold">Souřadnice místa</h2></div><button type="button" onClick={() => setManualOpen(false)} className="icon-button"><X className="h-5 w-5" /></button></div>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Šířka (latitude)<input name="latitude" type="number" step="any" min="-90" max="90" required className="field-input" placeholder="50.0875" /></label>
              <label className="field-label">Délka (longitude)<input name="longitude" type="number" step="any" min="-180" max="180" required className="field-input" placeholder="14.4214" /></label>
            </div>
            <button type="submit" className="primary-button mt-5 w-full">Pokračovat na formulář</button>
          </form>
        </div>
      )}

      {editingPlace && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditingPlace(null) }}>
          <form onSubmit={saveEdits} className="modal-card">
            <div className="mb-5 flex items-center justify-between"><div><small className="text-[#89948b]">Úprava místa</small><h2 className="text-xl font-semibold">{editingPlace.name}</h2></div><button type="button" onClick={() => setEditingPlace(null)} className="icon-button"><X className="h-5 w-5" /></button></div>
            <label className="field-label">Název<input name="name" required defaultValue={editingPlace.name} className="field-input" /></label>
            <label className="field-label">Poznámka<textarea name="description" defaultValue={editingPlace.description} className="field-input min-h-20 resize-y" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Šířka<input name="latitude" type="number" step="any" min="-90" max="90" required defaultValue={editingPlace.latitude} className="field-input" /></label>
              <label className="field-label">Délka<input name="longitude" type="number" step="any" min="-180" max="180" required defaultValue={editingPlace.longitude} className="field-input" /></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Kategorie<select name="category" defaultValue={editingPlace.categoryId} className="field-input">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label className="field-label">Navštíveno dne<input name="visitedAt" type="date" defaultValue={editingPlace.visitedAt || ''} className="field-input" /></label>
            </div>
            <button type="submit" className="primary-button mt-5 w-full">Uložit změny</button>
          </form>
        </div>
      )}

      {recoveryCode && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card recovery-card" aria-labelledby="recovery-title">
            <h2 id="recovery-title" className="text-xl font-semibold">Uložte obnovovací kód</h2>
            <p className="mt-2 text-sm leading-6 text-[#68736a]">Kód zobrazujeme pouze jednou. Uložte ho mimo tento telefon; umožní obnovit přístup k zašifrovaným datům při zapomenutí hesla.</p>
            <code className="recovery-code">{recoveryCode}</code>
            <button type="button" className="secondary-button mt-3 w-full" onClick={() => {
              const clipboard = navigator.clipboard
              if (!clipboard) {
                setAuthMessage('Kód zkopírujte ručně a uložte ho bezpečně.')
                return
              }
              void clipboard.writeText(recoveryCode)
                .then(() => setAuthMessage('Obnovovací kód je zkopírovaný. Uložte si ho bezpečně.'))
                .catch(() => setAuthMessage('Kód zkopírujte ručně a uložte ho bezpečně.'))
            }}>Zkopírovat kód</button>
            {authMessage && <p className="mt-2 text-xs text-[#68736a]">{authMessage}</p>}
            <button type="button" className="primary-button mt-3 w-full" onClick={() => { setRecoveryCode(''); setAuthMessage('') }}>Kód jsem bezpečně uložil</button>
          </section>
        </div>
      )}

      {authOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false) }}>
          <form onSubmit={submitAuth} className="modal-card">
            <div className="mb-5 flex items-center justify-between"><div><small className="text-[#89948b]">Šifrovaný účet MyWorld</small><h2 className="text-xl font-semibold">{authMode === 'register' ? 'Registrace' : authMode === 'reset' ? 'Obnovit heslo' : 'Přihlášení'}</h2></div><button type="button" onClick={() => setAuthOpen(false)} className="icon-button"><X className="h-5 w-5" /></button></div>
            {localAccount && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Připojeno: @{localAccount.username} · {localAccount.email}</p>}
            {authFields()}
            {authMessage && <p className="mt-3 rounded-xl bg-[#f3f6f2] p-3 text-sm">{authMessage}</p>}
            <button type="submit" className="primary-button mt-5 w-full">{authMode === 'register' ? 'Vytvořit účet' : authMode === 'reset' ? 'Odeslat obnovení' : 'Přihlásit se'}</button>
            <div className="mt-3 flex justify-between text-xs text-[#68736a]">
              <button type="button" onClick={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setAuthMessage('') }} className="bg-transparent">{authMode === 'register' ? 'Už mám účet' : 'Vytvořit účet'}</button>
              {authMode !== 'reset' && <button type="button" onClick={() => { setAuthMode('reset'); setAuthMessage('') }} className="bg-transparent">Zapomenuté heslo</button>}
            </div>
            {localAccount && <button type="button" onClick={() => void signOut()} className="mt-4 w-full text-sm font-semibold text-red-600">Odhlásit se</button>}
          </form>
        </div>
      )}

      {pendingPlace && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingPlace(null) }}>
          <form onSubmit={savePlace} className="modal-card">
            <div className="mb-5 flex items-center justify-between"><div><small className="text-[#89948b]">Nové místo</small><h2 className="text-xl font-semibold">Uložit souřadnice</h2></div><button type="button" onClick={() => setPendingPlace(null)} className="icon-button"><X className="h-5 w-5" /></button></div>
            <label className="field-label">Název<input name="name" required autoFocus className="field-input" placeholder="Například Pražský hrad" /></label>
            <label className="field-label">Poznámka<textarea name="description" className="field-input min-h-20 resize-y" placeholder="Co si chcete zapamatovat?" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Kategorie<select name="category" className="field-input" defaultValue="nature">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label className="field-label">Navštíveno dne<input name="visitedAt" type="date" className="field-input" /></label>
            </div>
            <div className="mt-2 rounded-xl bg-[#f3f6f2] px-3 py-2 text-xs text-[#6d796f]">{pendingPlace.latitude.toFixed(6)}, {pendingPlace.longitude.toFixed(6)}</div>
            <button type="submit" className="primary-button mt-5 w-full">Uložit místo</button>
          </form>
        </div>
      )}

      {selectedPlace && (
        <section className="detail-panel">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setSelectedId(null)} className="icon-button"><ChevronLeft className="h-5 w-5" /></button>
            <div className="flex gap-1">
              <button type="button" onClick={() => setEditingPlace(selectedPlace)} className="icon-button" aria-label="Upravit místo"><Edit3 className="h-5 w-5" /></button>
                <button type="button" onClick={() => void downloadPlace(selectedPlace)} className="icon-button" aria-label="Stáhnout místo"><Download className="h-5 w-5" /></button>
              <button type="button" onClick={() => deletePlace(selectedPlace.id)} className="icon-button text-red-600" aria-label="Smazat místo"><Trash2 className="h-5 w-5" /></button>
              <button type="button" onClick={() => setSelectedId(null)} className="icon-button" aria-label="Zavřít"><X className="h-5 w-5" /></button>
            </div>
          </div>
          <div className="mt-4">
            <small className="font-medium" style={{ color: categories.find((category) => category.id === selectedPlace.categoryId)?.color }}>{categories.find((category) => category.id === selectedPlace.categoryId)?.name}</small>
            <h2 className="mt-1 text-2xl font-semibold">{selectedPlace.name}</h2>
            {selectedPlace.description && <p className="mt-2 text-sm leading-6 text-[#68736a]">{selectedPlace.description}</p>}
            <p className="mt-2 text-xs text-[#89948b]">{selectedPlace.latitude.toFixed(6)}, {selectedPlace.longitude.toFixed(6)}</p>
            {selectedPlace.discovery && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className={`access-badge ${selectedPlace.discovery.accessStatus === 'public-tagged' ? 'access-badge-public' : 'access-badge-check'}`}>
                  {selectedPlace.discovery.accessStatus === 'public-tagged' ? 'Veřejný přístup uveden v OSM' : 'Před návštěvou ověřte přístup'}
                </span>
                <a href={selectedPlace.discovery.sourceUrl} target="_blank" rel="noreferrer" className="text-[#526b57] underline">OpenStreetMap ↗</a>
              </div>
            )}
            <div className="place-rating" aria-label="Hodnocení místa">
              {[1, 2, 3, 4, 5].map((rating) => (
                <button
                  type="button"
                  key={rating}
                  onClick={() => setPlaceRating(selectedPlace.id, rating as 1 | 2 | 3 | 4 | 5)}
                  className={selectedRating && rating <= selectedRating ? 'place-star place-star-active' : 'place-star'}
                  aria-label={`${rating} ${rating === 1 ? 'hvězda' : 'hvězdy'}${selectedSharedMapId ? ' pro mě' : ''}`}
                >
                  <Star className="h-5 w-5" fill={selectedRating && rating <= selectedRating ? 'currentColor' : 'none'} />
                </button>
              ))}
              <span>{selectedSharedMapId ? `Moje hodnocení${selectedRating ? ` · ${selectedRating}/5` : ''}` : selectedRating ? `${selectedRating}/5` : 'Bez hodnocení'}</span>
            </div>
            {selectedSharedMapId && localAccount && (
              <section className="member-reviews">
                <h3>Vzpomínky členů mapy</h3>
                <p className="mb-2 text-xs text-[#68736a]">
                  {groupAverage ? `Průměr skupiny: ${groupAverage}/5 · ${groupReviewRatings.length} hodnocení` : 'Zatím bez skupinového hodnocení.'}
                </p>
                <form key={`${selectedSharedMapId}-${selectedPlace.id}-${selectedMemberReview?.updatedAt || ''}`} onSubmit={saveMemberMemory}>
                  <label className="field-label">Vaše vzpomínka
                    <textarea
                      name="memory"
                      defaultValue={selectedMemberReview?.memory || ''}
                      maxLength={2000}
                      className="field-input min-h-20 resize-y"
                      placeholder="Co si chcete z tohoto místa zapamatovat?"
                    />
                  </label>
                  <button type="submit" className="secondary-button mt-2 w-full">Uložit mou vzpomínku</button>
                </form>
                {Object.entries(selectedPlace.reviews || {})
                  .filter(([, review]) => Boolean(review.memory || review.rating))
                  .map(([memberId, review]) => (
                    <article key={memberId} className="member-review">
                      <strong>{memberId === localAccount.id ? 'Vy' : `@${review.username}`}</strong>
                      {review.rating && <span aria-label={`Hodnocení ${review.rating} z 5`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>}
                      {review.memory && <p>{review.memory}</p>}
                    </article>
                  ))}
              </section>
            )}
          </div>

          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Fotografie</h3><label className="icon-button cursor-pointer" aria-label="Přidat fotografie z galerie nebo fotoaparátu"><Camera className="h-5 w-5" /><input type="file" accept="image/*" multiple className="hidden" onChange={(event) => { void uploadPhotos(event.currentTarget.files); event.currentTarget.value = '' }} /></label></div>
            {selectedPlace.photos.length === 0 ? <p className="empty-card">Přidejte fotografie z galerie nebo fotoaparátu.</p> : (
              <div className="grid grid-cols-3 gap-2">
            {selectedPlace.photos.map((photo) => (
              <PhotoThumb key={photo.id} id={photo.id} name={photo.name} onOpen={() => void openPhoto(photo.id)} />
            ))}
              </div>
            )}
          </div>

          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">3D modely</h3><label className="icon-button cursor-pointer"><Upload className="h-5 w-5" /><input type="file" accept=".glb,.gltf,.usdz" className="hidden" onChange={(event) => void uploadModel(event.target.files?.[0])} /></label></div>
            {selectedPlace.models.length === 0 ? <p className="empty-card">Nahrajte GLB, GLTF nebo USDZ model.</p> : selectedPlace.models.map((model) => (
              <div key={model.id} className="model-row">
                <button type="button" onClick={() => void openModel(model.id, model.name)} className="min-w-0 flex-1 text-left"><strong className="block truncate text-sm">{model.name}</strong><small className="text-[#89948b]">{(model.size / 1024 / 1024).toFixed(2)} MB</small></button>
                <button type="button" onClick={() => void downloadModel(model.id, model.name)} className="icon-button"><Download className="h-4 w-4" /></button>
                <button type="button" onClick={() => removeModel(model.id)} className="icon-button text-red-600"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </section>
      )}

      {photoPreview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { URL.revokeObjectURL(photoPreview.url); setPhotoPreview(null) } }}>
          <div className="photo-modal">
            <button type="button" onClick={() => { URL.revokeObjectURL(photoPreview.url); setPhotoPreview(null) }} className="icon-button absolute right-3 top-3 z-10 bg-white"><X className="h-5 w-5" /></button>
            <button type="button" onClick={() => editPhotoCaption(photoPreview.id)} className="icon-button absolute bottom-3 left-3 z-10 bg-white"><Edit3 className="h-5 w-5" /></button>
            <button type="button" onClick={() => void downloadPhoto(photoPreview.id)} className="icon-button absolute bottom-3 left-16 z-10 bg-white" aria-label="Stáhnout fotografii"><Download className="h-5 w-5" /></button>
            <button type="button" onClick={() => removePhoto(photoPreview.id)} className="absolute bottom-3 right-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-red-600 text-white"><Trash2 className="h-5 w-5" /></button>
            <img src={photoPreview.url} alt="Náhled fotografie" className="h-full w-full object-contain" />
          </div>
        </div>
      )}

      {modelPreview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModelPreview(null) }}>
          <div className="model-modal">
            <div className="flex h-14 items-center justify-between border-b border-[#edf0ec] px-4"><strong className="truncate pr-4">{modelPreview.name}</strong><button type="button" onClick={() => setModelPreview(null)} className="icon-button"><X className="h-5 w-5" /></button></div>
            {modelPreview.name.toLowerCase().endsWith('.glb') || modelPreview.blob.type === 'model/gltf-binary'
              ? <Suspense fallback={<div className="grid h-full place-items-center">Načítání 3D...</div>}><ModelViewer blob={modelPreview.blob} /></Suspense>
              : <div className="grid h-full place-items-center p-8 text-center text-sm text-[#68736a]">USDZ a GLTF soubory můžete stáhnout a otevřít v Apple zařízení. Interaktivní webový prohlížeč podporuje GLB.</div>}
          </div>
        </div>
      )}
    </main>
  )
}

export default App
