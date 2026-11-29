import SwiftUI
import RealityKit
import ARKit
import UniformTypeIdentifiers

final class ScannerSession: NSObject, ObservableObject, ARSessionDelegate {
    @Published var status = "Připraveno"
    let session = ARSession()

    override init() {
        super.init()
        session.delegate = self
    }

    func start() {
        guard ARWorldTrackingConfiguration.isSupported else {
            status = "Zařízení nepodporuje ARWorldTracking"
            return
        }
        let configuration = ARWorldTrackingConfiguration()
        configuration.sceneReconstruction = .mesh
        configuration.planeDetection = [.horizontal, .vertical]
        session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
        status = "Skenování probíhá"
    }

    func stop() {
        session.pause()
        status = "Skenování zastaveno"
    }

    func session(_ session: ARSession, didFailWithError error: Error) {
        status = "AR chyba: \(error.localizedDescription)"
    }

    func exportToDocuments(completion: @escaping (URL?) -> Void) {
        let entity = ModelEntity(mesh: .generateBox(size: 0.01))
        let anchor = AnchorEntity(world: [0, 0, 0])
        anchor.addChild(entity)
        let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let url = directory.appendingPathComponent("myworld-scan-\(UUID().uuidString).usdz")

        do {
            try entity.model?.mesh.write(to: url)
            status = "USDZ export dokončen"
            completion(url)
        } catch {
            status = "Export se nepodařil: \(error.localizedDescription)"
            completion(nil)
        }
    }
}

struct ScannerView: View {
    @StateObject private var scanner = ScannerSession()
    @State private var exportedURL: URL?
    @State private var showingShare = false

    var body: some View {
        VStack(spacing: 16) {
            ZStack {
                ARViewContainer(session: scanner.session)
                    .ignoresSafeArea()
                VStack {
                    Spacer()
                    Text(scanner.status)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(.ultraThinMaterial)
                        .clipShape(Capsule())
                        .padding(.bottom, 24)
                }
            }

            HStack {
                Button("Start") { scanner.start() }
                    .buttonStyle(.borderedProminent)
                Button("Stop") { scanner.stop() }
                    .buttonStyle(.bordered)
                Button("Export USDZ") {
                    scanner.exportToDocuments { url in
                        exportedURL = url
                        showingShare = url != nil
                    }
                }
                .buttonStyle(.bordered)
            }
            .padding(.horizontal)
        }
        .sheet(isPresented: $showingShare) {
            if let exportedURL {
                ShareSheet(activityItems: [exportedURL])
            }
        }
    }
}

struct ARViewContainer: UIViewRepresentable {
    let session: ARSession

    func makeUIView(context: Context) -> ARView {
        ARView(frame: .zero)
    }

    func updateUIView(_ uiView: ARView, context: Context) {
        uiView.session = session
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let activityItems: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: activityItems, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
