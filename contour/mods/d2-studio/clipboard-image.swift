import AppKit
import Foundation
import UniformTypeIdentifiers

// Read only image representations, never file promises or URLs from the pasteboard.
func main() throws -> Int32 {
    let args = CommandLine.arguments
    guard args.count == 3 else { throw NSError(domain: "D2Studio", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid clipboard image request."]) }
    let pasteboard = NSPasteboard.general
    let types = pasteboard.types ?? []
    let preferred: [NSPasteboard.PasteboardType] = [.png, .tiff]
    let imageTypes = preferred.filter { types.contains($0) } + types.filter {
        !preferred.contains($0) && UTType($0.rawValue)?.conforms(to: .image) == true
    }
    guard let type = imageTypes.first else {
        print("null")
        return 0
    }
    guard let data = pasteboard.data(forType: type), !data.isEmpty, data.count <= 40 * 1024 * 1024 else {
        throw NSError(domain: "D2Studio", code: 1, userInfo: [NSLocalizedDescriptionKey: "The clipboard image is empty or exceeds 40 MiB."])
    }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("d2-studio-clipboard-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: file) }
    try data.write(to: file, options: .atomic)
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/swift")
    process.arguments = ["\(args[1])/mods/d2-studio/image-assets.swift", "import", file.path, args[2], args[1], "data/d2-studio-images"]
    try process.run()
    process.waitUntilExit()
    return process.terminationStatus
}

do { exit(try main()) }
catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
