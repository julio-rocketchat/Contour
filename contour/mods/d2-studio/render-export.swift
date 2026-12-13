import Foundation
import AppKit
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers
import CryptoKit

struct ExportError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

// Keep sanitizedSVG identical to image-assets.swift; cached assets remain untrusted.
func sanitizedSVG(_ data: Data) throws -> Data {
    func fail(_ reason: String) -> NSError { NSError(domain: "D2Studio.SVG", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unsafe or unsupported SVG: \(reason)"]) }
    guard data.count <= 4 * 1024 * 1024, let source = String(data: data, encoding: .utf8) else {
        throw fail("use a UTF-8 SVG of at most 4 MiB.")
    }
    guard source.range(of: #"<!(?!--|\[CDATA\[)|<\?(?!xml\s)|<(?:[A-Za-z0-9_-]+:)?(?:script|foreignObject|font|font-face|text|tspan|image|animate|animateTransform|set)\b"#,
        options: [.regularExpression, .caseInsensitive]) == nil else {
        throw fail("DTDs, entities, processing instructions, scripts, text/fonts, embedded images, and animation are not allowed.")
    }
    let document: XMLDocument
    do { document = try XMLDocument(data: data, options: [.nodeLoadExternalEntitiesNever]) }
    catch { throw fail("invalid XML. \(error.localizedDescription)") }
    let elements = Set("svg g a defs path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath mask use symbol title desc style".split(separator: " ").map(String.init))
    let properties = Set("fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity color stop-color stop-opacity clip-path clip-rule mask display visibility overflow color-interpolation color-rendering shape-rendering vector-effect paint-order isolation mix-blend-mode enable-background marker marker-start marker-mid marker-end font-style font-variant font-weight font-stretch font-size line-height font-family -inkscape-font-specification text-indent text-align text-decoration text-decoration-line letter-spacing word-spacing text-transform writing-mode direction baseline-shift text-anchor".split(separator: " ").map(String.init))
    let attributes = properties.union(Set("id class style transform d points x y x1 y1 x2 y2 cx cy r rx ry width height viewBox preserveAspectRatio version gradientUnits gradientTransform spreadMethod offset fx fy fr clipPathUnits maskUnits maskContentUnits pathLength href xlink:href xml:space".split(separator: " ").map(String.init)))
    let identifier = #"[A-Za-z0-9_.:/-]{1,256}"#
    let fragment = "^#" + identifier + "$"
    let cssURLPattern = #"(?i)url\s*\(\s*['"]?#(\#(identifier))['"]?\s*\)"#
    let urlReferences = try NSRegularExpression(pattern: cssURLPattern)
    var stylesheetReferences = Set<String>(), paintReferences = Set<String>()
    func safeValue(_ value: String) throws {
        guard !value.contains("\\"), !value.contains("@"), !value.contains("/*") else {
            throw fail("external resources and escaped CSS are not allowed.")
        }
        let withoutURLs = urlReferences.stringByReplacingMatches(in: value, range: NSRange(value.startIndex..., in: value), withTemplate: "")
        guard withoutURLs.range(of: #"(?i)(?:https?|file|data|javascript):|expression\s*\("#, options: .regularExpression) == nil else {
            throw fail("external resources are not allowed.")
        }
        if withoutURLs.range(of: #"(?i)url\s*\("#, options: .regularExpression) != nil { throw fail("only local fragment CSS URLs are allowed.") }
        let functions = try NSRegularExpression(pattern: #"([A-Za-z_-][A-Za-z0-9_-]*)\s*\("#)
        let range = NSRange(withoutURLs.startIndex..., in: withoutURLs)
        for match in functions.matches(in: withoutURLs, range: range) {
            let name = (withoutURLs as NSString).substring(with: match.range(at: 1)).lowercased()
            guard ["rgb", "rgba", "hsl", "hsla"].contains(name) else { throw fail("unsupported CSS function \(name).") }
        }
    }
    func propertyValue(_ property: String, _ value: String) throws {
        try safeValue(value)
        if ["mask", "clip-path"].contains(property),
           value.range(of: #"(?i)^\s*inherit(?:\s*!\s*important)?\s*$"#, options: .regularExpression) != nil {
            throw fail("inherited masks/clip paths are unsupported; use explicit fragment attributes.")
        }
        if property == "fill" || property == "stroke" {
            for match in urlReferences.matches(in: value, range: NSRange(value.startIndex..., in: value)) {
                paintReferences.insert((value as NSString).substring(with: match.range(at: 1)))
            }
        }
    }
    func declarations(_ css: String, stylesheet: Bool = false) throws {
        for declaration in css.split(separator: ";") where !declaration.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            guard let colon = declaration.firstIndex(of: ":") else { throw fail("invalid CSS declaration.") }
            let property = declaration[..<colon].trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard properties.contains(property) else { throw fail("unsupported CSS property \(property).") }
            let value = String(declaration[declaration.index(after: colon)...])
            try propertyValue(property, value)
            if stylesheet {
                let matches = urlReferences.matches(in: value, range: NSRange(value.startIndex..., in: value))
                if !matches.isEmpty {
                    guard property == "fill" || property == "stroke" else {
                        throw fail("stylesheet fragment URLs support only gradient fills/strokes; put masks/clips on explicit attributes.")
                    }
                    for match in matches { stylesheetReferences.insert((value as NSString).substring(with: match.range(at: 1))) }
                }
            }
        }
    }
    // The empty owner is a synthetic document root; real SVG IDs cannot be empty.
    // Subtree weights count geometry even when neither it nor its callers have IDs.
    var count = 0, ids = Set<String>(), references = [String](), graph = [String: [String]]()
    var baseWeights = [String: Int](), elementTypes = [String: String](), gradientTargets = [String](), edgeCount = 0
    func reference(_ target: String, owners: [String]) throws {
        edgeCount += owners.count
        guard edgeCount <= 100000 else { throw fail("too many fragment references.") }
        references.append(target)
        for owner in owners { graph[owner, default: []].append(target) }
    }
    func walk(_ element: XMLElement, depth: Int, owners: [String], inGradient: Bool = false) throws {
        count += 1
        guard count <= 20000, depth <= 64 else { throw fail("too many elements or nested groups.") }
        let name = element.name ?? ""
        if name == "metadata" || name == "sodipodi:namedview" { element.detach(); return }
        guard element.uri == nil || element.uri == "" || element.uri == "http://www.w3.org/2000/svg" else { throw fail("unsupported rendering namespace.") }
        let local = name.hasPrefix("svg:") ? String(name.dropFirst(4)) : name
        guard elements.contains(local) else { throw fail("unsupported element \(name).") }
        if inGradient, !["stop", "title", "desc"].contains(local) { throw fail("gradients may contain only stops and descriptions.") }
        let isGradient = local == "linearGradient" || local == "radialGradient"
        element.name = local
        var currentOwners = owners
        if let id = element.attribute(forName: "id")?.stringValue {
            guard id.range(of: "^" + identifier + "$", options: .regularExpression) != nil,
                  ids.insert(id).inserted else { throw fail("invalid or duplicate element ID.") }
            currentOwners.append(id)
            elementTypes[id] = local
        }
        for owner in currentOwners { baseWeights[owner, default: 0] += 1 }
        for attribute in element.attributes ?? [] {
            let key = attribute.name ?? "", value = attribute.stringValue ?? ""
            if key.hasPrefix("inkscape:") || key.hasPrefix("sodipodi:") { element.removeAttribute(forName: key); continue }
            if key == "type" {
                guard local == "style", value.lowercased() == "text/css" else { throw fail("unsupported content type.") }
                continue
            }
            if key.hasPrefix("data-") || ["aria-label", "aria-hidden", "role", "focusable", "pointer-events"].contains(key) { element.removeAttribute(forName: key); continue }
            guard !key.lowercased().hasPrefix("on"), attributes.contains(key) else { throw fail("unsupported attribute \(key).") }
            if key == "href" || key == "xlink:href" {
                guard value.range(of: fragment, options: .regularExpression) != nil else { throw fail("only local fragment hrefs are allowed.") }
                let target = String(value.dropFirst())
                try reference(target, owners: currentOwners)
                if isGradient { gradientTargets.append(target) }
            } else if key == "style" { try declarations(value) }
            else if properties.contains(key) { try propertyValue(key, value) }
            else if value.contains("\\") || value.contains("@") { throw fail("unsupported escaped attribute.") }
            for match in urlReferences.matches(in: value, range: NSRange(value.startIndex..., in: value)) {
                let target = (value as NSString).substring(with: match.range(at: 1))
                try reference(target, owners: currentOwners)
            }
        }
        for child in element.children ?? [] {
            if let nested = child as? XMLElement { try walk(nested, depth: depth + 1, owners: currentOwners, inGradient: inGradient || isGradient) }
            else if child.kind == .comment { child.detach() }
            else if child.kind == .text {
                let text = child.stringValue ?? ""
                if local == "style" {
                    guard text.count <= 262144, !text.contains("@"), !text.contains("\\"), !text.contains("/*") else { throw fail("unsupported stylesheet.") }
                    var rest = text[...]
                    while !rest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        guard let open = rest.firstIndex(of: "{"), let close = rest[open...].firstIndex(of: "}") else { throw fail("invalid stylesheet.") }
                        let selector = String(rest[..<open])
                        guard selector.range(of: #"^[A-Za-z0-9_./#,\s>+*:\[\]="|~-]+$"#, options: .regularExpression) != nil else { throw fail("unsupported CSS selector.") }
                        try declarations(String(rest[rest.index(after: open)..<close]), stylesheet: true)
                        rest = rest[rest.index(after: close)...]
                    }
                } else if !["title", "desc"].contains(local), !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw fail("unexpected text content.") }
            } else { throw fail("unsupported XML content.") }
        }
        element.namespaces = nil
    }
    guard let root = document.rootElement(), ["svg", "svg:svg"].contains(root.name ?? ""),
          root.uri == nil || root.uri == "" || root.uri == "http://www.w3.org/2000/svg" else { throw fail("expected an SVG root.") }
    try walk(root, depth: 0, owners: [""])
    for reference in references where !ids.contains(reference) { throw fail("unresolved fragment #\(reference).") }
    for target in gradientTargets + Array(paintReferences) {
        guard let type = elementTypes[target], type == "linearGradient" || type == "radialGradient" else {
            throw fail("gradient links and fill/stroke URLs must reference local linear/radial gradients; pattern paints are unsupported.")
        }
    }
    var visiting = Set<String>(), visited = Set<String>(), expansion = [String: Int]()
    func visit(_ id: String) throws {
        if visited.contains(id) { return }
        guard visiting.insert(id).inserted else { throw fail("cyclic fragment references.") }
        guard visiting.count <= 64 else { throw fail("fragment references are too deeply nested.") }
        var weight = baseWeights[id] ?? 1
        for target in graph[id] ?? [] {
            try visit(target)
            weight += expansion[target] ?? 1
            guard weight <= 100000 else { throw fail("fragment expansion is too complex.") }
        }
        expansion[id] = weight
        visiting.remove(id); visited.insert(id)
    }
    for id in graph.keys { try visit(id) }
    try visit("")
    let documentWeight = expansion[""] ?? count
    var totalWeight = documentWeight
    // Stylesheet selectors and inheritance can apply a paint to every expanded
    // drawing element. Count that conservative upper bound, not just each rule.
    // Stylesheet URLs allow only terminal gradients. Masks and clips require
    // explicit, non-inherited attributes; patterns are unsupported.
    for target in stylesheetReferences {
        try visit(target)
        totalWeight += documentWeight * (expansion[target] ?? 1)
        guard totalWeight <= 100000 else { throw fail("aggregate stylesheet/fragment expansion is too complex.") }
    }
    root.namespaces = [XMLNode.namespace(withName: "", stringValue: "http://www.w3.org/2000/svg") as! XMLNode,
        XMLNode.namespace(withName: "xlink", stringValue: "http://www.w3.org/1999/xlink") as! XMLNode]
    return Data(root.xmlString.utf8)
}
struct Box: Decodable {
    let x: Double, y: Double, width: Double, height: Double
    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}
struct Command: Decodable {
    let op: String
    let values: [Double]
    init(from decoder: Decoder) throws {
        var array = try decoder.unkeyedContainer()
        op = try array.decode(String.self)
        var values: [Double] = []
        while !array.isAtEnd { values.append(try array.decode(Double.self)) }
        let count = ["M": 2, "L": 2, "C": 6, "Z": 0][op]
        guard count == values.count, values.allSatisfy({ $0.isFinite }) else { throw ExportError("Invalid scene path command.") }
        self.values = values
    }
}
struct TextLine: Decodable {
    let text: String
    let x: Double, y: Double, width: Double, height: Double
}
struct Primitive: Decodable {
    let type: String
    let commands: [Command]?
    let fill: String?, stroke: String?, width: Double?, dash: [Double]?
    let box: Box?, fontFamily: String?, fontSize: Double?, color: String?
    let filePath: String?, mime: String?
    let opacity: Double?
    let bold: Bool?, italic: Bool?, textAlign: String?, lines: [TextLine]?
}
struct Scene: Decodable {
    let primitives: [Primitive]
    let background: String?
}
struct Document: Decodable {
    let scene: Scene
    let viewport: Box
    let background: Bool
    let scale: Double
    let svg: String?
}

// CSS named colors are also valid native canvas/D2 colors. Hex alpha is RGBA,
// including the eight-digit selection/theme colors used by the app.
let namedColors: [String: String] = {
    let entries = "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgrey:a9a9a9 darkgreen:006400 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 grey:808080 green:008000 greenyellow:adff2f honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgrey:d3d3d3 lightgreen:90ee90 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32"
    return Dictionary(uniqueKeysWithValues: entries.split(separator: " ").map { entry in
        let pair = entry.split(separator: ":")
        return (String(pair[0]), String(pair[1]))
    })
}()

func color(_ input: String) throws -> CGColor {
    let value = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if value == "none" || value == "transparent" { return CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 0) }
    let hex = value.hasPrefix("#") ? String(value.dropFirst()) : namedColors[value]
    if var hex = hex {
        if hex.count == 3 || hex.count == 4 { hex = hex.map { "\($0)\($0)" }.joined() }
        guard (hex.count == 6 || hex.count == 8), let bits = UInt64(hex, radix: 16) else { throw ExportError("Invalid color: \(input)") }
        let alpha: Double = hex.count == 8 ? Double(bits & 255) / 255 : 1
        let rgb = hex.count == 8 ? bits >> 8 : bits
        return CGColor(srgbRed: Double((rgb >> 16) & 255) / 255,
            green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255, alpha: alpha)
    }
    guard let open = value.firstIndex(of: "("), value.hasSuffix(")") else { throw ExportError("Unsupported color: \(input)") }
    let function = String(value[..<open])
    let components = value[value.index(after: open)..<value.index(before: value.endIndex)]
        .split(whereSeparator: { $0 == "," || $0 == "/" || $0.isWhitespace }).map(String.init)
    guard components.count == 3 || components.count == 4 else { throw ExportError("Invalid color: \(input)") }
    func channel(_ token: String, denominator: Double) throws -> Double {
        let percent = token.hasSuffix("%")
        guard let number = Double(percent ? String(token.dropLast()) : token), number.isFinite else { throw ExportError("Invalid color: \(input)") }
        return max(0, min(1, number / (percent ? 100 : denominator)))
    }
    let alpha = components.count == 4 ? try channel(components[3], denominator: 1) : 1
    if function == "rgb" || function == "rgba" {
        return try CGColor(srgbRed: channel(components[0], denominator: 255), green: channel(components[1], denominator: 255),
            blue: channel(components[2], denominator: 255), alpha: alpha)
    }
    if function == "hsl" || function == "hsla" {
        let token = components[0]
        let degrees: Double?
        if token.hasSuffix("turn") { degrees = Double(token.dropLast(4)).map { $0 * 360 } }
        else if token.hasSuffix("rad") { degrees = Double(token.dropLast(3)).map { $0 * 180 / .pi } }
        else if token.hasSuffix("deg") { degrees = Double(token.dropLast(3)) }
        else { degrees = Double(token) }
        guard let degrees = degrees, degrees.isFinite else { throw ExportError("Invalid hue: \(input)") }
        let hue = (degrees.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) / 60
        let saturation = try channel(components[1], denominator: 1), lightness = try channel(components[2], denominator: 1)
        let chroma = (1 - abs(2 * lightness - 1)) * saturation
        let x = chroma * (1 - abs(hue.truncatingRemainder(dividingBy: 2) - 1)), m = lightness - chroma / 2
        let rgb: (Double, Double, Double)
        switch hue {
        case ..<1: rgb = (chroma, x, 0)
        case ..<2: rgb = (x, chroma, 0)
        case ..<3: rgb = (0, chroma, x)
        case ..<4: rgb = (0, x, chroma)
        case ..<5: rgb = (x, 0, chroma)
        default: rgb = (chroma, 0, x)
        }
        return CGColor(srgbRed: rgb.0 + m, green: rgb.1 + m, blue: rgb.2 + m, alpha: alpha)
    }
    throw ExportError("Unsupported color: \(input)")
}

let appHome = ProcessInfo.processInfo.environment["HERDR_APP_HOME"].map { URL(fileURLWithPath: $0) }
    ?? URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
let imageCache = appHome.appendingPathComponent("data/d2-studio-images", isDirectory: true).standardizedFileURL

func imageData(_ path: String, mime: String) throws -> Data {
    let url = URL(fileURLWithPath: path).standardizedFileURL
    let vector = mime == "image/svg+xml"
    guard (vector || mime == "image/png"), url.pathExtension == (vector ? "svg" : "png"),
        url.deletingLastPathComponent().path == imageCache.path else { throw ExportError("Invalid cached image path.") }
    let info = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
    guard info.isRegularFile == true, info.isSymbolicLink != true, let size = info.fileSize,
        size > 0, size <= (vector ? 4 : 40) * 1024 * 1024 else { throw ExportError("Invalid cached image: \(path)") }
    let data = try Data(contentsOf: url)
    let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    guard hash == url.deletingPathExtension().lastPathComponent else { throw ExportError("Cached image content does not match its name.") }
    if vector { return try sanitizedSVG(data) }
    guard mime == "image/png", let source = CGImageSourceCreateWithData(data as CFData, nil),
        CGImageSourceGetType(source) as String? == UTType.png.identifier,
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
        let width = properties[kCGImagePropertyPixelWidth] as? Int,
        let height = properties[kCGImagePropertyPixelHeight] as? Int,
        width > 0, height > 0, width <= 8192, height <= 8192, width * height <= 32_000_000
    else { throw ExportError("Invalid cached PNG image: \(path)") }
    return data
}

func draw(_ document: Document, in context: CGContext, pixelScale: Double, canvasHeight: Double) throws {
    let viewport = document.viewport
    context.saveGState()
    defer { context.restoreGState() }
    // The PNG canvas rounds up to whole pixels. Align its top, not its bottom.
    context.translateBy(x: 0, y: canvasHeight)
    context.scaleBy(x: pixelScale, y: -pixelScale)
    context.translateBy(x: -viewport.x, y: -viewport.y)
    context.setAllowsAntialiasing(true)
    context.setShouldAntialias(true)
    if document.background, let background = document.scene.background {
        context.setFillColor(try color(background))
        context.fill(viewport.rect)
    }
    for primitive in document.scene.primitives {
        context.saveGState()
        defer { context.restoreGState() }
        let alpha = primitive.opacity ?? 1
        guard (0...1).contains(alpha) else { throw ExportError("Opacity must be between 0 and 1.") }
        context.setAlpha(alpha)
        if primitive.type == "path" {
            guard let commands = primitive.commands else { throw ExportError("Missing path commands.") }
            let path = CGMutablePath()
            for command in commands {
                let a = command.values
                switch command.op {
                case "M": path.move(to: CGPoint(x: a[0], y: a[1]))
                case "L": path.addLine(to: CGPoint(x: a[0], y: a[1]))
                case "C": path.addCurve(to: CGPoint(x: a[4], y: a[5]), control1: CGPoint(x: a[0], y: a[1]), control2: CGPoint(x: a[2], y: a[3]))
                case "Z": path.closeSubpath()
                default: throw ExportError("Unknown path command.")
                }
            }
            if let fill = primitive.fill {
                context.setFillColor(try color(fill))
                context.addPath(path)
                context.fillPath()
            }
            if let stroke = primitive.stroke {
                let width = primitive.width ?? 1
                guard width >= 0 else { throw ExportError("Negative stroke width.") }
                if width == 0 { continue }
                context.setStrokeColor(try color(stroke))
                context.setLineWidth(width)
                context.setMiterLimit(4)
                context.setLineCap(.butt)
                context.setLineJoin(.miter)
                if let dash = primitive.dash, !dash.isEmpty {
                    guard dash.allSatisfy({ $0 >= 0 }), dash.contains(where: { $0 > 0 }) else {
                        throw ExportError("Invalid stroke dash lengths.")
                    }
                    context.setLineDash(phase: 0, lengths: (dash.count.isMultiple(of: 2) ? dash : dash + dash).map { CGFloat($0) })
                }
                context.addPath(path)
                context.strokePath()
            }
        } else if primitive.type == "image" {
            guard let box = primitive.box, let filePath = primitive.filePath else { throw ExportError("Incomplete image primitive.") }
            let mime = primitive.mime ?? "image/png", data = try imageData(filePath, mime: mime)
            // Scene coordinates are top-down; cancel that flip for the image's
            // own pixels so PNG and PDF match the native image orientation.
            context.translateBy(x: box.x, y: box.y + box.height)
            context.scaleBy(x: 1, y: -1)
            context.interpolationQuality = .high
            let destination = CGRect(x: 0, y: 0, width: box.width, height: box.height)
            if mime == "image/svg+xml" {
                guard let image = NSImage(data: data) else { throw ExportError("Cannot decode sanitized SVG: \(filePath)") }
                // Draw the SVG representation directly; CGImage would flatten PDF vectors.
                NSGraphicsContext.saveGraphicsState()
                defer { NSGraphicsContext.restoreGraphicsState() }
                NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
                image.draw(in: destination, from: .zero, operation: .sourceOver, fraction: 1)
            } else {
                guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                    let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw ExportError("Cannot load image: \(filePath)") }
                context.draw(image, in: destination)
            }
        } else if primitive.type == "text" {
            guard let box = primitive.box, let family = primitive.fontFamily, let size = primitive.fontSize,
                let ink = primitive.color, let lines = primitive.lines else { throw ExportError("Incomplete text primitive.") }
            context.clip(to: box.rect)
            var base = CTFontCreateWithName(family as CFString, size, nil)
            if family == "Geist Mono", CTFontCopyFamilyName(base) as String != family {
                base = CTFontCreateWithName("Menlo" as CFString, size, nil)
            }
            var traits: CTFontSymbolicTraits = []
            if primitive.bold == true { traits.insert(.boldTrait) }
            if primitive.italic == true { traits.insert(.italicTrait) }
            let font: CTFont
            if traits.isEmpty { font = base }
            else {
                font = CTFontCreateCopyWithSymbolicTraits(base, size, nil, traits, traits) ?? base
            }
            let attributes: [NSAttributedString.Key: Any] = [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): try color(ink),
            ]
            let ascent = Double(CTFontGetAscent(font))
            let descent = Double(CTFontGetDescent(font))
            for line in lines where !line.text.isEmpty {
                let content = line.text.replacingOccurrences(of: "\t", with: "    ")
                let text = CTLineCreateWithAttributedString(NSAttributedString(string: content, attributes: attributes))
                let width = CTLineGetTypographicBounds(text, nil, nil, nil)
                let x = line.x + (primitive.textAlign == "left" ? 0 : primitive.textAlign == "right" ? line.width - width : (line.width - width) / 2)
                let baseline = line.y + (line.height - ascent - descent) / 2 + ascent
                context.saveGState()
                context.translateBy(x: x, y: baseline)
                context.scaleBy(x: 1, y: -1)
                context.textMatrix = .identity
                context.textPosition = .zero
                CTLineDraw(text, context)
                context.restoreGState()
            }
        } else { throw ExportError("Unknown scene primitive: \(primitive.type)") }
    }
}

