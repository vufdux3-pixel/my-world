import { useCallback, useEffect, useMemo, useState } from 'react'
import JSZip from 'jszip'
import {
  Camera,
  ChevronLeft,
  Clock3,
  Download,
  Layers3,
  LocateFixed,
  MapPin,
  Menu,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { MapView } from './components/MapView'
import { ModelViewer } from './components/ModelViewer'
import { categories, createId, deleteFile, loadFile, loadPlaces, saveFile, savePlaces } from './store'
import { supabase } from './lib/supabase'
import type { Place } from './types'

type Panel = 'places' | 'timeline' | 'settings'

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

function App() {
  const [places, setPlaces] = useState<Place[]>(loadPlaces)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pendingPlace, setPendingPlace] = useState<{ latitude: number; longitude: number } | null>(null)
  const [panel, setPanel] = useState<Panel>('places')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [photoPreview, setPhotoPreview] = useState<{ id: string; url: string } | null>(null)
  const [modelPreview, setModelPreview] = useState<{ name: string; blob: Blob } | null>(null)

  const updatePlaces = (next: Place[]) => {
    setPlaces(next)
    savePlaces(next)
  }

  const selectedPlace = places.find((place) => place.id === selectedId) || null

  const visiblePlaces = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return places
      .filter((place) => categoryFilter === 'all' || place.categoryId === categoryFilter)
      .filter((place) => !needle || place.name.toLowerCase().includes(needle) || place.description.toLowerCase().includes(needle))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [places, search, categoryFilter])

  const onMapClick = useCallback((latitude: number, longitude: number) => {
    setPendingPlace({ latitude, longitude })
  }, [])

  const onPlaceClick = useCallback((place: Place) => {
    setSelectedId(place.id)
  }, [])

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
    updatePlaces([place, ...places])
    setPendingPlace(null)
    setSelectedId(place.id)
  }

  const locate = () => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (position) => setPendingPlace({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => alert('GPS polohu se nepodařilo získat.'),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const deletePlace = (id: string) => {
    if (!confirm('Opravdu chcete odstranit toto místo?')) return
    const place = places.find((item) => item.id === id)
    place?.photos.forEach((photo) => void deleteFile(photo.id))
    place?.models.forEach((model) => void deleteFile(model.id))
    updatePlaces(places.filter((item) => item.id !== id))
    setSelectedId(null)
  }

  const uploadPhotos = async (files: FileList | null) => {
    if (!selectedPlace || !files) return
    const photos = await Promise.all(Array.from(files).map(async (file) => {
      const id = createId()
      await saveFile(id, file)
      return {
        id,
        name: file.name,
        caption: '',
        createdAt: new Date().toISOString(),
        mimeType: file.type,
      }
    }))
    const now = new Date().toISOString()
    updatePlaces(places.map((place) => place.id === selectedPlace.id
      ? { ...place, photos: [...place.photos, ...photos], updatedAt: now }
      : place))
  }

  const removePhoto = (photoId: string) => {
    if (!selectedPlace) return
    void deleteFile(photoId)
    updatePlaces(places.map((place) => place.id === selectedPlace.id
      ? { ...place, photos: place.photos.filter((photo) => photo.id !== photoId), updatedAt: new Date().toISOString() }
      : place))
  }

  const openPhoto = async (photoId: string) => {
    const blob = await loadFile(photoId)
    if (blob) setPhotoPreview({ id: photoId, url: URL.createObjectURL(blob) })
  }

  const uploadModel = async (file: File | undefined) => {
    if (!selectedPlace || !file) return
    const id = createId()
    await saveFile(id, file)
    updatePlaces(places.map((place) => place.id === selectedPlace.id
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

  const removeModel = (id: string) => {
    if (!selectedPlace) return
    void deleteFile(id)
    updatePlaces(places.map((place) => place.id === selectedPlace.id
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

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut()
  }

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#dfe6db]">
      <div className="absolute inset-0">
        <MapView
          places={visiblePlaces}
          categories={categories}
          selectedId={selectedId}
          onMapClick={onMapClick}
          onPlaceClick={onPlaceClick}
          pendingPlace={pendingPlace}
        />
      </div>

      <header className="absolute left-3 right-3 top-3 z-20 flex items-center justify-between md:left-5 md:right-auto">
        <button type="button" onClick={() => setSidebarOpen(true)} className="panel-button flex h-12 items-center gap-2 rounded-2xl px-4 md:hidden">
          <Menu className="h-5 w-5" />
          <span className="font-semibold">MyWorld</span>
        </button>
        <div className="panel-button hidden h-12 items-center gap-2 rounded-2xl px-4 md:flex">
          <MapPin className="h-5 w-5 text-emerald-700" />
          <span className="font-semibold tracking-tight">MyWorld</span>
        </div>
      </header>

      <aside className={`absolute bottom-3 left-3 top-3 z-30 w-[calc(100%-24px)] max-w-[360px] overflow-hidden rounded-[24px] border border-white/70 bg-white/95 shadow-2xl backdrop-blur transition-transform md:bottom-5 md:left-5 md:top-5 md:max-h-[calc(100%-40px)] ${sidebarOpen ? 'translate-x-0' : '-translate-x-[calc(100%+24px)] md:-translate-x-[calc(100%+40px)]'}`}>
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-4 pb-3 pt-4">
            <nav className="flex gap-1" aria-label="Hlavní nabídka">
              <button type="button" onClick={() => setPanel('places')} className={`nav-tab ${panel === 'places' ? 'nav-tab-active' : ''}`}><Layers3 className="h-4 w-4" /><span>Mapy</span></button>
              <button type="button" onClick={() => setPanel('timeline')} className={`nav-tab ${panel === 'timeline' ? 'nav-tab-active' : ''}`}><Clock3 className="h-4 w-4" /><span>Historie</span></button>
              <button type="button" onClick={() => setPanel('settings')} className={`nav-tab ${panel === 'settings' ? 'nav-tab-active' : ''}`}><Settings className="h-4 w-4" /><span>Nastavení</span></button>
            </nav>
            <button type="button" onClick={() => setSidebarOpen(false)} className="icon-button md:hidden" aria-label="Zavřít"><X className="h-5 w-5" /></button>
          </div>

          {panel === 'places' && (
            <>
              <div className="px-4 pb-3">
                <label className="flex h-11 items-center gap-2 rounded-xl border border-[#dde4de] bg-[#f7f9f6] px-3">
                  <Search className="h-4 w-4 text-[#7a877d]" />
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Hledat míst..." className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
                </label>
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  <button type="button" onClick={() => setCategoryFilter('all')} className={`filter-chip ${categoryFilter === 'all' ? 'filter-chip-active' : ''}`}>Vše</button>
                  {categories.map((category) => (
                    <button key={category.id} type="button" onClick={() => setCategoryFilter(category.id)} className={`filter-chip ${categoryFilter === category.id ? 'filter-chip-active' : ''}`}>
                      <span className="h-2 w-2 rounded-full" style={{ background: category.color }} />{category.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto border-t border-[#edf0ec] px-2 py-2">
                {visiblePlaces.length === 0 ? (
                  <div className="grid h-40 place-items-center text-center text-sm text-[#7a877d]">
                    <div><MapPin className="mx-auto mb-2 h-7 w-7" /><p>Vyberte místo na mapě nebo přidejte nové.</p></div>
                  </div>
                ) : visiblePlaces.map((place) => (
                  <button type="button" key={place.id} onClick={() => setSelectedId(place.id)} className={`place-row ${selectedId === place.id ? 'place-row-active' : ''}`}>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#edf4ef]"><MapPin className="h-5 w-5" style={{ color: categories.find((category) => category.id === place.categoryId)?.color }} /></span>
                    <span className="min-w-0 text-left"><strong className="block truncate text-sm">{place.name}</strong><small className="block truncate text-[#7a877d]">{place.description || `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`}</small></span>
                  </button>
                ))}
              </div>
            </>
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
              <button type="button" onClick={exportGeoJson} className="settings-row"><Download className="h-5 w-5" /><span><strong>GeoJSON</strong><small>Všechna místa</small></span></button>
              <button type="button" onClick={exportZip} className="settings-row"><Download className="h-5 w-5" /><span><strong>Kompletní záloha</strong><small>JSON, fotografie a 3D soubory</small></span></button>
              {supabase && <button type="button" onClick={signOut} className="settings-row"><X className="h-5 w-5" /><span><strong>Odhlásit cloud</strong><small>Lokální data zůstanou v zařízení</small></span></button>}
              <p className="mt-4 rounded-xl bg-[#f3f6f2] p-3 text-xs leading-5 text-[#6d796f]">Offline: základní rozhraní a uložená data jsou dostupná v zařízení. Cloudovou synchronizaci doplňte po připojení Supabase projektu.</p>
            </div>
          )}
        </div>
      </aside>

      <div className="absolute bottom-5 right-5 z-20 flex flex-col gap-2">
        <button type="button" onClick={locate} className="floating-button" aria-label="Aktuální poloha"><LocateFixed className="h-5 w-5" /></button>
        <button type="button" onClick={() => setPendingPlace({ latitude: 50.0875, longitude: 14.4214 })} className="floating-button" aria-label="Přidat místo"><Plus className="h-6 w-6" /></button>
      </div>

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
              <button type="button" onClick={() => deletePlace(selectedPlace.id)} className="icon-button text-red-600" aria-label="Smazat místo"><Trash2 className="h-5 w-5" /></button>
              <button type="button" onClick={() => setSelectedId(null)} className="icon-button" aria-label="Zavřít"><X className="h-5 w-5" /></button>
            </div>
          </div>
          <div className="mt-4">
            <small className="font-medium" style={{ color: categories.find((category) => category.id === selectedPlace.categoryId)?.color }}>{categories.find((category) => category.id === selectedPlace.categoryId)?.name}</small>
            <h2 className="mt-1 text-2xl font-semibold">{selectedPlace.name}</h2>
            {selectedPlace.description && <p className="mt-2 text-sm leading-6 text-[#68736a]">{selectedPlace.description}</p>}
            <p className="mt-2 text-xs text-[#89948b]">{selectedPlace.latitude.toFixed(6)}, {selectedPlace.longitude.toFixed(6)}</p>
          </div>

          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Fotografie</h3><label className="icon-button cursor-pointer"><Camera className="h-5 w-5" /><input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(event) => void uploadPhotos(event.target.files)} /></label></div>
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
              ? <ModelViewer blob={modelPreview.blob} />
              : <div className="grid h-full place-items-center p-8 text-center text-sm text-[#68736a]">USDZ a GLTF soubory můžete stáhnout a otevřít v Apple zařízení. Interaktivní webový prohlížeč podporuje GLB.</div>}
          </div>
        </div>
      )}
    </main>
  )
}

export default App
