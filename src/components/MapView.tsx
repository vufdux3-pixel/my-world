import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Category, Place } from '../types'

type Props = {
  places: Place[]
  categories: Category[]
  selectedId: string | null
  selectedPlace: Place | null
  focusCoordinates: { latitude: number; longitude: number } | null
  onMapClick: (latitude: number, longitude: number) => void
  onPlaceClick: (place: Place) => void
  pendingPlace: { latitude: number; longitude: number } | null
}

export function MapView({
  places,
  categories,
  selectedId,
  selectedPlace,
  focusCoordinates,
  onMapClick,
  onPlaceClick,
  pendingPlace,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const pendingRef = useRef<maplibregl.Marker | null>(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap contributors',
          },
        },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
      },
      center: [15, 50],
      zoom: 4,
    })

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right')
    map.on('click', (event) => onMapClick(event.lngLat.lat, event.lngLat.lng))
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [onMapClick])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !selectedPlace) return
    map.flyTo({
      center: [selectedPlace.longitude, selectedPlace.latitude],
      zoom: Math.max(map.getZoom(), 8),
      duration: 900,
      essential: true,
    })
  }, [selectedId, selectedPlace])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusCoordinates) return
    map.flyTo({
      center: [focusCoordinates.longitude, focusCoordinates.latitude],
      zoom: 14,
      duration: 1100,
      essential: true,
    })
  }, [focusCoordinates])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []

    places.forEach((place) => {
      const category = categories.find((item) => item.id === place.categoryId)
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'place-marker'
      element.style.setProperty('--marker-color', selectedId === place.id ? '#111827' : category?.color || '#2563eb')
      element.setAttribute('aria-label', place.name)
      element.innerHTML = '<span></span>'

      const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
        .setLngLat([place.longitude, place.latitude])
        .addTo(map)
      element.addEventListener('click', (event) => {
        event.stopPropagation()
        onPlaceClick(place)
      })
      markersRef.current.push(marker)
    })
  }, [places, categories, selectedId, onPlaceClick])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    pendingRef.current?.remove()
    pendingRef.current = null
    if (!pendingPlace) return

    const element = document.createElement('div')
    element.className = 'pending-marker'
    pendingRef.current = new maplibregl.Marker({ element })
      .setLngLat([pendingPlace.longitude, pendingPlace.latitude])
      .addTo(map)
  }, [pendingPlace])

  return <div ref={containerRef} className="h-full w-full" aria-label="Mapa světa" />
}