// Match only the href tokens emitted by the scene compiler. Stream replacements
// so the cost stays linear even for diagrams with many large embedded images.
func writeSVG(_ document: Document, to temporary: URL) throws {
    guard let svg = document.svg else { throw ExportError("Missing SVG document.") }
    let items = document.scene.primitives
    var missing = Set(items.indices.filter { items[$0].type == "image" })
    try Data().write(to: temporary, options: .withoutOverwriting)
    let output = try FileHandle(forWritingTo: temporary)
    defer { try? output.close() }
    var cursor = svg.startIndex
    while let token = svg.range(of: "href=\"d2-studio-image:", range: cursor..<svg.endIndex) {
        guard let end = svg[token.upperBound...].firstIndex(of: "\""),
            let index = Int(svg[token.upperBound..<end]), items.indices.contains(index),
            items[index].type == "image", let path = items[index].filePath
        else { throw ExportError("Unexpected SVG image reference.") }
        missing.remove(index)
        let mime = items[index].mime ?? "image/png"
        let data = try imageData(path, mime: mime)
        try output.write(contentsOf: Data(svg[cursor..<token.lowerBound].utf8))
        try output.write(contentsOf: Data("href=\"data:\(mime);base64,".utf8))
        try output.write(contentsOf: data.base64EncodedData())
        try output.write(contentsOf: Data("\"".utf8))
        cursor = svg.index(after: end)
    }
    if let index = missing.min() { throw ExportError("Missing SVG image reference: \(index)") }
    try output.write(contentsOf: Data(svg[cursor...].utf8))
}

