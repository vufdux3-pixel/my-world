import CoreLocation
import MapKit
import SwiftUI

struct TrackedLocation: Codable, Identifiable {
    let id: UUID
    let latitude: Double
    let longitude: Double
    let altitude: Double?
    let speed: Double?
    let accuracy: Double
    let timestamp: Date
}

final class LocationTracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var points: [TrackedLocation] = []
    @Published private(set) var isTracking = false
    @Published private(set) var authorizationStatus: CLAuthorizationStatus = .notDetermined
    @Published private(set) var statusMessage = "Připraveno"

    private let manager = CLLocationManager()
    private let fileURL: URL

    override init() {
        let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        fileURL = directory.appendingPathComponent("myworld-exploration.json")
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 8
        manager.activityType = .otherNavigation
        manager.pausesLocationUpdatesAutomatically = false
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        points = Self.load(from: fileURL)
    }

    func requestPermission() {
        switch manager.authorizationStatus {
        case .notDetermined:
            manager.requestAlwaysAuthorization()
        case .authorizedAlways, .authorizedWhenInUse:
            statusMessage = "Poloha povolena"
        case .denied, .restricted:
            statusMessage = "Povolte vždycky přístup k poloze v Nastavení"
        @unknown default:
            statusMessage = "Stav oprávnění není znám"
        }
    }

    func startTracking() {
        guard manager.authorizationStatus == .authorizedAlways ||
                manager.authorizationStatus == .authorizedWhenInUse else {
            requestPermission()
            return
        }
        manager.startUpdatingLocation()
        isTracking = true
        statusMessage = "Sledování probíhá"
    }

    func stopTracking() {
        manager.stopUpdatingLocation()
        isTracking = false
        statusMessage = "Sledování zastaveno"
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorizationStatus = manager.authorizationStatus
        if manager.authorizationStatus == .authorizedAlways {
            statusMessage = "Poloha povolena na pozadí"
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 100 else { return }

        let point = TrackedLocation(
            id: UUID(),
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            altitude: location.altitude.isFinite ? location.altitude : nil,
            speed: location.speed >= 0 ? location.speed : nil,
            accuracy: location.horizontalAccuracy,
            timestamp: location.timestamp
        )
        points.append(point)
        if points.count > 50000 {
            points.removeFirst(points.count - 50000)
        }
        save()
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        statusMessage = "GPS chyba: \(error.localizedDescription)"
    }

    var distanceMeters: Double {
        guard points.count > 1 else { return 0 }
        return zip(points.dropFirst(), points).reduce(0) { total, pair in
            let previous = CLLocation(latitude: pair.1.latitude, longitude: pair.1.longitude)
            let current = CLLocation(latitude: pair.0.latitude, longitude: pair.0.longitude)
            return total + previous.distance(from: current)
        }
    }

    var currentAltitude: Double? { points.last?.altitude }
    var currentSpeed: Double? { points.last?.speed }

    private func save() {
        guard let data = try? JSONEncoder().encode(points) else { return }
        try? data.write(to: fileURL, options: .atomic)
    }

    private static func load(from url: URL) -> [TrackedLocation] {
        guard let data = try? Data(contentsOf: url),
              let points = try? JSONDecoder().decode([TrackedLocation].self, from: data) else {
            return []
        }
        return points
    }
}

final class ScratchMapOverlay: NSObject, MKOverlay {
    let points: [TrackedLocation]
    var boundingMapRect: MKMapRect { MKMapRect.world }

    init(points: [TrackedLocation]) {
        self.points = points
        super.init()
    }

    final class ScratchMapOverlayRenderer: MKOverlayRenderer {
        override func draw(_ mapRect: MKMapRect, zoomScale: MKZoomScale, in context: CGContext) {
            guard let overlay = overlay as? ScratchMapOverlay else { return }
            context.setFillColor(UIColor(red: 0.72, green: 0.76, blue: 0.74, alpha: 0.78).cgColor)
            context.fill(rect(for: mapRect))

            context.saveGState()
            context.setBlendMode(.clear)

            if overlay.points.count > 1 {
                let path = CGMutablePath()
                let mapPoints = overlay.points.map {
                    MKMapPoint(CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude))
                }
                for (index, point) in mapPoints.enumerated() {
                    let x = (point.x - mapRect.origin.x) * Double(zoomScale)
                    let y = (point.y - mapRect.origin.y) * Double(zoomScale)
                    if index == 0 {
                        path.move(to: CGPoint(x: x, y: y))
                    } else {
                        path.addLine(to: CGPoint(x: x, y: y))
                    }
                }
                context.addPath(path)
                context.setLineCap(.round)
                context.setLineJoin(.round)
                context.setLineWidth(90 * zoomScale)
                context.strokePath()
            }

