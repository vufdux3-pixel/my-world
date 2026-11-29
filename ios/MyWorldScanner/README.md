# MyWorld LiDAR Scanner

This folder contains the source for the optional iPhone companion app. It is an iOS-only
ARKit project and must be built in Xcode on macOS.

## Required capabilities

- iPhone 12 Pro or newer with LiDAR
- Deployment target iOS 16+
- Camera permission
- `NSCameraUsageDescription`
- `LSSupportsOpeningDocumentsInPlace`
- Shared Safari URL scheme to open MyWorld

## Recommended Xcode setup

1. Create an App project in Xcode named `MyWorldScanner`.
2. Set interface to SwiftUI and language to Swift.
3. Add `ContentView.swift` and `ScannerView.swift` to the app target.
4. Set team/signing and enable RealityKit.
5. Build on a physical iPhone; simulator scanning is unavailable.

The app starts an ARWorldTrackingConfiguration with scene reconstruction, captures the
mesh, exports a USDZ document, and opens MyWorld through a configurable HTTPS deep link.
