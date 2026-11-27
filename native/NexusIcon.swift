import Cocoa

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
        let cg = context.cgContext
        cg.scaleBy(x: CGFloat(pixels) / 32, y: CGFloat(pixels) / 32)
        let tile = NSBezierPath(roundedRect: NSRect(x: 1, y: 1, width: 30, height: 30), xRadius: 8, yRadius: 8)
        NSGradient(starting: NSColor(srgbRed: 0.53, green: 0.27, blue: 0.94, alpha: 1),
                   ending: NSColor(srgbRed: 0.27, green: 0.12, blue: 0.64, alpha: 1))!.draw(in: tile, angle: -55)
        NSColor.white.withAlphaComponent(0.16).setStroke()
        tile.lineWidth = 0.35
        tile.stroke()
        let mark = NSBezierPath()
        mark.lineWidth = 3.2
        mark.lineCapStyle = .round
        mark.lineJoinStyle = .round
        mark.move(to: NSPoint(x: 9.2, y: 9))
        mark.line(to: NSPoint(x: 9.2, y: 23))
        mark.line(to: NSPoint(x: 22.8, y: 9))
        mark.line(to: NSPoint(x: 22.8, y: 23))
        NSColor.white.setStroke()
        mark.stroke()
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        try bitmap.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