            for point in overlay.points {
                let mapPoint = MKMapPoint(CLLocationCoordinate2D(latitude: point.latitude, longitude: point.longitude))
                let x = (mapPoint.x - mapRect.origin.x) * Double(zoomScale)
                let y = (mapPoint.y - mapRect.origin.y) * Double(zoomScale)
                let radius = 52 * zoomScale
                context.addEllipse(in: CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2))
                context.fillPath()
            }
            context.restoreGState()
        }
    }

    struct ScratchMapView: UIViewRepresentable {
        let tracker: LocationTracker

        func makeUIView(context: Context) -> MKMapView {
            let mapView = MKMapView(frame: .zero)
            mapView.delegate = context.coordinator
            mapView.showsUserLocation = true
            mapView.userTrackingMode = .follow
            mapView.pointOfInterestFilter = .excludingAll
            mapView.mapType = .mutedStandard
            return mapView
        }

        func updateUIView(_ mapView: MKMapView, context: Context) {
            mapView.removeOverlays(mapView.overlays)
            mapView.addOverlay(ScratchMapOverlay(points: tracker.points), level: .aboveRoads)

            let existingPolyline = mapView.overlays.compactMap { $0 as? MKPolyline }
            mapView.removeOverlays(existingPolyline)
            if tracker.points.count > 1 {
                let coordinates = tracker.points.map {
                    CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude)
                }
                mapView.addOverlay(MKPolyline(coordinates: coordinates, count: coordinates.count), level: .aboveRoads)
            }
        }

        func makeCoordinator() -> Coordinator { Coordinator() }

        final class Coordinator: NSObject, MKMapViewDelegate {
            func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
                if let scratchOverlay = overlay as? ScratchMapOverlay {
                    return ScratchMapOverlayRenderer(overlay: scratchOverlay)
                }
                if let polyline = overlay as? MKPolyline {
                    let renderer = MKPolylineRenderer(polyline: polyline)
                    renderer.strokeColor = UIColor.systemYellow
                    renderer.lineWidth = 3
                    return renderer
                }
                return MKOverlayRenderer(overlay: overlay)
            }
        }
    }

    struct NativeTrackingView: View {
        @StateObject private var tracker = LocationTracker()

        var body: some View {
            ZStack(alignment: .bottom) {
                ScratchMapView(tracker: tracker)
                    .ignoresSafeArea()

                VStack(alignment: .leading, spacing: 8) {
                    Text(tracker.statusMessage)
                        .font(.caption)
                        .bold()
                    HStack {
                        Label(String(format: "%.1f km", tracker.distanceMeters / 1000), systemImage: "figure.walk")
                        if let altitude = tracker.currentAltitude {
                            Label(String(format: "%.0f m n. m.", altitude), systemImage: "mountain.2")
                        }
                        if let speed = tracker.currentSpeed {
                            Label(String(format: "%.1f km/h", speed * 3.6), systemImage: "speedometer")
                        }
                    }
                    .font(.caption)

                    HStack {
                        Button(tracker.isTracking ? "Zastavit" : "Sledovat") {
                            tracker.isTracking ? tracker.stopTracking() : tracker.startTracking()
                        }
                        .buttonStyle(.borderedProminent)
                        Button("Povolit vždycky") { tracker.requestPermission() }
                            .buttonStyle(.bordered)
                    }
                }
                .padding()
                .background(.ultraThinMaterial)
                .clipShape(RoundedRectangle(cornerRadius: 16))
                .padding()
            }
        }
    }

    var coordinate: CLLocationCoordinate2D {
        points.last.map { CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude) }
            ?? CLLocationCoordinate2D(latitude: 50.0755, longitude: 14.4378)
    }
}
