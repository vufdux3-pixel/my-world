import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Category, Place } from '../types'
import type { ExplorationPoint } from '../store'

let scratchMaskCounter = 0
function createMaskId() {
  scratchMaskCounter += 1
  return scratchMaskCounter
}

type Props = {
  places: Place[]
  categories: Category[]
  selectedId: string | null
  selectedPlace: Place | null
  focusCoordinates: { latitude: number; longitude: number } | null
  onMapClick: (latitude: number, longitude: number) => void
  onPlaceClick: (place: Place) => void
  pendingPlace: { latitude: number; longitude: number } | null
  mapStyle: 'standard' | 'muted' | 'scratch'
  markerSize: 'small' | 'medium' | 'large'
  explorationPoints: ExplorationPoint[]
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
  mapStyle,
  markerSize,
  explorationPoints,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const pendingRef = useRef<maplibregl.Marker | null>(null)
  const fogRef = useRef<SVGSVGElement | null>(null)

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

    const updateScratchLayers = () => {
      if (map.getLayer('osm')) {
        if (mapStyle === 'scratch') {
          map.setPaintProperty('osm', 'raster-saturation', 0)
          map.setPaintProperty('osm', 'raster-brightness-min', 0)
          map.setPaintProperty('osm', 'raster-brightness-max', 1)
          map.setPaintProperty('osm', 'raster-contrast', 0)
        } else if (mapStyle === 'muted') {
          map.setPaintProperty('osm', 'raster-saturation', -0.45)
          map.setPaintProperty('osm', 'raster-brightness-min', 0)
          map.setPaintProperty('osm', 'raster-brightness-max', 0.92)
          map.setPaintProperty('osm', 'raster-contrast', -0.08)
        } else {
          map.setPaintProperty('osm', 'raster-saturation', 0)
          map.setPaintProperty('osm', 'raster-brightness-min', 0)
          map.setPaintProperty('osm', 'raster-brightness-max', 1)
          map.setPaintProperty('osm', 'raster-contrast', 0)
        }
      }
      if (map.getLayer('visited-route-glow')) map.removeLayer('visited-route-glow')
      if (map.getLayer('visited-route')) map.removeLayer('visited-route')
      if (map.getLayer('visited-halo')) map.removeLayer('visited-halo')
      if (map.getSource('visited-map')) map.removeSource('visited-map')

      if (mapStyle === 'scratch') {
        const routePoints = [...explorationPoints].sort((a, b) =>
          a.timestamp.localeCompare(b.timestamp))
        const routeCoordinates = routePoints.length > 1
          ? routePoints.map((point) => [point.longitude, point.latitude])
          : []
        const features: Array<{
          type: 'Feature'
          geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'Point'; coordinates: number[] }
          properties: { name?: string }
        }> = [
          ...places.map((place) => ({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [place.longitude, place.latitude] },
            properties: { name: place.name },
          })),
        ]
        if (routeCoordinates.length > 1) {
          features.unshift({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: routeCoordinates },
            properties: {},
          })
        }
        map.addSource('visited-map', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features,
          },
        })
        map.addLayer({
          id: 'visited-halo',
          type: 'circle',
          source: 'visited-map',
          filter: ['==', '$type', 'Point'],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 12, 8, 32, 14, 90],
            'circle-color': '#fff7d6',
            'circle-opacity': 0.42,
            'circle-blur': 0.9,
            'circle-stroke-width': 1,
            'circle-stroke-color': '#f0c879',
            'circle-stroke-opacity': 0.9,
          },
        })
        map.addLayer({
          id: 'visited-route-glow',
          type: 'line',
          source: 'visited-map',
          filter: ['==', '$type', 'LineString'],
          paint: {
            'line-color': '#ffd98a',
            'line-width': 8,
            'line-opacity': 0.12,
            'line-blur': 5,
          },
          layout: { 'line-join': 'round', 'line-cap': 'round' },
        })
        map.addLayer({
          id: 'visited-route',
          type: 'line',
          source: 'visited-map',
          filter: ['==', '$type', 'LineString'],
          paint: {
            'line-color': '#e6aa56',
            'line-width': 2.5,
            'line-opacity': 0.92,
            'line-dasharray': [2, 2],
          },
          layout: { 'line-join': 'round', 'line-cap': 'round' },
        })
      }
    }

    if (map.isStyleLoaded()) updateScratchLayers()
    else map.once('load', updateScratchLayers)
  }, [mapStyle, places, explorationPoints])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !containerRef.current) return

    if (mapStyle !== 'scratch') {
      fogRef.current?.remove()
      fogRef.current = null
      return
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'scratch-fog')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')

    const defs = document.createElementNS(svg.namespaceURI, 'defs')
    const mask = document.createElementNS(svg.namespaceURI, 'mask')
    const maskId = `scratch-reveal-${createMaskId()}`
    mask.setAttribute('id', maskId)
    mask.setAttribute('maskUnits', 'userSpaceOnUse')
    const maskBackground = document.createElementNS(svg.namespaceURI, 'rect')
    maskBackground.setAttribute('width', '100%')
    maskBackground.setAttribute('height', '100%')
    maskBackground.setAttribute('fill', 'white')
    mask.appendChild(maskBackground)
    defs.appendChild(mask)
    svg.appendChild(defs)

    const fog = document.createElementNS(svg.namespaceURI, 'rect')
    fog.setAttribute('width', '100%')
    fog.setAttribute('height', '100%')
    fog.setAttribute('fill', '#d8ded4')
    fog.setAttribute('fill-opacity', '0.74')
    fog.setAttribute('mask', `url(#${maskId})`)
    svg.appendChild(fog)

    const route = document.createElementNS(svg.namespaceURI, 'polyline')
    route.setAttribute('class', 'scratch-route-preview')
    route.setAttribute('fill', 'none')
    svg.appendChild(route)

    containerRef.current.appendChild(svg)
    fogRef.current = svg

    const updateReveal = () => {
      const width = containerRef.current?.clientWidth || 0
      const height = containerRef.current?.clientHeight || 0
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`)

      mask.querySelectorAll('[data-reveal]').forEach((element) => element.remove())

      const revealPoints = [...explorationPoints].sort((a, b) =>
        a.timestamp.localeCompare(b.timestamp))
      const coordinates = revealPoints.map((point) =>
        map.project([point.longitude, point.latitude]))
      const zoom = map.getZoom()
      const radius = Math.max(18, Math.min(58, 18 + (zoom - 3) * 5))

      if (coordinates.length > 1) {
        const line = document.createElementNS(svg.namespaceURI, 'polyline')
        line.setAttribute('data-reveal', 'true')
        line.setAttribute('points', coordinates.map((point) => `${point.x},${point.y}`).join(' '))
        line.setAttribute('fill', 'none')
        line.setAttribute('stroke', 'black')
        line.setAttribute('stroke-width', String(radius * 0.72))
        line.setAttribute('stroke-linecap', 'round')
        line.setAttribute('stroke-linejoin', 'round')
        mask.appendChild(line)

        route.setAttribute('points', coordinates.map((point) => `${point.x},${point.y}`).join(' '))
        route.setAttribute('stroke', '#f3c779')
        route.setAttribute('stroke-width', '2.5')
        route.setAttribute('stroke-dasharray', '5 6')
        route.setAttribute('stroke-linecap', 'round')
        route.setAttribute('stroke-linejoin', 'round')
      } else {
        route.removeAttribute('points')
      }

      coordinates.forEach((point) => {
        const circle = document.createElementNS(svg.namespaceURI, 'circle')
        circle.setAttribute('data-reveal', 'true')
        circle.setAttribute('cx', String(point.x))
        circle.setAttribute('cy', String(point.y))
        circle.setAttribute('r', String(radius))
        circle.setAttribute('fill', 'black')
        mask.appendChild(circle)
      })
    }

    updateReveal()
    map.on('move', updateReveal)
    map.on('zoom', updateReveal)
    map.on('resize', updateReveal)

    return () => {
      map.off('move', updateReveal)
      map.off('zoom', updateReveal)
      map.off('resize', updateReveal)
      svg.remove()
      fogRef.current = null
    }
  }, [mapStyle, places, explorationPoints])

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

  return <div ref={containerRef} className={`h-full w-full map-markers-${markerSize} map-style-${mapStyle}`} aria-label="Mapa světa" />
}
