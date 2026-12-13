import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

struct Tile: Decodable {
    let file: String
    let x, y, width, height: Int
}
struct Capture: Decodable {
    let width, height, scale: Int
    let tiles: [Tile]
}
struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

func bitmap(_ width: Int, _ height: Int) throws -> CGContext {
    guard width > 0, height > 0, width <= 32768, height <= 32768, width * height <= 128_000_000,
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
            bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
    else { throw Failure("Cannot allocate canvas. Lower the capture scale.") }
    return context
}

// Read the registration bar from the frame, not an assumed Retina multiplier.
// Alternating green/magenta also rejects a stale frame after a tile change.
func registration(_ image: CGImage, odd: Bool) throws -> (x: Int, y: Int, scale: Double) {
    let w = image.width, h = min(image.height, 512)
    let sample = try bitmap(w, h)
    sample.draw(image, in: CGRect(x: 0, y: h - image.height, width: w, height: image.height))
    let data = sample.data!.assumingMemoryBound(to: UInt8.self)
    for y in 0..<h {
        var span = 0
        for x in 0..<w {
            let p = (y * w + x) * 4
            let matches = odd ? data[p] > 235 && data[p+1] < 20 && data[p+2] > 235
                              : data[p] < 20 && data[p+1] > 235 && data[p+2] < 20
            if matches { span += 1 }
            else {
                if span >= 64 {
                    let scale = Double(span) / 128
                    return (x - span, y + Int((16 * scale).rounded()), scale)
                }
                span = 0
            }
        }
    }
    throw Failure("Herdr did not draw the requested capture tile.")
}

func assemble(_ plan: Capture, _ destination: URL) throws {
    var canvas: CGContext?, density = 0.0
    for (index, tile) in plan.tiles.enumerated() {
        try autoreleasepool {
            let url = URL(fileURLWithPath: tile.file)
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
            else { throw Failure("Cannot read Herdr frame \(index + 1).") }
            let mark = try registration(image, odd: index % 2 == 1)
            func px(_ n: Int) -> Int { Int((Double(n) * mark.scale).rounded()) }
            if index == 0 {
                density = mark.scale
                canvas = try bitmap(px(plan.width), px(plan.height))
            }
            let x = px(tile.x), y = px(tile.y), w = px(tile.x + tile.width) - x, h = px(tile.y + tile.height) - y
            guard let canvas, mark.scale == density, mark.x + w <= image.width, mark.y + h <= image.height,
                let region = image.cropping(to: CGRect(x: mark.x, y: mark.y, width: w, height: h))
            else { throw Failure("The desktop scale or window size changed during capture.") }
            canvas.draw(region, in: CGRect(x: x, y: canvas.height - y - h, width: w, height: h))
        }
    }
    guard var image = canvas?.makeImage() else { throw Failure("No frames to capture.") }
    // Resample only once, across joins, if the desktop clamped the app zoom.
    if density != Double(plan.scale) {
        let output = try bitmap(plan.width * plan.scale, plan.height * plan.scale)
        output.interpolationQuality = .high
        output.draw(image, in: CGRect(x: 0, y: 0, width: output.width, height: output.height))
        guard let resized = output.makeImage() else { throw Failure("Cannot resize capture.") }
        image = resized
    }
    guard let png = CGImageDestinationCreateWithURL(destination as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { throw Failure("Cannot create capture PNG.") }
    CGImageDestinationAddImage(png, image, nil)
    guard CGImageDestinationFinalize(png) else { throw Failure("Cannot finish capture PNG.") }
    print(density)
}

do {
    guard CommandLine.arguments.count == 3 else { throw Failure("Usage: capture.swift plan.json destination.png") }
    let input = URL(fileURLWithPath: CommandLine.arguments[1])
    let plan = try JSONDecoder().decode(Capture.self, from: Data(contentsOf: input))
    try assemble(plan, URL(fileURLWithPath: CommandLine.arguments[2]))
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
