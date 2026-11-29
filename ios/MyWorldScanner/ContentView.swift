import SwiftUI

@main
struct MyWorldScannerApp: App {
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                ScannerView()
                    .navigationTitle("MyWorld 3D")
            }
        }
    }
}
