import Foundation
import AppKit
import ImageIO
import UniformTypeIdentifiers
import CryptoKit

struct ImageFailure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

let maxBytes = 40 * 1024 * 1024
let maxPixels = 32_000_000

// Keep sanitizedSVG identical to render-export.swift; cached assets remain untrusted.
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

// D2 rejects this legacy standalone rule. Only edit validated stylesheets on
// import; export must still accept the original bytes of older cached SVGs.
func preparedSVG(_ data: Data) throws -> (data: Data, normalized: Bool) {
    let sanitized = try sanitizedSVG(data)
    guard sanitized.range(of: Data("<style".utf8)) != nil else { return (sanitized, false) }
    let document = try XMLDocument(data: sanitized, options: [.nodeLoadExternalEntitiesNever])
    let rule = try NSRegularExpression(pattern: #"(?i)(?:^|(?<=\}))\s*svg\s*\{\s*enable-background\s*:[^;{}]*+;?\s*\}"#)
    var changed = false
    for style in try document.nodes(forXPath: "//*[local-name()='style']") {
        guard style.children?.allSatisfy({ $0.kind == .text }) == true, let css = style.stringValue else { continue }
        let remaining = rule.stringByReplacingMatches(in: css, range: NSRange(css.startIndex..., in: css), withTemplate: "")
        guard remaining != css else { continue }
        if remaining.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { style.detach() }
        else { style.stringValue = remaining }
        changed = true
    }
    guard changed, let root = document.rootElement() else { return (sanitized, false) }
    return (Data(root.xmlString.utf8), true)
}

func checkSize(_ width: Int, _ height: Int) throws {
    guard width > 0, height > 0, width <= 8192, height <= 8192,
          width * height <= maxPixels else {
        throw ImageFailure("Images must be at most 8192 px per side and 32 megapixels. Resize this image before importing it.")
    }
}

func decodeImage(_ data: Data) throws -> CGImage {
    if let source = CGImageSourceCreateWithData(data as CFData, nil),
       let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
       let width = properties[kCGImagePropertyPixelWidth] as? Int,
       let height = properties[kCGImagePropertyPixelHeight] as? Int {
        try checkSize(width, height)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(width, height),
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw ImageFailure("The image could not be decoded.")
        }
        return image
    }
    throw ImageFailure("Unsupported or damaged raster image. Choose a PNG, JPEG, WebP, GIF, SVG, TIFF, HEIC, or BMP file.")
}

func writeAsset(_ data: Data, to path: URL) throws {
    let fm = FileManager.default
    try fm.createDirectory(at: path.deletingLastPathComponent(), withIntermediateDirectories: true)
    if fm.fileExists(atPath: path.path) {
        guard try Data(contentsOf: path, options: .mappedIfSafe) == data else { throw ImageFailure("An image asset already exists with unexpected contents: \(path.path)") }
        return
    }
    let temporary = path.deletingLastPathComponent().appendingPathComponent(".d2-image-\(UUID().uuidString).tmp")
    try data.write(to: temporary, options: .withoutOverwriting)
    defer { try? fm.removeItem(at: temporary) }
    do { try fm.linkItem(at: temporary, to: path) }
    catch let error as CocoaError where error.code == .fileWriteFileExists {
        guard try Data(contentsOf: path, options: .mappedIfSafe) == data else { throw error }
    }
}

func pngData(_ image: CGImage) throws -> Data {
    let png = NSMutableData()
    guard let encoder = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else {
        throw ImageFailure("Could not create the PNG image asset.")
    }
    CGImageDestinationAddImage(encoder, image, nil)
    guard CGImageDestinationFinalize(encoder) else { throw ImageFailure("Could not encode the PNG image asset.") }
    return png as Data
}

func renderPNG(_ image: NSImage, width: Int, height: Int) throws -> Data {
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        throw ImageFailure("Could not allocate the image bitmap.")
    }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
    image.draw(in: CGRect(x: 0, y: 0, width: width, height: height), from: .zero, operation: .copy, fraction: 1)
    guard let bitmap = context.makeImage() else { throw ImageFailure("Could not render the image bitmap.") }
    return try pngData(bitmap)
}

