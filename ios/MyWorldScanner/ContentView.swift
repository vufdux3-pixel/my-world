import SwiftUI

@main
struct MyWorldScannerApp: App {
    var body: some Scene {
        WindowGroup {
            TabView {
                NavigationStack {
                    NativeTrackingView()
                        .navigationTitle("MyWorld mapa")
                }
                .tabItem {
                    Label("Mapa", systemImage: "map")
                }

                NavigationStack {
                    ScannerView()
                        .navigationTitle("MyWorld 3D")
                }
                .tabItem {
                    Label("3D", systemImage: "cube")
                }
            }
        }
    }
}