func export(_ document: Document, format: String, destination: URL) throws {
    guard document.viewport.width.isFinite, document.viewport.height.isFinite,
        document.viewport.width > 0, document.viewport.height > 0,
        document.scale.isFinite, document.scale > 0 else { throw ExportError("Invalid export dimensions.") }
    let manager = FileManager.default
    let temporary = destination.deletingLastPathComponent().appendingPathComponent(".d2-export-\(UUID().uuidString).tmp")
    defer { try? manager.removeItem(at: temporary) }
    if format == "svg" {
        try writeSVG(document, to: temporary)
    } else if format == "png" {
        let wide = ceil(document.viewport.width * document.scale), high = ceil(document.viewport.height * document.scale)
        guard wide <= 32768, high <= 32768, wide * high <= 128_000_000 else { throw ExportError("PNG is too large; lower the export scale or use SVG/PDF.") }
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        guard let context = CGContext(data: nil, width: Int(wide), height: Int(high), bitsPerComponent: 8,
            bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw ExportError("Cannot allocate PNG canvas.") }
        try draw(document, in: context, pixelScale: document.scale, canvasHeight: high)
        guard let image = context.makeImage(),
            let output = CGImageDestinationCreateWithURL(temporary as CFURL, UTType.png.identifier as CFString, 1, nil) else { throw ExportError("Cannot create PNG output.") }
        CGImageDestinationAddImage(output, image, nil)
        guard CGImageDestinationFinalize(output) else { throw ExportError("Cannot finish PNG output.") }
    } else if format == "pdf" {
        var media = CGRect(x: 0, y: 0, width: document.viewport.width, height: document.viewport.height)
        guard let context = CGContext(temporary as CFURL, mediaBox: &media, nil) else { throw ExportError("Cannot create PDF output.") }
        context.beginPDFPage(nil)
        do { try draw(document, in: context, pixelScale: 1, canvasHeight: document.viewport.height) }
        catch { context.endPDFPage(); context.closePDF(); throw error }
        context.endPDFPage()
        context.closePDF()
    } else { throw ExportError("Expected svg, png, or pdf.") }
    // Same-directory hard linking is atomic and refuses an existing path,
    // including symlinks. No partial output appears at the chosen destination.
    try manager.linkItem(at: temporary, to: destination)
}

do {
    guard CommandLine.arguments.count == 4 else { throw ExportError("Usage: render-export.swift scene.json svg|png|pdf destination") }
    let input = URL(fileURLWithPath: CommandLine.arguments[1])
    let document = try JSONDecoder().decode(Document.self, from: Data(contentsOf: input))
    try export(document, format: CommandLine.arguments[2], destination: URL(fileURLWithPath: CommandLine.arguments[3]))
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
