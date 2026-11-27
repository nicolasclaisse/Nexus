import Cocoa

// Draw the existing QG favicon at each macOS icon resolution.
let directory = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let context = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        context.cgContext.scaleBy(x: CGFloat(pixels) / 32, y: CGFloat(pixels) / 32)
        let background = NSBezierPath(roundedRect: NSRect(x: 0, y: 0, width: 32, height: 32), xRadius: 8, yRadius: 8)
        NSGradient(starting: NSColor(srgbRed: 0.659, green: 0.333, blue: 0.969, alpha: 1),
                   ending: NSColor(srgbRed: 0.427, green: 0.157, blue: 0.851, alpha: 1))!.draw(in: background, angle: -45)
        NSColor.white.withAlphaComponent(0.7).setStroke()
        let lines = NSBezierPath()
        lines.lineWidth = 2
        lines.lineCapStyle = .round
        for (start, end) in [(NSPoint(x: 8, y: 24), NSPoint(x: 13, y: 19)),
                             (NSPoint(x: 19, y: 19), NSPoint(x: 24, y: 24)),
                             (NSPoint(x: 8, y: 8), NSPoint(x: 13, y: 13)),
                             (NSPoint(x: 19, y: 13), NSPoint(x: 24, y: 8))] {
            lines.move(to: start)
            lines.line(to: end)
        }
        lines.stroke()
        NSColor.white.setFill()
        NSBezierPath(roundedRect: NSRect(x: 11, y: 11, width: 10, height: 10), xRadius: 3, yRadius: 3).fill()
        for (x, y) in [(4, 23), (23, 23), (4, 4), (23, 4)] {
            let color = x == 23 && y == 23
                ? NSColor(srgbRed: 0.6, green: 0.965, blue: 0.894, alpha: 1)
                : NSColor(srgbRed: 0.914, green: 0.835, blue: 1, alpha: 1)
            color.setFill()
            NSBezierPath(roundedRect: NSRect(x: x, y: y, width: 5, height: 5), xRadius: 1.5, yRadius: 1.5).fill()
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        try bitmap.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
