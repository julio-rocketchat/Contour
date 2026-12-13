import Foundation
import CoreText
import CoreGraphics
import ImageIO

struct Label: Decodable {
    let text: String, color: String, mono: Bool, bold: Bool
}

// Fixed-size masks keep the cache independent of zoom, wrapping and alignment.
func draw(_ label: Label, to url: URL, remaining: Int) -> [Double]? {
    let family = label.mono ? "Geist Mono" : "Helvetica"
    let base = CTFontCreateWithName(family as CFString, 24, nil)
    guard CTFontCopyFamilyName(base) as String == family,
          let rgb = UInt32(label.color.dropFirst(), radix: 16) else { return nil }
    let font = label.bold ? CTFontCreateCopyWithSymbolicTraits(base, 24, nil, .boldTrait, .boldTrait) : base
    guard let font else { return nil }
    let ink = CGColor(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                      blue: Double(rgb & 255) / 255, alpha: 1)
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: label.text, attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): ink,
        // Match the weight of small, smoothed GPUI text after downsampling.
        NSAttributedString.Key(kCTStrokeWidthAttributeName as String): -3.2,
    ]))
    let advance = CTLineGetTypographicBounds(line, nil, nil, nil)
    let width = Int(ceil(advance)) + 6
    guard width <= 2048, width * 36 <= remaining,
          let context = CGContext(data: nil, width: width, height: 36, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    context.textPosition = CGPoint(x: 3, y: 18 - (CTFontGetAscent(font) - CTFontGetDescent(font)) / 2)
    CTLineDraw(line, context)
    guard let image = context.makeImage(),
          let output = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(output, image, nil)
    return CGImageDestinationFinalize(output) ? [Double(width), advance] : nil
}

let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let first = Int(CommandLine.arguments[2])!
var remaining = Int(CommandLine.arguments[3])!
let input = folder.appendingPathComponent("lines.json")
let labels = try JSONDecoder().decode([Label].self, from: Data(contentsOf: input))
try FileManager.default.removeItem(at: input)
let font = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("typefaces/GeistMono-Variable.ttf")
CTFontManagerRegisterFontsForURL(font as CFURL, .process, nil)
var rows = [[Double]?]()
for (i, label) in labels.enumerated() {
    let row = draw(label, to: folder.appendingPathComponent("\(first+i).png"), remaining: remaining)
    if let row { remaining -= Int(row[0]) * 36 }
    rows.append(row)
}
FileHandle.standardOutput.write(try JSONEncoder().encode(rows))