func process(_ file: String, diagram: String?, home: String, cacheDirectory: String, thumbnail: Bool, rasterize: Bool = false) throws -> [String: Any] {
    let input = URL(fileURLWithPath: file).standardizedFileURL
    let info = try input.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    guard info.isRegularFile == true, let size = info.fileSize, size > 0, size <= maxBytes else {
        throw ImageFailure("Choose a regular image file of at most 40 MiB.")
    }
    let data = try Data(contentsOf: input, options: .mappedIfSafe)
    guard data.count <= maxBytes else { throw ImageFailure("The image exceeds 40 MiB.") }
    // XML is never offered to a native decoder before validation, regardless of extension.
    let prefix = String(decoding: data.prefix(1024), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    let isSVG = input.pathExtension.lowercased() == "svg" || prefix.hasPrefix("<") || prefix.hasPrefix("\u{feff}<") ||
        data.starts(with: [0xff, 0xfe]) || data.starts(with: [0xfe, 0xff])
    let vector = isSVG && !rasterize
    var normalized = false
    let encoded: Data, width: Int, height: Int, native: NSImage
    if isSVG {
        let svg = try preparedSVG(data)
        normalized = svg.normalized
        guard let image = NSImage(data: svg.data), image.size.width.isFinite, image.size.height.isFinite,
              image.size.width > 0, image.size.height > 0, image.size.width <= 8192, image.size.height <= 8192 else {
            throw ImageFailure("The sanitized SVG could not be decoded or has invalid dimensions.")
        }
        let size = image.size
        let sourceWidth = Int(ceil(size.width)), sourceHeight = Int(ceil(size.height))
        try checkSize(sourceWidth, sourceHeight)
        if rasterize {
            let longest = max(size.width, size.height)
            width = max(1, Int((size.width / longest * 2048).rounded()))
            height = max(1, Int((size.height / longest * 2048).rounded()))
            encoded = try renderPNG(image, width: width, height: height)
        } else {
            width = sourceWidth; height = sourceHeight
            encoded = svg.data
        }
        native = image
    } else {
        let image = try decodeImage(data)
        width = image.width; height = image.height
        encoded = try pngData(image)
        native = NSImage(cgImage: image, size: NSSize(width: width, height: height))
    }
    let hash = SHA256.hash(data: encoded).map { String(format: "%02x", $0) }.joined()
    let filename = "\(hash).\(vector ? "svg" : "png")", relativeCache = "\(cacheDirectory)/\(filename)"
    let cache = URL(fileURLWithPath: home, isDirectory: true).appendingPathComponent(relativeCache)
    try writeAsset(encoded, to: cache)
    var result: [String: Any] = ["path": relativeCache, "filePath": cache.path, "width": width, "height": height,
        "mime": vector ? "image/svg+xml" : "image/png"]
    if normalized { result["normalized"] = true }
    // GPUI's full-color image loader rasterizes SVGs at their intrinsic size.
    // Keep the vector for export, but give the canvas a higher-resolution bitmap.
    if vector && !thumbnail {
        let scale = 512.0 / Double(max(width, height))
        let display = try renderPNG(native, width: max(1, Int((Double(width) * scale).rounded())),
            height: max(1, Int((Double(height) * scale).rounded())))
        let relative = "\(cacheDirectory)/\(hash)-display-512.png"
        try writeAsset(display, to: URL(fileURLWithPath: home, isDirectory: true).appendingPathComponent(relative))
        result["displayPath"] = relative
    }
    if thumbnail {
        let scale = isSVG ? 128.0 / Double(max(width, height)) : min(1, 128.0 / Double(max(width, height)))
        let small = try renderPNG(native, width: max(1, Int((Double(width) * scale).rounded())),
            height: max(1, Int((Double(height) * scale).rounded())))
        let relative = "\(cacheDirectory)/\(hash)-thumb-128.png"
        try writeAsset(small, to: URL(fileURLWithPath: home, isDirectory: true).appendingPathComponent(relative))
        result["thumbnailPath"] = relative
    }
    if let diagramPath = diagram {
        let diagram = URL(fileURLWithPath: diagramPath).standardizedFileURL
        let folder = diagram.lastPathComponent + ".assets"
        let destination = diagram.deletingLastPathComponent().appendingPathComponent(folder, isDirectory: true).appendingPathComponent(filename)
        try writeAsset(encoded, to: destination)
        result["icon"] = "./\(folder)/\(filename)"
    }
    return result
}

func main() throws {
    let args = CommandLine.arguments
    guard args.count == 6, ["read", "import", "batch"].contains(args[1]) else {
        throw ImageFailure("Usage: image-assets.swift read|import IMAGE DIAGRAM APP_HOME CACHE_DIRECTORY, or batch JOB_JSON IGNORED APP_HOME CACHE_DIRECTORY")
    }
    let result: [String: Any]
    if args[1] == "batch" {
        let jobURL = URL(fileURLWithPath: args[2])
        let jobInfo = try jobURL.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard jobInfo.isRegularFile == true, (jobInfo.fileSize ?? 0) <= 1024 * 1024,
              let job = try JSONSerialization.jsonObject(with: Data(contentsOf: jobURL)) as? [String: Any],
              let files = job["files"] as? [String], files.count <= 4096 else { throw ImageFailure("Invalid or oversized icon batch job.") }
        var assets = [[String: Any]](), errors = [[String: String]]()
        let thumbnail = job["thumbnail"] as? Bool == true, rasterize = job["rasterize"] as? Bool == true
        for file in files {
            do {
                guard file.hasPrefix("/") else { throw ImageFailure("Batch image paths must be absolute.") }
                let asset = try autoreleasepool {
                    try process(file, diagram: nil, home: args[4], cacheDirectory: args[5], thumbnail: thumbnail, rasterize: rasterize)
                }
                assets.append(["file": file, "asset": asset])
            } catch { errors.append(["file": file, "error": error.localizedDescription]) }
        }
        result = ["assets": assets, "errors": errors]
    } else {
        result = try process(args[2], diagram: args[1] == "import" ? args[3] : nil, home: args[4], cacheDirectory: args[5], thumbnail: false)
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys]))
}

do { try main() }
catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
